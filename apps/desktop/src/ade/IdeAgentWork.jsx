import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { useFileViewStore } from '../store/fileViewStore';
import { useCoreQuery } from './useCoreQuery';
import { openInAde, useIdeAttempt } from './f6Navigation';
import { AttemptActivity } from './AttemptActivity';
import { AttemptQueue } from './AttemptQueue';
import { AttemptStop } from './AttemptStop';
import { AttemptProofPack } from './AttemptProofPack';
import { AttemptPinnedDiff } from './AttemptPinnedDiff';
import { AttemptOwnership } from './AttemptOwnership';
import { AttemptTransfer } from './AttemptTransfer';
import { relativeFile } from './f6Contract';
import { StatusIcon } from '../components/StatusIcon';
import { IconX } from '../components/Icons';
import { IconModeOrch } from '../components/IdeIcons';
import './f6.css';

export function relativeEditorFile(root, path) {
  if (!root || !path) return null;
  const base = root.replaceAll('\\', '/').replace(/\/$/, '');
  const full = path.replaceAll('\\', '/');
  if (!full.startsWith(`${base}/`)) return null;
  const file = full.slice(base.length + 1);
  return relativeFile(file) ? file : null;
}

export function IdeOwnershipBanner({ active, onSelect }) {
  const scope = useIdeAttempt((s) => s.scope);
  const root = useAppStore((s) => s.workspaceRoot);
  const path = useFileViewStore((s) => s.activePath);
  const file = relativeEditorFile(root, path);
  const bound = Boolean(scope && scope.root === root);
  const query = useCoreQuery('work_at', { project_id: scope?.project_id, path: file ?? '.lixbon',
    worktree_id: scope?.worktree_id }, { enabled: active && bound, pollMs: 3000 });
  useEffect(() => {
    const refresh = () => query.retry();
    window.addEventListener('lixbon:fs-changed', refresh);
    return () => window.removeEventListener('lixbon:fs-changed', refresh);
  }, [query.retry]);
  const report = query.status === 'ready' ? query.data : null;
  const owner = report?.owner;
  const select = (a) => onSelect({ project_id: scope.project_id, task_id: a.task_id, attempt_id: a.id ?? a.attempt_id });
  // Sin vínculo con un intento no hay nada que contar: el aviso no aparece.
  if (!bound) return null;
  const owners = owner?.state === 'owned' ? [owner.attempt] : owner?.candidates ?? [];
  const ambiguous = owner?.state === 'ambiguous';
  return (
    <div className={`c-aviso ${ambiguous || (path && !file) ? 'c-aviso--warn' : 'c-aviso--info'} x-f6`} role="region" aria-label="Intento de este workspace">
      <span className="ic"><IconModeOrch size={16} /></span>
      <div className="x-f6-t">
        <span>
          Este workspace es del intento <b>{scope.attempt_id}</b> · tarea {scope.task_id}
          <span className="x-f6-m"> · {scope.branch ?? 'sin rama'} · {scope.host ?? 'equipo no informado'}</span>
        </span>
        {path && !file && <span role="alert">El archivo abierto es de otro workspace: no se añade como contexto de este intento.</span>}
        {!report && <span role="status" className="x-f6-m">{query.error ? `No se sabe de quién es: ${query.error}` : 'Comprobando de quién es…'}</span>}
        {owner?.state === 'none' && <span className="x-f6-m">Ningún intento lo tiene ahora · {owner.reason}.</span>}
        {ambiguous && <span role="alert">Varios intentos lo reclaman: elige uno.</span>}
        {owners.map((a) => (
          <span key={a.id} className="x-f6-own">
            <StatusIcon status={a.held_by === 'human' ? 'paused' : 'active'} size={14} />
            {a.id} · {a.provider} · {a.held_by === 'human' ? 'lo controlas tú' : 'lo controla el agente'}
            <button type="button" className="x-btn x-sm" onClick={() => select(a)}>Abrir aquí</button>
            <button type="button" className="x-btn x-gho x-sm" onClick={() => openInAde({ project_id: scope.project_id, task_id: a.task_id, attempt_id: a.id })}>Abrir en el ADE</button>
          </span>
        ))}
        {report?.evidence?.completeness === 'partial' && <span className="x-f6-m">Historial parcial: no se sabe todo lo que tocó esta ruta.</span>}
        {report?.touched_by.length > 0 && (
          <details className="x-disc">
            <summary>Intentos que tocaron {file ?? 'esta ruta'}</summary>
            <ul className="x-f6-list">{report.touched_by.map((a) => (
              <li key={a.attempt_id}>{a.attempt_id} · {a.status} · {a.evidence.provenance}{' '}
                {a.link && <button type="button" className="x-btn x-gho x-sm" onClick={() => window.dispatchEvent(new CustomEvent('lixbon:open-link', { detail: { url: a.link } }))}>Ver su diff</button>}
              </li>
            ))}</ul>
          </details>
        )}
      </div>
      {!owners.length && <span className="a"><button type="button" className="x-btn x-sm" onClick={() => select({ id: scope.attempt_id, task_id: scope.task_id })}>Abrir el intento</button></span>}
    </div>
  );
}

function SidecarAttempt({ target, active }) {
  const [tab, setTab] = useState('agent');
  const state = useCoreQuery('attempt_detail_v2', { attempt_id: target.attempt_id }, { enabled: active, pollMs: 3000 });
  const taskState = useCoreQuery('task_detail_v2', { task_id: target.task_id }, { enabled: active });
  const knownProject = useRef(null);
  if (taskState.data?.task) knownProject.current = taskState.data.task.project_id;
  const known = useRef(null);
  if (state.data?.attempt) known.current = state.data.attempt;
  const attempt = state.data?.attempt ?? known.current;
  const scope = useIdeAttempt((s) => s.scope);
  const path = useFileViewStore((s) => s.activePath);
  const cursor = useFileViewStore((s) => s.cursor);
  const root = useAppStore((s) => s.workspaceRoot);
  const file = relativeEditorFile(root, path);
  const source = scope?.attempt_id === target.attempt_id && scope.root === root && file && scope.revision
    ? { file, line: cursor?.selectionStartLine ?? cursor?.line ?? 1, end_line: cursor?.selectionEndLine ?? cursor?.line ?? 1, revision: scope.revision } : undefined;
  if (!attempt || attempt.id !== target.attempt_id || attempt.task_id !== target.task_id || knownProject.current !== target.project_id) return <p role="status" className="x-dock-note">{state.error ?? 'Comprobando el intento…'}</p>;
  return <>
    <div className="x-sec x-f6-head">
      <span className="x-f6-m">{attempt.provider} · {attempt.model ?? 'modelo no informado'} · {attempt.status}</span>
      <span className="x-f6-m">Este panel sigue con este intento aunque cambies de archivo.</span>
      <span className="c-tabs" role="tablist" aria-label="Vista del intento">
        <button type="button" role="tab" aria-selected={tab === 'agent'} className={`c-tab ${tab === 'agent' ? 'on' : ''}`} onClick={() => setTab('agent')}>Agente</button>
        <button type="button" role="tab" aria-selected={tab === 'review'} className={`c-tab ${tab === 'review' ? 'on' : ''}`} onClick={() => setTab('review')}>Revisión</button>
        <button type="button" className="x-btn x-gho x-sm" style={{ marginLeft: 'auto' }} onClick={() => openInAde(target)}>Abrir en el ADE</button>
      </span>
    </div>
    <div hidden={tab !== 'agent'}>
      <AttemptOwnership attempt={attempt} active={active && tab === 'agent'} onChanged={state.retry} />
      <AttemptQueue attempt={attempt} active={active && tab === 'agent'} contextSource={source ? { project_id: target.project_id, task_id: target.task_id, attempt_id: target.attempt_id, file: source.file, line: source.line, revision: source.revision, view: 'overview' } : undefined} />
      <AttemptStop taskId={attempt.task_id} status={attempt.status} onStopped={state.retry} />
      <AttemptTransfer key={attempt.id} attempt={attempt} projectId={target.project_id} source={source} active={active && tab === 'agent'} />
      <AttemptActivity attemptId={attempt.id} coreModel={{ vNext: true }} active={active && tab === 'agent'} />
    </div>
    {tab === 'review' && <div>
      <AttemptProofPack attempt={attempt} active={active} />
      <AttemptTransfer attempt={attempt} projectId={target.project_id} source={source} active={active} />
      {active && <AttemptPinnedDiff attempt={attempt} file={file} />}
      <button type="button" className="x-btn x-sm" onClick={() => openInAde(target)}>Abrir la revisión completa en el ADE</button>
    </div>}
  </>;
}

export function IdeAgentSidecars({ target, active, onClose }) {
  const [visited, setVisited] = useState([]);
  // Retained panels keep the Core composer draft and scroll tied to an explicit Attempt.
  if (target && !visited.some((t) => t.attempt_id === target.attempt_id)) setVisited([...visited, target]);
  return <aside className="x-pane f6-sidecar" aria-label="Intento en el IDE" hidden={!target}>
    <div className="x-ph">
      <span className="t">Intento {target?.attempt_id}</span>
      <button type="button" className="x-ib" onClick={onClose} aria-label="Cerrar el panel del intento" title="Cerrar"><IconX size={15} /></button>
    </div>
    {visited.map((t) => <div key={t.attempt_id} className="f6-sidecar-body" hidden={t.attempt_id !== target?.attempt_id}>
      <SidecarAttempt target={t} active={active && t.attempt_id === target?.attempt_id} />
    </div>)}
  </aside>;
}
