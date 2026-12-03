# Sesión remota (LXO-184)

Estado: contrato del Core, transporte del gateway y conexión saliente experimental de `lixbond --foreground --relay`.
El emparejado de los dispositivos clientes y la renovación autónoma de la sesión del daemon siguen pendientes.

## Qué resuelve

Que un cliente remoto (CLI, Mobile, otro Desktop) observe y controle trabajo autorizado **sin que el relay sea una segunda fuente de verdad**:
el relay solo reenvía; toda decisión, mutación e idempotencia ocurre en el Core del host.

```text
cliente ──► relay (gateway) ──► Core del host
               │                   ├─ remote_hello  apretón de manos: versión + capacidades; credencial del DISPOSITIVO → sesión
               │ reenvía y acota   ├─ remote_call   sobre {session_id, session_secret, seq, request_id, cmd, args}
               ▼                   └─ remote_close
          cola acotada · host offline = offline (no failed) · reconexión = hello nuevo + cursor de eventos
```

## Transporte del gateway

El cliente conoce el `host_id` y la huella SHA-256 hexadecimal de la clave Ed25519 que fijó al registrar el host.
La ruta base para ambos es `/api/remote/runtimes/{host_id}/{fingerprint}`. Se usa el Bearer de dispositivo de Lixbon
en HTTPS o WSS. El gateway particiona las rutas por cuenta y comprueba que el dispositivo del cliente y el del host
sigan autorizados antes de cada envío.

El host abre el WebSocket saliente `/host` con una sesión Desktop y recibe `{"v":1,"challenge":"…"}`.
Responde en binario con la clave pública de 32 bytes seguida de la firma Ed25519 de 64 bytes. Los bytes firmados son
`lixbon-runtime-relay-v1\n{host_id}\n{fingerprint}\n{challenge}` en ASCII y sin salto de línea final. La huella
debe coincidir con la ruta. El gateway devuelve `{"v":1,"ready":true}` al registrar la conexión.

El cliente entrega un sobre del Core como cuerpo de `POST /rpc`. El host recibe el mismo cuerpo por WebSocket con
un identificador binario de correlación de 16 bytes al inicio. Devuelve ese identificador seguido del cuerpo de la
respuesta, que el gateway entrega exclusivamente a la petición original. Los sobres viajan con TLS y permanecen
en memoria mientras se entregan. El gateway se limita a autenticar, enrutar y acotar el transporte. La decisión
sobre las consultas, comandos, eventos y sus credenciales pertenece al Core.

El relay devuelve `host_offline` (409) si no hay conexión, `runtime_backpressure` (429) si el host ya tiene ocho
solicitudes pendientes y `runtime_timeout` (504) si no contesta dentro de 25 segundos. No reenvía automáticamente
las solicitudes. En un timeout, el cliente conserva el `request_id` de la operación para consultar o reintentar
según el contrato del Core. La conexión del host se renueva cada 15 minutos como máximo. Al igual que el relay
existente, este registro de conexiones vive en una réplica del gateway.

`lixbond --foreground --relay` usa el access vigente de la sesión local de Desktop, leído desde su ubicación
existente. Lixbond puede reconectar mientras el access siga vigente. Desktop conserva la renovación del
refresh y, al caducar el access, el daemon sigue ofreciendo su servidor local. El flag habilita la conexión
saliente por WSS, con la clave de host fijada en el almacén seguro del SO.

Los sobres JSON de la conexión son `{"op":"hello","device_token":"…","args":{…}}`,
`{"op":"call","envelope":{…}}` y `{"op":"close","session_id":"…","session_secret":"…"}`.
Lixbond responde con `{"ok":true,"data":…}` o `{"ok":false,"error":{"code":"…","message":"…"}}`.
Las credenciales del sobre pertenecen al Core del destino. El Bearer que acepta el gateway autentica
la cuenta de Lixbon para el transporte.

## `remote_hello`

Entrada: el token del dispositivo (el mismo que autentica a `lxo`/Desktop/Mobile en el almacén de clientes) y
`{protocol_min, protocol_max, capabilities?}`. Solo una **Person**: un Agent nunca abre una sesión remota.

Salida: `session_id`, `session_secret` (**la única vez que viaja**), `protocol` (la mayor versión común), `host_id`, `runtime_instance`,
`capabilities`, `shared_capabilities` (lo que el cliente pidió y el Core ofrece; lo demás no se promete), `event_head` y los límites.

| Código | Cuándo |
|---|---|
| `remote_unauthorized` | Token desconocido, o credencial de un Agent. |
| `remote_credential_revoked` / `remote_credential_expired` | El dispositivo está revocado o su credencial caducó. |
| `remote_version_unsupported` | Ninguna versión común: **falla explícito**, no se degrada. |
| `remote_invalid_request` | Campos que faltan, rango invertido o campos desconocidos. |
| `remote_too_many_sessions` | El dispositivo ya tiene 4 sesiones o el Core 64. |

## `remote_call`

Cada sobre se comprueba en este orden, y lo que falla no ejecuta nada:

1. Tamaño (256 KiB) y forma: sin campos desconocidos, `request_id` de hasta 80 caracteres, `seq` entero desde 1, `args` un objeto.
2. Sesión y secreto: «no existe» y «secreto equivocado» dan el **mismo** error (`remote_session_invalid`); no se revela qué sesiones hay.
3. **Credencial viva**: se vuelve a comprobar en cada llamada. Un dispositivo revocado deja de funcionar en la siguiente, con la sesión
   abierta (`remote_credential_revoked`, y la sesión se cierra).
4. **Repetición:** `seq` estrictamente creciente por sesión (`remote_replay`).
5. **Comando permitido:** solo los de `REMOTE_COMMANDS` (lecturas más `task_create`, `attempt_approve` y `attempt_stop`).
   Ampliar esa lista es una decisión de producto y de seguridad. El resto, `remote_command_forbidden`.
6. **Reintento seguro:** ver abajo.
7. **Backpressure:** hasta 8 llamadas en vuelo por sesión (`remote_backpressure`).
8. Ejecución por `rpc_authenticated_via`, con la política de la superficie y del principal del dispositivo, igual que una llamada local.

### Reintento seguro

Si el cliente no vio la respuesta, reenvía con **otro `seq` y el mismo `request_id`**. Un `request_id` ya atendido por ese dispositivo
devuelve la misma respuesta con `replayed: true` y **no se ejecuta otra vez**; con otro comando o argumentos es `remote_request_conflict`; mientras
se está ejecutando, `remote_request_in_progress`. Solo un **éxito** se recuerda (10 minutos, 512 entradas): un fallo se puede reintentar.

### Eventos y reconexión

`events {cursor, limit}` es un comando más. Tras una caída el cliente abre otra sesión (`remote_hello`) y pide `events` desde su último
`next_cursor`: no se repite ni se pierde nada, porque el Event Log del Core es la única fuente y el cursor es suyo.

## Qué NO está resuelto (queda dicho)

* **El relay ve en claro** el secreto de sesión y el contenido: TLS protege el tránsito, no al relay. Mitigación: el secreto de sesión es de vida corta
  (15 minutos sin uso), de un solo dispositivo y revocable con él, y el relay no puede elevar permisos ni decidir estado. **No hay cifrado extremo a
  extremo del contenido**: es el punto principal para la revisión de seguridad.
* Sesiones y memoria de reintentos viven en memoria: un reinicio del Core las pierde (el cliente reconecta). La idempotencia **durable** de
  `task_create` sigue evitando duplicados.
* Un host sin conexión al relay es **offline** (lo representa el relay, no el Core); el Core no sabe que el relay lo perdió.
* No hay transporte, ni enrutado por `host_id` en el gateway, ni emparejado de dispositivos: los PRs siguientes. Las pruebas usan un relay
  simulado (cola acotada, host offline, respuesta perdida).
* No se probó carga real (muchos clientes a la vez), solo los límites.
