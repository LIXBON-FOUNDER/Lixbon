// AdeInspector.jsx — Inspector del ADE (tableros «ADE · Workspace», «Contexto», «Autonomía» y
// «Lixbon»): Tarea · Contexto · Autonomía del intento elegido (los cambios, en el centro). Todo es lo que el Core
// da (`attempt_proof_pack`, `task_list_v2`, `policy_effective`); lo que no da no se pinta.
import { useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { AutonomyEditor } from './AutonomyEditor';
import { AttemptLineage } from './AttemptLineage';
import { attemptLetter, known } from './adeView';
import { useLegacyTask } from './AdeLegacyTaskView';
import { useContextPackage } from './useContextPackage';

// Los cambios se leen en el centro (pestaña Cambios del intento); el Inspector no los repite.
const TABS = [['task', 'Tarea'], ['context', 'Contexto'], ['autonomy', 'Autonomía']];

// Un icono por sección, para que cada bloque se reconozca de un vistazo.
const SEC_ICON = {
  Objetivo: 'diana', Restricciones: 'candado', 'Decisiones tomadas': 'hecho', 'Tarea principal': 'nodos', 'Origen y bifurcaciones': 'bifurcar',
  'Desde la base': 'git', Archivos: 'archivo-codigo', Revisión: 'lista', 'Paquete de contexto': 'capas', Secretos: 'escudo',
  'Compartido con': 'compartir', 'Perfil de autonomía': 'agente', 'Lo último que dijo el agente': 'chat',
};

/** Una sección del Inspector: una tarjeta con su título, separada de las demás. */
function Sec({ title, extra, children }) {
  return (
    <section className="x-sec ade-isec" aria-label={title}>
      <h4 className="ade-sec-h"><span className="ade-sec-h__t">{SEC_ICON[title] && <Icono nombre={SEC_ICON[title]} size={15} />}{title}</span>{extra}</h4>
      {children}
    </section>
  );
}

function Check({ ok, children }) {
  return (
    <span className="x-chk" style={ok ? undefined : { color: 'var(--ink-muted)' }}>
      <span className={`x-bola ${ok ? 'x-ok' : 'x-no'}`}><Icono nombre={ok ? 'completado' : 'fallo'} size={18} /></span>
      {children}
    </span>
  );
}

function Dialog({ title, onClose, children }) {
  return (
    <div className="x-scrim ade-dlg-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="c-dlg ade-dlg ade-dlg--wide" role="dialog" aria-label={title}>
        <div className="c-dlg-b">
          <div className="c-dlg-t"><span>{title}</span><button type="button" className="x-ib" aria-label="Cerrar" onClick={onClose}><Icono nombre="cerrar" size={16} /></button></div>
          <div className="ade-dlg-body">{children}</div>
        </div>
      </div>
    </div>
  );
}

function Lines({ items }) {
  return <ul className="ade-lines">{items.map((text, i) => <li key={i} className="ade-p">{text}</li>)}</ul>;
}

function TaskTab({ task, pack, ctx, siblings, parent, attempt, onOpenAttempt }) {
  const objective = known(pack?.objective) ?? ctx.pkg?.objective ?? task.spec ?? task.title;
  return (
    <>
      <Sec title="Objetivo"><span className="ade-p">{objective}</span></Sec>
      {ctx.pkg?.constraints.length > 0 && <Sec title="Restricciones"><Lines items={ctx.pkg.constraints} /></Sec>}
      {ctx.pkg?.decisions.length > 0 && <Sec title="Decisiones tomadas"><Lines items={ctx.pkg.decisions} /></Sec>}
      {parent && (
        <Sec title="Tarea principal" extra={<span className="c-chipf ade-chip-sm">{parent.state === 'integrated' ? 'integrada' : 'en ejecución'}</span>}>
          <span className="ade-p">
            Forma parte de <b className="ade-b">{parent.title}</b>
            {siblings.length > 0 && <>, junto con {siblings.map((s, i) => <span key={s.id}>{i > 0 ? (i === siblings.length - 1 ? ' y ' : ', ') : ''}{s.title}</span>)}</>}.
          </span>
        </Sec>
      )}
      {attempt && <Sec title="Origen y bifurcaciones"><AttemptLineage attempt={attempt} onOpenAttempt={onOpenAttempt} /></Sec>}
    </>
  );
}

function ContextTab({ attempt, pack, ctx, siblings }) {
  const pkg = ctx.pkg;
  const letter = attemptLetter(attempt.n);
  if (!pkg) {
    return (
      <Sec title="Paquete de contexto">
        <p className="x-dock-note">
          {ctx.loading ? 'Leyendo el paquete de contexto…'
            : ctx.error ? 'No se pudo leer el paquete de contexto.'
              : 'Este intento aún no tiene paquete de contexto. Se prepara al pasar el trabajo a otro agente o al bifurcarlo.'}
        </p>
      </Sec>
    );
  }
  const items = [
    ['Objetivo de la tarea', Boolean(pkg.objective.trim())],
    ['Restricciones y decisiones', pkg.constraints.length + pkg.decisions.length > 0],
    ['Lo relevante de la conversación', Boolean(pkg.thread_summary?.trim())],
    ['Cambios del repositorio desde la base', pkg.revision !== null],
    [`Resumen del intento ${letter}`, Boolean(known(pack?.summary))],
    ['Estado de las pruebas', Boolean(pkg.test_results)],
    ['Transcripción completa', false],
  ];
  return (
    <>
      <Sec title="Paquete de contexto">
        <span className="ade-p">Lo que recibe el siguiente agente, sea cual sea: un resumen, no la conversación entera</span>
        {items.map(([label, ok]) => <Check key={label} ok={ok}>{label}</Check>)}
      </Sec>
      <Sec title="Secretos">
        <span className="ade-p">
          {pkg.redactions === 0 ? 'Ninguno: no había nada que ocultar'
            : `${pkg.redactions} ${pkg.redactions === 1 ? 'ocultado' : 'ocultados'} antes de enviarlo, con la política estricta`}
        </span>
      </Sec>
      {siblings.length > 0 && (
        <Sec title="Compartido con">
          <div className="ade-chips">
            {siblings.map((a) => <span key={a.id} className="c-chipf"><ProviderMark provider={a.provider} size={14} />Intento {attemptLetter(a.n)}</span>)}
          </div>
          <span className="ds-cap">{siblings.length === 1 ? 'Los dos reciben lo mismo' : 'Todos reciben lo mismo'}, así que la comparación es justa</span>
        </Sec>
      )}
    </>
  );
}

const GROUPS = [
  { level: ['allow'], title: 'Lo hace solo', tone: 'ok' },
  { level: ['confirm', 'elevated'], title: 'Te pregunta antes', tone: 'warn' },
  { level: ['deny'], title: 'Nunca lo hace', tone: 'danger' },
];
const VERB = {
  start: 'arrancar intentos', answer: 'responder preguntas', queue: 'encolar instrucciones', steer: 'corregir el turno en curso', stop: 'detener y reenviar',
  fork: 'bifurcar', review: 'aceptar o rechazar trabajo', integrate: 'integrar', cleanup: 'limpiar worktrees', provider_permissions: 'ejecutar lo que pide permiso',
};
const sentence = (list) => {
  const words = list.map((c) => VERB[c] ?? c);
  const text = words.length > 1 ? `${words.slice(0, -1).join(', ')} y ${words.at(-1)}` : words[0];
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
};

function AutonomyTab({ attempt, projectId }) {
  const [editing, setEditing] = useState(false);
  const policy = useCoreQuery('policy_effective', { project_id: projectId, attempt_id: attempt.id }, { pollMs: 60000 });
  const agent = policy.data?.baseline_matrix?.agent ?? null;
  const overrides = new Map((policy.data?.categories ?? []).map((c) => [c.category, c.level]));
  const levelOf = (category) => {
    const base = agent?.[category];
    const over = overrides.get(category);
    const order = ['allow', 'confirm', 'elevated', 'deny'];
    return base && over ? order[Math.max(order.indexOf(base), order.indexOf(over))] : base ?? over;
  };
  const profile = { explorar: 'Preguntar', proponer: 'Editar', delegar_con_revision: 'Autónomo' }[attempt.profile] ?? null;
  return (
    <Sec title="Perfil de autonomía" extra={profile && <span className="c-chipf ade-chip-sm">{profile}</span>}>
      {!policy.data && <p className="x-dock-note">{policy.error ? 'No se pudo leer la autonomía.' : 'Leyendo la autonomía…'}</p>}
      {policy.data && (
        <div className="ade-zones">
          {GROUPS.map((g) => {
            const cats = Object.keys(VERB).filter((c) => g.level.includes(levelOf(c)));
            if (!cats.length) return null;
            return (
              <div key={g.title} className={`ade-zone ade-zone--${g.tone}`}>
                <b>{g.title}</b>
                <span>{sentence(cats)}</span>
              </div>
            );
          })}
        </div>
      )}
      <span className="ade-p">Lo rutinario lo hace solo; lo delicado te lo pregunta. Integrar siempre lo decides tú</span>
      {policy.data?.actor?.can_edit && <button type="button" className="x-btn x-sm ade-self-start" onClick={() => setEditing(true)}>Cambiar la autonomía</button>}
      {editing && <Dialog title="Autonomía" onClose={() => setEditing(false)}><AutonomyEditor projectId={projectId} attemptId={attempt.id} defaultOpen /></Dialog>}
    </Sec>
  );
}

/** Con un Core anterior al modelo Task/Attempt: lo que da la foto del orquestador. */
function LegacyTab({ tab, projectId, taskId, active }) {
  const task = useLegacyTask(projectId, taskId, active);
  if (!task.id) return <p className="x-dock-note">Cargando la tarea…</p>;
  if (tab === 'task') {
    return (
      <>
        <Sec title="Objetivo"><span className="ade-p">{task.spec || task.title}</span></Sec>
        {task.summary && <Sec title="Lo último que dijo el agente"><span className="ade-p">{task.summary}</span></Sec>}
        {task.parent && <Sec title="Tarea principal"><span className="ade-p">Forma parte de <b className="ade-b">{task.parent.title || task.parent.id}</b>.</span></Sec>}
      </>
    );
  }
  return <p className="x-dock-note">{tab === 'context' ? 'El paquete de contexto llega con el modelo Task/Attempt del Core.' : 'La autonomía por intento llega con el modelo Task/Attempt del Core.'}</p>;
}

export function AdeInspector({ projectId, taskId, attemptId, coreModel, active, onOpenAttempt }) {
  const [tab, setTab] = useState('task');
  const enabled = active && coreModel.vNext && Boolean(taskId);
  const taskQuery = useCoreQuery('task_detail_v2', { task_id: taskId }, { enabled, pollMs: 10000 });
  const task = taskQuery.data?.task ?? null;
  const attempts = taskQuery.data?.task?.attempts ?? [];
  const chosen = attempts.find((a) => a.id === attemptId) ?? attempts.at(-1) ?? null;
  const detail = useCoreQuery('attempt_detail', { attempt_id: chosen?.id ?? null }, { enabled: enabled && Boolean(chosen), pollMs: 10000 });
  const attempt = chosen && detail.data?.attempt?.id === chosen.id ? detail.data.attempt : null;
  const packQuery = useCoreQuery('attempt_proof_pack', { attempt_id: chosen?.id ?? null }, { enabled: enabled && Boolean(chosen) && chosen.status !== 'pending_approval', pollMs: 10000 });
  const pack = chosen && packQuery.data?.attempt_id === chosen.id ? packQuery.data : null;
  const list = useCoreQuery('task_list_v2', { project_id: projectId }, { enabled: enabled && Boolean(task?.parent_task_id), pollMs: 30000 });
  const tasks = list.data?.items ?? [];
  const parent = tasks.find((t) => t.id === task?.parent_task_id) ?? null;
  const siblingTasks = parent ? tasks.filter((t) => t.parent_task_id === parent.id && t.id !== task.id) : [];
  const ctx = useContextPackage(chosen?.id ?? null, { enabled: enabled && Boolean(chosen) && (tab === 'task' || tab === 'context') });

  return (
    <div className="ade-insp">
      <div className="x-ph ade-insp-h"><span className="t">Inspector</span>{chosen && <span className="ds-cap">Intento {attemptLetter(chosen.n)}</span>}</div>
      <div className="x-tabs ade-insp-tabs" role="tablist" aria-label="Inspector">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`x-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="ade-insp-body">
        {!taskId && <p className="x-dock-note">Elige una tarea para ver su objetivo, su contexto y su autonomía.</p>}
        {taskId && coreModel.mode === 'legacy' && <LegacyTab tab={tab} projectId={projectId} taskId={taskId} active={active} />}
        {task && tab === 'task' && <TaskTab task={task} pack={pack} ctx={ctx} parent={parent} siblings={siblingTasks} attempt={attempt} onOpenAttempt={onOpenAttempt} />}
        {task && tab === 'context' && (attempt ? <ContextTab attempt={attempt} pack={pack} ctx={ctx} siblings={attempts.filter((a) => a.id !== attempt.id)} /> : <p className="x-dock-note">Sin intentos todavía.</p>)}
        {task && tab === 'autonomy' && (attempt ? <AutonomyTab attempt={attempt} projectId={projectId} /> : <p className="x-dock-note">Sin intentos todavía.</p>)}
      </div>
    </div>
  );
}
