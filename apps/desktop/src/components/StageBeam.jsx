// StageBeam.jsx — la barra de fases del intento hecha de luces (artifact «Prisma pensando», tablero
// «Barra de carga por etapas»): la matriz de puntos del isotipo estirada en una barra. La cabeza es
// una bola de píxeles blancos que llena el alto; detrás deja una estela que parpadea entre los dos
// colores, delgada al inicio y gruesa cerca de la cabeza. En la etapa en curso el rayo se carga en
// su sitio y avanza despacio; solo se mueve mientras el agente trabaja.
import { useEffect, useRef } from 'react';

const PAL = {
  dim: [180, 198, 78], mid: [134, 201, 160], hot: [246, 238, 198],
  b: { dim: [176, 128, 46], mid: [232, 190, 108], hot: [255, 240, 204] },
};
const PAL_LIGHT = {
  dim: [112, 128, 36], mid: [22, 122, 80], hot: [38, 56, 0],
  b: { dim: [190, 128, 30], mid: [176, 98, 6], hot: [120, 60, 0] },
};
const ERR = { dim: [150, 50, 40], mid: [235, 90, 70], hot: [255, 205, 195], b: { dim: [150, 50, 40], mid: [235, 90, 70], hot: [255, 205, 195] } };
const WHITE = [255, 255, 255];
const INK = [24, 22, 16];

const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ramp = (r, v) => (v < 0.5 ? mix(r.dim, r.mid, v / 0.5) : mix(r.mid, r.hot, (v - 0.5) / 0.5));
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const isLight = (el) => (el?.closest?.('[data-theme]') ?? document.documentElement).getAttribute('data-theme') === 'light';

const ROWS = 5;
const CELL = 4; // px CSS
const GAP = 2;

/** Dónde va la cabeza (0–1), cuánto se carga y si hay error, a partir de las fases. */
export function beamState(states, t, working) {
  const n = states.length || 1;
  const share = 1 / n;
  const done = states.filter((s) => s === 'ok').length;
  const cur = states.findIndex((s) => s === 'cur');
  const err = states.findIndex((s) => s === 'err');
  if (done === n) return { P: 1, charge: 0, head: false, err: false };
  if (err >= 0) return { P: err * share + share * 0.35, charge: 0, head: true, err: true };
  if (cur < 0) return { P: done * share, charge: 0, head: done > 0, err: false };
  // Sin saber cuánto falta: avanza despacio dentro de su etapa, sin llegar nunca al final.
  const creep = working ? 0.82 * (1 - Math.exp(-t / 900)) : 0.08;
  const charge = working ? 0.5 + 0.5 * Math.sin(t * 0.09) : 0.35;
  return { P: cur * share + share * creep, charge, head: true, err: false };
}

function draw(ctx, cols, dpr, st, t, light) {
  const step = (CELL + GAP) * dpr;
  const cell = CELL * dpr;
  const pal = st.err ? ERR : light ? PAL_LIGHT : PAL;
  const headC = light ? INK : WHITE;
  const off = light ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.06)';
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const sc = ROWS / 9;
  const cy = (ROWS - 1) / 2;
  const hc = 1 + st.P * (cols - 2);
  const frame = Math.floor(t / 1.5);
  const R = (4.3 + 0.8 * st.charge + 0.3 * Math.sin(t * 0.55)) * sc;

  const put = (x, y, c, v, glow) => {
    ctx.shadowBlur = glow ? (light ? 1 : 2) * glow * dpr : 0;
    ctx.shadowColor = glow ? rgba(st.err ? pal.mid : mix(pal.mid, pal.b.mid, 0.5), (light ? 0.45 : 0.85) * v) : 'transparent';
    ctx.fillStyle = rgba(c, (light ? 0.35 : 0.15) + (light ? 0.65 : 0.85) * Math.min(1, v * 1.4));
    ctx.fillRect(Math.round(x * step), Math.round(y * step), Math.round(cell), Math.round(cell));
  };

  for (let y = 0; y < ROWS; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const dx = x - hc; const dy = y - cy;
      const nz = hash(x + frame * 13.1, y * 7.7 + frame * 3.3);
      const dist = Math.sqrt(dx * dx * 0.8 + dy * dy);
      if (st.head && dist <= R) {
        const core = dist < R * 0.62;
        const v = core ? 1 : 0.7 + 0.3 * nz;
        const c = core ? (st.err ? pal.hot : headC) : mix(pal.hot, headC, 0.5 + 0.5 * nz);
        put(x, y, c, v, 3 * v);
        continue;
      }
      if (x < hc) {
        const d = hc - x;
        const grow = Math.min(1, x / Math.max(1, hc));
        const hw = (1.8 + 2.7 * grow) * sc + (nz - 0.5) * 0.9 * sc;
        const a = Math.abs(dy);
        if (a <= hw) {
          const rel = a / Math.max(0.3, hw);
          const fade = 0.42 + 0.58 * Math.exp(-d / (cols * 0.35));
          let v = (1 - rel * 0.6) * fade * (0.5 + 0.5 * nz);
          if (rel > 0.55 && nz < 0.32) v *= 0.22;
          const w = 0.5 + 0.5 * Math.sin(x * 0.21 - t * 0.28 + y * 0.7);
          let c = mix(ramp(pal, v), ramp(pal.b, v), w);
          if (st.head) c = mix(c, headC, Math.max(0, 1 - d / (7 * sc + 2)) * (1 - rel) * 0.85);
          put(x, y, c, v, v > 0.08 ? 1 + 3 * v : 0);
          continue;
        }
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = off;
      ctx.fillRect(Math.round(x * step), Math.round(y * step), Math.round(cell), Math.round(cell));
    }
  }
}

/** La barra. `states`: un estado por fase ('ok' | 'cur' | 'err' | ''), `working`: si se anima. */
export function StageBeam({ states, working = false, label = 'Progreso del intento', names = null }) {
  const ref = useRef(null);
  const live = useRef({ states, working });
  live.current = { states, working };

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return undefined;
    const dpr = window.devicePixelRatio || 1;
    let cols = 0;
    const fit = () => {
      const w = canvas.parentElement?.clientWidth || 0;
      cols = Math.max(12, Math.floor((w + GAP) / (CELL + GAP)));
      canvas.width = Math.round(cols * (CELL + GAP) * dpr);
      canvas.height = Math.round(ROWS * (CELL + GAP) * dpr);
      canvas.style.width = `${cols * (CELL + GAP) - GAP}px`;
      canvas.style.height = `${ROWS * (CELL + GAP) - GAP}px`;
    };
    fit();
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let frame = 0;
    let last = -1;
    const paint = (t) => draw(ctx, cols, dpr, beamState(live.current.states, t, live.current.working), t, isLight(canvas));
    const tick = (now) => {
      const t = (now - start) / 50; // una unidad cada 50 ms, como el original
      if (Math.floor(t) !== last) { last = Math.floor(t); paint(live.current.working && !still ? t : 0); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { fit(); last = -1; }) : null;
    ro?.observe(canvas.parentElement);
    return () => { cancelAnimationFrame(frame); ro?.disconnect(); };
  }, []);

  const n = states.length;
  const done = states.filter((s) => s === 'ok').length;
  return (
    <div className="sbeam" title={names ? stageTitle(names, states) : undefined} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={n} aria-valuenow={done}>
      <canvas ref={ref} aria-hidden="true" />
    </div>
  );
}

const STATE_TEXT = { ok: 'Hecho', cur: 'En curso', err: 'Se detuvo', '': 'Pendiente' };

/** «Preparación: hecho · Ejecución: en curso · …», para el tooltip de la barra y de la etapa. */
export function stageTitle(names, states) {
  return names.map((name, i) => `${name}: ${STATE_TEXT[states[i] || ''].toLowerCase()}`).join(' · ');
}

/** Bajo la barra, solo la etapa que importa (la viva, la que falló o la última hecha) y «n de N».
 * Las demás se leen en el tooltip de la barra: la barra ya dice qué está hecho y qué falta. */
export function StageLabels({ names, states, working }) {
  const n = names.length;
  let at = states.findIndex((s) => s === 'err');
  if (at < 0) at = states.findIndex((s) => s === 'cur');
  if (at < 0) { const last = states.lastIndexOf('ok'); at = last < 0 ? 0 : last; }
  const s = states[at] || '';
  const allDone = states.length === n && states.every((x) => x === 'ok');
  const text = allDone ? 'Todo hecho' : s === 'cur' && !working ? 'Te espera' : STATE_TEXT[s];
  const title = stageTitle(names, states);
  return (
    <div className="sbeam-l" title={title} data-testid="stage-current">
      <span className={`sbeam-l__i sbeam-l__i--${s || 'off'} ${s === 'cur' && working ? 'is-live' : ''}`}>
        <span className="sbeam-l__n"><i aria-hidden="true" />{names[at]}</span>
        <span className="sbeam-l__s">{text}</span>
      </span>
      <span className="sbeam-l__c">{at + 1} de {n}</span>
    </div>
  );
}
