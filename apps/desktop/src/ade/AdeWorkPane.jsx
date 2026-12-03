// AdeWorkPane.jsx — lateral «Trabajo» del ADE (tablero «ADE · Workspace»): el aviso de lo que
// espera tu decisión y el árbol Proyecto → Tarea → intento, con un solo icono de estado y una
// línea de detalle por fila. Lee `projects_overview`, `attention_list` y las Tasks de cada
// Proyecto (`task_list_v2` con el modelo Task/Attempt, `tasks_by_project` antes del corte).
import { useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { StatusIcon } from '../components/StatusIcon';
import { Popover } from '../components/Popover';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { agentName, attemptLetter, rowLook, taskIdOfAttempt } from './adeView';
import { RunMark, runState } from '../components/RunMark';

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'En marcha y pendientes' },
  { id: 'final', label: 'Terminadas' },
];
const FINAL_LINES = new Set(['terminada', 'integrada', 'descartada', 'cerrada']);

/** «2 permisos, 1 pregunta y 2 revisiones». */
export function attentionSentence(byCategory) {
  const NAMES = {
    approval: ['permiso', 'permisos'], question: ['pregunta', 'preguntas'], review_ready: ['revisión', 'revisiones'],
    environment_blocked: ['entorno bloqueado', 'entornos bloqueados'], conflict: ['conflicto', 'conflictos'], failed: ['fallo', 'fallos'], risk: ['riesgo', 'riesgos'],
  };
  const parts = Object.entries(NAMES)
    .map(([key, [one, many]]) => [byCategory[key] ?? 0, one, many])
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}`;
}

/** Attention activa agrupada por Task (las de un intento cuentan para su Task). */
export function attentionByTask(items = []) {
  const map = new Map();
  for (const item of items) {
    const taskId = item.target_kind === 'attempt' ? taskIdOfAttempt(item.target_id) : item.target_kind === 'task' ? item.target_id : null;
    if (!taskId) continue;
    map.set(taskId, [...(map.get(taskId) ?? []), item]);
  }
  return map;
}

function AttemptRows({ task, selection, onSelect }) {
  const state = useCoreQuery('attempts_by_task', { task_id: task.id }, { pollMs: 5000 });
  const attempts = Array.isArray(state.data?.items) ? [...state.data.items].sort((a, b) => a.n - b.n) : [];
  return attempts.map((attempt) => {
    // Sin intento elegido, el que se ve es el actual de la tarea.
    const on = selection.attemptId ? selection.attemptId === attempt.id : attempt.id === task.current_attempt?.id;
    return (
      <button
        key={attempt.id}
        type="button"
        className={`x-att ${on ? 'on' : ''}`}
        aria-current={on ? 'true' : undefined}
        onClick={() => onSelect({ projectId: task.project_id, taskId: task.id, attemptId: attempt.id })}
      >
        <ProviderMark provider={attempt.provider} size={18} />
        <span>{agentName(attempt.provider)}</span>
        <span className="x-att-l">{attemptLetter(attempt.n)}</span>
        <span className="x-vacio" />
        <RunMark state={attempt.integrated ? 'done' : runState(attempt.status)} />
      </button>
    );
  });
}

// Lo que dice cómo va la tarea se pinta a la derecha (RunMark); a la izquierda queda el agente,
// o lo que te pide (permiso, pregunta, revisión…), que es lo que hay que ver primero.
const RUN_OF = { active: 'progress', working: 'progress', done: 'done', ok: 'done', failed: 'error', error: 'error', paused: 'paused', halt: 'paused', idle: 'paused' };

function TaskRow({ task, look, selected, onSelect, selection }) {
  const need = !RUN_OF[look.icon];
  const provider = task.current_attempt?.provider ?? task.provider;
  return (
    <>
      <button
        type="button"
        className={`x-row2 x-row2-btn ${selected && !task.attempt_count ? 'on' : ''}`}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect({ projectId: task.project_id, taskId: task.id, attemptId: null })}
      >
        {need ? <StatusIcon status={look.icon} size={18} /> : provider ? <span className="x-row2-logo"><ProviderMark provider={provider} size={18} /></span> : <StatusIcon status="idle" size={16} />}
        <span className="x-row2-t">
          <span className="x-tt">{task.title || task.id}</span>
          <span className="x-mt">{look.line}</span>
        </span>
        <RunMark state={RUN_OF[look.icon] ?? runState(task.current_attempt?.status ?? task.status)} />
      </button>
      {selected && task.attempt_count > 0 && <AttemptRows task={task} selection={selection} onSelect={onSelect} />}
    </>
  );
}

function ProjectGroup({ project, vNext, attention, filter, selection, onSelect, active }) {
  const [open, setOpen] = useState(true);
  const v2 = useCoreQuery('task_list_v2', { project_id: project.id }, { enabled: active && open && vNext, pollMs: 5000 });
  const f2 = useCoreQuery('tasks_by_project', { project_id: project.id, status: 'all' }, { enabled: active && open && !vNext, pollMs: 5000 });
  const state = vNext ? v2 : f2;

  const rows = useMemo(() => {
    const raw = vNext ? state.data?.items : state.data?.tasks;
    if (!Array.isArray(raw)) return [];
    const parents = new Set(raw.map((t) => (vNext ? t.parent_task_id : t.parent_id)).filter(Boolean));
    return raw
      // Una tarea principal sin intentos propios solo agrupa: se ve en la miga y en el Mapa.
      .filter((t) => !(vNext && parents.has(t.id) && t.attempt_count === 0))
      .map((t) => {
        const task = vNext ? t : { ...t, project_id: project.id, attempt_count: 0 };
        const look = rowLook(t, attention.get(t.id), vNext);
        return { task, look };
      })
      .filter(({ look }) => (filter === 'all' ? true : filter === 'final' ? FINAL_LINES.has(look.line) : !FINAL_LINES.has(look.line)));
  }, [state.data, vNext, attention, filter, project.id]);

  const running = project.counts?.active ?? 0;
  return (
    <>
      <button type="button" className="x-grp x-grp-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icono nombre="abajo" size={12} className={`ico-giro ${open ? '' : 'is-cerrado'}`} />
        <span className="x-grp-n">{project.name || project.id}</span>
        <span className="x-r">{running > 0 ? `${running} en marcha` : 'sin actividad'}</span>
      </button>
      {open && state.status === 'loading' && <p className="x-dock-note">Cargando tareas…</p>}
      {open && state.error && !state.data && (
        <p className="x-dock-note">No se pudieron leer sus tareas. <button type="button" className="lk" onClick={state.retry}>Reintentar</button></p>
      )}
      {open && state.data && rows.length === 0 && <p className="x-dock-note">{filter === 'all' ? 'Sin tareas todavía.' : 'Ninguna con este filtro.'}</p>}
      {open && rows.map(({ task, look }) => (
        <TaskRow key={task.id} task={task} look={look} selection={selection} selected={selection.taskId === task.id} onSelect={onSelect} />
      ))}
    </>
  );
}

export function AdeWorkPane({ active, coreModel, selection, onSelect, onOpenAttention, onOpenMap, onNewTask }) {
  const [filter, setFilter] = useState('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef(null);
  const overview = useCoreQuery('projects_overview', { archived: 'exclude' }, { enabled: active, pollMs: 5000 });
  const attentionQuery = useCoreQuery('attention_list', {}, { enabled: active, pollMs: 5000 });
  const items = attentionQuery.data?.items ?? [];
  const byTask = useMemo(() => attentionByTask(items), [items]);
  const byCategory = useMemo(() => items.reduce((acc, item) => ({ ...acc, [item.category]: (acc[item.category] ?? 0) + 1 }), {}), [items]);
  const projects = overview.data?.projects ?? [];
  const vNext = coreModel.vNext === true;

  return (
    <>
      <div className="x-ph">
        <span className="t">Trabajo</span>
        <button ref={filterRef} type="button" className={`x-ib ${filter !== 'all' ? 'on' : ''}`} title="Filtrar las tareas" aria-label="Filtrar las tareas" onClick={() => setFilterOpen((v) => !v)}>
          <Icono nombre="filtro" size={16} />
        </button>
        <Popover anchorRef={filterRef} open={filterOpen} onClose={() => setFilterOpen(false)} align="right" className="c-menu">
          <div className="c-menu-l">Mostrar</div>
          <div className="c-menu-b" role="menu">
            {FILTERS.map((option) => (
              <button key={option.id} type="button" role="menuitemradio" aria-checked={filter === option.id} className={`c-mi ${filter === option.id ? 'on' : ''}`} onClick={() => { setFilter(option.id); setFilterOpen(false); }}>
                {option.label}
              </button>
            ))}
          </div>
        </Popover>
        {vNext && onOpenMap && <button type="button" className="x-ib" title="Mapa del proyecto" aria-label="Mapa del proyecto" onClick={onOpenMap}><Icono nombre="nodos" size={16} /></button>}
        <button type="button" className="x-btn x-sm" onClick={onNewTask}><Icono nombre="nuevo" size={15} />Nueva tarea</button>
      </div>

      <div className="x-pane-scroll">
        {items.length > 0 && (
          <button type="button" className="x-work-aviso" onClick={onOpenAttention} title={attentionSentence(byCategory)} data-testid="work-attention">
            <Icono nombre="te-necesita" size={16} />
            <span className="x-work-aviso-t">Esperan tu decisión</span>
            <span className="c-count c-count--attn">{items.length}</span>
            <Icono nombre="siguiente" size={16} />
          </button>
        )}

        {overview.status === 'loading' && <p className="x-dock-note">Conectando con el Core…</p>}
        {overview.error && !overview.data && (
          <div className="c-aviso c-aviso--err x-work-err" role="alert">
            <span className="ic"><Icono nombre="alerta" size={18} /></span>
            <span>No se pudo leer el trabajo del Core.</span>
            <span className="a"><button type="button" className="x-btn x-sm" onClick={overview.retry}>Reintentar</button></span>
          </div>
        )}
        {overview.status === 'empty' && (
          <p className="x-dock-note">Aún no hay proyectos. Abre una carpeta en el Editor y crea la primera tarea.</p>
        )}

        <div className="x-work-list">
          {projects.map((project) => (
            <ProjectGroup
              key={project.id}
              project={project}
              vNext={vNext}
              attention={byTask}
              filter={filter}
              selection={selection}
              onSelect={onSelect}
              active={active}
            />
          ))}
        </div>
      </div>
    </>
  );
}
