import { useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useCoreQuery } from './useCoreQuery';
import { useProviderCapabilities } from './useProviderCapabilities';
import { canDo } from './capabilityModel';
import { describeCommandError, newRequestId } from './attemptCommands';
import { openAttemptWorkspace } from './f6Navigation';
import { Icono } from '@lixbon/icons';

export function AttemptOwnership({ attempt, active = true, onChanged }) {
  const state = useCoreQuery('attempt_return_preview', { attempt_id: attempt.id }, { enabled: active, pollMs: 3000 });
  const { snapshot } = useProviderCapabilities({ enabled: active && attempt.status === 'running' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const guard = useRef(false);
  const data = state.status === 'ready' ? state.data : null;
  const human = data?.owner === 'human';
  const canTake = data?.owner === 'agent' && attempt.status === 'running' && attempt.provider_session?.resumable
    && canDo(snapshot, attempt.provider, 'interrupt') && canDo(snapshot, attempt.provider, 'resume');
  const command = async () => {
    if (guard.current || !confirm) return;
    guard.current = true; setBusy(true); setError(null);
    try {
      // New key after a rejected request: the Core remembers failed outcomes as well.
      const result = await invoke('orch_call', { cmd: confirm === 'take' ? 'attempt_take_over' : 'attempt_return_to_agent',
        args: { attempt_id: attempt.id, request_id: newRequestId(), confirm: true } });
      const took = confirm === 'take';
      if (result?.attempt_id !== attempt.id || result.owner !== (took ? 'human' : 'agent')
        || ![took ? 'TakenOver' : 'Returned', 'Replayed'].includes(result.status)) {
        throw new Error('invalid_response: Core no confirmó el cambio de propietario de este Attempt.');
      }
      setConfirm(null); state.retry(); onChanged?.();
      // Core has confirmed its safe boundary; only now may this CTA open the human workspace.
      if (took) await openAttemptWorkspace(attempt.id);
    } catch (e) { setError(describeCommandError(e).message); state.retry(); }
    finally { guard.current = false; setBusy(false); }
  };
  const changes = data?.human_changes;
  const who = busy ? 'Esperando confirmación del Core…' : data ? (human ? 'Tú tienes el control de este Attempt.' : 'El agente tiene el control.') : 'No se pudo verificar quién tiene el control.';
  const openIde = async () => { try { await openAttemptWorkspace(attempt.id); } catch (e) { setError(describeCommandError(e).message); } };
  return <section className="f6-card own" aria-label="Control del intento">
    <div className={`own__who ${data ? (human ? 'is-human' : 'is-agent') : 'is-unknown'}`}>
      <span className="own__ic"><Icono nombre={data ? (human ? 'usuario' : 'agente') : 'alerta'} size={20} /></span>
      <span className="own__t">
        <small>Control del intento</small>
        <b role="status">{who}</b>
        <span>{data ? (human ? 'El agente está parado: lo que cambies en el worktree es tuyo hasta que se lo devuelvas.' : 'Escribe en el worktree. Si lo tomas, se para en un punto seguro y sigues tú en la misma carpeta.') : 'El Core no respondió; puedes abrir la carpeta igualmente.'}</span>
      </span>
    </div>
    {state.error && <p className="ade-notice ade-notice--error" role="alert">{state.error}</p>}
    {human && data.blocker && <p className="ade-notice ade-notice--warn">{data.blocker.message}</p>}
    {!confirm && <div className="nat__actions ade-act__foot">
      <button type="button" className="x-btn" disabled={busy} onClick={openIde}><Icono nombre="codigo" size={15} />Abrir en el editor</button>
      {canTake && <button type="button" className="x-btn x-pri" onClick={() => setConfirm('take')}>Tomar el control</button>}
      {human && <button type="button" className="x-btn x-pri" disabled={!data.can_return} title={data.blocker?.message} onClick={() => setConfirm('return')}>Devolver al agente</button>}
    </div>}
    {confirm && <div className="own__confirm">
      {confirm === 'take' ? <p className="nat__hint">El agente se interrumpe en un punto seguro y trabajas tú en el mismo intento y worktree.</p> : <>
        <p className="nat__hint">El agente retoma la misma sesión con tus cambios, sin descartar nada.</p>
        {changes ? <dl className="own__changes">
          <div><dt>Base → cabeza</dt><dd className="mono">{changes.base_commit ?? '?'} → {changes.head_commit ?? '?'}</dd></div>
          <div><dt>Commits</dt><dd>{changes.commits?.total ?? 'desconocido'}</dd></div>
          <div><dt>Archivos</dt><dd>{changes.files?.total ?? 'desconocido'}</dd></div>
          <div><dt>Sin commit</dt><dd>{changes.uncommitted?.total ?? 'desconocido'}</dd></div>
          {changes.uncommitted?.items?.length > 0 && <ul className="own__files">{changes.uncommitted.items.map((f) => <li key={f.path}><span className="mono">{f.status}</span> {f.path}</li>)}</ul>}
          {changes.gaps?.length > 0 && <p className="ade-notice ade-notice--warn" role="alert">No se pudo comprobar: {changes.gaps.join(', ')}</p>}
        </dl> : <p className="ade-notice ade-notice--warn" role="alert">Tus cambios no están disponibles todavía.</p>}
      </>}
      <div className="nat__actions ade-act__foot">
        <button type="button" className="x-btn" disabled={busy} onClick={() => setConfirm(null)}>Cancelar</button>
        <button type="button" className="x-btn x-pri" disabled={busy || (confirm === 'take' ? !canTake : !human || !data?.can_return || !changes)} onClick={command}>{busy ? 'Esperando…' : 'Confirmar'}</button>
      </div>
    </div>}
    {error && <p className="ade-notice ade-notice--error" role="alert">{error}</p>}
  </section>;
}
