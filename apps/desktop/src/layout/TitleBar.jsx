// TitleBar.jsx — barra de ventana propia (decorations: false), opción A del lienzo «Barra superior
// del IDE · opciones» (2026-11-28): logo · proyecto y rama | modos como iconos, el activo con su
// nombre | Paneles (un menú con los tres) · equipo · cuenta · controles de ventana. Sin buscador:
// Ctrl K abre la paleta. En modo minimal (sin sesión) solo el logo y los controles.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useRemoteStore } from '../store/remoteStore';
import { useGitStore } from '../store/gitStore';
import { useWorkbenchStore, selectSidePanels, selectRightDrawer } from '../store/workbenchStore';
import { useOrchStore } from '../store/orchStore';
import { usePendingSpawnsStore } from '../orch/spawn/pendingSpawnsStore';
import { useAttentionTotals } from '../orch/useAttention';
import { pickDirectory } from '../lib/tauri';
import { chordForCommand, prettyChord } from '../lib/keymap';
import { useIsCompact, useNarrowerThan, INSPECTOR_MIN_WIDTH } from '../lib/frameSize';
import { LogoMark } from '../components/Logo';
import { Popover } from '../components/Popover';
import { TeamButton } from './TeamButton';
import { AccountMenu } from './AccountMenu';
import { AppMenu } from './AppMenu';
import { WindowControls } from './WindowControls';
import { IconFolderOpen, IconDevice, IconCheck } from '../components/Icons';
import {
  IconModeAgent, IconModeEditor, IconModeDesign, IconModeGit, IconModeOrch,
  IconPanelLeft, IconPanelBottom, IconPanelRight,
} from '../components/IdeIcons';

// Cinco modos, siempre en este orden. Bajo 1100 px solo queda el icono (el nombre sale
// en el tooltip).
const MODE_TABS = [
  { id: 'agent', label: 'Agente', Icon: IconModeAgent },
  { id: 'editor', label: 'Editor', Icon: IconModeEditor },
  { id: 'design', label: 'Diseño', Icon: IconModeDesign },
  { id: 'git', label: 'Git', Icon: IconModeGit },
  { id: 'orch', label: 'ADE', Icon: IconModeOrch },
];

const baseName = (p) => (p ? p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '');

// Vistas del modo Git que ofrece el menú del botón: las locales y las de GitHub.
const GIT_MENU = [
  { label: 'Local', items: [['diff', 'Cambios'], ['history', 'Historial'], ['branches', 'Ramas']] },
  { label: 'GitHub', items: [['pr', 'Pull requests'], ['actions', 'Actions']] },
];

/** Menú del botón Git (clic derecho, o clic estando ya en Git): salta a una de sus vistas. */
function GitModeMenu({ anchorRef, open, onClose }) {
  const gitTab = useWorkbenchStore((s) => s.gitTab);
  const mode = useWorkbenchStore((s) => s.mode);
  const choose = (id) => {
    onClose();
    useWorkbenchStore.getState().setMode('git');
    useWorkbenchStore.getState().setGitTab(id);
  };
  return (
    <Popover anchorRef={anchorRef} open={open} onClose={onClose} className="menu">
      {GIT_MENU.map((group, i) => (
        <div key={group.label} role="group" aria-label={group.label}>
          {i > 0 && <div className="menu__sep" />}
          <div className="menu__label">{group.label}</div>
          {group.items.map(([id, label]) => (
            <button key={id} type="button" role="menuitem" className={`menu__item ${mode === 'git' && gitTab === id ? 'is-current' : ''}`} onClick={() => choose(id)}>
              <span className="menu__main">{label}</span>
            </button>
          ))}
        </div>
      ))}
    </Popover>
  );
}

function ModeSwitch() {
  const mode = useWorkbenchStore((s) => s.mode);
  const setMode = useWorkbenchStore((s) => s.setMode);
  const gitRef = useRef(null);
  const [gitMenu, setGitMenu] = useState(false);
  const closeGitMenu = useCallback(() => setGitMenu(false), []);
  const orchOn = useOrchStore((s) => !!s.snap?.settings?.enabled);
  const attention = useAttentionTotals();
  useEffect(() => { useOrchStore.getState().init(); }, []);
  useEffect(() => { if (orchOn) usePendingSpawnsStore.getState().start(); }, [orchOn]);
  // El ADE es experimental: su modo solo aparece si está activado.
  const tabs = orchOn || mode === 'orch' ? MODE_TABS : MODE_TABS.filter((t) => t.id !== 'orch');
  return (
    <nav className="x-modes" aria-label="Modos">
      {tabs.map(({ id, label, Icon }) => {
        const chord = prettyChord(chordForCommand(`mode.${id}`));
        const waiting = id === 'orch' && attention.total > 0;
        const isGit = id === 'git';
        return (
          <button
            key={id}
            ref={isGit ? gitRef : undefined}
            type="button"
            className={mode === id ? 'on' : ''}
            onClick={() => (isGit && mode === 'git' ? setGitMenu((v) => !v) : setMode(id))}
            onContextMenu={isGit ? (e) => { e.preventDefault(); setGitMenu(true); } : undefined}
            aria-haspopup={isGit ? 'menu' : undefined}
            aria-expanded={isGit ? gitMenu : undefined}
            aria-current={mode === id ? 'page' : undefined}
            aria-label={label}
            title={[label, chord, waiting && `${attention.total} esperan tu decisión`].filter(Boolean).join(' · ')}
          >
            <Icon size={20} filled={mode === id} />
            <span className="x-ml">{label}</span>
            {waiting && <i className="x-modes-dot" aria-label={`${attention.total} esperan tu decisión`} />}
          </button>
        );
      })}
      <GitModeMenu anchorRef={gitRef} open={gitMenu} onClose={closeGitMenu} />
    </nav>
  );
}

function ProjectMenu() {
  const { workspaceRoot, recentFolders, openWorkspace } = useAppStore();
  const branch = useGitStore((s) => (s.isRepo ? s.branch : null));
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);

  const choose = async (path) => {
    close();
    if (path) await openWorkspace(path).catch(() => {});
  };
  const browse = async () => {
    close();
    const dir = await pickDirectory({ title: 'Abrir carpeta' });
    if (dir) await openWorkspace(dir).catch(() => {});
  };

  return (
    <>
      <button ref={ref} type="button" className={`x-ws ${open ? 'on' : ''}`} onClick={() => setOpen((v) => !v)} title={workspaceRoot || 'Abrir una carpeta'} aria-haspopup="menu" aria-expanded={open}>
        {baseName(workspaceRoot) || 'Sin carpeta'}
        {branch && <span className="x-m">{branch}</span>}

      </button>
      <Popover anchorRef={ref} open={open} onClose={close} className="menu">
        <div className="menu__label">Recientes</div>
        {recentFolders.length === 0 && <div className="menu__empty">Todavía no hay carpetas recientes</div>}
        {recentFolders.map((p) => (
          <button key={p} className={`menu__item ${p === workspaceRoot ? 'is-current' : ''}`} onClick={() => choose(p)} title={p}>
            <span className="menu__main">{baseName(p)}</span>
            <span className="menu__hint">{p}</span>
          </button>
        ))}
        <div className="menu__sep" />
        <button className="menu__item" onClick={browse}>
          <IconFolderOpen size={18} />
          <span className="menu__main">Abrir carpeta…</span>
          <span className="menu__kbd">Ctrl O</span>
        </button>
      </Popover>
    </>
  );
}

// Lo que abre el botón derecho depende del modo: en Agente son los cambios,
// en el resto es el agente de la conversación activa.
const RIGHT_TITLE = { agent: 'Cambios', editor: 'Agente', design: 'Agente', git: 'Pull request', orch: 'Agente' };

// Los tres paneles en un solo menú (opción A): izquierdo, inferior (solo en el Editor) y derecho, con
// sus atajos. El botón se ve encendido si hay alguno abierto.
function PanelsMenu() {
  const mode = useWorkbenchStore((s) => s.mode);
  const orchView = useWorkbenchStore((s) => s.orchView);
  const { left, right } = useWorkbenchStore(useShallow(selectSidePanels));
  const toggleSide = useWorkbenchStore((s) => s.toggleSide);
  const toggleAgent = useWorkbenchStore((s) => s.toggleAgent);
  const terminalOpen = useAppStore((s) => s.panels.terminal);
  const toggleTerminal = useAppStore((s) => s.toggleTerminal);
  const inEditor = mode === 'editor';
  // Con la ventana estrecha el panel derecho es un cajón: el interruptor sigue siendo el mismo.
  const drawer = useWorkbenchStore(selectRightDrawer);
  const ade = mode === 'orch' && orchView === 'ade';
  const compact = useIsCompact();
  const narrow = useNarrowerThan(INSPECTOR_MIN_WIDTH);
  const rightOn = compact || (ade && narrow) ? drawer : right;
  const rightTitle = ade ? 'Inspector' : RIGHT_TITLE[mode] || 'Agente';
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const items = [
    { id: 'left', label: 'Panel izquierdo', kbd: 'Ctrl B', on: !!left, Icon: IconPanelLeft, run: toggleSide },
    { id: 'bottom', label: inEditor ? 'Panel inferior' : 'Panel inferior · solo en el Editor', kbd: 'Ctrl `', on: inEditor && !!terminalOpen, Icon: IconPanelBottom, run: toggleTerminal, disabled: !inEditor },
    { id: 'right', label: `Panel derecho · ${rightTitle}`, kbd: 'Ctrl Alt B', on: !!rightOn, Icon: IconPanelRight, run: toggleAgent },
  ];
  const any = items.some((i) => i.on);
  return (
    <>
      <button ref={ref} type="button" className={`x-ib ${open ? 'on' : ''}`} onClick={() => setOpen((v) => !v)} title="Paneles" aria-label="Paneles" aria-haspopup="menu" aria-expanded={open}>
        <IconPanelRight size={20} filled={any} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} align="right" className="menu x-panels-menu">
        {items.map(({ id, label, kbd, on, Icon, run, disabled }) => (
          <button key={id} type="button" role="menuitemcheckbox" aria-checked={on} className="menu__item" disabled={disabled} onClick={() => { run(); }}>
            <Icon size={18} filled={on} />
            <span className="menu__main">{label}</span>
            <span className="menu__kbd">{kbd}</span>
            <span className="x-panels-check">{on && <IconCheck size={16} />}</span>
          </button>
        ))}
      </Popover>
    </>
  );
}

export function TitleBar({ minimal = false }) {
  const remoteActive = useRemoteStore((s) => s.active);
  const openModal = useAppStore((s) => s.openModal);

  if (minimal) {
    return (
      <header className="x-tb x-tb--min" data-tauri-drag-region>
        <div className="x-tb-l" data-tauri-drag-region><LogoMark size={28} /></div>
        <div data-tauri-drag-region />
        <div className="x-tb-r" data-tauri-drag-region><WindowControls flat /></div>
      </header>
    );
  }

  // Tres zonas con los modos siempre en el centro geométrico: «lo que tengo» a la
  // izquierda, «lo que hago» en el medio y las herramientas de la ventana a la derecha.
  return (
    <header className="x-tb" data-tauri-drag-region>
      <div className="x-tb-l" data-tauri-drag-region>
        <AppMenu />
        <ProjectMenu />
      </div>
      <ModeSwitch />
      <div className="x-tb-r" data-tauri-drag-region>
        {remoteActive && (
          <button type="button" className="x-ib on" onClick={() => openModal('remote')} title="Sesión de control remoto activa" aria-label="Control remoto activo">
            <IconDevice size={20} />
          </button>
        )}
        <PanelsMenu />
        <TeamButton />
        <AccountMenu compact />
        <WindowControls flat />
      </div>
    </header>
  );
}
