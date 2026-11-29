// ChangesPanel.jsx — panel derecho del modo Agente (tablero «IDE · Modo Agente»): los
// archivos que cambió el agente con su diff real contra el contenido previo (Aceptar,
// Revisar en el editor o Descartar), el contexto que leyó y los comandos que ejecutó.
import { useEffect, useMemo, useState } from 'react';
import { useChatStore } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { useFileViewStore } from '../store/fileViewStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useReviewStore, pendingChanges } from '../store/reviewStore';
import { readFileContent } from '../lib/tauri';
import { diffHunks, diffStats } from '../lib/lineDiff';
import { SpinRing } from '../components/Ring';
import { StatusIcon } from '../components/StatusIcon';
import { FileIcon } from '../editor/FileIcon';
import { IconCheck } from '../components/Icons';

const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();

const CONTEXT_TOOLS = { read_file: 'leer', outline: 'estructura', list_files: 'listar', find_files: 'buscar archivos', search: 'buscar', search_codebase: 'búsqueda semántica', fetch_url: 'web', web_search: 'web' };

function absOf(root, rel) {
  const sep = root.includes('\\') ? '\\' : '/';
  return root + sep + rel.replace(/\//g, sep);
}

function useTouchedFiles() {
  const messages = useChatStore((s) => s.messages);
  return useMemo(() => {
    const pending = pendingChanges(messages);
    const map = new Map();
    messages.forEach((m) => {
      const c = m.change;
      if (m.role !== 'tool' || !c?.path || m.ok === false || c.kind === 'command') return;
      const e = map.get(c.path) || { path: c.path, kind: c.kind, added: 0, removed: 0, reverted: true, accepted: false };
      if (!m.reverted) { e.added += c.added || 0; e.removed += c.removed || 0; e.reverted = false; }
      if (m.accepted) e.accepted = true;
      if (c.kind === 'create' || c.kind === 'delete') e.kind = c.kind;
      map.set(c.path, e);
    });
    return [...map.values()].map((e) => ({ ...e, pending: pending.get(e.path) }));
  }, [messages]);
}

function useCurrentText(abs, enabled) {
  const tabContent = useFileViewStore((s) => s.tabs.find((t) => t.path === abs && !t.loading)?.content);
  const [disk, setDisk] = useState(null);
  useEffect(() => {
    if (!enabled || tabContent !== undefined) return undefined;
    let alive = true;
    readFileContent(abs).then((t) => { if (alive) setDisk(t); }).catch(() => { if (alive) setDisk(''); });
    return () => { alive = false; };
  }, [abs, enabled, tabContent]);
  return tabContent !== undefined ? tabContent : disk;
}

function FileDiff({ root, entry }) {
  const abs = absOf(root, entry.path);
  const override = useReviewStore((s) => s.overrides[entry.path]);
  const current = useCurrentText(abs, !!entry.pending);
  const baseline = override !== undefined ? override : entry.pending?.baseline;
  const hunks = useMemo(() => (entry.pending && current != null ? diffHunks(baseline ?? '', current) : []), [entry.pending, baseline, current]);

  if (!entry.pending) {
    return <p className="x-dock-note">{entry.reverted ? 'Descartado.' : 'Cambios aceptados.'}</p>;
  }
  if (current == null) return <p className="x-dock-note"><SpinRing size={12} /></p>;
  if (!hunks.length) return <p className="x-dock-note">Sin diferencias con el archivo original.</p>;
  return (
    <div className="x-code x-changes-diff">
      {hunks.map((h, i) => (
        <div key={i} className="x-hunk">
          {h.oldLines.map((l, k) => <div key={`o${k}`} className="x-ln x-del"><span>{h.oldStart + k + 1}</span><span>{l}</span></div>)}
          {h.newLines.map((l, k) => <div key={`n${k}`} className="x-ln x-add"><span>{h.newStart + k + 1}</span><span>{l}</span></div>)}
        </div>
      ))}
    </div>
  );
}

function ChangesTab() {
  const files = useTouchedFiles();
  const root = useAppStore((s) => s.workspaceRoot);
  const [selected, setSelected] = useState(null);
  const current = files.find((c) => c.path === selected) || files.find((c) => c.pending) || files[0];
  const pendingFiles = files.filter((f) => f.pending);
  const totals = pendingFiles.reduce((a, c) => ({ added: a.added + c.added, removed: a.removed + c.removed }), { added: 0, removed: 0 });

  const revert = async (entry) => {
    const { revertTool, messages } = useChatStore.getState();
    const indices = pendingChanges(messages).get(entry.path)?.indices || [];
    for (const i of [...indices].reverse()) await revertTool(i);
    useReviewStore.getState().clearOverride(entry.path);
    await useFileViewStore.getState().syncFromDisk();
  };
  const accept = (entry) => {
    useChatStore.getState().acceptChanges(entry.path);
    useReviewStore.getState().clearOverride(entry.path);
  };
  const acceptAll = () => {
    useChatStore.getState().acceptChanges(null);
    useReviewStore.getState().clearAll();
  };
  const revertAll = async () => { for (const c of pendingFiles) await revert(c); };
  const openInEditor = (entry) => {
    useWorkbenchStore.getState().setMode('editor');
    useFileViewStore.getState().open(absOf(root, entry.path));
  };

  if (!files.length) return <p className="x-dock-note">Cuando el agente cree o edite archivos, aparecerán aquí con su diff.</p>;

  return (
    <>
      <div className="x-changes-list">
        {files.map((c) => (
          <button
            key={c.path}
            type="button"
            className={`x-row ${current?.path === c.path ? 'on' : ''} ${c.pending ? '' : 'x-row--done'}`}
            onClick={() => setSelected(c.path)}
            title={c.path}
          >
            {c.pending ? <FileIcon name={baseName(c.path)} size={18} /> : <StatusIcon status="done" size={15} />}
            <span className="x-tx">{baseName(c.path)}</span>
            <span className="x-r">
              {c.kind === 'create' && <span className="x-tag x-tag--ok">nuevo</span>}
              {c.kind === 'delete' && <span className="x-tag x-tag--err">borrado</span>}
              {c.pending && c.added > 0 && <span className="x-add">+{c.added}</span>}
              {c.pending && c.removed > 0 && <span className="x-del">−{c.removed}</span>}
            </span>
          </button>
        ))}
      </div>

      {current && <FileDiff key={`${current.path}:${current.pending?.indices.length || 0}`} root={root} entry={current} />}

      <div className="x-changes-actions">
        {current?.pending && <button type="button" className="x-btn x-pri" onClick={() => accept(current)}>Aceptar</button>}
        {current && current.kind !== 'delete' && !current.reverted && (
          <button type="button" className="x-btn" onClick={() => openInEditor(current)}>Revisar</button>
        )}
        {current?.pending && <button type="button" className="x-btn x-gho" onClick={() => revert(current)}>Descartar</button>}
      </div>
      {pendingFiles.length > 1 && (
        <div className="x-changes-actions x-changes-actions--all">
          <span className="x-changes-sum">{pendingFiles.length} por revisar · <span className="x-add">+{totals.added}</span> <span className="x-del">−{totals.removed}</span></span>
          <button type="button" className="x-btn x-sm" onClick={acceptAll}><IconCheck size={14} />Aceptar todo</button>
          <button type="button" className="x-btn x-gho x-sm" onClick={revertAll}>Descartar todo</button>
        </div>
      )}
    </>
  );
}

function ClaudeContext() {
  const info = useChatStore((s) => s.ccInfo);
  const ctx = useChatStore((s) => s.ccContext);
  const cost = useChatStore((s) => s.ccCost);
  const pct = Math.min(100, Math.round((ctx.used / ctx.window) * 100));
  return (
    <div className="ccctx">
      <div className="ccctx__row"><span>Contexto</span><span className="mono">{ctx.used.toLocaleString('es')} / {ctx.window.toLocaleString('es')} · {pct}%</span></div>
      <div className="ccctx__bar"><i style={{ width: `${pct}%` }} /></div>
      {info && (
        <>
          <div className="ccctx__row"><span>Modelo</span><span className="mono">{info.model}</span></div>
          <div className="ccctx__row"><span>Herramientas</span><span className="mono">{info.tools}</span></div>
          {info.mcp.length > 0 && <div className="ccctx__row"><span>MCP</span><span className="mono ccctx__mcp">{info.mcp.map((m) => `${m.name}${m.status === 'connected' ? '' : ` (${m.status})`}`).join(', ')}</span></div>}
          {cost > 0 && <div className="ccctx__row"><span>Coste de la sesión</span><span className="mono">{cost.toFixed(2)} US$</span></div>}
          <div className="ccctx__row"><span>Versión</span><span className="mono">{info.version}</span></div>
        </>
      )}
    </div>
  );
}

function ContextTab() {
  const messages = useChatStore((s) => s.messages);
  const isClaude = useChatStore((s) => s.engine === 'claude');
  const items = useMemo(() => {
    const seen = new Map();
    for (const m of messages) {
      if (m.role !== 'tool' || !CONTEXT_TOOLS[m.tool]) continue;
      const a = m.args || {};
      const label = a.path || a.query || a.pattern || a.url || a.glob || '.';
      const key = `${m.tool}:${label}`;
      const prev = seen.get(key);
      seen.set(key, { tool: m.tool, label, count: (prev?.count || 0) + 1, ok: m.ok !== false, pending: m.pending });
    }
    return [...seen.values()];
  }, [messages]);

  if (!items.length) {
    return (
      <>
        {isClaude && <ClaudeContext />}
        <p className="x-dock-note">Aquí verás los archivos que el agente lee y lo que busca para responder.</p>
      </>
    );
  }
  return (
    <div className="x-changes-list x-changes-scroll">
      {isClaude && <ClaudeContext />}
      {items.map((it) => (
        <div key={`${it.tool}:${it.label}`} className={`x-row x-ctxrow ${it.ok ? '' : 'is-failed'}`} title={it.label}>
          {it.tool === 'read_file' ? <FileIcon name={baseName(it.label)} size={18} /> : <StatusIcon status={it.ok ? 'done' : 'failed'} size={15} />}
          <span className="x-tx">{it.tool === 'read_file' ? baseName(it.label) : it.label}</span>
          <span className="x-r">{it.pending ? <SpinRing size={11} /> : `${CONTEXT_TOOLS[it.tool]}${it.count > 1 ? ` · ${it.count}` : ''}`}</span>
        </div>
      ))}
    </div>
  );
}

function TerminalTab() {
  const messages = useChatStore((s) => s.messages);
  const runs = useMemo(() => messages.filter((m) => m.role === 'tool' && m.tool === 'run_command'), [messages]);
  const [open, setOpen] = useState(null);
  if (!runs.length) return <p className="x-dock-note">Los comandos que ejecute el agente aparecerán aquí con su salida.</p>;
  return (
    <div className="x-changes-list x-changes-scroll">
      {runs.map((r, i) => (
        <div key={i} className="x-run">
          <button type="button" className="x-row" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
            {r.pending ? <StatusIcon status="active" size={15} /> : <StatusIcon status={r.ok === false ? 'failed' : 'done'} size={15} />}
            <span className="x-tx x-run-cmd">{r.args?.command}</span>
          </button>
          {open === i && r.full && <pre className="x-cmd x-run-out">{r.full}</pre>}
        </div>
      ))}
    </div>
  );
}

export function ChangesPanel() {
  const [tab, setTab] = useState('changes');
  const pending = useTouchedFiles().filter((f) => f.pending).length;
  const TABS = [
    { id: 'changes', label: 'Cambios', count: pending },
    { id: 'context', label: 'Contexto' },
    { id: 'terminal', label: 'Terminal' },
  ];
  return (
    <div className="changes">
      <div className="x-tabs" role="tablist" aria-label="Lo que hizo el agente">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`x-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}{t.count > 0 && <span className="c-count">{t.count}</span>}
          </button>
        ))}
      </div>
      {tab === 'changes' && <ChangesTab />}
      {tab === 'context' && <ContextTab />}
      {tab === 'terminal' && <TerminalTab />}
    </div>
  );
}
