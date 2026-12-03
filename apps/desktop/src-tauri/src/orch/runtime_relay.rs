//! Conexión saliente del daemon al relay de runtimes.

use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::{SinkExt, StreamExt};
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::watch;
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::{
    client::IntoClientRequest, http::header::AUTHORIZATION, protocol::WebSocketConfig, Message,
};
use tokio_tungstenite::WebSocketStream;
use url::Url;
use zeroize::Zeroize;

use super::remote_session::MAX_ENVELOPE_BYTES;
use super::Core;
use crate::secure_store;
use crate::store::sha256_hex;

const CORRELATION_BYTES: usize = 16;
const RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const DEVICE_SERVICE: &str = "com.usuario.app-lixbon";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const RETRY_MIN: Duration = Duration::from_secs(2);
const RETRY_MAX: Duration = Duration::from_secs(60);

#[derive(Deserialize)]
struct GatewaySession {
    servidor: String,
    access: String,
    expira: u64,
}

impl Drop for GatewaySession {
    fn drop(&mut self) {
        self.access.zeroize();
    }
}

#[cfg(windows)]
fn read_session_json() -> Option<String> {
    keyring::Entry::new(DEVICE_SERVICE, "session")
        .ok()?
        .get_password()
        .ok()
}

#[cfg(not(windows))]
fn read_session_json() -> Option<String> {
    let path = dirs::data_dir()?.join(DEVICE_SERVICE).join("session.json");
    std::fs::read_to_string(path).ok()
}

impl GatewaySession {
    fn load() -> Option<Self> {
        let mut json = read_session_json()?;
        let session: Option<Self> = serde_json::from_str(&json).ok();
        json.zeroize();
        let session = session?;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
        (session.expira > now && session.access.starts_with("lixbon_at_")).then_some(session)
    }

    fn endpoint(&self, host_id: &str, fingerprint: &str) -> Result<Url, &'static str> {
        let mut url = Url::parse(&self.servidor).map_err(|_| "servidor inválido")?;
        if url.scheme() != "https"
            || url.host_str().is_none()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || url.path() != "/"
            || !supported_host_id(host_id)
        {
            return Err("se requiere un origen HTTPS y un identificador de host válido");
        }
        url.set_scheme("wss").map_err(|_| "servidor inválido")?;
        url.path_segments_mut()
            .map_err(|_| "servidor inválido")?
            .pop_if_empty()
            .extend(["api", "remote", "runtimes", host_id, fingerprint, "host"]);
        Ok(url)
    }
}

fn supported_host_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 200
        && value != "."
        && value != ".."
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn sign_challenge(
    key: &Ed25519KeyPair,
    host_id: &str,
    fingerprint: &str,
    challenge: &Value,
) -> Option<Vec<u8>> {
    if challenge["v"] != 1 {
        return None;
    }
    let nonce = challenge["challenge"].as_str()?;
    if nonce.len() != 64
        || !nonce
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return None;
    }
    let message = format!("lixbon-runtime-relay-v1\n{host_id}\n{fingerprint}\n{nonce}");
    let signature = key.sign(message.as_bytes());
    Some([key.public_key().as_ref(), signature.as_ref()].concat())
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Hello {
        device_token: String,
        args: Value,
    },
    Call {
        envelope: Value,
    },
    Close {
        session_id: String,
        session_secret: String,
    },
}

fn handle_request(core: &Arc<Core>, bytes: &[u8]) -> Vec<u8> {
    let outcome = match serde_json::from_slice::<Request>(bytes) {
        Ok(Request::Hello {
            mut device_token,
            args,
        }) => {
            let result = core.remote_hello(&device_token, &args);
            device_token.zeroize();
            result
        }
        Ok(Request::Call { envelope }) => core.remote_call(&envelope),
        Ok(Request::Close {
            session_id,
            mut session_secret,
        }) => {
            let closed = core.remote_close(&session_id, &session_secret);
            session_secret.zeroize();
            Ok(json!({ "closed": closed }))
        }
        Err(_) => Err("remote_invalid_request: sobre remoto inválido".into()),
    };
    let reply = match outcome {
        Ok(data) => json!({ "ok": true, "data": data }),
        Err(error) => {
            let (code, message) = error
                .split_once(": ")
                .filter(|(code, _)| {
                    !code.is_empty() && code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
                })
                .unwrap_or(("remote_command_rejected", error.as_str()));
            json!({ "ok": false, "error": { "code": code, "message": message } })
        }
    }
    .to_string()
    .into_bytes();
    if reply.len() > RESPONSE_BYTES {
        br#"{"ok":false,"error":{"code":"remote_reply_too_large"}}"#.to_vec()
    } else {
        reply
    }
}

async fn run_connection(
    core: &Arc<Core>,
    stop: watch::Receiver<bool>,
    session: GatewaySession,
) -> Result<(), &'static str> {
    let (host, key) = core
        .host_signing_key(secure_store::default_store().as_ref())
        .map_err(|_| "identidad del host sin verificar")?;
    let fingerprint = sha256_hex(key.public_key().as_ref());
    let endpoint = session.endpoint(&host.host_id, &fingerprint)?;
    let mut request = endpoint
        .as_str()
        .into_client_request()
        .map_err(|_| "destino del relay inválido")?;
    let mut bearer = format!("Bearer {}", session.access);
    let header = bearer.parse();
    bearer.zeroize();
    let mut header: tokio_tungstenite::tungstenite::http::HeaderValue =
        header.map_err(|_| "sesión de dispositivo inválida")?;
    header.set_sensitive(true);
    request.headers_mut().insert(AUTHORIZATION, header);

    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_ENVELOPE_BYTES + CORRELATION_BYTES))
        .max_frame_size(Some(MAX_ENVELOPE_BYTES + CORRELATION_BYTES));
    let (socket, _) = timeout(
        CONNECT_TIMEOUT,
        tokio_tungstenite::connect_async_with_config(request, Some(config), false),
    )
    .await
    .map_err(|_| "el relay no responde")?
    .map_err(|_| "no se pudo abrir una sesión con el relay")?;
    serve_socket(core, stop, socket, &host.host_id, &fingerprint, &key).await
}

async fn serve_socket<S: AsyncRead + AsyncWrite + Unpin>(
    core: &Arc<Core>,
    mut stop: watch::Receiver<bool>,
    mut socket: WebSocketStream<S>,
    host_id: &str,
    fingerprint: &str,
    key: &Ed25519KeyPair,
) -> Result<(), &'static str> {
    let challenge = timeout(CONNECT_TIMEOUT, socket.next())
        .await
        .ok()
        .flatten()
        .and_then(Result::ok)
        .and_then(|message| serde_json::from_slice(&message.into_data()).ok())
        .ok_or("el relay no envió un desafío")?;
    let signature = sign_challenge(key, host_id, fingerprint, &challenge)
        .ok_or("desafío del relay inválido")?;
    socket
        .send(Message::Binary(signature.into()))
        .await
        .map_err(|_| "no se pudo responder al relay")?;
    let ready: Value = timeout(CONNECT_TIMEOUT, socket.next())
        .await
        .ok()
        .flatten()
        .and_then(Result::ok)
        .and_then(|message| serde_json::from_slice(&message.into_data()).ok())
        .ok_or("el relay no confirmó la identidad del host")?;
    if ready["v"] != 1 || ready["ready"] != true {
        return Err("protocolo del relay incompatible");
    }
    eprintln!("lixbond: relay conectado");

    loop {
        if *stop.borrow() {
            return Ok(());
        }
        let next = tokio::select! {
            _ = stop.changed() => return Ok(()),
            message = socket.next() => message,
        };
        match next {
            Some(Ok(Message::Binary(frame))) if frame.len() > CORRELATION_BYTES => {
                let core = core.clone();
                let response = tokio::task::spawn_blocking(move || {
                    let (id, body) = frame.split_at(CORRELATION_BYTES);
                    [id, handle_request(&core, body).as_slice()].concat()
                })
                .await
                .map_err(|_| "falló el procesamiento del relay")?;
                timeout(
                    CONNECT_TIMEOUT,
                    socket.send(Message::Binary(response.into())),
                )
                .await
                .map_err(|_| "el relay no está recibiendo")?
                .map_err(|_| "se cerró la conexión del relay")?;
            }
            Some(Ok(Message::Ping(_))) => {
                // Tungstenite prepara la respuesta al leer el ping.
                timeout(CONNECT_TIMEOUT, socket.flush())
                    .await
                    .map_err(|_| "el relay no responde")?
                    .map_err(|_| "se cerró la conexión del relay")?;
            }
            Some(Ok(Message::Close(_))) | None => return Ok(()),
            Some(Err(_)) => return Err("se cerró la conexión del relay"),
            _ => {}
        }
    }
}

pub(super) async fn run(core: Arc<Core>, mut stop: watch::Receiver<bool>) {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut backoff = RETRY_MIN;
    let mut last_error = None;
    while !*stop.borrow() {
        let result = match GatewaySession::load() {
            Some(session) => run_connection(&core, stop.clone(), session).await,
            None => Err("el relay necesita una sesión válida de Desktop"),
        };
        let error = result.err();
        if error != last_error {
            if let Some(detail) = error {
                eprintln!("lixbond: {detail}");
            }
            last_error = error;
        }
        if error.is_none() {
            backoff = RETRY_MIN;
        }
        tokio::select! {
            _ = stop.changed() => return,
            _ = sleep(backoff) => (),
        }
        backoff = (backoff * 2).min(RETRY_MAX);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::rand::SystemRandom;
    use ring::signature::{UnparsedPublicKey, ED25519};

    #[test]
    fn el_desafio_se_firma_con_la_clave_fijada_y_el_dominio_del_relay() {
        let raw = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let key = Ed25519KeyPair::from_pkcs8(raw.as_ref()).unwrap();
        let fingerprint = sha256_hex(key.public_key().as_ref());
        let nonce = "f".repeat(64);
        let proof = sign_challenge(
            &key,
            "host-a",
            &fingerprint,
            &json!({ "v": 1, "challenge": nonce }),
        )
        .unwrap();
        let (public_key, signature) = proof.split_at(32);
        let expected = format!("lixbon-runtime-relay-v1\nhost-a\n{fingerprint}\n{nonce}");
        assert!(UnparsedPublicKey::new(&ED25519, public_key)
            .verify(expected.as_bytes(), signature)
            .is_ok());
    }

    #[test]
    fn el_endpoint_usa_tls_y_un_host_explicito() {
        let mut session = GatewaySession {
            servidor: "https://lixbon.com".into(),
            access: String::new(),
            expira: 0,
        };
        assert_eq!(
            session.endpoint("host-a", "pin").unwrap().as_str(),
            "wss://lixbon.com/api/remote/runtimes/host-a/pin/host"
        );
        assert!(session.endpoint("..", "pin").is_err());
        session.servidor = "http://lixbon.com".into();
        assert!(session.endpoint("host-a", "pin").is_err());
    }

    #[tokio::test]
    async fn un_core_real_negocia_y_relee_eventos_por_el_socket_del_relay() {
        use crate::orch::attempt_e2e_tests::world;
        use crate::orch::state::now_ms;
        use crate::store::{
            ClientCredential, ClientPrincipal, ClientRegistration, ClientSurface, DeviceIdentity,
        };

        let world = world("claude", None);
        let registration = ClientRegistration::new(
            ClientSurface::Desktop,
            DeviceIdentity::new("relay-test-device", None).unwrap(),
        )
        .unwrap();
        let token = "relay-test-device-token-0123456789abcdef";
        let credentials =
            ClientCredential::new(ClientPrincipal::Person("relay-test-person".into()), token)
                .unwrap();
        world
            .core
            .storage
            .with_store(|store| store.register_client(&registration, &credentials, now_ms() as i64))
            .unwrap()
            .unwrap();
        let raw = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let key = Ed25519KeyPair::from_pkcs8(raw.as_ref()).unwrap();
        let fingerprint = sha256_hex(key.public_key().as_ref());
        let (left, right) = tokio::io::duplex(8192);
        let (app, hub) = tokio::join!(
            tokio_tungstenite::client_async("ws://localhost/", left),
            tokio_tungstenite::accept_async(right),
        );
        let (app, _) = app.unwrap();
        let mut hub = hub.unwrap();
        let (signal, listener) = watch::channel(false);
        let daemon = serve_socket(&world.core, listener, app, "host-a", &fingerprint, &key);
        let relay = async {
            let nonce = "a".repeat(64);
            hub.send(Message::Text(
                json!({ "v": 1, "challenge": nonce }).to_string().into(),
            ))
            .await
            .unwrap();
            let proof = hub.next().await.unwrap().unwrap().into_data();
            let signed = format!("lixbon-runtime-relay-v1\nhost-a\n{fingerprint}\n{nonce}");
            let (public, signature) = proof.split_at(32);
            assert!(UnparsedPublicKey::new(&ED25519, public)
                .verify(signed.as_bytes(), signature)
                .is_ok());
            hub.send(Message::Text(
                json!({ "v": 1, "ready": true }).to_string().into(),
            ))
            .await
            .unwrap();

            async fn forward(
                hub: &mut WebSocketStream<tokio::io::DuplexStream>,
                id: [u8; CORRELATION_BYTES],
                request: Value,
            ) -> Value {
                hub.send(Message::Binary(
                    [id.as_slice(), request.to_string().as_bytes()]
                        .concat()
                        .into(),
                ))
                .await
                .unwrap();
                let frame = hub.next().await.unwrap().unwrap().into_data();
                let (received, response) = frame.split_at(CORRELATION_BYTES);
                assert_eq!(received, id);
                serde_json::from_slice(response).unwrap()
            }
            let args = json!({ "protocol_min": 1, "protocol_max": 1 });
            let rejected = forward(
                &mut hub,
                [0; 16],
                json!({ "op": "hello", "device_token": "denied", "args": args }),
            )
            .await;
            assert_eq!(rejected["error"]["code"], "remote_unauthorized");
            let hello = forward(
                &mut hub,
                [1; 16],
                json!({ "op": "hello", "device_token": token, "args": args }),
            )
            .await;
            let session = &hello["data"];
            assert_eq!(session["protocol"], 1);
            let event_request = json!({
                "op": "call", "envelope": { "cmd": "events", "args": { "cursor": 0 }, "request_id": "events-1",
                    "seq": 1, "session_id": session["session_id"], "session_secret": session["session_secret"] }
            });
            let events = forward(&mut hub, [2; 16], event_request).await;
            assert_eq!(events["ok"], true, "{events}");
            assert!(events["data"]["result"]["next_cursor"].is_number());

            let mut create = json!({
                "op": "call", "envelope": { "cmd": "task_create", "args": {
                    "request_id": "create-task", "project_id": world.project, "title": "Relay test",
                    "objective": "Comprobar el canal", "spec": "Crear desde la sesión remota", "repo": "."
                }, "request_id": "create-1", "seq": 2,
                "session_id": session["session_id"], "session_secret": session["session_secret"] }
            });
            let initial = forward(&mut hub, [3; 16], create.clone()).await;
            assert_eq!(initial["ok"], true, "{initial}");
            create["envelope"]["seq"] = json!(3);
            let retry = forward(&mut hub, [4; 16], create).await;
            assert_eq!(retry["data"]["replayed"], true, "{retry}");
            assert_eq!(initial["data"]["result"], retry["data"]["result"]);
            signal.send(true).unwrap();
        };
        let (daemon, _) = timeout(Duration::from_secs(10), async {
            tokio::join!(daemon, relay)
        })
        .await
        .unwrap();
        daemon.unwrap();
    }
}
