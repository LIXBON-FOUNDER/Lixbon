import { ComposerNotice, UsageNotice } from '../components/ComposerNotice';
import { useEffect, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { Kbd, kbdText } from '../components/Kbd';
import { ContextRing } from '../components/ContextRing';
import { cancelQueued, describeCommandError, newRequestId, queueInstruction, steerAttempt, stopAndSend } from './attemptCommands';
import { formatUtc } from './attemptFormat';
import { describeCapability, providerOf } from './capabilityModel';
import { queryAdeCore } from './coreQueries';
import { useCoreQuery } from './useCoreQuery';
import { useProviderCapabilities } from './useProviderCapabilities';
import { agentName, attemptLetter } from './adeView';
import { ProviderMark } from '../orch/agent/ProviderMark';

/** El cuerpo de una instrucción admite hasta 20 000 caracteres (el Core lo vuelve a comprobar). */
export const MAX_QUEUE_CHARS = 20000;
const PREVIEW_CHARS = 280;
const HOT_POLL_MS = 3000;

const STATUS_TEXT = { queued: 'En cola', delivering: 'Entregando', delivered: 'Entregada', cancelled: 'Cancelada', failed: 'No se entregó' };
const AUTHOR_TEXT = { person: 'Tú', agent: 'Un agente', system: 'El Core' };
/** Por qué no se entregó una instrucción, en llano y con qué hacer. Conjunto cerrado del Core: nunca el error crudo del proveedor. */
const FAILURE_TEXT = {
  unsupported: 'El proveedor no puede entregar instrucciones entre turnos.',
  environment_blocked: 'El entorno del proveedor está bloqueado: arréglalo fuera de Lixbon y vuelve a enviarla.',
  adapter_unavailable: 'No llegó al proveedor (la ejecución o la capacidad no estaba disponible). Puedes volver a enviarla.',
  adapter_error: 'El proveedor devolvió un error al entregarla. Puedes volver a enviarla.',
  attempt_ended: 'El intento terminó antes de entregarla. Si sigue haciendo falta, continúa la sesión con ella.',
  interrupted: 'Se interrumpió en vuelo: no se sabe si llegó y no se reintenta. Reenvíala solo si hace falta.',
};

/**
 * Las tres formas de hablar con un intento ocupado (LXO-144). Son comandos DISTINTOS del Core y ninguno cae a otro: cada modo exige sus
 * capabilities y, si el proveedor no las ofrece, se muestra desactivado con la razón que da el Core.
 */
const MODES = {
  queue: {
    id: 'queue',
    testid: 'aq-mode-queue',
    label: 'Encolar',
    short: 'Encolar',
    why: 'para el siguiente turno',
    needs: ['resume'],
    action: 'Encolar',
    working: 'Encolando…',
    hint: 'Enter encola la instrucción; Shift+Enter inserta un salto de línea. Se entrega cuando el turno en curso termine, nunca en mitad de él.',
  },
  steer: {
    id: 'steer',
    testid: 'aq-mode-steer',
    label: 'Al turno en curso',
    short: 'Ahora',
    why: 'dentro del turno en curso',
    needs: ['steer'],
    action: 'Enviar al turno en curso',
    working: 'Inyectando…',
    hint: 'Enter inyecta la instrucción en el turno en curso, ya; Shift+Enter inserta un salto de línea. No pasa por la cola.',
  },
  stop_send: {
    id: 'stop_send',
    testid: 'aq-mode-stop-send',
    label: 'Detener y enviar',
    short: 'Detener y enviar',
    why: 'interrumpe el turno y envía como turno nuevo',
    needs: ['interrupt', 'resume'],
    action: 'Detener y enviar',
    working: 'Deteniendo…',
    hint: 'Enter pide detener el turno en curso y enviar la instrucción como turno nuevo (antes pide confirmación); Shift+Enter inserta un salto de línea.',
  },
};
const MODE_ORDER = ['queue', 'steer', 'stop_send'];
const MODE_KEYS = { queue: ['enter'], steer: ['ctrl', 'enter'], stop_send: ['ctrl', 'shift', 'enter'] };

const COMMAND = { queue: queueInstruction, steer: steerAttempt, stop_send: stopAndSend };
const DONE_TEXT = {
  steer: 'Instrucción inyectada en el turno en curso.',
  stop_send: 'Turno detenido e instrucción enviada como turno nuevo.',
};
/** Errores que el Core da por RESUELTOS: repetir la misma clave repetiría el mismo fallo, así que el siguiente envío lleva clave nueva. */
const SETTLED_FAILURE = /steer_failed|stop_failed|stop_timeout|send_failed/;

const preview = (body) => (body.length > PREVIEW_CHARS ? `${body.slice(0, PREVIEW_CHARS)}…` : body);

function When({ ms }) {
  const time = formatUtc(ms);
  return time ? <time dateTime={time.iso}>{time.label}</time> : null;
}

function ItemMeta({ item, position }) {
  return (
    <span className="aq-meta">
      {position ? <span>#{position}</span> : null}
      <span className="aq-state" data-status={item.status}>{STATUS_TEXT[item.status]}</span>
      <span>{AUTHOR_TEXT[item.author_kind] ?? item.author_kind}</span>
      <When ms={item.created_at} />
    </span>
  );
}

function Notice({ error, testId }) {
  return (
    <div className="c-aviso c-aviso--err aq-notice" role="alert" data-testid={testId}>
      <span className="ic"><Icono nombre="alerta" size={18} /></span>
      <span>{error.message}</span>
      {error.detail !== error.message && <details><summary>Detalle técnico</summary><code>{error.detail}</code></details>}
    </div>
  );
}

/** Qué modos puede usar este intento ahora, con la razón del primero que falta. Sin el dato del Core no se habilita nada. */
function availability(caps, attempt) {
  if (caps.unsupported) return { reason: 'Este Core no informa de lo que ofrece cada proveedor: no se puede enviar nada.', modes: {} };
  if (!caps.snapshot) return { reason: caps.status === 'error' ? 'No se pudo comprobar lo que ofrece el proveedor: no se puede enviar nada.' : 'Comprobando lo que ofrece el proveedor…', modes: {} };
  const provider = providerOf(caps.snapshot, attempt.provider);
  const modes = {};
  for (const id of MODE_ORDER) {
    const missing = MODES[id].needs.map((need) => describeCapability(provider, need, attempt.provider)).find((info) => !info.enabled);
    modes[id] = missing ? { enabled: false, reason: missing.reason } : { enabled: true, reason: null };
  }
  return { reason: null, modes };
}

/**
 * Enviar instrucciones a un intento OCUPADO y ver su cola (LXO-151/152). El modo elegido se dice siempre y es explícito: **encolar**
 * (siguiente turno), **steer** (dentro del turno en curso) o **detener y enviar** (interrumpe y envía como turno nuevo). Un modo que el
 * proveedor no ofrece se muestra desactivado con su razón y NUNCA cae a otro en silencio. Detener y enviar pide confirmación. El
 * borrador se conserva si el Core rechaza el envío y la clave de idempotencia se reutiliza mientras el texto y el modo no cambien. El
 * dock muestra lo que el Core dice: nada se da por entregado hasta que el Core lo confirma.
 */
export function AttemptQueue({ attempt, active = true, contextSource }) {
  const [draft, setDraft] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [error, setError] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [cancelError, setCancelError] = useState(null);
  const pending = useRef(null);
  const textRef = useRef(null);
  // La última instrucción encolada, para «Enviar ahora» o «Editar» desde su aviso.
  const [lastQueued, setLastQueued] = useState(null);
  const running = attempt?.status === 'running';
  const live = Boolean(attempt?.id) && attempt.status !== 'pending_approval';
  // Con el intento en marcha o con algo pendiente la cola se relee deprisa: ver la entrega «en vivo» no puede tardar 15 s.
  const [hot, setHot] = useState(false);
  const queue = useCoreQuery('pending_queue', { attempt_id: attempt?.id ?? null }, { enabled: active && live, pollMs: hot ? HOT_POLL_MS : undefined });
  const pendingCount = queue.data?.items?.length ?? 0;
  useEffect(() => { setHot(running || pendingCount > 0); }, [running, pendingCount]);
  const caps = useProviderCapabilities({ enabled: active && running && Boolean(attempt?.provider) });
  if (!live) return null;

  const data = queue.data ?? null;
  const items = data?.items ?? [];
  const finished = data?.finished ?? [];
  if (!running && items.length === 0 && finished.length === 0) return null;

  // Cada forma de enviar tiene su combinación de teclas; Enter es la primera que el proveedor ofrece (Encolar casi siempre). Una
  // combinación cuyo modo no está disponible no hace nada y su atajo sale desactivado con la razón del Core: nunca cae a otro modo.
  const { reason: unknownReason, modes } = running ? availability(caps, attempt) : { reason: null, modes: {} };
  const firstEnabled = MODE_ORDER.find((id) => modes[id]?.enabled);
  const mode = firstEnabled ?? 'queue';
  const keysFor = (id) => (id === mode ? ['enter'] : MODE_KEYS[id]);
  const blocked = running && !firstEnabled
    ? unknownReason ?? `${attempt.provider} no puede recibir instrucciones con un intento en marcha: ${modes.queue?.reason ?? ''}`.trim()
    : null;
  const spec = MODES[mode];

  const body = draft.trim();
  const reset = () => { setConfirming(false); setSent(null); };

  const doSend = async (mode) => {
    if (!body || busy || blocked || !modes[mode]?.enabled) return;
    // Misma instrucción y mismo modo tras un error: misma clave (el Core devuelve el mismo resultado, no duplica). Otro texto u otro
    // modo: clave nueva.
    if (!pending.current || pending.current.body !== body || pending.current.mode !== mode) pending.current = { key: newRequestId(), body, mode };
    setBusy(true);
    setConfirming(false);
    setError(null);
    try {
      const result = await COMMAND[mode](attempt.id, pending.current.key, body);
      if (result?.status === 'Replayed') setSent(mode === 'queue' ? 'Esta instrucción ya estaba en la cola.' : 'Esta instrucción ya se había enviado.');
      else if (mode === 'queue') {
        setSent(`En cola${Number.isInteger(result?.position) ? ` (posición ${result.position})` : ''}: se entregará en el siguiente turno.`);
        setLastQueued(result?.queue_id ? { queueId: result.queue_id, body } : null);
      }
      else setSent(DONE_TEXT[mode]);
      setDraft('');
      pending.current = null;
      queue.retry?.();
    } catch (failure) {
      // El borrador se conserva: el usuario no pierde lo que escribió.
      const described = describeCommandError(failure);
      setError(described);
      if (SETTLED_FAILURE.test(described.detail)) pending.current = null;
    } finally {
      setBusy(false);
    }
  };

  // Detener y enviar interrumpe el turno en curso: antes de hacerlo se pide confirmación explícita.
  const send = (id = mode) => {
    if (!body || busy || blocked || !modes[id]?.enabled) return;
    if (id === 'stop_send' && !confirming) { setConfirming(true); return; }
    doSend(id);
  };

  const cancel = async (queueId) => {
    setCancelling(queueId);
    setCancelError(null);
    try {
      await cancelQueued(queueId);
    } catch (failure) {
      setCancelError(describeCommandError(failure));
    } finally {
      setCancelling(null);
      queue.retry?.();
    }
  };

  // «Enviar ahora»: se saca de la cola y entra en el turno en curso (solo si el proveedor sabe recibirla así).
  const sendNow = async () => {
    if (!lastQueued || busy || !modes.steer?.enabled) return;
    setBusy(true);
    setError(null);
    try {
      await cancelQueued(lastQueued.queueId);
      await steerAttempt(attempt.id, newRequestId(), lastQueued.body);
      setSent(DONE_TEXT.steer);
      setLastQueued(null);
    } catch (failure) {
      setError(describeCommandError(failure));
    } finally {
      setBusy(false);
      queue.retry?.();
    }
  };
  // «Editar»: se saca de la cola y vuelve a la caja, para cambiarla y enviarla otra vez.
  const editQueued = async () => {
    if (!lastQueued || busy) return;
    setBusy(true);
    setError(null);
    try {
      await cancelQueued(lastQueued.queueId);
      setDraft(lastQueued.body);
      setSent(null);
      setLastQueued(null);
      setTimeout(() => textRef.current?.focus(), 0);
    } catch (failure) {
      setError(describeCommandError(failure));
    } finally {
      setBusy(false);
      queue.retry?.();
    }
  };

  const addReference = async () => {
    setBusy(true);
    setError(null);
    try {
      const link = await queryAdeCore('deep_link_generate', contextSource);
      if (link.status !== 'ready') throw new Error('link_stale: vuelve a revisar la selección antes de adjuntarla.');
      const ref = `\nContexto verificado: ${link.canonical}`;
      setDraft((text) => (text.length + ref.length > MAX_QUEUE_CHARS ? text : text + ref));
      reset();
    } catch (e) {
      setError(describeCommandError(e));
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event) => {
    // Enter envía (encola); Ctrl+Enter, al turno en curso; Ctrl+Mayús+Enter, detiene y envía. Mayús+Enter es un salto de línea.
    // No se actúa mientras se compone con un IME.
    if (event.key !== 'Enter' || event.nativeEvent?.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod && event.shiftKey) return;
    event.preventDefault();
    send(mod ? (event.shiftKey ? 'stop_send' : 'steer') : mode);
  };

  // Los atajos se ven al mantener Ctrl; mientras tanto, en el tooltip de enviar y para el lector de pantalla.
  const shortcutHint = MODE_ORDER.filter((id) => modes[id]?.enabled).map((id) => `${kbdText(keysFor(id))}: ${MODES[id].label.toLowerCase()}`).join(' · ');
  return (
    <section className="aq" aria-label="Instrucciones para el intento" data-testid="attempt-queue">
      <span className="sr-only" data-testid="aq-count" aria-live="polite">{items.length === 1 ? '1 pendiente' : `${items.length} pendientes`}</span>
      {items.length > 0 && (
        <div className="aq-pend">
          <div className="x-lbl aq-pend-h"><span>Pendientes · {items.length}</span><span>se entregan al acabar el turno</span></div>
          <ol className="aq-list" aria-label="Pendientes, en el orden en que se entregarán" data-testid="aq-pending">
            {items.map((item) => (
              <li key={item.queue_id} className="aq-item" data-testid={`aq-item-${item.queue_id}`} data-status={item.status}>
                <span className="aq-item-b">{preview(item.body)}</span>
                <ItemMeta item={item} position={item.position} />
                {item.status === 'queued' ? (
                  <button type="button" className="x-ib" title="Cancelar" disabled={cancelling === item.queue_id} onClick={() => cancel(item.queue_id)} aria-label={`Cancelar la instrucción ${item.position}`} data-testid={`aq-cancel-${item.queue_id}`}><Icono nombre="cerrar" size={15} /></button>
                ) : (
                  <span className="aq-why">Se está entregando: ya no se puede cancelar.</span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
      {cancelError && <Notice error={cancelError} testId="aq-cancel-error" />}
      {queue.error && !data && <p className="aq-note" role="status" data-testid="aq-read-error">No se pudo leer la cola del Core; se reintentará.</p>}

      {sent && (
        <ComposerNotice
          icon="reloj"
          testId="aq-sent"
          onClose={() => { setSent(null); setLastQueued(null); }}
          action={lastQueued && (
            <>
              <button type="button" className="cnotice__btn" disabled={busy} onClick={editQueued}>Editar</button>
              <button type="button" className="cnotice__btn" disabled={busy || !modes.steer?.enabled} title={modes.steer?.enabled ? 'La entrega en el turno en curso' : modes.steer?.reason} onClick={sendNow}>Enviar ahora</button>
            </>
          )}
        >
          {sent}
        </ComposerNotice>
      )}
      {running && !sent && <UsageNotice />}
      {running && (
        <div className="x-comp aq-comp" data-testid="aq-composer">
          <textarea
            ref={textRef}
            className="x-comp-field"
            aria-label="Instrucción para el intento"
            aria-describedby={`aq-hint-${attempt.id}`}
            placeholder={`Instrucción para ${agentName(attempt.provider)} · intento ${attemptLetter(attempt.n)}…`}
            rows={1}
            maxLength={MAX_QUEUE_CHARS}
            value={draft}
            disabled={busy || Boolean(blocked)}
            onChange={(event) => { setDraft(event.target.value); reset(); }}
            onKeyDown={onKeyDown}
            data-testid="aq-text"
          />
          <span className="sr-only" id={`aq-hint-${attempt.id}`} data-testid="aq-enter-hint">{shortcutHint}. Mayús+Enter inserta un salto de línea.</span>
          <div className="x-r">
            {contextSource && (
              <button type="button" className="x-ib x-comp-ib" title="Añadir referencia del archivo actual" aria-label="Añadir referencia del archivo actual" disabled={busy || !active} onClick={addReference}>
                <Icono nombre="clip" size={16} />
              </button>
            )}
            <span className="aq-keys" role="group" aria-label="Formas de enviar">
              {MODE_ORDER.map((id) => {
                const info = modes[id];
                const enabled = Boolean(info?.enabled);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`aq-key ${id === mode ? 'is-default' : ''}`}
                    disabled={!enabled || busy}
                    title={enabled ? `${MODES[id].label} · ${MODES[id].why} (${kbdText(keysFor(id))})` : info?.reason ?? unknownReason ?? ''}
                    onClick={() => send(id)}
                    data-testid={MODES[id].testid}
                    data-enabled={enabled ? 'true' : 'false'}
                  >
                    <Kbd keys={keysFor(id)} />
                    <span>{MODES[id].short}</span>
                  </button>
                );
              })}
            </span>
            <span className="x-vacio" />
            <ContextRing />
            <button type="button" className="x-send" aria-label={busy ? spec.working : spec.action} title={`${spec.action} · ${shortcutHint}`} disabled={busy || !body || Boolean(blocked) || confirming} onClick={() => send()} data-testid="aq-send">
              {/* La marca del agente dice a quién va la instrucción: al intento, no a tu chat. */}
              <ProviderMark provider={attempt.provider} size={16} />
            </button>
          </div>
        </div>
      )}
      {running && blocked && <p className="aq-note aq-note--warn" role="status" data-testid="aq-blocked">{blocked}</p>}
      {confirming && (
        <div className="c-aviso c-aviso--warn aq-confirm" role="alertdialog" aria-label="Confirmar detener y enviar" data-testid="aq-confirm">
          <span className="ic"><Icono nombre="alerta" size={18} /></span>
          <span>Esto interrumpe el turno en curso. Solo se envía cuando el proveedor confirme la parada.</span>
          <span className="a">
            <button type="button" className="x-btn x-sm x-gho" onClick={() => setConfirming(false)} data-testid="aq-confirm-no">Cancelar</button>
            <button type="button" className="x-btn x-sm x-pri" onClick={() => doSend('stop_send')} data-testid="aq-confirm-yes">Detener y enviar</button>
          </span>
        </div>
      )}
      {error && <Notice error={error} testId="aq-error" />}

      {finished.length > 0 && (
        <details className="aq-hist" data-testid="aq-finished">
          <summary>Historial ({finished.length})</summary>
          <ol className="aq-list" aria-label="Instrucciones ya resueltas">
            {finished.map((item) => (
              <li key={item.queue_id} className={`aq-item aq-item--${item.status}`} data-testid={`aq-item-${item.queue_id}`} data-status={item.status}>
                <span className="aq-item-b">{preview(item.body)}</span>
                <ItemMeta item={item} position={null} />
                {item.status === 'failed' && <span className="aq-why" data-testid={`aq-reason-${item.queue_id}`}>{FAILURE_TEXT[item.failure] ?? 'No se entregó.'}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
