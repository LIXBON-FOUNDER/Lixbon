// DesignInspector.jsx — puente con la vista previa (a través del proxy que
// inyecta el inspector), el árbol de capas y el panel del elemento elegido.
import { useCallback, useEffect, useRef, useState } from 'react';
import { previewProxyStart, searchInFiles } from '../lib/tauri';
import { useAppStore } from '../store/appStore';
import { useFileViewStore } from '../store/fileViewStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { SpinRing } from '../components/Ring';
import { Icono } from '@lixbon/icons';
import { IconFileCode } from '../components/Icons';

const isLocalHttp = (url) => /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url || '');

/** URL que carga el iframe (vía proxy si se puede) y los mensajes del inspector. */
export function usePreviewBridge(url) {
  const frameRef = useRef(null);
  const [port, setPort] = useState(null);
  const [ready, setReady] = useState(false);
  const [tree, setTree] = useState(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    setReady(false);
    if (!isLocalHttp(url) || !window.__TAURI_INTERNALS__) { setPort(null); return; }
    previewProxyStart(url).then((p) => setPort(p || null)).catch(() => setPort(null));
  }, [url]);

  useEffect(() => {
    const onMsg = (e) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow || !e.data?.lx) return;
      const m = e.data;
      if (m.type === 'ready') setReady(true);
      if (m.type === 'tree') setTree(m.tree);
      if (m.type === 'selected') setSelected(m.info);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const post = useCallback((msg) => frameRef.current?.contentWindow?.postMessage({ lx: 1, ...msg }, '*'), []);

  let src = url;
  if (port && url) {
    try {
      const u = new URL(url);
      src = `http://127.0.0.1:${port}${u.pathname}${u.search}${u.hash}`;
    } catch { /* URL a medio escribir: sin proxy */ }
  }

  return { frameRef, src, proxied: !!port, ready, tree, selected, setSelected, post };
}

function Node({ node, depth, selectedPath, onPick, openSet, toggle }) {
  const key = node.path.join('.');
  const open = openSet.has(key) || depth < 2;
  const active = selectedPath === key;
  return (
    <>
      <div className={`x-row layer ${active ? 'on' : ''}`} style={{ paddingLeft: 12 + depth * 21 }}>
        {node.children.length > 0
          ? <button type="button" className="layer__chev" aria-label={open ? 'Plegar' : 'Desplegar'} onClick={() => toggle(key)}><Icono nombre="abajo" size={13} className={`ico-giro ${open ? '' : 'is-cerrado'}`} /></button>
          : <span className="layer__chev" />}
        <Icono nombre={node.component ? 'cuadricula' : node.children.length ? 'panel' : 'lista'} size={15} className="layer__ico" />
        <button type="button" className={`x-tx layer__name ${node.component ? 'is-comp' : ''}`} onClick={() => onPick(node.path)}>{node.name}</button>
      </div>
      {open && node.children.map((c) => (
        <Node key={c.path.join('.')} node={c} depth={depth + 1} selectedPath={selectedPath} onPick={onPick} openSet={openSet} toggle={toggle} />
      ))}
    </>
  );
}

export function Layers({ bridge }) {
  const [openSet, setOpenSet] = useState(() => new Set());
  const toggle = (k) => setOpenSet((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const { tree, selected, proxied, ready, post } = bridge;
  return (
    <div className="layers">
      {!proxied && <p className="x-dock-note">Las capas aparecen con un servidor local (http://localhost) en la app de escritorio.</p>}
      {proxied && !ready && <p className="x-dock-note">Esperando a la página…</p>}
      {proxied && ready && tree && tree.children.map((c) => (
        <Node key={c.path.join('.')} node={c} depth={0} selectedPath={selected?.path?.join('.')} onPick={(path) => post({ type: 'select', path })} openSet={openSet} toggle={toggle} />
      ))}
    </div>
  );
}

async function openSource(info) {
  const root = useAppStore.getState().workspaceRoot;
  if (info.source?.file) {
    const file = info.source.file.startsWith(root) || /^([a-zA-Z]:|\/)/.test(info.source.file)
      ? info.source.file
      : `${root}${root.includes('\\') ? '\\' : '/'}${info.source.file}`;
    useWorkbenchStore.getState().setMode('editor');
    useFileViewStore.getState().revealLine(file, info.source.line || 1);
    return true;
  }
  if (!info.component) return false;
  // React 19 ya no expone el archivo de origen: se busca la definición.
  const hits = await searchInFiles(`(function|const|class)\\s+${info.component}\\b`, { isRegex: true }).catch(() => []);
  const hit = hits.find((h) => /\.(tsx|jsx|ts|js|vue|svelte)$/.test(h.name));
  if (!hit) return false;
  useWorkbenchStore.getState().setMode('editor');
  useFileViewStore.getState().revealLine(hit.path, hit.line);
  return true;
}

const px = (v) => (v || '').replace(/px/g, '').replace(/\s+/g, ' ').trim();

/** Una celda de valor del tablero: etiqueta corta y su valor. */
const Cell = ({ k, children }) => <span className="c-in insp__cell"><em>{k}</em>{children}</span>;

/** Pestaña «Estilo»: tamaño, espaciado, relleno y texto del elemento elegido en la vista previa. */
export function InspectorPanel({ bridge, context }) {
  const { selected, proxied, ready } = bridge;
  if (!proxied) {
    return <p className="x-dock-note insp__empty">El inspector necesita la app de escritorio y un servidor de desarrollo local (http://localhost:…).</p>;
  }
  if (!selected) {
    return <p className="x-dock-note insp__empty">{ready ? 'Activa el cursor de la barra flotante y haz clic en un elemento.' : <SpinRing size={14} />}</p>;
  }
  const s = selected.style;
  return (
    <div className="insp">
      <div className="x-sec insp__head">
        <b className="insp__name">{selected.name}</b>
        <span className="ds-cap insp__tag">&lt;{selected.tag}&gt;{selected.classes.length ? ` .${selected.classes.slice(0, 3).join(' .')}` : ''}</span>
      </div>
      <div className="x-sec">
        <h4>Tamaño</h4>
        <div className="insp__grid"><Cell k="An">{selected.rect.w}</Cell><Cell k="Al">{selected.rect.h}</Cell></div>
      </div>
      <div className="x-sec">
        <h4>Relleno y radio</h4>
        <div className="insp__grid"><Cell k="Rell.">{px(s.padding)}</Cell><Cell k="Radio">{px(s.radius)}</Cell></div>
        <div className="insp__grid"><Cell k="Marg.">{px(s.margin)}</Cell><Cell k="Gap">{s.gap === 'normal' ? '—' : px(s.gap)}</Cell></div>
      </div>
      <div className="x-sec">
        <h4>Color</h4>
        <span className="c-in insp__cell"><span className="insp__swatch" style={{ background: s.background }} /><span className="insp__mono">{s.background}</span></span>
        <span className="c-in insp__cell"><span className="insp__swatch" style={{ background: s.color }} /><span className="insp__mono">{s.color}</span></span>
      </div>
      <div className="x-sec">
        <h4>Texto</h4>
        <span className="ade-p">{s.fontFamily} · {px(s.fontSize)} · {s.fontWeight}</span>
        {selected.text && <span className="ds-cap">«{selected.text}»</span>}
      </div>
      <div className="x-sec"><h4>Vista</h4><span className="ds-cap">{context}</span></div>
    </div>
  );
}

/** Pestaña «Código»: dónde se define el elemento y su ruta en el árbol. */
export function CodePanel({ bridge }) {
  const { selected } = bridge;
  const [finding, setFinding] = useState(false);
  const [notFound, setNotFound] = useState(false);
  useEffect(() => setNotFound(false), [selected]);
  if (!selected) return <p className="x-dock-note insp__empty">Elige un elemento para ver de dónde sale.</p>;
  const find = async () => {
    setFinding(true);
    const ok = await openSource(selected);
    setFinding(false);
    setNotFound(!ok);
  };
  return (
    <div className="insp">
      <div className="x-sec">
        <h4>Componente</h4>
        <span className="ade-p">{selected.component || selected.name}</span>
        {selected.source && <span className="insp__mono">{selected.source.file.split(/[\\/]/).pop()}:{selected.source.line}</span>}
        {(selected.component || selected.source) && (
          <button type="button" className="x-btn x-sm ade-self-start" onClick={find} disabled={finding}>
            {finding ? <SpinRing size={12} /> : <IconFileCode size={15} />}Abrir en el Editor
          </button>
        )}
        {notFound && <span className="ds-cap">No encontré dónde se define {selected.component}.</span>}
      </div>
      <div className="x-sec">
        <h4>Etiqueta y clases</h4>
        <span className="insp__mono">&lt;{selected.tag}&gt;{selected.classes.length ? ` .${selected.classes.join(' .')}` : ''}</span>
      </div>
    </div>
  );
}
