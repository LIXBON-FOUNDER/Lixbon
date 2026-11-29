// AdeAttemptView.jsx — pestaña «Intento» del ADE (tablero «ADE · Workspace»): miga, título y
// estado de la tarea, los intentos (A, B, C) con el logo de su agente, las fases, los números,
// y Actividad · Cambios · Terminal · Artefactos, con el compositor debajo. Todo sale del Core:
// `task_detail_v2`, `attempt_detail(_v2)`, `attempt_proof_pack` y `activity_list`.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { ATTEMPT_DETAIL_V2 } from './coreModelContract';
import { attemptActivityLabel } from './adeLabels';
import { StatusLabel } from '../components/StatusIcon';
import { Popover } from '../components/Popover';
import { Avatar } from '../components/Avatar';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { FileIcon } from '../editor/FileIcon';
import { AttemptQueue } from './AttemptQueue';
import { AttemptResume } from './AttemptResume';
import { AttemptApproval } from './AttemptApproval';
import { AttemptAnswer } from './AttemptAnswer';
import { AttemptChanges } from './AttemptChanges';
import { AttemptStop } from './AttemptStop';
import { AttemptRetry } from './AttemptRetry';
import { AttemptTransfer } from './AttemptTransfer';
import { AttemptShareWorktree } from './AttemptShareWorktree';
import { AttemptIntegration } from './AttemptIntegration';
import { AttemptOwnership } from './AttemptOwnership';
import { AttemptCapabilities } from './AttemptCapabilities';
import { AdeModal } from './AdeModal';
import { openAttemptWorkspace } from './f6Navigation';
import { AgentTerminal } from '../orch/AgentTerminal';
import { useOrchStore } from '../store/orchStore';
import { useAppStore } from '../store/appStore';
import { StageBeam, StageLabels } from '../components/StageBeam';
import { PHASES, agentName, attemptElapsed, attemptLetter, attemptPhases, headerState, isWorking, known, tokens, usd } from './adeView';
import { RunMark, runState } from '../components/RunMark';
import { WorkingLine } from './WorkingLine';

const ACTIVE = new Set(['starting', 'running', 'waiting', 'awaiting_terminal_approval']);
/** Tu avatar en el hilo, como en el resto de Lixbon. */
function Me() {
  const user = useAppStore((s) => s.user);
  const serverUrl = useAppStore((s) => s.serverUrl);
  return <Avatar user={user} serverUrl={serverUrl} size={20} className="ade-av" />;
}

const hhmm = (ms) => (Number.isFinite(ms) ? new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '');
const baseName = (path) => String(path || '').split('/').pop();

/** Las acciones del menú «…» de la cabecera; cada una abre su panel de decisión. */
const ACTIONS = [
  { id: 'stop', label: 'Detener el intento', icon: 'detener', when: (a) => ACTIVE.has(a.status), sub: (a) => `${agentName(a.provider)} deja de trabajar ahora` },
  { id: 'retry', label: 'Reintentar', icon: 'refrescar', when: (a) => ['failed', 'stopped', 'exited'].includes(a.status), sub: (a) => `Un intento nuevo con ${agentName(a.provider)}, en el mismo worktree` },
  { id: 'transfer', label: 'Pasar a otro agente', icon: 'enviar', wide: true, when: (a) => a.status !== 'pending_approval', sub: () => 'Otro agente sigue con el contexto de este intento' },
  { id: 'share', label: 'Compartir un worktree', icon: 'compartir', when: (a) => a.status === 'pending_approval' && !a.worktree, sub: () => 'Trabaja en la carpeta de otro intento, por turnos' },
  { id: 'integrate', label: 'Integrar…', icon: 'pull-request', wide: true, when: (a) => a.status === 'done' && !a.integrated, sub: () => 'Lleva estos cambios a la rama del proyecto' },
  { id: 'ownership', label: 'Quién controla el worktree', icon: 'usuario', when: (a) => Boolean(a.worktree), sub: (a) => a.worktree?.path ?? '' },
  { id: 'capabilities', label: 'Qué puede hacer este agente', icon: 'agente', when: () => true, sub: (a) => `Lo que ${agentName(a.provider)} informa al Core` },
];

function ActionPanel({ action, attempt, task, projectId, onClose }) {
  const done = () => onClose();
  const body = {
    stop: <AttemptStop taskId={task.id} status={attempt.status} onStopped={done} onCancel={onClose} />,
    retry: <AttemptRetry attempt={attempt} onRetried={done} />,
    transfer: <AttemptTransfer attempt={attempt} task={task} projectId={projectId} onCancel={onClose} />,
    share: <AttemptShareWorktree attempt={attempt} onShared={done} expanded />,
    integrate: <AttemptIntegration attempt={attempt} onDone={done} />,
    ownership: <AttemptOwnership attempt={attempt} />,
    capabilities: <AttemptCapabilities providerId={attempt.provider} session={attempt.provider_session} />,
  }[action.id];
  return (
    <AdeModal title={action.label} sub={action.sub?.(attempt)} icon={action.icon} wide={action.wide} onClose={onClose}>
      <div className={`ade-act ade-act--${action.id}`}>{body}</div>
    </AdeModal>
  );
}

function StatePill({ look }) {
  if (look.working) return <span className="x-estado x-estado--run"><RunMark state="progress" size={16} />{look.text}</span>;
  return <span className={`x-estado x-estado--${look.tone}`}><span className="x-pt" />{look.text}</span>;
}

function Phases({ states, working }) {
  return (
    <div className="ade-phases" aria-label="Fases del intento">
      <StageBeam states={states} working={working} names={PHASES} />
      <StageLabels names={PHASES} states={states} working={working} />
    </div>
  );
}

function Metrics({ attempt, pack, now }) {
  const time = attemptElapsed(attempt, now);
  const files = known(pack?.changes?.files);
  const add = known(pack?.changes?.additions);
  const del = known(pack?.changes?.deletions);
  const tests = known(pack?.tests);
  const cost = attempt.usage?.cost_usd;
  const tok = Number.isFinite(attempt.usage?.input_tokens) ? attempt.usage.input_tokens + (attempt.usage.output_tokens ?? 0) : null;
  const machine = attempt.worktree?.machine;
  return (
    <>
      <div className="x-met">
        {time && <span title={machine ? `En ${machine}${attempt.worktree?.state === 'active' ? ', en su propio worktree' : ''}` : undefined}><b>{time.text}</b> {time.running ? 'en marcha' : 'en total'}</span>}
        {files !== null && <span><b>{files}</b> {files === 1 ? 'archivo' : 'archivos'} {add !== null && <span className="x-add">+{add}</span>} {del !== null && <span className="x-del">−{del}</span>}</span>}
        {tests !== null && <span><b>{typeof tests === 'object' ? `${tests.passed}/${tests.total}` : String(tests)}</b> pruebas</span>}
        {Number.isFinite(cost) && <span title={tok !== null ? `${tokens(tok)} tokens` : undefined}><b>{usd(cost)}</b></span>}
      </div>
    </>
  );
}

/** El resumen plegado: lo que cambió (del Proof Pack); si no se sabe, cuántos pasos quedaron registrados. */
function FoldLabel({ pack, steps }) {
  const files = known(pack?.changes?.files);
  if (!files) return <>{steps === 1 ? '1 paso registrado' : `${steps} pasos registrados`}</>;
  const add = known(pack?.changes?.additions);
  const del = known(pack?.changes?.deletions);
  return (
    <>
      Editó {files} {files === 1 ? 'archivo' : 'archivos'}
      {add !== null && <span className="x-add">+{add}</span>}
      {del !== null && <span className="x-del">−{del}</span>}
    </>
  );
}

function Activity({ attempt, task, pack, attention, now }) {
  const [open, setOpen] = useState(false);
  const events = useCoreQuery('activity_list', { cursor: '0', limit: 50, order: 'desc', target_kind: 'attempt', target_id: attempt.id }, { pollMs: isWorking(attempt.status) ? 4000 : 15000 });
  const items = Array.isArray(events.data?.items) ? [...events.data.items].reverse() : [];
  const objective = known(pack?.objective) ?? task.title;
  const summary = attempt.summary || known(pack?.summary);
  const time = attemptElapsed(attempt, now);
  const asks = attention.some((a) => a.category === 'approval' || a.category === 'question') || attempt.status === 'awaiting_terminal_approval';
  return (
    <div className="x-tl ade-tl">
      <div className="ade-tl-msg">
        <div className="x-tlh"><Me /><b>Tú</b>{hhmm(task.created_at)}</div>
        <div className="x-you">{objective}</div>
      </div>
      <span className="ade-tl-gap" />
      <div className="ade-tl-msg">
        <div className="x-tlh"><ProviderMark provider={attempt.provider} size={16} /><b>{agentName(attempt.provider)}</b>intento {attemptLetter(attempt.n)} · {hhmm(attempt.started_at ?? attempt.created_at)}</div>
        {summary && <div className="x-ans">{summary}</div>}
      </div>
      {items.length > 0 && (
        <>
          <button type="button" className="x-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <FoldLabel pack={pack} steps={items.length} />
            <Icono nombre="siguiente" size={14} className={`x-chev ico-giro90 ${open ? 'is-open' : ''}`} />
          </button>
          {open && (
            <ol className="ade-steps">
              {items.map((item) => <li key={item.event_id}><span>{attemptActivityLabel(item.message_key)}</span><span className="ds-cap">{hhmm(item.ts)}</span></li>)}
            </ol>
          )}
        </>
      )}
      {attempt.status === 'pending_approval' && <div className="x-need ade-need"><StatusLabel status="permission">Espera tu aprobación para empezar</StatusLabel><AttemptApproval attemptId={attempt.id} /></div>}
      {asks && <div className="x-need ade-need"><AttemptAnswer attemptId={attempt.id} /></div>}
      {isWorking(attempt.status) && (
        <WorkingLine provider={attempt.provider} files={pack?.changes?.list} where={attempt.worktree?.branch} title={task?.title} time={time?.text} />
      )}
      {attempt.status === 'done' && !attempt.integrated && <StatusLabel status="review">Listo para revisar{time ? ` · ${time.text}` : ''}</StatusLabel>}
      {attempt.integrated && <StatusLabel status="done">Integrado</StatusLabel>}
      {attempt.status === 'failed' && <StatusLabel status="failed">Falló{attempt.failure_reason ? ` · ${attempt.failure_reason}` : ''}</StatusLabel>}
      {attempt.status === 'stopped' && <StatusLabel status="paused">En pausa</StatusLabel>}
    </div>
  );
}

function Changes({ attempt, task, pack }) {
  const list = pack?.changes?.list ?? [];
  return (
    <div className="ade-changes">
      {list.length === 0 && <p className="x-dock-note">{pack ? 'Este intento aún no ha cambiado archivos.' : 'Leyendo los cambios…'}</p>}
      {list.map((file) => (
        <div key={file.path} className="x-row ade-file">
          <FileIcon name={baseName(file.path)} size={18} />
          <span className="x-tx">{file.path}</span>
          <span className="x-r">{file.additions === null ? 'binario' : <><span className="x-add">+{file.additions}</span><span className="x-del">−{file.deletions}</span></>}</span>
        </div>
      ))}
      <AttemptChanges taskId={task.id} status={attempt.status} worktree={attempt.worktree} />
    </div>
  );
}

function Terminal({ task }) {
  const orchTask = useOrchStore((s) => s.snap?.tasks?.[task.id] ?? null);
  const live = useOrchStore((s) => Boolean(s.snap?.live?.includes(task.id)));
  if (!orchTask) return <p className="x-dock-note">Este intento trabaja sin consola: lo que hace queda en Actividad.</p>;
  return <div className="ade-term"><AgentTerminal key={task.id} task={task.id} live={live} visible /></div>;
}

function Artifacts({ attempt }) {
  const list = attempt.artifacts ?? [];
  if (!list.length) return <p className="x-dock-note">Este intento no ha dejado artefactos.</p>;
  const KIND = { report: 'Informe', pull_request: 'Pull request', last_message: 'Último mensaje', commit: 'Commit', file: 'Archivo' };
  return (
    <div className="ade-changes">
      {list.map((art) => (
        <div key={art.id} className="x-row ade-file">
          <Icono nombre={art.kind === 'pull_request' ? 'pull-request' : art.kind === 'commit' ? 'commit' : 'archivo'} size={15} />
          <span className="x-tx">{art.uri ? baseName(art.uri) : KIND[art.kind]}</span>
          <span className="x-r">{KIND[art.kind] ?? art.kind}</span>
        </div>
      ))}
    </div>
  );
}

export function AdeAttemptView({ projectId, projectName, taskId, attemptId, coreModel, active, attention, onSelectAttempt, onSelectTask, onNewAttempt, onCompare }) {
  const [tab, setTab] = useState('activity');
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState(null);
  const [openError, setOpenError] = useState(null);
  const menuRef = useRef(null);
  const [now, setNow] = useState(Date.now());

  const taskQuery = useCoreQuery('task_detail_v2', { task_id: taskId }, { enabled: active && Boolean(taskId), pollMs: 5000 });
  const task = taskQuery.data?.task ?? null;
  const attempts = useMemo(() => [...(taskQuery.data?.task?.attempts ?? [])].sort((a, b) => a.n - b.n), [taskQuery.data]);
  const parentQuery = useCoreQuery('task_detail_v2', { task_id: task?.parent_task_id ?? null }, { enabled: active && Boolean(task?.parent_task_id), pollMs: 60000 });
  const chosenId = attemptId && attempts.some((a) => a.id === attemptId) ? attemptId : attempts.at(-1)?.id ?? null;
  const brief = attempts.find((a) => a.id === chosenId) ?? null;
  const useV2 = Array.isArray(coreModel?.queries) && coreModel.queries.includes(ATTEMPT_DETAIL_V2);
  const detailQuery = useCoreQuery(useV2 ? ATTEMPT_DETAIL_V2 : 'attempt_detail', { attempt_id: chosenId }, { enabled: active && Boolean(chosenId), pollMs: ACTIVE.has(brief?.status) ? 3000 : 15000 });
  const attempt = chosenId && detailQuery.data?.attempt?.id === chosenId ? detailQuery.data.attempt : null;
  const packQuery = useCoreQuery('attempt_proof_pack', { attempt_id: chosenId }, { enabled: active && Boolean(chosenId) && brief?.status !== 'pending_approval', pollMs: ACTIVE.has(brief?.status) ? 5000 : 30000 });
  const pack = chosenId && packQuery.data?.attempt_id === chosenId ? packQuery.data : null;
  const attemptAttention = attention.filter((a) => a.target_id === chosenId);

  useEffect(() => {
    if (!active || !ACTIVE.has(brief?.status)) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, brief?.status]);
  useEffect(() => { setTab('activity'); setOpenError(null); }, [chosenId]);

  if (!task) {
    return taskQuery.error
      ? <div className="ade-center-note"><p className="x-dock-note">No se pudo leer la tarea. <button type="button" className="lk" onClick={taskQuery.retry}>Reintentar</button></p></div>
      : <div className="ade-center-note"><p className="x-dock-note">Cargando la tarea…</p></div>;
  }

  const look = attempt
    ? headerState({ status: attempt.status, review: attempt.review, integrated: attempt.integrated, attention: attemptAttention[0] })
    : brief ? headerState({ status: brief.status }) : { text: 'Sin intentos', tone: 'muted' };
  const phases = attempt ? attemptPhases({ status: attempt.status, review: attempt.review, integrated: attempt.integrated, acceptance: pack?.acceptance?.state }) : null;
  const parentTitle = parentQuery.data?.task?.title;
  const fileCount = known(pack?.changes?.files);
  const actions = attempt ? ACTIONS.filter((a) => a.when(attempt)) : [];

  const openInEditor = async () => {
    setOpenError(null);
    try { await openAttemptWorkspace(chosenId); } catch (e) { setOpenError(String(e?.message || e).replace(/^[a-z_]+:\s*/, '')); }
  };

  return (
    <div className="ade-attempt">
      <div className="ade-attempt-head">
        <div className="ade-attempt-title">
          <span className="ds-cap ade-crumb">
            {projectName}
            {task.parent_task_id && <> / <button type="button" className="lk" onClick={() => onSelectTask(task.parent_task_id)}>{parentTitle ?? 'Tarea principal'}</button></>}
          </span>
          <div className="ade-attempt-row">
            <b className="ade-h1">{task.title || task.id}</b>
            <StatePill look={look} />
            <span className="x-vacio" />
            {onCompare && attempts.length > 1 && <button type="button" className="x-ib" aria-label="Comparar intentos" title="Comparar intentos" onClick={onCompare}><Icono nombre="dividir" size={17} /></button>}
            {actions.length > 0 && (
              <>
                <button ref={menuRef} type="button" className={`x-ib ${menuOpen ? 'on' : ''}`} aria-label="Más acciones del intento" title="Más acciones" onClick={() => setMenuOpen((v) => !v)}><Icono nombre="opciones" size={17} /></button>
                <Popover anchorRef={menuRef} open={menuOpen} onClose={() => setMenuOpen(false)} align="right" className="c-menu">
                  <div className="c-menu-b" role="menu">
                    {actions.map((a) => (
                      <button key={a.id} type="button" role="menuitem" className={`c-mi ${a.id === 'stop' ? 'c-mi--dan' : ''}`} onClick={() => { setMenuOpen(false); setAction(a); }}>{a.label}</button>
                    ))}
                  </div>
                </Popover>
              </>
            )}
            {chosenId && <button type="button" className="x-btn x-pri" onClick={openInEditor}><Icono nombre="codigo" size={16} />Abrir en el Editor</button>}
          </div>
          {openError && <span className="c-help c-help--err">{openError}</span>}
        </div>

        <div className="ade-attempt-tabs" role="tablist" aria-label="Intentos de la tarea">
          {attempts.map((a) => {
            return (
              <button key={a.id} type="button" role="tab" aria-selected={a.id === chosenId} className={`x-tab ${a.id === chosenId ? 'on' : ''}`} onClick={() => onSelectAttempt(a.id)}>
                <ProviderMark provider={a.provider} size={15} />
                <span>{agentName(a.provider)}</span>
                <span className="x-att-l">{attemptLetter(a.n)}</span>
                <RunMark state={a.integrated ? 'done' : runState(a.status)} size={16} />
              </button>
            );
          })}
          <button type="button" className="x-btn x-gho ade-new-att" onClick={onNewAttempt}><Icono nombre="mas" size={16} />Nuevo intento</button>
        </div>

        {phases && <Phases states={phases} working={isWorking(attempt.status)} />}
        {attempt && <Metrics attempt={attempt} pack={pack} now={now} />}
      </div>

      {!brief && (
        <div className="ade-center-note">
          <p className="x-dock-note">Esta tarea aún no tiene intentos.</p>
          <button type="button" className="x-btn x-pri" onClick={onNewAttempt}><Icono nombre="bifurcar" size={15} />Lanzar el primero</button>
        </div>
      )}

      {brief && (
        <>
          <div className="x-tabs ade-subtabs" role="tablist" aria-label="Detalle del intento">
            {[['activity', 'Actividad'], ['changes', 'Cambios'], ['terminal', 'Terminal'], ['artifacts', 'Artefactos']].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`x-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>
                {label}{id === 'changes' && fileCount ? <span className="c-count">{fileCount}</span> : null}
              </button>
            ))}
          </div>
          <div className="ade-attempt-body">
            {!attempt && <p className="x-dock-note">{detailQuery.error ? 'No se pudo leer el intento.' : 'Cargando el intento…'}</p>}
            {attempt && tab === 'activity' && <Activity attempt={attempt} task={task} pack={pack} attention={attemptAttention} now={now} />}
            {attempt && tab === 'changes' && <Changes attempt={attempt} task={task} pack={pack} />}
            {attempt && tab === 'terminal' && <Terminal task={task} />}
            {attempt && tab === 'artifacts' && <Artifacts attempt={attempt} />}
          </div>
          {attempt && (
            <div className="ade-attempt-foot">
              <AttemptQueue attempt={attempt} active={active} />
              <AttemptResume attempt={attempt} />
            </div>
          )}
        </>
      )}

      {action && attempt && (
        <ActionPanel action={action} attempt={attempt} task={task} projectId={projectId} onClose={() => setAction(null)} onOpenAttempt={({ attemptId: id }) => { setAction(null); onSelectAttempt(id); }} />
      )}
    </div>
  );
}
