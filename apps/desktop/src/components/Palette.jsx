// Palette.jsx — paleta del IDE (tablero «IDE · Paleta de comandos (Ctrl K)»).
// Una sola caja para archivos, agentes y comandos, agrupados. Ctrl P la abre solo
// con archivos y Ctrl Mayús P solo con comandos. Prefijos: > comandos, # archivos,
// @ símbolos del archivo abierto, ? preguntar al agente.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { listFiles } from '../lib/tauri';
import { allCommands, runCommand, onCommandsChanged } from '../lib/commands';
import { chordForCommand, prettyChord } from '../lib/keymap';
import { fuzzyScore } from '../lib/fuzzy';
import { extractSymbols } from '../lib/outline';
import { useFileViewStore } from '../store/fileViewStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useChatStore, useOpenSessions, useSessionsStore } from '../store/chatStore';
import { StatusIcon } from './StatusIcon';

const PREFIX = { '>': 'commands', '#': 'files', '@': 'symbols', '?': 'agent' };
const PLACEHOLDER = {
  all: 'Busca archivos, comandos o agentes',
  files: 'Busca un archivo por su nombre o su ruta',
  commands: 'Busca un comando',
};

/** Icono de un comando según su id: el objeto sobre el que actúa. */
function commandIcon(id) {
  if (id === 'workbench.toggleAgent') return 'panel-der';
  if (id === 'workbench.toggleTerminal') return 'panel-inf';
  if (id === 'workbench.toggleExplorer') return 'panel';
  if (id.startsWith('terminal.')) return 'terminal';
  if (id.startsWith('git.')) return 'git';
  if (id.startsWith('chat.') || id === 'mode.agent') return 'agente';
  if (id.startsWith('file.')) return 'archivo';
  if (id.startsWith('edit.')) return 'editar';
  if (id.startsWith('team.')) return 'equipo';
  if (id.startsWith('help.')) return 'libro';
  if (id.includes('settings') || id.includes('Settings')) return 'ajustes';
  if (id === 'mode.editor') return 'codigo';
  if (id === 'mode.design') return 'paleta';
  if (id === 'mode.git') return 'git';
  if (id === 'mode.orch' || id.startsWith('ade.')) return 'carriles';
  return 'comando';
}

/** Marca en negrita los caracteres que casan con la búsqueda (subsecuencia). */
function Highlight({ text, query }) {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return text;
  const out = [];
  let qi = 0;
  let run = '';
  let hit = false;
  const flush = () => {
    if (!run) return;
    out.push(hit ? <span key={out.length} className="x-hl">{run}</span> : run);
    run = '';
  };
  for (const ch of text) {
    const match = qi < q.length && ch.toLowerCase() === q[qi];
    if (match !== hit) { flush(); hit = match; }
    run += ch;
    if (match) qi += 1;
  }
  flush();
  return out;
}

const dirOf = (rel) => rel.replace(/[\\/][^\\/]*$/, '').replace(/\\/g, '/');

export function Palette({ scope = 'all', onClose }) {
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState(null);
  const [sel, setSel] = useState(0);
  const [, refresh] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const sessions = useOpenSessions();
  const activeTab = useFileViewStore((s) => s.tabs.find((t) => t.path === s.activePath && !t.virtual));

  useEffect(() => {
    inputRef.current?.focus();
    if (scope !== 'commands') listFiles().then(setFiles).catch(() => setFiles([]));
    return onCommandsChanged(() => refresh((n) => n + 1));
  }, [scope]);

  const raw = query.trim();
  const prefix = PREFIX[raw[0]] ? raw[0] : '';
  const kind = prefix ? PREFIX[prefix] : scope;
  const text = raw.slice(prefix ? 1 : 0).trim();
  const q = text.toLowerCase().replace(/\s+/g, '');

  const groups = useMemo(() => {
    const out = [];
    const rank = (items, key, limit) => (q
      ? items.map((it) => ({ it, s: fuzzyScore(key(it), q) })).filter((m) => m.s >= 0).sort((a, b) => b.s - a.s).slice(0, limit).map((m) => m.it)
      : items.slice(0, limit));

    if ((kind === 'all' && q) || kind === 'files') {
      const list = rank(files || [], (f) => f.rel, kind === 'files' ? 50 : 6);
      if (list.length) out.push({ title: 'Archivos', items: list.map((f) => ({
        key: `f:${f.path}`, icon: 'archivo-codigo', label: f.name, path: dirOf(f.rel),
        run: () => { useWorkbenchStore.getState().setMode('editor'); useFileViewStore.getState().open(f.path, f.name); },
      })) });
    }

    if (kind === 'symbols') {
      const symbols = activeTab ? extractSymbols(activeTab.name, activeTab.content) : [];
      const list = rank(symbols, (s) => s.name, 20);
      out.push({ title: 'Símbolos', items: list.length ? list.map((s) => ({
        key: `s:${s.line}:${s.name}`, icon: 'codigo', label: s.name, path: `${s.kind} · línea ${s.line}`,
        run: () => { useWorkbenchStore.getState().setMode('editor'); useFileViewStore.getState().revealLine(activeTab.path, s.line); },
      })) : [{ key: 'none', note: activeTab ? 'Ningún símbolo coincide' : 'Abre un archivo para buscar sus símbolos' }] });
    }

    if (kind === 'all') {
      const agents = [{
        key: 'a:new', icon: 'agente', label: 'Nueva tarea de agente', chord: prettyChord(chordForCommand('chat.newConversation')) || 'Ctrl N',
        run: () => { useWorkbenchStore.getState().setMode('agent'); useChatStore.getState().newConversation(); },
      }];
      rank(sessions.filter((s) => s.hasMessages && s.title), (s) => s.title, 4).forEach((s) => agents.push({
        key: `a:${s.key}`, status: s.waiting ? 'need' : s.streaming ? 'active' : null,
        icon: s.waiting || s.streaming ? null : 'chat', label: `Ir a «${s.title}»`,
        path: s.waiting ? 'te pide permiso' : s.streaming ? 'trabajando' : '',
        run: () => { useSessionsStore.getState().activate(s.key); useWorkbenchStore.getState().setMode('agent'); },
      }));
      const shown = q ? agents.filter((a) => a.key !== 'a:new' || fuzzyScore('nueva tarea de agente', q) >= 0) : agents;
      if (shown.length) out.push({ title: 'Agentes', items: shown });
    }

    if (kind === 'all' || kind === 'commands') {
      const cmds = allCommands().filter((c) => !c.when || c.when());
      const list = rank(cmds, (c) => `${c.title} ${c.category || ''} ${c.keywords || ''}`, kind === 'commands' ? 60 : q ? 5 : 4);
      if (list.length) out.push({ title: 'Comandos', items: list.map((c) => ({
        key: `c:${c.id}`, icon: commandIcon(c.id), label: c.title, chord: prettyChord(chordForCommand(c.id)),
        run: () => runCommand(c.id),
      })) });
    }

    if (q && (kind === 'all' || kind === 'agent')) {
      const more = [];
      if (kind === 'all') more.push({ key: 'x:text', icon: 'buscar', label: `Buscar «${text}» en el código`, chord: 'Ctrl Mayús F', run: () => useWorkbenchStore.getState().searchInProject(text) });
      more.push({ key: 'x:agent', icon: 'agente', label: `Preguntar al agente: «${text}»`, run: () => { useWorkbenchStore.getState().setMode('agent'); useChatStore.getState().send(text); } });
      out.push({ title: kind === 'agent' ? 'Agente' : 'Más', items: more });
    }
    return out;
  }, [kind, q, text, files, sessions, activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const flat = groups.flatMap((g) => g.items).filter((it) => !it.note);
  useEffect(() => setSel(0), [query]);
  useEffect(() => { listRef.current?.querySelector('.x-pi.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const pick = (item) => { if (!item) return; onClose(); item.run(); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(flat[sel]); }
  };

  let index = -1;
  return (
    <>
      <div className="x-scrim" onPointerDown={onClose} />
      <div className="x-pal" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <label className="x-pal-in">
          <Icono nombre="buscar" size={18} />
          <input
            ref={inputRef}
            className="x-pal-field"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKey}
            spellCheck={false}
            aria-label={PLACEHOLDER[scope]}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
          />
          <span className="x-pth x-pal-hint">{PLACEHOLDER[scope]}</span>
        </label>
        <div className="x-pal-list" id="palette-list" role="listbox" ref={listRef}>
          {groups.length === 0 && <div className="x-pal-b"><span className="x-pal-empty">{q ? 'Nada coincide con tu búsqueda' : 'Escribe para buscar'}</span></div>}
          {groups.map((g) => (
            <div key={g.title} className="x-pal-b" role="group" aria-label={g.title}>
              <span className="c-menu-l">{g.title}</span>
              {g.items.map((it) => {
                if (it.note) return <span key={it.key} className="x-pal-empty">{it.note}</span>;
                index += 1;
                const i = index;
                return (
                  <div
                    key={it.key}
                    role="option"
                    aria-selected={i === sel}
                    className={`x-pi ${i === sel ? 'on' : ''}`}
                    onPointerEnter={() => setSel(i)}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => pick(it)}
                  >
                    {it.status ? <StatusIcon status={it.status} size={18} /> : <Icono nombre={it.icon} size={18} />}
                    <span className="x-pi-t"><Highlight text={it.label} query={text} /></span>
                    {it.path && <span className="x-pth">{it.path}</span>}
                    {i === sel ? <span className="k">Enter</span> : it.chord && <span className="k">{it.chord}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
