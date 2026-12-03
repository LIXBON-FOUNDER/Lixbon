// AdeShell.jsx — el ADE (tableros 05 «Decidir, no vigilar»): barra de actividad propia
// (AdeRail, en AppShell), lateral que cambia con ella (Trabajo, Archivos, Cambios, Hosts,
// Integraciones), el centro con intento (Atención, Comparar y Mapa se abren encima, con vuelta) y el Inspector a la derecha.
// La selección (Proyecto, Tarea, intento) son IDs durables del Core y vive en workbenchStore.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { Collapse, GAP } from '../layout/Collapse';
import { Gutter } from '../layout/Gutter';
import { Panel } from '../layout/Panel';
import { RightDock } from '../layout/RightDock';
import { INSPECTOR_MIN_WIDTH } from '../lib/frameSize';
import { useWorkbenchStore, readLegacyAdeSelection } from '../store/workbenchStore';
import { useFileViewStore } from '../store/fileViewStore';
import { AdeFilesPane } from './AdeFilesPane';
import { useCoreModel } from './useCoreModel';
import { useCoreQuery } from './useCoreQuery';
import { migratePersistedSelection } from './cutoverNavigation';
import { navNoticeCopy, COPY } from './adeLabels';
import { StartupCutNotice } from './StartupCutNotice';
import { JumpPaletteHost } from './JumpPaletteHost';
import { AdeWorkPane } from './AdeWorkPane';
import { AdeAttemptView } from './AdeAttemptView';
import { AdeLegacyTaskView } from './AdeLegacyTaskView';
import { AdeInspector } from './AdeInspector';
import { AdeAttention } from './AdeAttention';
import { AdeCompare, AdeChangesPane } from './AdeCompare';
import { AdeMap } from './AdeMap';
import { AdeHostsPane, AdeHostDetail, AdeIntegrationsPane, useHosts } from './AdeHosts';
import { AdeNewWork } from './AdeNewWork';
import { taskIdOfAttempt } from './adeView';
import './ade.css';

// El centro es el intento. Atención, Comparar y Mapa se abren desde donde se piden (la fila de
// Atención en Trabajo, el botón de Comparar del intento, el de Mapa en Trabajo) y vuelven con ←.
const VIEWS = { attention: 'Atención', compare: 'Comparar intentos', map: 'Mapa' };

function CenterNote({ text }) {
  return <div className="ade-center-note"><p className="x-dock-note">{text}</p></div>;
}

/** «Nueva tarea» o «Nuevo intento» (desde el intento elegido, o el último, de la tarea). */
function NewWork({ creating, coreModel, selection, project, active, onCancel, onCreated }) {
  const task = useCoreQuery('task_detail_v2', { task_id: selection.taskId }, { enabled: active && creating === 'attempt' && coreModel.vNext && Boolean(selection.taskId) });
  if (!project) return <CenterNote text="Abre un proyecto para crear tareas." />;
  if (creating === 'attempt') {
    if (!task.data) return <CenterNote text="Cargando la tarea…" />;
    const attempts = task.data.task?.attempts ?? [];
    const from = attempts.find((a) => a.id === selection.attemptId) ?? attempts.at(-1) ?? null;
    if (from) return <AdeNewWork projectId={project.id} projectName={project.name} task={task.data.task} fromAttempt={from} active={active} onCancel={onCancel} onCreated={onCreated} />;
  }
  return <AdeNewWork projectId={project.id} projectName={project.name} active={active} onCancel={onCancel} onCreated={onCreated} />;
}

export function AdeShell({ modeActive = true, leftOpen, rightOpen, drawerOpen, onCloseDrawer }) {
  const active = modeActive;
  const side = useWorkbenchStore((s) => s.adeSide);
  const sizes = useWorkbenchStore((s) => s.sizes);
  const selection = useWorkbenchStore((s) => s.adeSelection);
  const setAdeSelection = useWorkbenchStore((s) => s.setAdeSelection);
  const jumpPaletteOpen = useWorkbenchStore((s) => s.jumpPaletteOpen);
  const setJumpPaletteOpen = useWorkbenchStore((s) => s.setJumpPaletteOpen);
  const coreModel = useCoreModel({ active });
  const [tab, setTab] = useState('attempt');
  const [creating, setCreating] = useState(null); // null | 'task' | 'attempt'
  const [attentionFocus, setAttentionFocus] = useState(null);
  const host = useWorkbenchStore((s) => s.adeHostId);
  const setHost = useWorkbenchStore((s) => s.setAdeHostId);
  const hostDirectory = useHosts(active && (side === 'hosts' || side === 'files'));
  const [mapProject, setMapProject] = useState(null);
  const [navNotice, setNavNotice] = useState(null);
  // Comparar enseña en el lateral los archivos que tocan los intentos (tablero «Comparar»);
  // al salir, el lateral vuelve a Trabajo si fue Comparar quien lo cambió.
  const sideByCompare = useRef(false);
  useEffect(() => {
    const store = useWorkbenchStore.getState();
    if (tab === 'compare' && store.adeSide === 'work') { sideByCompare.current = true; useWorkbenchStore.setState({ adeSide: 'changes' }); }
    if (tab !== 'compare' && sideByCompare.current) { sideByCompare.current = false; if (store.adeSide === 'changes') useWorkbenchStore.setState({ adeSide: 'work' }); }
  }, [tab]);

  const overview = useCoreQuery('projects_overview', { archived: 'exclude' }, { enabled: active, pollMs: 15000 });
  const attentionQuery = useCoreQuery('attention_list', {}, { enabled: active, pollMs: 5000 });
  const attention = useMemo(() => attentionQuery.data?.items ?? [], [attentionQuery.data]);
  const projects = useMemo(() => overview.data?.projects ?? [], [overview.data]);
  const project = projects.find((p) => p.id === selection.projectId) ?? null;
  const vNext = coreModel.vNext === true;

  // Lo guardado con la forma anterior se migra (o se invalida con aviso) en cuanto se sabe el modelo.
  const legacySelection = useRef(readLegacyAdeSelection());
  useEffect(() => {
    const result = migratePersistedSelection(legacySelection.current, coreModel);
    if (!result) return;
    legacySelection.current = null;
    setAdeSelection(result.selection);
    if (result.notice) setNavNotice(result.notice);
  }, [coreModel, setAdeSelection]);

  // Enlaces desde el móvil o desde el Editor («Abrir en el ADE»).
  useEffect(() => {
    const open = (event) => { setAdeSelection(event.detail); setTab('attempt'); setCreating(null); };
    window.addEventListener('lixbon-mobile-review-open', open);
    window.addEventListener('lixbon:ade-open', open);
    return () => { window.removeEventListener('lixbon-mobile-review-open', open); window.removeEventListener('lixbon:ade-open', open); };
  }, [setAdeSelection]);

  // En Archivos, abrir un archivo lleva al Editor, donde se lee y se edita.
  const peeked = useFileViewStore((s) => s.peekedPath);
  const lastPeek = useRef(peeked);
  useEffect(() => {
    if (active && side === 'files' && peeked && peeked !== lastPeek.current) useWorkbenchStore.getState().setMode('editor');
    lastPeek.current = peeked;
  }, [active, side, peeked]);

  const select = useCallback((next) => {
    setAdeSelection(next);
    setCreating(null);
    setTab((t) => (t === 'map' || t === 'attention' ? 'attempt' : t));
  }, [setAdeSelection]);
  const openTask = (taskId, projectId = selection.projectId) => select({ projectId, taskId, attemptId: null });
  const openAttempt = ({ taskId, attemptId, projectId }) => {
    const owner = projectId ?? attention.find((a) => a.target_id === attemptId)?.project_id ?? selection.projectId;
    setAdeSelection({ projectId: owner, taskId: taskId ?? taskIdOfAttempt(attemptId), attemptId: attemptId ?? null });
    setCreating(null);
    setTab('attempt');
  };
  const openAttention = (focus = null) => { setAttentionFocus(focus); setCreating(null); setTab('attention'); };

  // Jump Palette del ADE: selecciona IDs exactos, sin caer en otro destino.
  const jumpTo = (target) => {
    if (target.kind === 'project') { select({ projectId: target.projectId, taskId: null, attemptId: null }); return { ok: true }; }
    if (target.kind === 'task') { select({ projectId: target.projectId, taskId: target.taskId, attemptId: null }); return { ok: true }; }
    if (target.targetKind === 'attempt') { openAttempt({ attemptId: target.targetId, projectId: target.projectId }); return { ok: true }; }
    if (target.targetKind === 'task') { openTask(target.targetId, target.projectId); return { ok: true }; }
    return { ok: false, message: 'Este destino no se abre en el ADE.' };
  };

  const mapId = mapProject ?? selection.projectId ?? projects[0]?.id ?? null;
  const waiting = attention.length;
  const showHost = side === 'hosts' && tab === 'attempt' && !creating;

  const leftPane = {
    work: <AdeWorkPane active={active} coreModel={coreModel} selection={selection} onSelect={select} onOpenAttention={() => openAttention()} onOpenMap={() => { setCreating(null); setTab('map'); }} onNewTask={() => { setCreating('task'); setTab('attempt'); }} />,
    files: <AdeFilesPane project={project} selection={selection} active={active} directory={hostDirectory} hostId={host} onSelectHost={setHost} />,
    changes: <AdeChangesPane taskId={selection.taskId} active={active} />,
    hosts: <AdeHostsPane directory={hostDirectory} selected={host} onSelect={setHost} />,
    integrations: <AdeIntegrationsPane active={active} />,
  }[side] ?? null;

  let center;
  if (tab === 'attention') {
    center = <AdeAttention active={active} focus={attentionFocus} onOpenAttempt={openAttempt} />;
  } else if (tab === 'compare') {
    center = vNext
      ? <AdeCompare taskId={selection.taskId} active={active} onChoose={(attemptId) => openAttempt({ attemptId, taskId: selection.taskId })} />
      : <CenterNote text="Comparar intentos llega con el modelo Task/Attempt del Core." />;
  } else if (tab === 'map') {
    center = vNext
      ? <AdeMap projectId={mapId} selectedTaskId={selection.taskId} active={active} onOpenTask={(task) => openTask(task.id, task.project_id)} />
      : <CenterNote text="El Mapa llega con el modelo Task/Attempt del Core." />;
  } else if (showHost) {
    center = (
      <AdeHostDetail
        active={active}
        hostId={host}
        directory={hostDirectory}
        onOpenTask={(taskId, projectId) => { useWorkbenchStore.getState().showAdeSide('work'); openTask(taskId, projectId); }}
      />
    );
  } else if (creating) {
    center = (
      <NewWork
        creating={creating}
        coreModel={coreModel}
        selection={selection}
        project={project ?? projects[0] ?? null}
        active={active}
        onCancel={() => setCreating(null)}
        onCreated={(next) => select(next)}
      />
    );
  } else if (selection.taskId && vNext) {
    center = (
      <AdeAttemptView
        projectId={selection.projectId}
        projectName={project?.name ?? ''}
        taskId={selection.taskId}
        attemptId={selection.attemptId}
        coreModel={coreModel}
        active={active}
        attention={attention}
        onSelectAttempt={(attemptId) => setAdeSelection({ ...selection, attemptId })}
        onSelectTask={(taskId) => openTask(taskId)}
        onNewAttempt={() => setCreating('attempt')}
        onCompare={() => { setCreating(null); setTab('compare'); }}
      />
    );
  } else if (selection.taskId && coreModel.mode === 'legacy') {
    center = <AdeLegacyTaskView projectId={selection.projectId} projectName={project?.name ?? ''} taskId={selection.taskId} active={active} onSelectTask={(taskId) => openTask(taskId)} />;
  } else {
    center = (
      <div className="x-empty ade-empty">
        <span className="x-empty-t">{waiting ? `${waiting === 1 ? 'Una cosa espera' : `${waiting} cosas esperan`} tu decisión` : project ? `¿Qué hacemos en ${project.name}?` : 'Decidir, no vigilar'}</span>
        <span className="ds-cap">{waiting ? 'Ábrelas en Atención o elige una tarea a la izquierda.' : 'Elige una tarea a la izquierda o crea una nueva.'}</span>
        <span className="ade-actions">
          {waiting > 0 && <button type="button" className="x-btn x-pri" onClick={() => openAttention()}><Icono nombre="campana" size={15} />Ver Atención</button>}
          {projects.length > 0 && <button type="button" className="x-btn" onClick={() => setCreating('task')}><Icono nombre="nuevo" size={15} />Nueva tarea</button>}
        </span>
      </div>
    );
  }

  return (
    <div className="wb wb--orch ade" data-testid="ade-composition">
      <JumpPaletteHost open={jumpPaletteOpen && active} onClose={() => setJumpPaletteOpen(false)} onNavigate={jumpTo} />
      <Collapse open={leftOpen} size={sizes.adeSide + GAP}>
        <Panel id="ade-nav" className="ade-left">{leftPane}</Panel>
        <Gutter sizeKey="adeSide" />
      </Collapse>

      <Panel id="ade-workspace" className="wb__grow ade-center">
        {VIEWS[tab] && (
          <div className="x-ph ade-viewbar" data-testid="ade-viewbar">
            <button type="button" className="x-ib" aria-label="Volver al intento" title="Volver al intento" onClick={() => setTab('attempt')}><Icono nombre="volver" size={16} /></button>
            <span className="t">{VIEWS[tab]}</span>
            {tab === 'attention' && waiting > 0 && <span className="c-count c-count--attn">{waiting}</span>}
            <span className="x-vacio" />
            {tab === 'map' && projects.length > 1 && (
              <span className="c-seg ade-seg" role="radiogroup" aria-label="Proyecto del mapa">
                {projects.map((p) => <button key={p.id} type="button" role="radio" aria-checked={mapId === p.id} className={mapId === p.id ? 'on' : ''} onClick={() => setMapProject(p.id)}>{p.name}</button>)}
              </span>
            )}
          </div>
        )}
        {active && <StartupCutNotice storage={coreModel.storage ?? null} />}
        {navNotice && (
          <div className={`c-aviso c-aviso--${navNoticeCopy(navNotice).tone === 'error' ? 'err' : 'info'} ade-aviso ade-aviso--top`} role="status" data-testid="ade-nav-notice">
            <span className="ic"><Icono nombre="bombilla" size={18} /></span>
            <span>{navNoticeCopy(navNotice).text}</span>
            <span className="a"><button type="button" className="x-btn x-sm x-gho" onClick={() => setNavNotice(null)}>{COPY.cutDismiss}</button></span>
          </div>
        )}
        {overview.error && !overview.data && (
          <div className="c-aviso c-aviso--err ade-aviso ade-aviso--top" role="alert">
            <span className="ic"><Icono nombre="alerta" size={18} /></span>
            <span>No hay conexión con el Core: el ADE no puede leer el trabajo.</span>
            <span className="a"><button type="button" className="x-btn x-sm" onClick={overview.retry}>Reintentar</button></span>
          </div>
        )}
        {coreModel.mode === 'legacy' && tab === 'attempt' && !selection.taskId && !creating && (
          <div className="c-aviso c-aviso--info ade-aviso ade-aviso--top" role="status" data-testid="core-model-legacy">
            <span className="ic"><Icono nombre="bombilla" size={18} /></span>
            <span>Este Core aún sirve el modelo anterior: cada tarea es un solo intento, sin Comparar ni Mapa.</span>
          </div>
        )}
        <div className="ade-center-body">{center}</div>
      </Panel>

      <RightDock
        id="ade-inspector"
        sizeKey="inspector"
        className="x-insp ade-right"
        open={rightOpen && !creating}
        visible={active}
        keepMountedWhenHidden
        drawerBelow={INSPECTOR_MIN_WIDTH}
        drawerOpen={drawerOpen}
        onCloseDrawer={onCloseDrawer}
      >
        <AdeInspector
          projectId={selection.projectId}
          taskId={selection.taskId}
          attemptId={selection.attemptId}
          coreModel={coreModel}
          active={active}
          onOpenAttempt={({ taskId, attemptId }) => openAttempt({ taskId, attemptId })}
        />
      </RightDock>
    </div>
  );
}
