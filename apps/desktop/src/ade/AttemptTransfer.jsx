import { useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { queryAdeCore } from './coreQueries';
import { useProviderCapabilities } from './useProviderCapabilities';
import { ATTEMPT_PROFILES, describeCommandError, newRequestId } from './attemptCommands';
import { ContextPackageResult } from './ContextPreview';
import { openInAde } from './f6Navigation';
import { ActionButton } from '../components/ActionButton';
import { Icono } from '@lixbon/icons';
import { agentName, attemptLetter } from './adeView';

/** Both flows use a Core-verified package and an explicit recipient. Success never changes focus. */
export function AttemptTransfer({ attempt, task, projectId, source: incomingSource, active = true }) {
  const [kind, setKind] = useState(null);
  const [source, setSource] = useState(undefined);
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [profile, setProfile] = useState('explorar');
  const [instruction, setInstruction] = useState('');
  const [newTask, setNewTask] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [pkg, setPkg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const guard = useRef(false);
  const request = useRef(null);
  const { snapshot } = useProviderCapabilities({ enabled: active && Boolean(kind) });
  const providers = (snapshot?.providers ?? []).filter((p) => p.matrix?.capabilities?.start?.state === 'available');
  const final = ['done', 'failed', 'stopped', 'exited'].includes(attempt?.status);
  const project = projectId ?? attempt?.project_id;
  const touch = () => { request.current = null; setReviewed(false); setError(null); };
  const start = (flow) => { setSource(incomingSource ? { ...incomingSource } : undefined); setKind(flow); setPkg(null); setResult(null); touch(); };
  const build = async () => {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError(null); setReviewed(false);
    try {
      const built = await invoke('orch_call', { cmd: 'context_package_build', args: { attempt_id: attempt.id } });
      const verified = await queryAdeCore('context_package_preview', { package: JSON.stringify(built.package) });
      if (verified.status !== 'valid' || verified.package?.source?.attempt_id !== attempt.id || verified.package?.source?.project_id !== project) throw new Error('context_package_source_mismatch');
      setPkg(verified);
    } catch (e) { setError(describeCommandError(e).message); }
    finally { guard.current = false; setBusy(false); }
  };
  const ready = !busy && provider && providers.some((p) => p.id === provider) && reviewed
    && (attempt ? pkg?.status === 'valid' : Boolean(task?.id || (source?.file && source?.revision)))
    && (kind === 'handoff' ? final : instruction.trim() && (!(attempt || task) || newTask));
  const send = async (event) => {
    event.preventDefault();
    if (!ready || guard.current) return;
    guard.current = true; setBusy(true); setError(null);
    request.current ??= newRequestId().slice(0, 60);
    try {
      const args = kind === 'handoff'
        ? { task_id: attempt.task_id, from_attempt_id: attempt.id, provider, ...(model.trim() && { model: model.trim() }), ...(instruction.trim() && { instruction: instruction.trim() }), package_id: pkg.package_id }
        : { request_id: request.current, project_id: project, ...(attempt ? { attempt_id: attempt.id, new_task: true, package: JSON.stringify(pkg.package) } : task ? { task_id: task.id, new_task: true } : {}),
          ...source, instruction: instruction.trim(), provider, ...(model.trim() && { model: model.trim() }), profile };
      const outcome = await invoke('orch_call', { cmd: kind === 'handoff' ? 'attempt_handoff' : 'attempt_delegate', args });
      if (!outcome?.attempt_id || !outcome?.task_id || !['Requested', 'Replayed'].includes(outcome.status)) throw new Error('Respuesta de transferencia inválida; verifica Activity antes de reintentar.');
      setResult(outcome);
    } catch (e) { setError(describeCommandError(e).message); }
    finally { guard.current = false; setBusy(false); }
  };
  if (!project) return null;
  const from = attempt ? `${agentName(attempt.provider)} · intento ${attemptLetter(attempt.n ?? 1)}` : task?.title ?? task?.id ?? project;
  return <section className="f6-card xfer" aria-label="Delegar y transferir contexto">
    {!kind ? <div className="xfer__pick" role="group" aria-label="Cómo pasarlo">
      <button type="button" className="xfer__opt" onClick={() => start('delegate')}>
        <span className="xfer__opt-ic"><Icono nombre="bifurcar" size={18} /></span>
        <span className="xfer__opt-t"><b>Delegar en otro agente</b><span>Crea una tarea nueva con el contexto de este intento. Empieza cuando la apruebes.</span></span>
        <Icono nombre="siguiente" size={16} />
      </button>
      <button type="button" className="xfer__opt" disabled={!final} onClick={() => start('handoff')}>
        <span className="xfer__opt-ic"><Icono nombre="enviar" size={18} /></span>
        <span className="xfer__opt-t"><b>Pasar el relevo</b><span>{final ? 'Otro agente sigue esta misma tarea en un intento nuevo.' : 'Disponible cuando este intento termine.'}</span></span>
        <Icono nombre="siguiente" size={16} />
      </button>
    </div> : result ? <div className="xfer__done" role="status">
      <span className="xfer__opt-ic"><Icono nombre="hecho" size={18} /></span>
      <div className="xfer__opt-t">
        <b>{kind === 'handoff' ? 'Relevo registrado' : 'Delegación creada'}</b>
        <span>{kind === 'handoff' ? 'El intento nuevo arrancará en cuanto el Core lo lance.' : 'El intento nuevo espera tu aprobación.'} <span className="mono">{result.attempt_id}</span></span>
      </div>
      <div className="nat__actions">
        <button type="button" className="x-btn x-sm" onClick={() => setKind(null)}>Volver</button>
        <button type="button" className="x-btn x-pri x-sm" onClick={() => openInAde({ project_id: project, task_id: result.task_id, attempt_id: result.attempt_id })}>Abrir el intento nuevo</button>
      </div>
    </div> : <form className="nat__form" onSubmit={send}>
      <div className="xfer__route">
        <span><small>De</small><b>{from}</b></span>
        <Icono nombre="avanzar" size={16} />
        <span><small>A</small><b>{provider ? agentName(provider) : 'Elige un agente'}</b></span>
      </div>
      {source?.file && <p className="nat__hint">Código de origen: <span className="mono">{source.file}:{source.line ?? 1}{source.end_line ? `–${source.end_line}` : ''}</span> · revisión <span className="mono">{source.revision}</span></p>}
      <div className="nat__row">
        <label className="nat__field">Agente<select aria-label="Proveedor receptor" value={provider} disabled={busy} onChange={(e) => { setProvider(e.target.value); touch(); }}><option value="">Elige un agente</option>{providers.map((p) => <option key={p.id} value={p.id}>{agentName(p.id)}</option>)}</select></label>
        <label className="nat__field">Modelo<input type="text" value={model} maxLength={200} placeholder="El de siempre" disabled={busy} onChange={(e) => { setModel(e.target.value); touch(); }} /></label>
      </div>
      {kind === 'delegate' && <label className="nat__field">Perfil<select value={profile} disabled={busy} onChange={(e) => { setProfile(e.target.value); touch(); }}>{ATTEMPT_PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>}
      <label className="nat__field">{kind === 'handoff' ? 'Instrucción (opcional)' : 'Qué tiene que hacer'}<textarea aria-label="Encargo" value={instruction} rows={3} maxLength={12000} placeholder={kind === 'handoff' ? 'Sigue desde donde lo dejó…' : 'Describe el encargo…'} disabled={busy} onChange={(e) => { setInstruction(e.target.value); touch(); }} /></label>
      {kind === 'delegate' && (attempt || task) && <label className="xfer__check"><input type="checkbox" checked={newTask} disabled={busy} onChange={(e) => { setNewTask(e.target.checked); touch(); }} /><span>Crear una tarea nueva para esto</span></label>}
      {attempt && <div className="xfer__ctx">
        <div className="xfer__ctx-h"><span><b>Contexto</b><small>Lo que sabe este intento, verificado por el Core</small></span>
          <ActionButton className="x-btn x-sm" disabled={busy} onClick={build}>{pkg ? 'Volver a preparar' : 'Preparar el contexto'}</ActionButton></div>
        {pkg && <ContextPackageResult response={pkg} />}
      </div>}
      <label className="xfer__check"><input type="checkbox" checked={reviewed} disabled={busy || (attempt && !pkg)} onChange={(e) => setReviewed(e.target.checked)} /><span>Revisé el origen, el agente y {attempt ? 'el contexto con lo que omite' : task ? 'la tarea de origen' : 'el código de origen'}</span></label>
      <div className="nat__actions ade-act__foot">
        <button type="button" className="x-btn" disabled={busy} onClick={() => setKind(null)}>Atrás</button>
        <button className="x-btn x-pri" disabled={!ready && !busy} aria-busy={busy || undefined}>{kind === 'handoff' ? 'Pasar el relevo' : 'Delegar'}</button>
      </div>
    </form>}
    {error && <p className="ade-notice ade-notice--error" role="alert">{error}</p>}
  </section>;
}
