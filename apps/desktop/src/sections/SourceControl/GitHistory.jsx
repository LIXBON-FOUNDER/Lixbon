// GitHistory.jsx — modo Git › Historial: el árbol de commits de todas las ramas en vertical, un
// carril y un color por rama (gitGraph.js), con sus ramas y etiquetas. Al elegir un commit se abre
// su diff; al pasar el cursor, crear una rama desde él o copiar su hash.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useGitStore } from '../../store/gitStore';
import { useAppStore } from '../../store/appStore';
import { layoutGraph } from '../../lib/gitGraph';
import { SpinRing } from '../../components/Ring';

const ROW = 44;
const LANE = 18;
const PAD = 14;
const x = (j) => PAD + j * LANE;
const lane = (k) => `var(--lane-${k ?? 0})`;

function curve(x1, y1, x2, y2) {
  if (x1 === x2) return `M${x1} ${y1}V${y2}`;
  const m = (y1 + y2) / 2;
  return `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`;
}

/** El trozo de árbol de una fila: lo que entra por arriba, el nodo y lo que baja a sus padres. */
function GraphCell({ row, width, head }) {
  const mid = ROW / 2;
  const { commit, col, before, beforeColors, after, afterColors, parentCols } = row;
  const paths = [];
  before.forEach((h, j) => {
    if (h == null) return;
    if (h === commit.hash) paths.push({ d: curve(x(j), 0, x(col), mid), c: beforeColors[j] });
    else {
      const k = after.indexOf(h);
      if (k >= 0) paths.push({ d: curve(x(j), 0, x(k), ROW), c: beforeColors[j] });
    }
  });
  parentCols.forEach((p) => paths.push({ d: curve(x(col), mid, x(p), ROW), c: p === col ? row.color : afterColors[p] }));
  return (
    <svg className="ggraph__svg" width={PAD * 2 + (width - 1) * LANE} height={ROW} aria-hidden="true">
      {paths.map((p, i) => <path key={i} d={p.d} stroke={lane(p.c)} />)}
      {head && <circle cx={x(col)} cy={mid} r={8.5} className="ggraph__head" stroke={lane(row.color)} />}
      <circle cx={x(col)} cy={mid} r={5.5} fill={lane(row.color)} className="ggraph__node" />
    </svg>
  );
}

const REF_ICON = { head: 'git', local: 'git', remote: 'globo', tag: 'enlace' };
function RefChip({ r }) {
  return (
    <span className={`gref gref--${r.kind}`} title={r.kind === 'remote' ? `Rama remota ${r.name}` : r.kind === 'tag' ? `Etiqueta ${r.name}` : r.kind === 'head' ? `${r.name} · la rama en la que estás` : `Rama ${r.name}`}>
      <Icono nombre={REF_ICON[r.kind]} size={12} />{r.name}
    </span>
  );
}

const fmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 60) return `hace ${Math.max(1, mins)} min`;
  if (mins < 60 * 24) return `hace ${Math.round(mins / 60)} h`;
  if (mins < 60 * 24 * 7) return `hace ${Math.round(mins / 1440)} d`;
  return fmt.format(d);
}

export function GitHistory({ onOpenCommit }) {
  const { graphLog, commitDiff, createBranch, branch } = useGitStore();
  const openDiff = useAppStore((s) => s.openDiff);
  const [commits, setCommits] = useState(null);
  const [selected, setSelected] = useState(null);
  const [naming, setNaming] = useState(null); // hash desde el que se crea una rama
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(() => graphLog().then(setCommits), [graphLog]);
  useEffect(() => { load(); }, [load, branch]);
  const { rows, width } = useMemo(() => layoutGraph(commits ?? []), [commits]);
  const headHash = commits?.find((c) => c.refs.some((r) => r.kind === 'head'))?.hash;

  const open = async (c) => {
    setSelected(c.hash);
    openDiff(`${c.short} · ${c.subject}`, await commitDiff(c.hash), { commit: c.hash });
    onOpenCommit?.();
  };
  const branchFrom = async (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const r = await createBranch(n, naming);
    setMsg(r.ok ? `Estás en la rama nueva ${n}.` : r.error);
    setNaming(null); setName('');
    load();
  };

  if (!commits) return <p className="x-dock-note"><SpinRing size={14} /> Leyendo el historial…</p>;
  if (!commits.length) return <p className="x-dock-note">Todavía no hay commits en este repositorio.</p>;

  return (
    <div className="ggraph" role="list" aria-label="Historial de commits">
      {msg && <p className="ggraph__msg" role="status">{msg}<button type="button" className="x-ib" aria-label="Cerrar el aviso" onClick={() => setMsg('')}><Icono nombre="cerrar" size={14} /></button></p>}
      {rows.map((row) => {
        const c = row.commit;
        return (
          <div key={c.hash} role="listitem" className={`ggraph__row ${selected === c.hash ? 'on' : ''}`}>
            <button type="button" className="ggraph__main" onClick={() => open(c)} title={`Ver los cambios de ${c.short}`}>
              <GraphCell row={row} width={width} head={c.hash === headHash} />
              <span className="ggraph__t">
                <span className="ggraph__subject">{c.subject}</span>
                {c.refs.slice(0, 2).map((r) => <RefChip key={r.kind + r.name} r={r} />)}
                {c.refs.length > 2 && <span className="gref gref--more" title={c.refs.slice(2).map((r) => r.name).join(', ')}>+{c.refs.length - 2}</span>}
              </span>
              <span className="ggraph__author">{c.author}</span>
              <span className="ggraph__date" title={c.date}>{when(c.date)}</span>
            </button>
            {naming === c.hash ? (
              <form className="ggraph__name" onSubmit={branchFrom}>
                <input autoFocus className="mono" value={name} placeholder="nombre-de-la-rama" spellCheck={false} onChange={(e) => setName(e.target.value.replace(/\s+/g, '-'))} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
                <button type="submit" className="x-btn x-pri x-sm" disabled={!name.trim()}>Crear</button>
              </form>
            ) : (
              <span className="ggraph__acts">
                {/* El hash solo al pasar: el asunto se queda con el ancho. */}
                <span className="ggraph__hash mono">{c.short}</span>
                <button type="button" className="x-ib" aria-label={`Crear una rama desde ${c.short}`} title="Crear una rama desde este commit" onClick={() => { setNaming(c.hash); setName(''); }}><Icono nombre="bifurcar" size={16} /></button>
                <button type="button" className="x-ib" aria-label={`Copiar el hash ${c.short}`} title="Copiar el hash" onClick={() => navigator.clipboard?.writeText(c.hash).catch(() => {})}><Icono nombre="copiar" size={16} /></button>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
