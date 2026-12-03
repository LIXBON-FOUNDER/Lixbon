import { StatusLabel } from '../components/StatusIcon';
import { useCallback, useEffect, useRef, useState } from 'react';
import { answerProviderRequest, describeCommandError, pendingProviderRequests } from './attemptCommands';
import { ActionButton } from '../components/ActionButton';

/** El Core admite hasta 4 000 caracteres en la respuesta a una pregunta. */
export const MAX_ANSWER_CHARS = 4000;
/** Mientras el intento espera, la lista se relee a menudo: una petición nueva o ya respondida desde otro sitio cambia sola. */
const POLL_MS = 3000;

const KIND_LABEL = Object.freeze({ permission: 'Permiso', question: 'Pregunta' });

function ErrorNotice({ error, testId }) {
  return (
    <div className="ade-notice ade-notice--error" role="alert" data-testid={testId}>
      <span>{error.message}</span>
      {error.detail !== error.message && (
        <details><summary>Detalle técnico</summary><code>{error.detail}</code></details>
      )}
    </div>
  );
}

/**
 * LXO-247 · Responder a lo que el proveedor le pide a la persona mientras el intento espera (`awaiting_terminal_approval`): un permiso
 * (permitir o denegar) o una pregunta (texto libre). Lo que se muestra es lo que el Core ya acotó y redactó (`attempt_pending_requests`);
 * aquí no se decide nada: el Core valida la respuesta, se la entrega al proveedor y, con la última, el intento vuelve a correr. Si el
 * proveedor no la acepta, la petición sigue pendiente y se puede reintentar. Todo es texto, nunca HTML ni enlaces.
 */
export function AttemptAnswer({ attemptId, onAnswered }) {
  return <ProviderRequests key={attemptId} attemptId={attemptId} onAnswered={onAnswered} />;
}

function ProviderRequests({ attemptId, onAnswered }) {
  const [state, setState] = useState({ requests: null, live: true, error: null });
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [failures, setFailures] = useState({});
  const [sent, setSent] = useState({});
  const alive = useRef(true);
  const readEpoch = useRef(0);
  const sending = useRef(false);

  const load = useCallback(async () => {
    const epoch = ++readEpoch.current;
    try {
      const result = await pendingProviderRequests(attemptId);
      if (!alive.current || epoch !== readEpoch.current) return;
      if (result?.attempt_id !== attemptId || !Array.isArray(result?.requests)) throw new Error('ade_command_invalid_response: peticiones de otro intento o respuesta inválida');
      setState({ requests: Array.isArray(result?.requests) ? result.requests : [], live: result?.live !== false, error: null });
    } catch (failure) {
      if (alive.current && epoch === readEpoch.current) setState((current) => ({ ...current, error: describeCommandError(failure) }));
    }
  }, [attemptId]);

  useEffect(() => {
    alive.current = true;
    load();
    const timer = setInterval(load, POLL_MS);
    return () => { alive.current = false; clearInterval(timer); };
  }, [load]);

  const send = async (request, answer, options) => {
    const id = request.request_id;
    if (sending.current || sent[id] || !alive.current) return;
    sending.current = true;
    setBusyId(id);
    setFailures((current) => ({ ...current, [id]: null }));
    try {
      const result = await answerProviderRequest(attemptId, id, answer, options);
      if (!alive.current) return;
      setSent((current) => ({ ...current, [id]: result?.status === 'Replayed' ? 'Ya estaba respondida.' : 'Respuesta enviada al proveedor.' }));
      onAnswered?.(result);
    } catch (failure) {
      if (alive.current) setFailures((current) => ({ ...current, [id]: describeCommandError(failure) }));
    } finally {
      sending.current = false;
      if (alive.current) setBusyId(null);
      if (alive.current) load();
    }
  };

  const { requests, live, error } = state;
  const answeredNow = Object.keys(sent);

  return (
    <div className="nat-answer" role="group" aria-label="Responder al agente" data-testid="attempt-answer">
      {requests === null && !error && <p className="x-dock-note" role="status">Leyendo lo que pide el agente…</p>}
      {error && <ErrorNotice error={error} testId="attempt-answer-load-error" />}
      {requests !== null && requests.length === 0 && answeredNow.length === 0 && (
        <p role="status" className="x-dock-note" data-testid="attempt-answer-empty">
          {live ? 'El agente no te pide nada ahora mismo.' : 'Ya no hay una ejecución viva a la que responder.'}
        </p>
      )}
      {(requests ?? []).map((request) => {
        const id = request.request_id;
        const isPermission = request.kind === 'permission';
        const draft = drafts[id] ?? '';
        const disabled = busyId !== null || Boolean(sent[id]) || Boolean(error) || !live;
        return (
          <section key={id} className="nat-answer__request" aria-label={`${KIND_LABEL[request.kind] ?? 'Petición'} del agente`} data-testid="attempt-answer-request" data-request-id={id} data-kind={request.kind}>
            <StatusLabel status={isPermission ? 'permission' : 'question'}>{isPermission ? 'Te pide permiso' : 'Te hizo una pregunta'}</StatusLabel>
            {isPermission ? (
              <>
                {request.summary && <span className="x-need-t">{request.summary}</span>}
                <span className="x-cmd">{request.subject}</span>
              </>
            ) : (
              <>
                <span className="x-need-t">{request.subject}</span>
                {request.summary && <span className="ds-cap">{request.summary}</span>}
              </>
            )}
            {isPermission ? (
              <span className="x-need-actions">
                <ActionButton className="x-btn x-dan x-sm" disabled={disabled} onClick={() => send(request, 'deny')} data-testid="attempt-answer-deny">Rechazar</ActionButton>
                <ActionButton className="x-btn x-pri x-sm" disabled={disabled} onClick={() => send(request, 'allow', { confirm: true })} data-testid="attempt-answer-allow">Permitir una vez</ActionButton>
              </span>
            ) : (
              <>
                <textarea
                  className="nat-answer__text"
                  aria-label="Tu respuesta"
                  placeholder="Tu respuesta…"
                  rows={3}
                  maxLength={MAX_ANSWER_CHARS}
                  value={draft}
                  disabled={disabled}
                  onChange={(event) => setDrafts((current) => ({ ...current, [id]: event.target.value }))}
                  data-testid="attempt-answer-text"
                />
                <span className="x-need-actions">
                  <ActionButton className="x-btn x-pri x-sm" disabled={disabled || !draft.trim()} onClick={() => send(request, draft)} data-testid="attempt-answer-send">Responder</ActionButton>
                </span>
              </>
            )}
            {failures[id] && <ErrorNotice error={failures[id]} testId="attempt-answer-error" />}
          </section>
        );
      })}
      {answeredNow.length > 0 && (
        <p className="x-dock-note" role="status" data-testid="attempt-answer-outcome">{sent[answeredNow[answeredNow.length - 1]]}</p>
      )}
    </div>
  );
}
