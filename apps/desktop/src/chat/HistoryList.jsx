// HistoryList.jsx — conversaciones del IDE agrupadas por fecha, con la que
// está en curso arriba: buscar, abrir, renombrar, archivar y borrar.
// Lo no archivado se borra solo tras 14 días sin actividad: Claude Code en cc_sessions,
// Lixbon en el gateway al listar source=ide.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Popover } from '../components/Popover';
import { api } from '../lib/api';
import { showConfirm } from '../lib/confirm';
import { useChatStore, useOpenSessions, useSessionsStore, spawnSessionOf } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { claudeSessions, claudeDeleteSession, claudeArchiveSession } from '../lib/claudeCode';
import { StatusIcon } from '../components/StatusIcon';
import { codexTerm } from '../orch/codexterm/codexTermContract';
import { useCodexTermStore } from '../orch/codexterm/codexTermStore';
import { engineOf, ENGINE_IDS } from '../lib/engines';
import { IconPencil, IconTrash, IconSearch, IconArchive, IconChevronRight, IconChevronDown, IconDots } from '../components/Icons';
import { RunMark } from '../components/RunMark';

const FILTER_KEY = 'lixbon_hist_filter';
const FILTERS = [{ id: 'all', label: 'Todos' }, ...ENGINE_IDS.map((id) => ({ id, label: engineOf(id).short }))];
const engineKey = (c) => c.engine || 'lixbon';

function readFilter() {
  try {
    const saved = localStorage.getItem(FILTER_KEY);
    return FILTERS.some((f) => f.id === saved) ? saved : 'all';
  } catch { return 'all'; }
}

function relTime(iso) {
  if (!iso) return '';
  const secs = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (secs < 60) return 'ahora';
  if (secs < 3600) return `${Math.floor(secs / 60)} min`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} h`;
  return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

function groupOf(iso) {
  const d = new Date(iso || 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = (today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000;
  if (diff <= 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff < 7) return 'Esta semana';
  return 'Anteriores';
}

/** «…» de cada fila: renombrar (si se puede), archivar y eliminar. */
function RowMenu({ canRename, archived, onOpenChange, onRename, onArchive, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const set = useCallback((v) => { setOpen(v); onOpenChange(v); }, [onOpenChange]);
  const close = useCallback(() => set(false), [set]);
  const pick = (fn) => () => { close(); fn(); };
  return (
    <span className="hist__acts">
      <button ref={ref} type="button" className={`x-ib ${open ? 'on' : ''}`} title="Más opciones" aria-label="Más opciones" aria-haspopup="menu" aria-expanded={open} onClick={() => set(!open)}>
        <IconDots size={15} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} align="right" className="menu">
        {canRename && <button type="button" className="menu__item" onClick={pick(onRename)}><IconPencil size={16} /><span className="menu__main">Renombrar</span></button>}
        <button type="button" className="menu__item" onClick={pick(onArchive)}><IconArchive size={16} /><span className="menu__main">{archived ? 'Desarchivar' : 'Archivar'}</span></button>
        <button type="button" className="menu__item menu__item--danger" onClick={pick(onDelete)}><IconTrash size={16} /><span className="menu__main">Eliminar</span></button>
      </Popover>
    </span>
  );
}

export function HistoryList() {
  const { loadConversation, conversationId, conversationTitle, streaming } = useChatStore();
  const [items, setItems] = useState(null);
  const [ccItems, setCcItems] = useState([]);
  const [codexItems, setCodexItems] = useState([]);
  const [filter, setFilter] = useState(readFilter);
  const codexTabs = useCodexTermStore((s) => s.tabs.length);
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState(null);
  const [menuId, setMenuId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [error, setError] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const open = useOpenSessions();
  const running = open.filter((o) => o.streaming || o.waiting || (!o.active && !o.seen && o.hasMessages));
  const runningKey = running.map((o) => `${o.key}:${o.streaming}:${o.conversationId}`).join('|');

  const fetchList = async (q = '') => {
    const base = `/api/conversations?source=ide&limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`;
    try {
      const [recent, archived] = await Promise.all([api.get(`${base}&archived=false`), api.get(`${base}&archived=true`)]);
      // Un gateway sin `archived` ignora el filtro y devuelve lo mismo en ambas: el filtro evita duplicados.
      setItems([...(recent.conversations || []).filter((c) => !c.archived), ...(archived.conversations || []).filter((c) => c.archived)]);
    } catch {
      setItems([]);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => fetchList(query.trim()), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [query, conversationId, conversationTitle, streaming, runningKey]);

  useEffect(() => {
    if (!workspaceRoot) { setCcItems([]); return; }
    claudeSessions(workspaceRoot)
      .then((list) => setCcItems(list.map((s) => ({ id: s.id, title: s.title, updated_at: new Date(s.updated_ms).toISOString(), engine: 'claude', archived: s.archived }))))
      .catch(() => setCcItems([]));
  }, [workspaceRoot, conversationId, streaming, runningKey]);

  useEffect(() => {
    if (!workspaceRoot) { setCodexItems([]); return undefined; }
    let alive = true;
    codexTerm.sessions({ cwd: workspaceRoot }).then((list) => {
      if (alive) setCodexItems(list.map((s) => ({ id: s.id, title: s.title, updated_at: new Date(s.updated_ms).toISOString(), engine: 'codex', cwd: s.cwd, model: s.model })));
    });
    return () => { alive = false; };
  }, [workspaceRoot, codexTabs]);

  const chooseFilter = (id) => {
    setFilter(id);
    try { localStorage.setItem(FILTER_KEY, id); } catch { /* sin almacenamiento: vale por esta sesión */ }
  };

  const groups = useMemo(() => {
    const out = [];
    const liveIds = new Set(running.map((o) => o.conversationId).filter(Boolean));
    if (running.length) {
      out.push({
        label: running.length > 1 ? `En curso · ${running.length} agentes` : 'En curso',
        items: running.map((o) => ({ id: o.conversationId || o.key, key: o.key, title: o.title, live: true, streaming: o.streaming, waiting: o.waiting })),
      });
    }
    const q = query.trim().toLowerCase();
    // Todo junto por defecto; el filtro deja solo un agente y cada fila lleva la marca del suyo.
    const match = (c) => !q || (c.title || '').toLowerCase().includes(q);
    const lists = { lixbon: items || [], claude: ccItems.filter(match), codex: codexItems.filter(match) };
    const pool = (filter === 'all' ? ENGINE_IDS : [filter]).flatMap((id) => (lists[id] || []).map((c) => ({ ...c, engine: id })));
    const all = [...pool]
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    const archived = [];
    for (const c of all) {
      if (liveIds.has(c.id)) continue;
      if (c.archived) { archived.push(c); continue; }
      const label = groupOf(c.updated_at);
      const g = out.find((x) => x.label === label) || (out.push({ label, items: [] }), out[out.length - 1]);
      g.items.push(c);
    }
    if (archived.length) out.push({ label: 'Archivadas', archived: true, items: archived });
    return out;
  }, [items, ccItems, codexItems, filter, query, runningKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = { all: (items?.length || 0) + ccItems.length + codexItems.length, lixbon: items?.length || 0, claude: ccItems.length, codex: codexItems.length };

  const openItem = async (c) => {
    if (c.live) { useSessionsStore.getState().activate(c.key); return; }
    if (engineKey(c) === 'codex') {
      useCodexTermStore.getState().openLauncher({ id: c.id, title: c.title, cwd: c.cwd, model: c.model });
      return;
    }
    setError('');
    const id = c.id;
    try {
      const cur = useChatStore.getState();
      const same = (cur.engine || 'lixbon') === (c.engine || 'lixbon');
      if (same) await loadConversation(id);
      else await spawnSessionOf(c.engine || 'lixbon').getState().loadConversation(id);
    } catch (e) { setError(`No se pudo abrir: ${e.message || e}`); }
  };

  const rename = async (id) => {
    const title = renameValue.trim();
    setRenamingId(null);
    if (!title) return;
    try {
      await api.patch(`/api/conversations/${id}`, { title });
      setItems((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
    } catch (e) {
      setError(`No se pudo renombrar: ${e.message}`);
    }
  };

  const remove = async (c) => {
    const claude = c.engine === 'claude';
    const { choice } = await showConfirm({
      title: claude ? 'Eliminar sesión' : 'Eliminar conversación',
      message: `«${c.title || 'Sin título'}» se borrará para siempre, ${claude ? 'también del historial de Claude Code en la terminal' : 'también en la web y el móvil'}.`,
      options: [{ id: 'yes', label: 'Eliminar', kind: 'danger' }, { id: 'cancel', label: 'Cancelar' }],
    });
    if (choice !== 'yes') return;
    try {
      if (claude) {
        await claudeDeleteSession(workspaceRoot, c.id);
        setCcItems((prev) => prev.filter((x) => x.id !== c.id));
      } else {
        await api.delete(`/api/conversations/${c.id}`);
        setItems((prev) => prev.filter((x) => x.id !== c.id));
      }
    } catch (e) {
      setError(`No se pudo eliminar: ${e.message || e}`);
    }
  };

  const toggleArchive = async (c) => {
    const flip = (prev) => prev.map((x) => (x.id === c.id ? { ...x, archived: !c.archived } : x));
    try {
      if (c.engine === 'claude') {
        await claudeArchiveSession(workspaceRoot, c.id, !c.archived);
        setCcItems(flip);
      } else {
        await (c.archived ? api.delete : api.post)(`/api/conversations/${c.id}/archive`);
        setItems(flip);
      }
    } catch (e) {
      setError(`No se pudo archivar: ${e.message || e}`);
    }
  };

  return (
    <div className="hist">
      <label className="x-search">
        <IconSearch size={15} />
        <input value={query} placeholder="Buscar conversaciones" aria-label="Buscar conversaciones" spellCheck={false} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} />
      </label>
      <div className="c-tabs x-hist-filters" role="group" aria-label="Filtrar por agente">
        {FILTERS.map((f) => {
          const Mark = f.id === 'all' ? null : engineOf(f.id).Mark;
          return (
            <button
              key={f.id}
              type="button"
              className={`c-tab ${filter === f.id ? 'on' : ''}`}
              aria-pressed={filter === f.id}
              aria-label={f.id === 'all' ? 'Todos los agentes' : engineOf(f.id).label}
              title={`${f.id === 'all' ? 'Todos' : engineOf(f.id).label}${counts[f.id] > 0 ? ` · ${counts[f.id]}` : ''}`}
              data-testid={`hist-filter-${f.id}`}
              onClick={() => chooseFilter(f.id)}
            >
              {Mark ? <Mark size={20} /> : f.label}
            </button>
          );
        })}
      </div>
      {error && <span className="x-hist-error">{error}</span>}

      <div className="hist__list">
        {items === null && [0, 1, 2].map((i) => <span key={i} className="skeleton hist__skeleton" />)}
        {items && groups.length === 0 && <span className="x-hist-empty">{query ? 'Sin resultados.' : 'Aún no tienes conversaciones.'}</span>}
        {groups.map((g) => (
          <section key={g.label} className="hist__group">
            {g.archived ? (
              <button type="button" className="x-lbl x-lbl--toggle" onClick={() => setShowArchived((v) => !v)} aria-expanded={showArchived}>
                <span>{g.label} · {g.items.length}</span>
                {showArchived ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              </button>
            ) : (
              <span className="x-lbl">{g.label}</span>
            )}
            {(!g.archived || showArchived) && g.items.map((c) => (
              <div key={c.key || c.id} className={`x-row2 hist__item ${(c.key ? open.find((o) => o.key === c.key)?.active : c.id === conversationId) ? 'on' : ''} ${menuId === c.id ? 'is-menu' : ''} ${c.live || engineKey(c) === 'codex' ? 'hist__item--static' : ''}`}>
                {renamingId === c.id ? (
                  <input
                    className="hist__rename"
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={() => rename(c.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') rename(c.id); if (e.key === 'Escape') setRenamingId(null); }}
                  />
                ) : (
                  <button type="button" className="x-hist-btn" onClick={() => openItem(c)} title={`${c.title || 'Nueva conversación'}${c.live ? '' : ` · ${engineOf(engineKey(c)).label} · ${relTime(c.updated_at)}`}`}>
                    {(() => {
                      const eng = c.live ? (open.find((o) => o.key === c.key)?.engine || 'lixbon') : engineKey(c);
                      const Mark = engineOf(eng).Mark;
                      // Lo vivo dice qué pasa con el icono de estado; el historial, de qué agente es.
                      const status = c.waiting ? 'permission' : null;
                      const run = c.streaming ? 'progress' : c.live ? 'done' : null;
                      return (
                        <>
                          <span className="x-hist-ic" title={status ? undefined : engineOf(eng).label}>{status ? <StatusIcon status={status} size={18} /> : <Mark size={18} />}</span>
                          <span className="x-hist-t">
                            <span className="x-tt">{c.title || 'Nueva conversación'}</span>
                          </span>
                          {run && <RunMark state={run} size={18} />}
                        </>
                      );
                    })()}
                  </button>
                )}
                {!c.live && renamingId !== c.id && engineKey(c) !== 'codex' && (
                  <RowMenu
                    canRename={c.engine !== 'claude'}
                    archived={!!c.archived}
                    onOpenChange={(v) => setMenuId(v ? c.id : null)}
                    onRename={() => { setRenamingId(c.id); setRenameValue(c.title || ''); }}
                    onArchive={() => toggleArchive(c)}
                    onDelete={() => remove(c)}
                  />
                )}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
