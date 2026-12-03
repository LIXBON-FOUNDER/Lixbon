// BottomDock.jsx — panel inferior del editor (tablero «IDE · Editor con agente»):
// Problemas, Terminal y Salida. Cada problema lleva «Arreglar con el agente». El
// terminal sigue montado al cambiar de pestaña: sus PTY viven ahí.
import { useEffect, useMemo, useRef } from 'react';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useAppStore } from '../store/appStore';
import { useFileViewStore } from '../store/fileViewStore';
import { useChatStore } from '../store/chatStore';
import { useProblemsStore, problemCounts } from '../store/problemsStore';
import { useOutputStore, CHANNELS } from '../store/outputStore';
import { TerminalPanel, TerminalTabs } from './TerminalPanel';
import { LogoMark } from '../components/Logo';
import { StatusIcon } from '../components/StatusIcon';
import { Switch } from '../components/Switch';
import { IconX, IconRefresh, IconTrash } from '../components/Icons';

const baseName = (p) => (p || '').split(/[\\/]/).pop();

/** «Property 'stream' does not exist on type 'AgentState'» → los nombres entre comillas en código. */
function Message({ text }) {
  const parts = text.split(/(['‘’"`][^'‘’"`]{1,60}['‘’"`])/);
  return parts.map((part, i) => (i % 2 ? <span key={i} className="x-icode">{part.slice(1, -1)}</span> : part));
}

function fixWithAgent(p) {
  useWorkbenchStore.getState().setRightView('agent');
  useChatStore.getState().send(`Arregla este ${p.severity === 'error' ? 'error' : 'aviso'} en ${p.rel}:${p.line}:${p.col}${p.code ? ` (${p.code})` : ''}: ${p.message}`);
}

function Problems() {
  const { checker, problems, running, error, lastRun, detect } = useProblemsStore();
  const root = useAppStore((s) => s.workspaceRoot);
  const activePath = useFileViewStore((s) => s.activePath);
  useEffect(() => { detect(); }, [root, detect]);

  // Primero los errores y, dentro, los del archivo abierto.
  const sorted = useMemo(() => [...problems].sort((a, b) => (
    (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1)
    || (a.path === activePath ? 0 : 1) - (b.path === activePath ? 0 : 1)
    || a.rel.localeCompare(b.rel) || a.line - b.line
  )), [problems, activePath]);

  if (!checker) return <p className="x-dock-note">No hay comprobador para esta carpeta (tsconfig.json, Cargo.toml o pyproject.toml).</p>;
  if (error) return <pre className="x-dock-error">{error}</pre>;
  if (!problems.length) return <p className="x-dock-note">{running ? 'Comprobando…' : lastRun ? 'Sin problemas.' : 'Aún no se ha comprobado. Guarda un archivo o pulsa Comprobar.'}</p>;

  return (
    <div className="x-dock-list" role="list">
      {sorted.map((p, i) => (
        <div key={`${p.path}:${p.line}:${p.col}:${i}`} className="x-row x-prob" role="listitem">
          <button type="button" className="x-prob-go" onClick={() => useFileViewStore.getState().revealLine(p.path, p.line)} title={p.code ? `${p.code} · ${p.rel}` : p.rel}>
            <StatusIcon status={p.severity === 'error' ? 'failed' : 'need'} size={15} />
            <span className="x-tx"><Message text={p.message} /></span>
          </button>
          <span className="x-r">
            {p.path === activePath ? `${p.line}:${p.col}` : `${baseName(p.rel)} · ${p.line}:${p.col}`}
            <button type="button" className="x-btn x-sm x-prob-fix" onClick={() => fixWithAgent(p)}>
              <LogoMark size={13} />Arreglar con el agente
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

function Output() {
  const { logs, channel } = useOutputStore();
  const lines = logs[channel] || [];
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [lines.length, channel]);
  return (
    <div className="x-dock-out">
      {lines.length === 0 && <p className="x-dock-note">Nada todavía en {channel}.</p>}
      {lines.map((l, i) => (
        <div key={i} className={`x-out-line ${l.text.startsWith('$ ') ? 'is-cmd' : ''}`}><span className="x-out-time">{l.time}</span>{l.text}</div>
      ))}
      <span ref={endRef} />
    </div>
  );
}

/** Herramientas de la pestaña abierta, a la derecha de las pestañas. */
function DockTools({ tab }) {
  const { checker, running, auto, setAuto, run } = useProblemsStore();
  const { channel, setChannel, clear, unread } = useOutputStore();
  if (tab === 'terminal') return <TerminalTabs />;
  if (tab === 'problems' && checker) {
    return (
      <span className="x-dock-tools">
        <span className="x-dock-meta" title={checker.command}>{checker.label}</span>
        <Switch checked={auto} onChange={setAuto} label="Comprobar al guardar" />
        <span className="x-dock-meta">Al guardar</span>
        <button type="button" className="x-ib" onClick={run} disabled={running} title="Comprobar ahora" aria-label="Comprobar ahora"><IconRefresh size={15} className={running ? 'x-spin' : ''} /></button>
      </span>
    );
  }
  if (tab === 'output') {
    return (
      <span className="x-dock-tools">
        {CHANNELS.map((c) => (
          <button key={c} type="button" className={`x-tab x-tab--sm ${c === channel ? 'on' : ''}`} onClick={() => setChannel(c)}>
            {c}{unread[c] > 0 && c !== channel && <span className="x-dot" />}
          </button>
        ))}
        <button type="button" className="x-ib" onClick={() => clear(channel)} title="Limpiar" aria-label="Limpiar la salida"><IconTrash size={15} /></button>
      </span>
    );
  }
  return null;
}

export function BottomDock({ onClose }) {
  const tab = useWorkbenchStore((s) => s.dockTab);
  const setTab = useWorkbenchStore((s) => s.setDockTab);
  const { errors, warnings } = problemCounts(useProblemsStore((s) => s.problems));
  const unread = useOutputStore((s) => Object.values(s.unread).some((n) => n > 0));
  const TABS = [
    { id: 'problems', label: 'Problemas', count: errors + warnings, tone: errors ? 'danger' : 'warn' },
    { id: 'terminal', label: 'Terminal' },
    { id: 'output', label: 'Salida', dot: unread },
  ];

  return (
    <div className="x-dock">
      <div className="x-tabs" role="tablist" aria-label="Panel inferior">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`x-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.count > 0 && <span className={`c-count c-count--${t.tone}`}>{t.count}</span>}
            {t.dot && tab !== t.id && <span className="x-dot" />}
          </button>
        ))}
        <span className="x-vacio" />
        <DockTools tab={tab} />
        <button type="button" className="x-ib" onClick={onClose} title="Ocultar el panel inferior (Ctrl `)" aria-label="Ocultar el panel inferior"><IconX size={15} /></button>
      </div>
      <div className="x-dock-body">
        <div className="x-dock-term" style={{ display: tab === 'terminal' ? 'flex' : 'none' }}><TerminalPanel /></div>
        {tab === 'problems' && <Problems />}
        {tab === 'output' && <Output />}
      </div>
    </div>
  );
}
