// DesignMode.jsx — vista previa del proyecto en marcha con emulación de
// dispositivos (móvil, tablet, escritorio) y el agente al lado para iterar.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useAppStore } from '../store/appStore';
import { useFileViewStore } from '../store/fileViewStore';
import { detectRoutes } from '../lib/routes';
import { usePreviewBridge, Layers, InspectorPanel, CodePanel } from './DesignInspector';
import { Panel } from '../layout/Panel';
import { Gutter } from '../layout/Gutter';
import { Collapse } from '../layout/Collapse';
import { RightDock } from '../layout/RightDock';
import { AgentPanel } from '../chat/AgentPanel';
import { SideViews } from '../layout/SideViews';
import { Popover } from '../components/Popover';
import { LogoMark } from '../components/Logo';
import { Icono } from '@lixbon/icons';
import { openExternal } from '../lib/tauri';
import { IconRotate, IconRefresh, IconExternal, IconFileCode } from '../components/Icons';

export const DEVICES = [
  { id: 'iphone-se', group: 'mobile', name: 'iPhone SE', w: 375, h: 667 },
  { id: 'iphone-15', group: 'mobile', name: 'iPhone 15', w: 393, h: 852 },
  { id: 'pixel-8', group: 'mobile', name: 'Pixel 8', w: 412, h: 915 },
  { id: 'ipad-mini', group: 'tablet', name: 'iPad mini', w: 768, h: 1024 },
  { id: 'ipad-air', group: 'tablet', name: 'iPad Air', w: 820, h: 1180 },
  { id: 'laptop', group: 'desktop', name: 'Portátil', w: 1280, h: 800 },
  { id: 'desktop', group: 'desktop', name: 'Escritorio', w: 1440, h: 900 },
];

const GROUP_DEFAULT = { mobile: 'iphone-15', tablet: 'ipad-air', desktop: 'laptop' };
const BREAKPOINTS = [['sm', 640], ['md', 768], ['lg', 1024], ['xl', 1280], ['2xl', 1536]];
const ZOOMS = ['fit', 0.5, 0.75, 1];
const GAP = 8;

const breakpointOf = (w) => BREAKPOINTS.filter(([, px]) => w >= px).map(([n]) => n).pop() || 'base';

function normalizeUrl(raw) {
  const v = raw.trim();
  if (!v) return '';
  if (/^\d+$/.test(v)) return `http://localhost:${v}`;
  return /^https?:\/\//i.test(v) ? v : `http://${v}`;
}

function Viewport({ url, src, frameRef, device, landscape, zoom, reloadKey }) {
  const stageRef = useRef(null);
  const [fitScale, setFitScale] = useState(1);
  const w = landscape ? device.h : device.w;
  const h = landscape ? device.w : device.h;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const compute = () => {
      // Margen alrededor del dispositivo, más el relleno del lienzo (la barra flotante va arriba).
      const pad = 48;
      const cs = getComputedStyle(el);
      const innerW = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const innerH = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setFitScale(Math.min(1, (innerW - pad) / w, (innerH - pad) / h));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w, h]);

  const scale = zoom === 'fit' ? fitScale : zoom;

  return (
    <div className="stage" ref={stageRef}>
      <div className="viewport" style={{ width: w * scale, height: h * scale }}>
        {url ? (
          <iframe
            ref={frameRef}
            key={reloadKey}
            title="Vista previa"
            src={src || url}
            className="viewport__frame"
            style={{ width: w, height: h, transform: `scale(${scale})` }}
          />
        ) : (
          <div className="viewport__empty">Escribe la URL de tu servidor de desarrollo</div>
        )}
      </div>
    </div>
  );
}

function Screens({ url, onGo }) {
  const root = useAppStore((s) => s.workspaceRoot);
  const [routes, setRoutes] = useState(null);
  useEffect(() => {
    let alive = true;
    setRoutes(null);
    detectRoutes().then((r) => { if (alive) setRoutes(r); });
    return () => { alive = false; };
  }, [root]);
  let current = '/';
  try { current = new URL(url).pathname.replace(/\/$/, '') || '/'; } catch { /* URL a medio escribir */ }
  const openFile = (r) => {
    useWorkbenchStore.getState().setMode('editor');
    if (r.line) useFileViewStore.getState().revealLine(r.file, r.line);
    else useFileViewStore.getState().open(r.file);
  };
  return (
    <>
      <div className="x-lbl"><span>Pantallas</span>{routes?.length ? <span>{routes.length}</span> : null}</div>
      {routes === null && <p className="x-dock-note">Buscando las rutas…</p>}
      {routes?.length === 0 && <p className="x-dock-note">No se detectaron rutas (Next, SvelteKit, Astro o React Router).</p>}
      {routes?.map((r) => {
        const dynamic = /\[|:/.test(r.route);
        return (
          <div key={r.route} className={`x-row screens__row ${current === r.route ? 'on' : ''}`}>
            <button type="button" className="x-tx screens__go" onClick={() => onGo(r.route)} title={dynamic ? 'Ruta dinámica: completa el parámetro en la URL' : r.route}>{r.route}</button>
            <button type="button" className="x-ib screens__file" onClick={() => openFile(r)} title="Abrir el archivo" aria-label={`Abrir el archivo de ${r.route}`}><IconFileCode size={14} /></button>
          </div>
        );
      })}
    </>
  );
}

const GROUPS = [
  { id: 'mobile', label: 'Móvil', icon: 'movil' },
  { id: 'tablet', label: 'Tableta', icon: 'tableta' },
  { id: 'desktop', label: 'Escritorio', icon: 'sistema' },
];

export function DesignMode() {
  const { design, setDesign, sizes } = useWorkbenchStore();
  const panels = useWorkbenchStore((st) => st.modePanels.design);
  const designSide = useWorkbenchStore((st) => st.modeSide.design);
  const [draft, setDraft] = useState(design.url);
  const [reloadKey, setReloadKey] = useState(0);
  const [deviceMenu, setDeviceMenu] = useState(false);
  const deviceRef = useRef(null);
  const device = DEVICES.find((d) => d.id === design.device) || DEVICES[1];
  const w = design.landscape ? device.h : device.w;
  const h = design.landscape ? device.w : device.h;

  useEffect(() => setDraft(design.url), [design.url]);

  const bridge = usePreviewBridge(design.url);
  const [inspecting, setInspecting] = useState(false);
  const [rightTab, setRightTab] = useState('agent');
  useEffect(() => { bridge.post({ type: 'inspect', on: inspecting }); }, [inspecting, bridge.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (bridge.selected) setRightTab('style'); }, [bridge.selected]);
  const viewContext = `${design.url} a ${w}×${h} (${device.name}, breakpoint ${breakpointOf(w)})`;

  const commitUrl = () => {
    const url = normalizeUrl(draft);
    setDesign({ url });
    setReloadKey((k) => k + 1);
  };

  const askAgent = (el = null) => {
    const where = el
      ? `En el elemento ${el.name}${el.component && el.component !== el.name ? ` (componente ${el.component})` : ''}${el.source ? ` de ${el.source.file}:${el.source.line}` : ''}, ${el.rect.w}×${el.rect.h}, de la vista ${viewContext}: `
      : `En la vista ${viewContext}: `;
    setRightTab('agent');
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('lixbon:compose', { detail: { text: where } })));
  };

  return (
    <div className="wb wb--design">
      <Collapse open={panels.left} size={sizes.inspector + GAP}>
        <Panel id="devices" className="dz-left">
          <SideViews view={designSide} />
          {designSide === 'layers' && <div className="x-ph"><span className="t">Capas</span></div>}
          {designSide === 'layers' && <div className="x-pane-scroll">
            <Layers bridge={bridge} />
            <Screens
              url={design.url}
              onGo={(route) => {
                let origin = 'http://localhost:3000';
                try { origin = new URL(design.url).origin; } catch { /* se queda el puerto por defecto */ }
                setDesign({ url: origin + route });
                setReloadKey((k) => k + 1);
              }}
            />
          </div>}
        </Panel>
        <Gutter sizeKey="inspector" />
      </Collapse>

      <Panel id="canvas" className="wb__grow dz-canvas">
        <div className="c-tool dz-tool" role="toolbar" aria-label="Vista previa">
          <button
            type="button"
            className={`c-ib ${inspecting ? 'is-on' : ''}`}
            onClick={() => setInspecting((v) => !v)}
            disabled={!bridge.proxied}
            aria-pressed={inspecting}
            title={bridge.proxied ? 'Elegir un elemento' : 'Elegir un elemento: necesita un servidor local en la app de escritorio'}
          >
            <Icono nombre="cursor" size={17} />
          </button>
          <span className="c-sep" />
          {GROUPS.map((g) => (
            <button key={g.id} type="button" className={`c-ib ${device.group === g.id ? 'is-on' : ''}`} onClick={() => setDesign({ device: GROUP_DEFAULT[g.id] })} aria-pressed={device.group === g.id} title={g.label}>
              <Icono nombre={g.icon} size={17} />
            </button>
          ))}
          <button ref={deviceRef} type="button" className="dz-dims" onClick={() => setDeviceMenu((v) => !v)} aria-haspopup="menu" aria-expanded={deviceMenu} title="Elegir el dispositivo">
            {device.name} · {w} × {h}
          </button>
          <Popover anchorRef={deviceRef} open={deviceMenu} onClose={() => setDeviceMenu(false)} className="c-menu">
            <div className="c-menu-b" role="menu">
              {DEVICES.map((d) => (
                <button key={d.id} type="button" role="menuitemradio" aria-checked={d.id === device.id} className={`c-mi ${d.id === device.id ? 'on' : ''}`} onClick={() => { setDesign({ device: d.id }); setDeviceMenu(false); }}>
                  {d.name}<span className="k">{d.w} × {d.h}</span>
                </button>
              ))}
            </div>
            <div className="c-menu-l">Breakpoint · {breakpointOf(w)}</div>
          </Popover>
          <button type="button" className="c-ib" onClick={() => setDesign({ landscape: !design.landscape })} title="Girar"><IconRotate size={16} /></button>
          <span className="c-sep" />
          <input
            className="dz-url"
            value={draft}
            placeholder="localhost:3000"
            aria-label="URL de la vista previa"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') commitUrl(); }}
            onBlur={commitUrl}
          />
          <button type="button" className="c-ib" onClick={() => setReloadKey((k) => k + 1)} title="Recargar"><IconRefresh size={16} /></button>
          <button type="button" className="c-ib" onClick={() => design.url && openExternal(design.url)} title="Abrir en el navegador"><IconExternal size={16} /></button>
          <span className="c-sep" />
          <button
            type="button"
            className="dz-zoom"
            onClick={() => setDesign({ zoom: ZOOMS[(ZOOMS.indexOf(design.zoom) + 1) % ZOOMS.length] })}
            title="Zoom"
          >
            {design.zoom === 'fit' ? 'Ajustar' : `${Math.round(design.zoom * 100)} %`}
          </button>
        </div>
        <Viewport url={design.url} src={bridge.src} frameRef={bridge.frameRef} device={device} landscape={design.landscape} zoom={design.zoom} reloadKey={reloadKey} />
      </Panel>

      <RightDock open={panels.right} id="design-right" sizeKey="designRight" className="x-insp dz-right">
        <div className="x-tabs dz-tabs" role="tablist" aria-label="Panel de diseño">
          {[['style', 'Estilo'], ['code', 'Código'], ['agent', 'Agente']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={rightTab === id} className={`x-tab ${rightTab === id ? 'on' : ''}`} onClick={() => setRightTab(id)}>{label}</button>
          ))}
        </div>
        {rightTab === 'agent' && <AgentPanel />}
        {rightTab !== 'agent' && (
          <>
            <div className="dz-right-body">
              {rightTab === 'style' ? <InspectorPanel bridge={bridge} context={viewContext} /> : <CodePanel bridge={bridge} />}
            </div>
            <div className="dz-ask">
              <button type="button" className="x-btn x-pri" onClick={() => askAgent(bridge.selected)}>
                <LogoMark size={14} />{bridge.selected ? 'Pedir cambios sobre este elemento' : 'Pedir cambios al agente'}
              </button>
            </div>
          </>
        )}
      </RightDock>
    </div>
  );
}
