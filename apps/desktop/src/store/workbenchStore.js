// workbenchStore.js — distribución del IDE: modo activo (Agente, Editor,
// Diseño, Git), qué paneles están abiertos, sus tamaños y cuál tiene el foco.
import { create } from 'zustand';
import { isCompact, isNarrowerThan, INSPECTOR_MIN_WIDTH } from '../lib/frameSize';

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
};

export const MODES = ['agent', 'editor', 'design', 'git', 'orch'];
export const GIT_TABS = ['diff', 'history', 'branches', 'pr', 'actions'];
const GIT_PR_CLOSED_KEY = 'lx_git_pr_closed';
/** ¿Cerró la persona a mano el panel del pull request en Git? (el plegado automático no cuenta) */
export const readGitPrClosedByUser = () => read(GIT_PR_CLOSED_KEY, false) === true;

export const SIZE_LIMITS = {
  side: [180, 480],
  // Cada modo con su propio ancho: compartirlo hacía que Git o el ADE (con su mínimo propio)
  // no respondieran al encoger y que mover uno cambiara los otros.
  gitSide: [280, 560],
  adeSide: [280, 560],
  gitRight: [300, 640],
  designRight: [280, 560],
  agent: [320, 720],
  terminal: [110, 560],
  sessions: [200, 360],
  changes: [280, 560],
  // 320: por debajo, las cuatro pestañas del Inspector (Tarea… Autonomía) no caben.
  inspector: [320, 520],
};

const DEFAULT_SIZES = { side: 260, gitSide: 320, adeSide: 300, gitRight: 360, designRight: 340, agent: 360, terminal: 190, sessions: 248, changes: 360, inspector: 340 };

// Paneles laterales de los modos que no son el editor (el editor usa
// sideOpen/agentOpen). Todos tienen izquierdo y derecho: el derecho es el
// agente (en Agente son los cambios), siempre en el mismo sitio.
const DEFAULT_MODE_PANELS = {
  agent: { left: true, right: true },
  design: { left: true, right: true },
  git: { left: true, right: true },
  orch: { left: true, right: true, adeRight: true },
};

// Lo guardado se mezcla modo a modo: quien guardó { left } en Git antes de que
// existiera el panel derecho no se queda sin él.
const mergePanels = (saved) => Object.fromEntries(
  Object.entries(DEFAULT_MODE_PANELS).map(([mode, def]) => [mode, { ...def, ...(saved?.[mode] || {}) }]),
);

/** { left, right } del modo activo; el Orquestador comparte su navegador entre contextos. */
export const selectSidePanels = (s) => {
  if (s.mode === 'editor') return { left: s.sideOpen, right: s.agentOpen };
  const panels = s.modePanels[s.mode];
  if (s.mode === 'orch' && s.orchView === 'ade') {
    return { left: panels?.left ?? true, right: panels?.adeRight ?? true };
  }
  return panels;
};

/** El cajón del botón derecho es independiente entre Ejecuciones y ADE. */
/** El panel derecho sale como cajón: con la ventana estrecha, y el Inspector del ADE ya por debajo de 1300 px. */
export const rightIsDrawer = (s) => isCompact() || (s.mode === 'orch' && s.orchView === 'ade' && isNarrowerThan(INSPECTOR_MIN_WIDTH));
export const selectRightDrawer = (s) => (s.mode === 'orch' && s.orchView === 'ade' ? s.adeDrawer : s.drawer);

/**
 * Selección del ADE persistida (LXO-120): solo IDs durables del Core, nunca títulos ni rutas.
 * `v: 2` es la forma Task/Attempt; lo que no cumple la forma se descarta al leer (no se adivina).
 * `attemptId` solo aparece si hay Attempt: la forma F2 `{projectId, taskId}` no cambia.
 */
export const ADE_SELECTION_STORAGE_KEY = 'lx_ade_selection';
const durable = (value) => (typeof value === 'string' && value.trim() && value.length <= 200 ? value : null);

export function normalizeAdeSelection(selection) {
  const projectId = durable(selection?.projectId);
  const taskId = projectId ? durable(selection?.taskId) : null;
  const attemptId = taskId ? durable(selection?.attemptId) : null;
  // Un Attempt es siempre `<task>-a<n>` (migración 008): otro valor no es un Attempt de esa Task.
  const validAttempt = attemptId && attemptId.startsWith(`${taskId}-a`) && /^[1-9][0-9]*$/.test(attemptId.slice(taskId.length + 2));
  return validAttempt ? { projectId, taskId, attemptId } : { projectId, taskId };
}

/**
 * LXO-123 · Lo guardado con la forma F2 (sin `v` o `v: 1`) NO se lee como selección: se conserva en bruto para
 * que `cutoverNavigation.migratePersistedSelection` lo migre o lo invalide con aviso cuando se sepa el `core_model`.
 * `null` si no hay nada F2 pendiente.
 */
export function readLegacyAdeSelection() {
  const raw = read(ADE_SELECTION_STORAGE_KEY, null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw.v === undefined || raw.v === 1 ? raw : null;
}

export function readPersistedAdeSelection() {
  const raw = read(ADE_SELECTION_STORAGE_KEY, null);
  if (!raw || typeof raw !== 'object' || raw.v !== 2) return { projectId: null, taskId: null };
  return normalizeAdeSelection(raw);
}

const readOrchView = () => (read('lx_orch_view', 'ade') === 'ade' ? 'ade' : 'executions');
const ADE_HOST_KEY = 'lx_ade_host';
const normalizeAdeHost = (value) => typeof value === 'string' && value.trim() ? value : null;

export const useWorkbenchStore = create((set, get) => ({
  mode: read('lx_mode', 'editor'),
  // Preferencia de presentación interna; nunca cambia las selecciones operativas.
  orchView: readOrchView(),
  // La selección observacional usa IDs Core y sobrevive al desmontaje de Orquestador.
  adeSelection: readPersistedAdeSelection(),
  adeHostId: normalizeAdeHost(read(ADE_HOST_KEY, null)),
  adeDrawer: false,
  // Lateral del ADE que elige su barra de actividad: work | files | changes | hosts | integrations.
  adeSide: 'work',
  // Lateral de cada modo: su panel propio o uno común (files | search | extensions) sin salir del modo.
  modeSide: { design: 'layers', git: 'changes', agent: 'sessions' },
  // Jump Palette del ADE (LXO-102): abierta solo mientras AdeShell está montado; no se persiste.
  jumpPaletteOpen: false,
  sideOpen: read('lx_side_open', true),
  sideView: read('lx_side_view', 'files'), // 'files' | 'search' | 'extensions'
  agentOpen: read('lx_agent_open', true),
  rightView: 'agent', // Team ya no va en el panel derecho: sus chats están en la barra inferior
  modePanels: mergePanels(read('lx_mode_panels', {})),
  // Lo guardado se ajusta a los límites de hoy (un mínimo que sube no deja paneles por debajo).
  sizes: Object.fromEntries(Object.entries({ ...DEFAULT_SIZES, ...read('lx_sizes', {}) }).map(([k, v]) => {
    const [min, max] = SIZE_LIMITS[k] || [0, 4000];
    return [k, Math.min(max, Math.max(min, Number(v) || DEFAULT_SIZES[k] || min))];
  })),
  // Panel con foco: se eleva un peldaño. No se persiste.
  focus: 'agent',
  // Buscador de la barra de título (icono ↔ campo abierto).
  searchOpen: false,
  // Texto que el panel de búsqueda recoge al montarse (viene de la barra superior).
  pendingSearch: '',
  // Ajustes: ventana centrada sobre el modo activo (page === 'settings').
  page: null,
  // Panel derecho como cajón cuando la ventana es estrecha (no se persiste).
  drawer: false,
  settingsSection: 'profile',
  // Subpágina abierta dentro de la sección (p. ej. un servidor MCP o su archivo): Ajustes nunca
  // saca a la interfaz principal; se entra y se vuelve aquí dentro.
  settingsSub: null,

  dockTab: 'terminal', // 'terminal' | 'problems' | 'output'
  setDockTab: (dockTab) => set({ dockTab }),

  // Pestaña del modo Git. No se persiste: Git siempre se abre en «Cambios».
  gitTab: 'diff',
  setGitTab: (gitTab) => { if (GIT_TABS.includes(gitTab) && get().gitTab !== gitTab) set({ gitTab }); },

  // 15 px por defecto (2026-11-28: a 13 el código se leía muy pequeño). Quien tenía el 13 de
  // antes guardado pasa a 15 una vez; quien eligió otro tamaño lo conserva.
  editor: (() => {
    const saved = read('lx_editor', {});
    if (!saved.v2) { if (!saved.fontSize || saved.fontSize === 13) saved.fontSize = 15; saved.v2 = true; write('lx_editor', saved); }
    return { fontSize: 15, tabSize: 2, wordWrap: false, ...saved };
  })(),

  commitMsg: { engine: 'lixbon', lang: 'es', ...read('lx_commitmsg', {}) },

  design: { url: 'http://localhost:3000', device: 'mobile', landscape: false, zoom: 'fit', ...read('lx_design', {}) },

  openSettings: (section, sub = null) => set({ page: 'settings', settingsSection: section || get().settingsSection, settingsSub: sub }),
  closePage: () => set({ page: null, settingsSub: null }),
  setSettingsSection: (settingsSection) => set({ settingsSection, settingsSub: null }),
  openSettingsSub: (settingsSub) => set({ settingsSub }),
  settingsBack: () => set({ settingsSub: null }),

  closeDrawer: () => set({ drawer: false }),
  toggleDrawer: () => set({ drawer: !get().drawer }),
  closeAdeDrawer: () => set({ adeDrawer: false }),
  /** Barra de actividad del ADE: pulsar la vista abierta pliega el lateral; otra, lo abre con ella. */
  showAdeSide: (adeSide) => {
    const { modePanels } = get();
    const left = modePanels.orch?.left ?? true;
    if (get().adeSide === adeSide && left) { get().toggleModePanel('left'); return; }
    if (!left) get().toggleModePanel('left');
    set({ adeSide });
  },
  /** Barra de actividad en Diseño, Git y Agente: pulsar la vista abierta pliega el lateral; otra, lo abre con ella. */
  showModeSide: (view) => {
    const { mode, modeSide, modePanels } = get();
    if (!modeSide[mode]) return;
    const left = modePanels[mode]?.left ?? true;
    if (modeSide[mode] === view && left) { get().toggleModePanel('left'); return; }
    if (!left) get().toggleModePanel('left');
    set({ modeSide: { ...modeSide, [mode]: view } });
  },
  toggleAdeDrawer: () => set({ adeDrawer: !get().adeDrawer }),

  setOrchView: (orchView) => {
    if (orchView !== 'executions' && orchView !== 'ade') return;
    write('lx_orch_view', orchView);
    set({ orchView, ...(orchView === 'ade' ? {} : { jumpPaletteOpen: false }) });
  },

  setAdeSelection: (selection) => {
    const adeSelection = normalizeAdeSelection(selection);
    write(ADE_SELECTION_STORAGE_KEY, { v: 2, ...adeSelection });
    set({ adeSelection });
  },

  setAdeHostId: (hostId) => {
    const adeHostId = normalizeAdeHost(hostId);
    write(ADE_HOST_KEY, adeHostId);
    set({ adeHostId });
  },

  setJumpPaletteOpen: (open) => set({ jumpPaletteOpen: Boolean(open) }),

  setMode: (mode) => {
    if (!MODES.includes(mode)) return;
    write('lx_mode', mode);
    set({ page: null, drawer: false, adeDrawer: false, jumpPaletteOpen: mode === 'orch' ? get().jumpPaletteOpen : false, mode, focus: mode === 'agent' ? 'chat' : mode === 'design' ? 'canvas' : mode === 'git' ? 'diff' : mode === 'orch' ? (get().orchView === 'ade' ? 'ade-workspace' : 'orchmain') : get().focus });
  },

  setFocus: (focus) => { if (get().focus !== focus) set({ focus }); },

  toggleModePanel: (side) => {
    const { mode, modePanels, orchView } = get();
    if (side === 'right' && rightIsDrawer(get())) {
      if (mode === 'orch' && orchView === 'ade') get().toggleAdeDrawer();
      else get().toggleDrawer();
      return;
    }
    const cur = modePanels[mode];
    const key = mode === 'orch' && orchView === 'ade' && side === 'right' ? 'adeRight' : side;
    if (!cur || cur[key] === undefined) return;
    const next = { ...modePanels, [mode]: { ...cur, [key]: !cur[key] } };
    write('lx_mode_panels', next);
    // Cerrar a mano el panel del pull request se recuerda aparte: el plegado automático no cuenta.
    if (mode === 'git' && key === 'right') write(GIT_PR_CLOSED_KEY, !next.git.right);
    set({ modePanels: next });
  },

  /** Pliega o despliega un panel por una decisión automática: no se guarda como preferencia. */
  setModePanelAuto: (mode, side, value) => {
    const cur = get().modePanels[mode];
    if (!cur || cur[side] === undefined || cur[side] === !!value) return;
    set({ modePanels: { ...get().modePanels, [mode]: { ...cur, [side]: !!value } } });
  },

  toggleSide: () => {
    if (get().mode !== 'editor') { get().toggleModePanel('left'); return; }
    const sideOpen = !get().sideOpen;
    write('lx_side_open', sideOpen);
    set({ sideOpen });
  },

  showSide: (view) => {
    write('lx_side_view', view);
    write('lx_side_open', true);
    set({ sideView: view, sideOpen: true, focus: 'side' });
  },

  setRightView: (rightView) => {
    write('lx_right_view', rightView);
    write('lx_agent_open', true);
    set({ rightView, agentOpen: true, focus: 'agent' });
  },

  toggleAgent: () => {
    if (rightIsDrawer(get())) {
      if (get().mode === 'orch' && get().orchView === 'ade') get().toggleAdeDrawer();
      else get().toggleDrawer();
      return;
    }
    if (get().mode !== 'editor') { get().toggleModePanel('right'); return; }
    const agentOpen = !get().agentOpen;
    write('lx_agent_open', agentOpen);
    set({ agentOpen, focus: agentOpen ? 'agent' : get().focus });
  },

  setSize: (key, value) => {
    const [min, max] = SIZE_LIMITS[key] || [0, 4000];
    const sizes = { ...get().sizes, [key]: Math.round(Math.min(max, Math.max(min, value))) };
    set({ sizes });
  },
  persistSizes: () => write('lx_sizes', get().sizes),

  setSearchOpen: (searchOpen) => set({ searchOpen }),
  searchInProject: (text) => {
    set({ pendingSearch: text });
    get().setMode('editor');
    get().showSide('search');
  },
  takePendingSearch: () => {
    const text = get().pendingSearch;
    if (text) set({ pendingSearch: '' });
    return text;
  },

  setEditorOption: (key, value) => {
    const editor = { ...get().editor, [key]: value };
    write('lx_editor', editor);
    set({ editor });
  },

  setCommitMsgOption: (key, value) => {
    const commitMsg = { ...get().commitMsg, [key]: value };
    write('lx_commitmsg', commitMsg);
    set({ commitMsg });
  },

  setDesign: (patch) => {
    const design = { ...get().design, ...patch };
    write('lx_design', design);
    set({ design });
  },
}));
