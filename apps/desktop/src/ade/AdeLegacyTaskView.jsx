// AdeLegacyTaskView.jsx — la pestaña «Intento» con un Core anterior al modelo Task/Attempt: cada
// Task es su único intento. Lo que se ve sale de la foto del orquestador (`orch_snapshot`: el
// encargo, las fases, el resumen, la rama, la terminal) y, si la Task no está en ella, de
// `task_detail`. Mismo marco que el modelo nuevo: cabecera, fases, números y cuatro pestañas.
import { useEffect, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { StatusLabel } from '../components/StatusIcon';
import { Popover } from '../components/Popover';
import { Avatar } from '../components/Avatar';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { AgentTerminal } from '../orch/AgentTerminal';
import { TaskDiffView } from '../orch/review/TaskDiffView';
import { IntegrationDialog } from '../orch/integration/IntegrationDialog';
import { canIntegrate, integrationTarget } from '../orch/canIntegrate';
import { unansweredQuestions } from '../orch/attention';
import { isAwaitingTerminalApproval } from '../orch/terminalApprovalContract';
import { useOrchStore } from '../store/orchStore';
import { useAppStore } from '../store/appStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useFileViewStore } from '../store/fileViewStore';
import { StageBeam, StageLabels } from '../components/StageBeam';
import { PHASES, agentName, attemptPhases, headerState, isWorking, shortDuration } from './adeView';
import { RunMark, runState } from '../components/RunMark';
import { WorkingLine } from './WorkingLine';

/** Tu avatar en el hilo, como en el resto de Lixbon. */
function Me() {
  const user = useAppStore((s) => s.user);
  const serverUrl = useAppStore((s) => s.serverUrl);
  return <Avatar user={user} serverUrl={serverUrl} size={20} className="ade-av" />;
}

const NO_MESSAGES = [];
const hhmm = (ms) => (Number.isFinite(ms) ? new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '');

/** La Task con los nombres del orquestador, venga de la foto o del Core. */
export function useLegacyTask(projectId, taskId, active) {
  const snapTask = useOrchStore((s) => s.snap?.tasks?.[taskId] ?? null);
  const snap = useOrchStore((s) => s.snap);
  const detail = useCoreQuery('task_detail', { project_id: projectId, task_id: taskId }, { enabled: active && !snapTask && Boolean(taskId), pollMs: 5000 });
  if (snapTask) {
    return {
      source: 'snap', snap, raw: snapTask,
      id: snapTask.id, title: snapTask.title || snapTask.id, status: snapTask.status, provider: snapTask.agent, model: snapTask.model,
      parent: snapTask.parent ? snap.tasks?.[snapTask.parent] ?? null : null, created: snapTask.created, updated: snapTask.updated,
      spec: snapTask.spec, summary: snapTask.summary, files: snapTask.files ?? [], phases: snapTask.phases ?? [], branch: snapTask.branch,
      worktree: snapTask.worktree, report: snapTask.report, prUrl: snapTask.pr_url, merged: Boolean(snapTask.last_integration?.result_commit),
    };
  }
  const t = detail.data?.task;
  if (!t) return { loading: !detail.error, error: detail.error, retry: detail.retry };
  return {
    source: 'core', raw: t, id: t.id, title: t.title || t.id, status: t.status, provider: t.provider, model: t.model, parent: null,
    created: t.created_at, updated: t.updated_at, spec: null, summary: null, files: [], phases: [], branch: t.branch, worktree: t.worktree,
    report: null, prUrl: null, merged: Boolean(t.merged),
  };
}

export function AdeLegacyTaskView({ projectId, projectName, taskId, active, onSelectTask }) {
  const task = useLegacyTask(projectId, taskId, active);
  const call = useOrchStore((s) => s.call);
  const live = useOrchStore((s) => Boolean(s.snap?.live?.includes(taskId)));
  const messages = useOrchStore((s) => s.snap?.messages ?? NO_MESSAGES);
  const [tab, setTab] = useState('activity');
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const menuRef = useRef(null);
  const working = isWorking(task.status);

  useEffect(() => { setTab('activity'); setPanel(null); }, [taskId]);
  useEffect(() => {
    if (!active || !working) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, working]);

  if (!task.id) {
    return (
      <div className="ade-center-note">
        <p className="x-dock-note">{task.loading ? 'Cargando la tarea…' : 'No se pudo leer la tarea.'}</p>
        {task.error && <button type="button" className="x-btn x-sm" onClick={task.retry}>Reintentar</button>}
      </div>
    );
  }

  const final = ['done', 'failed', 'stopped', 'exited'].includes(task.status);
  const look = headerState({ status: task.status, integrated: task.merged });
  const phases = attemptPhases({ status: task.status, integrated: task.merged });
  const elapsed = Number.isFinite(task.created) ? shortDuration((final ? task.updated : now) - task.created) : null;
  const questions = task.source === 'snap' ? unansweredQuestions(messages).filter((q) => q.to === task.id || q.from === task.id) : [];
  const hasTerminal = task.source === 'snap' && (Boolean(task.raw.parent) || isAwaitingTerminalApproval(task.raw));
  const integrable = task.source === 'snap' && canIntegrate(task.raw);
  const reviewable = task.source === 'snap' && Boolean(task.raw.parent && task.status === 'done' && task.branch);
  const actions = [
    !final && task.source === 'snap' && { id: 'stop', label: 'Detener la tarea', danger: true, run: () => call('stop', { task: task.id }, 'Tarea detenida') },
    reviewable && { id: 'review', label: 'Revisar el diff', run: () => setPanel('review') },
    integrable && { id: 'integrate', label: 'Integrar…', run: () => setPanel('integrate') },
    task.prUrl && { id: 'pr', label: 'Ver el pull request', run: () => window.open(task.prUrl, '_blank', 'noreferrer') },
  ].filter(Boolean);
  const openEditor = async () => {
    if (!task.worktree) return;
    await useAppStore.getState().openWorkspace(task.worktree);
    useWorkbenchStore.getState().setMode('editor');
  };

  return (
    <div className="ade-attempt">
      <div className="ade-attempt-head">
        <div className="ade-attempt-title">
          <span className="ds-cap ade-crumb">
            {projectName}
            {task.parent && <> / <button type="button" className="lk" onClick={() => onSelectTask(task.parent.id)}>{task.parent.title || task.parent.id}</button></>}
          </span>
          <div className="ade-attempt-row">
            <b className="ade-h1">{task.title}</b>
            {look.working ? <span className="x-estado x-estado--run"><RunMark state="progress" size={16} />{look.text}</span> : <span className={`x-estado x-estado--${look.tone}`}><span className="x-pt" />{look.text}</span>}
            <span className="x-vacio" />
            {actions.length > 0 && (
              <>
                <button ref={menuRef} type="button" className={`x-ib ${menuOpen ? 'on' : ''}`} aria-label="Más acciones" title="Más acciones" onClick={() => setMenuOpen((v) => !v)}><Icono nombre="opciones" size={17} /></button>
                <Popover anchorRef={menuRef} open={menuOpen} onClose={() => setMenuOpen(false)} align="right" className="c-menu">
                  <div className="c-menu-b" role="menu">
                    {actions.map((a) => <button key={a.id} type="button" role="menuitem" className={`c-mi ${a.danger ? 'c-mi--dan' : ''}`} onClick={() => { setMenuOpen(false); a.run(); }}>{a.label}</button>)}
                  </div>
                </Popover>
              </>
            )}
            {task.worktree && <button type="button" className="x-btn x-pri" onClick={openEditor}><Icono nombre="codigo" size={16} />Abrir en el Editor</button>}
          </div>
        </div>
        <div className="ade-attempt-tabs" role="tablist" aria-label="Intentos de la tarea">
          <button type="button" role="tab" aria-selected className="x-tab on">
            <ProviderMark provider={task.provider} size={15} />
            <span>{agentName(task.provider)}</span>
            <RunMark state={runState(task.status)} size={16} />
            <span className="x-att-l">A</span>
          </button>
        </div>
        <div className="ade-phases">
          <StageBeam states={phases} working={isWorking(task.status)} names={PHASES} />
          <StageLabels names={PHASES} states={phases} working={isWorking(task.status)} />
        </div>
        <div className="x-met">
          {elapsed && <span><b>{elapsed}</b> {final ? 'en total' : 'en marcha'}</span>}
          {task.files.length > 0 && <span><b>{task.files.length}</b> {task.files.length === 1 ? 'archivo' : 'archivos'}</span>}
          {task.model && <span>{task.model}</span>}
          {task.branch && <span><Icono nombre="git" size={15} /> {task.branch}</span>}
        </div>
      </div>

      {panel === 'review' && <div className="ade-legacy-panel"><TaskDiffView key={task.id} taskId={task.id} /></div>}
      {panel === 'integrate' && task.source === 'snap' && (
        <div className="ade-legacy-panel"><IntegrationDialog task={task.id} branch={task.branch} target={integrationTarget(task.raw, task.snap)} onOpenReview={() => setPanel('review')} /></div>
      )}

      <div className="x-tabs ade-subtabs" role="tablist" aria-label="Detalle de la tarea">
        {[['activity', 'Actividad'], ['changes', 'Cambios'], ['terminal', 'Terminal'], ['artifacts', 'Artefactos']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`x-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>
            {label}{id === 'changes' && task.files.length ? <span className="c-count">{task.files.length}</span> : null}
          </button>
        ))}
      </div>
      <div className="ade-attempt-body">
        {tab === 'activity' && (
          <div className="x-tl ade-tl">
            {task.spec && (
              <div className="ade-tl-msg">
                <div className="x-tlh"><Me /><b>Encargo</b>{hhmm(task.created)}</div>
                <div className="x-you">{task.spec}</div>
              </div>
            )}
            {task.summary && (
              <div className="ade-tl-msg">
                <div className="x-tlh"><ProviderMark provider={task.provider} size={16} /><b>{agentName(task.provider)}</b>{hhmm(task.updated)}</div>
                <div className="x-ans">{task.summary}</div>
              </div>
            )}
            {task.phases.length > 0 && (
              <>
                <button type="button" className="x-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                  {task.phases.filter((p) => p.done).length} de {task.phases.length} fases terminadas
                  <Icono nombre="siguiente" size={14} className={`x-chev ico-giro90 ${open ? 'is-open' : ''}`} />
                </button>
                {open && <ol className="ade-steps">{task.phases.map((p, i) => <li key={i}><span>{p.name}{p.note ? ` · ${p.note}` : ''}</span><span className="ds-cap">{p.done ? 'terminada' : 'en curso'}</span></li>)}</ol>}
              </>
            )}
            {questions.map((q) => (
              <div key={q.id} className="x-need ade-need">
                <StatusLabel status="question">Pregunta</StatusLabel>
                <span className="x-need-t">{q.body}</span>
                <span className="ds-cap">La responde el coordinador; si necesita tu decisión, te la pedirá en el chat.</span>
              </div>
            ))}
            {isAwaitingTerminalApproval(task.raw) && (
              <div className="x-need ade-need">
                <StatusLabel status="permission">Te pide permiso en su terminal</StatusLabel>
                <span className="x-need-actions"><button type="button" className="x-btn x-sm" onClick={() => setTab('terminal')}>Ir a la terminal</button></span>
              </div>
            )}
            {working && <WorkingLine provider={task.provider} files={task.files} where={task.branch} title={task.title} time={elapsed} />}
            {task.status === 'done' && !task.merged && <StatusLabel status="review">Listo para revisar{elapsed ? ` · ${elapsed}` : ''}</StatusLabel>}
            {task.merged && <StatusLabel status="done">Integrada</StatusLabel>}
            {task.status === 'failed' && <StatusLabel status="failed">Falló</StatusLabel>}
            {task.status === 'stopped' && <StatusLabel status="paused">En pausa</StatusLabel>}
          </div>
        )}
        {tab === 'changes' && (
          task.branch ? <div className="ade-legacy-diff"><TaskDiffView key={task.id} taskId={task.id} /></div> : <p className="x-dock-note">Esta tarea no tiene rama: no hay cambios que ver.</p>
        )}
        {tab === 'terminal' && (
          hasTerminal && active ? <div className="ade-term"><AgentTerminal key={task.id} task={task.id} live={live} visible /></div> : <p className="x-dock-note">Esta tarea trabaja sin consola: lo que hace queda en Actividad.</p>
        )}
        {tab === 'artifacts' && (
          <div className="ade-changes">
            {!task.report && !task.prUrl && <p className="x-dock-note">Esta tarea no ha dejado artefactos.</p>}
            {task.report && (
              <button type="button" className="x-row ade-file" onClick={() => { useWorkbenchStore.getState().setMode('editor'); useFileViewStore.getState().open(task.report); }}>
                <Icono nombre="archivo" size={15} /><span className="x-tx">{task.report.split(/[\\/]/).pop()}</span><span className="x-r">Informe</span>
              </button>
            )}
            {task.prUrl && (
              <a className="x-row ade-file" href={task.prUrl} target="_blank" rel="noreferrer"><Icono nombre="pull-request" size={15} /><span className="x-tx">{task.prUrl}</span><span className="x-r">Pull request</span></a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
