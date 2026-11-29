import { useState } from 'react';
import { Icono } from '@lixbon/icons';
import { describeCommandError, stopTask } from './attemptCommands';
import { ActionButton } from '../components/ActionButton';

/** Estados en los que hay una ejecución que detener (`pending_approval` se rechaza, no se detiene). */
export const STOPPABLE_ATTEMPT_STATUSES = Object.freeze(['starting', 'running', 'waiting', 'awaiting_terminal_approval']);

/**
 * Detener el Attempt en marcha. Pide confirmación porque corta el proceso del proveedor; lo ya escrito se conserva en su
 * worktree. El Core no declara detenido a un Attempt cuyo proceso no pudo matar: en ese caso dice por qué y sigue en marcha.
 * Dentro de un modal (`onCancel`) la confirmación ya es la ventana: se muestra directa, con Cancelar cerrándola.
 */
export function AttemptStop({ taskId, status, onStopped, onCancel }) {
  const inModal = Boolean(onCancel);
  const [confirming, setConfirming] = useState(inModal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!taskId || !STOPPABLE_ATTEMPT_STATUSES.includes(status)) return null;

  const stop = async () => {
    setBusy(true);
    setError(null);
    try {
      await stopTask(taskId);
      setConfirming(inModal);
      onStopped?.();
    } catch (failure) {
      setError(describeCommandError(failure));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => { setError(null); if (inModal) onCancel(); else setConfirming(false); };

  return (
    <div className="nat-stop" role="group" aria-label="Detener el intento" data-testid="attempt-stop">
      {!confirming ? (
        <button type="button" className="x-btn x-sm" onClick={() => setConfirming(true)} data-testid="attempt-stop-open">Detener</button>
      ) : (
        <>
          <ul className="ade-facts">
            <li><Icono nombre="detener" size={16} /><span>Se corta el proceso del agente en cuanto el Core lo confirme.</span></li>
            <li><Icono nombre="carpeta" size={16} /><span>Lo que ya escribió se queda en su worktree: no se pierde nada.</span></li>
            <li><Icono nombre="refrescar" size={16} /><span>Después puedes reintentarlo o pasárselo a otro agente.</span></li>
          </ul>
          <div className="nat__actions ade-act__foot">
            <button type="button" className="x-btn" disabled={busy} onClick={cancel}>Cancelar</button>
            <ActionButton className="x-btn x-dan" disabled={busy} onClick={stop} data-testid="attempt-stop-confirm">Detener el intento</ActionButton>
          </div>
        </>
      )}
      {error && (
        <div className="ade-notice ade-notice--error" role="alert" data-testid="attempt-stop-error">
          <span>{error.message}</span>
          {error.detail !== error.message && (
            <details><summary>Detalle técnico</summary><code>{error.detail}</code></details>
          )}
        </div>
      )}
    </div>
  );
}
