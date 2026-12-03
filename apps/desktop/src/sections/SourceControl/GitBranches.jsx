// GitBranches.jsx — modo Git › Ramas: las ramas locales y remotas con su último commit y cuánto
// van por delante o por detrás de la remota. Desde aquí se cambia de rama, se crea una (desde la
// actual o desde otra), se fusiona en la actual, se publica, se renombra y se borra.
import { useCallback, useEffect, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useGitStore } from '../../store/gitStore';
import { showConfirm } from '../../lib/confirm';
import { SpinRing } from '../../components/Ring';
import { Popover } from '../../components/Popover';
import { useRef } from 'react';

const fmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return `hace ${Math.max(1, mins)} min`;
  if (mins < 60 * 24) return `hace ${Math.round(mins / 60)} h`;
  if (mins < 60 * 24 * 7) return `hace ${Math.round(mins / 1440)} d`;
  return fmt.format(d);
}

function Track({ b }) {
  if (b.remote) return null;
  if (!b.upstream) return <span className="gbr__track" title="Solo existe en tu equipo">Sin publicar</span>;
  if (b.gone) return <span className="gbr__track gbr__track--warn" title={`${b.upstream} ya no existe en el remoto`}>Borrada en el remoto</span>;
  if (!b.ahead && !b.behind) return <span className="gbr__track" title={`Igual que ${b.upstream}`}>Al día</span>;
  return (
    <span className="gbr__track" title={`Respecto a ${b.upstream}`}>
      {b.ahead > 0 && <span><Icono nombre="flecha-arriba" size={12} />{b.ahead}</span>}
      {b.behind > 0 && <span><Icono nombre="flecha-abajo" size={12} />{b.behind}</span>}
    </span>
  );
}

function RowMenu({ b, current, onAction }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const pick = (a) => { setOpen(false); onAction(a, b); };
  return (
    <>
      <button ref={ref} type="button" className="x-ib" aria-label={`Más acciones de ${b.name}`} title="Más acciones" onClick={() => setOpen((v) => !v)}><Icono nombre="opciones" size={16} /></button>
      <Popover anchorRef={ref} open={open} onClose={() => setOpen(false)} className="menu">
        <button type="button" className="menu__item" onClick={() => pick('from')}><Icono nombre="bifurcar" size={15} />Crear una rama desde aquí</button>
        {!b.current && <button type="button" className="menu__item" onClick={() => pick('merge')}><Icono nombre="pull-request" size={15} />Fusionar en {current}</button>}
        {!b.remote && !b.upstream && <button type="button" className="menu__item" onClick={() => pick('publish')}><Icono nombre="subir" size={15} />Publicar en origin</button>}
        {!b.remote && <button type="button" className="menu__item" onClick={() => pick('rename')}><Icono nombre="editar" size={15} />Renombrar</button>}
        {!b.remote && !b.current && <><div className="menu__sep" /><button type="button" className="menu__item menu__item--danger" onClick={() => pick('delete')}><Icono nombre="borrar" size={15} />Borrar la rama</button></>}
      </Popover>
    </>
  );
}

export function GitBranches() {
  const { branchList, checkout, createBranch, renameBranch, deleteBranch, mergeBranch, publishBranch, trackBranch, branch, changes } = useGitStore();
  const [list, setList] = useState(null);
  const [filter, setFilter] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }

  const load = useCallback(() => branchList().then(setList), [branchList]);
  useEffect(() => { load(); }, [load, branch]);

  const run = async (key, fn, okText) => {
    setBusy(key);
    const r = await fn();
    setBusy('');
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
    load();
    return r;
  };

  const switchTo = (b) => (b.remote
    ? run(b.name, () => trackBranch(b.name), `Estás en ${b.name.replace(/^[^/]+\//, '')}, que sigue a ${b.name}.`)
    : run(b.name, () => checkout(b.name), `Estás en ${b.name}.`));

  const onAction = async (a, b) => {
    if (a === 'from') {
      const { choice, value } = await showConfirm({ title: 'Rama nueva', message: `Sale de ${b.name} y te cambias a ella.`, input: { value: '', placeholder: 'nombre-de-la-rama' }, options: [{ id: 'ok', label: 'Crear rama', kind: 'primary' }, { id: 'cancel', label: 'Cancelar' }] });
      const n = value?.trim().replace(/\s+/g, '-');
      if (choice === 'ok' && n) run(b.name, () => createBranch(n, b.name), `Estás en la rama nueva ${n}.`);
    } else if (a === 'merge') {
      const { choice } = await showConfirm({ title: `Fusionar ${b.name}`, message: `Trae los commits de ${b.name} a ${branch}. Si chocan, verás los conflictos en Cambios.`, options: [{ id: 'ok', label: 'Fusionar', kind: 'primary' }, { id: 'cancel', label: 'Cancelar' }] });
      if (choice === 'ok') run(b.name, () => mergeBranch(b.name), `${b.name} está fusionada en ${branch}.`);
    } else if (a === 'publish') {
      run(b.name, () => publishBranch(b.name), `${b.name} ya está en origin.`);
    } else if (a === 'rename') {
      const { choice, value } = await showConfirm({ title: 'Renombrar rama', message: `Nombre nuevo para ${b.name}.`, input: { value: b.name, placeholder: b.name }, options: [{ id: 'ok', label: 'Renombrar', kind: 'primary' }, { id: 'cancel', label: 'Cancelar' }] });
      const n = value?.trim().replace(/\s+/g, '-');
      if (choice === 'ok' && n && n !== b.name) run(b.name, () => renameBranch(b.name, n), `Ahora se llama ${n}.`);
    } else if (a === 'delete') {
      const { choice } = await showConfirm({ title: `Borrar ${b.name}`, message: 'Se borra en tu equipo, no en el remoto. Si tiene commits sin fusionar, git no te dejará salvo que lo fuerces.', options: [{ id: 'yes', label: 'Borrar', kind: 'danger' }, { id: 'force', label: 'Forzar el borrado' }, { id: 'cancel', label: 'Cancelar' }] });
      if (choice === 'yes' || choice === 'force') run(b.name, () => deleteBranch(b.name, choice === 'force'), `${b.name} se borró.`);
    }
  };

  const create = async (e) => {
    e.preventDefault();
    const n = newName.trim().replace(/\s+/g, '-');
    if (!n) return;
    const r = await run('new', () => createBranch(n), `Estás en la rama nueva ${n}.`);
    if (r.ok) setNewName('');
  };

  if (!list) return <p className="x-dock-note"><SpinRing size={14} /> Leyendo las ramas…</p>;
  const q = filter.trim().toLowerCase();
  const shown = list.filter((b) => !q || b.name.toLowerCase().includes(q));
  const locals = shown.filter((b) => !b.remote);
  const localNames = new Set(list.filter((b) => !b.remote).map((b) => b.upstream).filter(Boolean));
  const remotes = shown.filter((b) => b.remote && !localNames.has(b.name));

  const Row = (b) => (
    <div key={b.name} className={`gbr__row ${b.current ? 'on' : ''}`}>
      <span className="gbr__ic"><Icono nombre={b.remote ? 'globo' : 'git'} size={16} relleno={b.current} /></span>
      <span className="gbr__t">
        <span className="gbr__name mono">{b.name}{b.current && <span className="gbr__cur">Actual</span>}</span>
        <span className="gbr__sub"><span className="mono">{b.short}</span> · {b.subject || 'Sin mensaje'} · {when(b.date)}</span>
      </span>
      <Track b={b} />
      <span className="gbr__acts">
        {busy === b.name ? <SpinRing size={14} /> : !b.current && (
          <button type="button" className="x-btn x-sm" onClick={() => switchTo(b)} title={changes.length ? 'Tus cambios sin commit viajan contigo si no chocan' : undefined}>{b.remote ? 'Traer y cambiar' : 'Cambiar'}</button>
        )}
        <RowMenu b={b} current={branch} onAction={onAction} />
      </span>
    </div>
  );

  return (
    <div className="gbr">
      <div className="gbr__bar">
        <form className="gbr__new" onSubmit={create}>
          <span className="gbr__new-ic"><Icono nombre="bifurcar" size={16} /></span>
          <input className="mono" value={newName} placeholder={`Rama nueva desde ${branch || 'la actual'}`} spellCheck={false} onChange={(e) => setNewName(e.target.value)} aria-label="Nombre de la rama nueva" />
          <button type="submit" className="x-btn x-pri x-sm" disabled={!newName.trim() || busy === 'new'}>Crear rama</button>
        </form>
        <label className="gbr__filter">
          <Icono nombre="buscar" size={15} />
          <input value={filter} placeholder="Filtrar ramas" onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar ramas" />
        </label>
      </div>
      {msg && (
        <p className={`gbr__msg ${msg.ok ? '' : 'gbr__msg--err'}`} role="status">
          {msg.text}
          <button type="button" className="x-ib" aria-label="Cerrar el aviso" onClick={() => setMsg(null)}><Icono nombre="cerrar" size={14} /></button>
        </p>
      )}
      <div className="x-lbl">Locales · {locals.length}</div>
      <div className="gbr__list">{locals.map(Row)}{!locals.length && <p className="x-dock-note">Ninguna coincide.</p>}</div>
      {remotes.length > 0 && (
        <>
          <div className="x-lbl">Solo en el remoto · {remotes.length}</div>
          <div className="gbr__list">{remotes.map(Row)}</div>
        </>
      )}
    </div>
  );
}
