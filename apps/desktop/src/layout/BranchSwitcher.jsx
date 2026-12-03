// BranchSwitcher.jsx — la rama en la barra inferior: al pulsarla se cambia de rama ahí mismo, sin ir
// al modo Git. Busca entre las locales y las remotas, crea una nueva desde la actual y enlaza a
// Git › Ramas para lo demás (fusionar, renombrar, borrar).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useGitStore } from '../store/gitStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { Popover } from '../components/Popover';
import { SpinRing } from '../components/Ring';

export function BranchSwitcher() {
  const { branch, ahead, behind, branchList, checkout, createBranch, trackBranch, changes } = useGitStore();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sel, setSel] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery(''); setError(''); setSel(0); setList(null);
    branchList().then(setList);
  }, [open, branchList]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    if (!list) return [];
    const locals = list.filter((b) => !b.remote);
    const tracked = new Set(locals.map((b) => b.upstream).filter(Boolean));
    const remotes = list.filter((b) => b.remote && !tracked.has(b.name));
    return [...locals, ...remotes].filter((b) => !q || b.name.toLowerCase().includes(q));
  }, [list, q]);
  const canCreate = q && !list?.some((b) => b.name.toLowerCase() === q);

  const run = async (key, fn) => {
    setBusy(key); setError('');
    const r = await fn();
    setBusy('');
    if (r.ok) setOpen(false); else setError(r.error);
  };
  const pick = (b) => {
    if (!b || b.current) { setOpen(false); return; }
    run(b.name, () => (b.remote ? trackBranch(b.name) : checkout(b.name)));
  };
  const create = () => run('new', () => createBranch(query.trim().replace(/\s+/g, '-')));
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[sel]) pick(rows[sel]); else if (canCreate) create(); }
  };

  return (
    <>
      <button ref={ref} type="button" className={`x-sbar-btn ${open ? 'is-open' : ''}`} onClick={() => setOpen((v) => !v)} title="Cambiar de rama" aria-haspopup="dialog" aria-expanded={open}>
        <Icono nombre="git" size={15} />
        {branch}
        {(ahead > 0 || behind > 0) && <span>{ahead > 0 ? `↑${ahead}` : ''}{behind > 0 ? ` ↓${behind}` : ''}</span>}
      </button>
      <Popover anchorRef={ref} open={open} onClose={() => setOpen(false)} below={false} className="menu brsw">
        <div className="brsw__search">
          <Icono nombre="buscar" size={15} />
          <input autoFocus value={query} placeholder="Busca o crea una rama" spellCheck={false} onChange={(e) => { setQuery(e.target.value); setSel(0); }} onKeyDown={onKey} aria-label="Buscar o crear una rama" />
        </div>
        {changes.length > 0 && <p className="brsw__note">Tus {changes.length} cambios sin commit viajan contigo si no chocan con la otra rama.</p>}
        <div className="brsw__list" role="listbox" aria-label="Ramas">
          {!list && <p className="brsw__note"><SpinRing size={13} /> Leyendo las ramas…</p>}
          {rows.map((b, i) => (
            <button key={b.name} type="button" role="option" aria-selected={i === sel} className={`menu__item brsw__row ${i === sel ? 'is-sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => pick(b)} disabled={!!busy}>
              <Icono nombre={b.remote ? 'globo' : 'git'} size={15} relleno={b.current} />
              <span className="menu__main mono">{b.name}</span>
              {busy === b.name ? <SpinRing size={13} /> : b.current ? <Icono nombre="hecho" size={15} /> : b.remote ? <span className="menu__hint">remota</span> : null}
            </button>
          ))}
          {list && !rows.length && !canCreate && <p className="brsw__note">Ninguna rama coincide.</p>}
        </div>
        {canCreate && (
          <button type="button" className="menu__item brsw__new" onClick={create} disabled={!!busy}>
            {busy === 'new' ? <SpinRing size={13} /> : <Icono nombre="mas" size={15} />}
            <span className="menu__main">Crear <b className="mono">{query.trim().replace(/\s+/g, '-')}</b> desde {branch}</span>
          </button>
        )}
        {error && <p className="brsw__note brsw__note--err" role="alert">{error}</p>}
        <div className="menu__sep" />
        <button type="button" className="menu__item" onClick={() => { setOpen(false); useWorkbenchStore.getState().setMode('git'); }}>
          <Icono nombre="git" size={15} />
          <span className="menu__main">Gestionar ramas en Git</span>
        </button>
      </Popover>
    </>
  );
}
