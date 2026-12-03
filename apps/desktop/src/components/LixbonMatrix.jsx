// LixbonMatrix.jsx — el isotipo de Lixbon hecho de luces mientras el agente trabaja (artifact
// «Prisma pensando»): una matriz de 9 × 9 puntos donde solo se encienden los del rombo, con la
// chispa calada abajo a la derecha. Cada acción tiene su movimiento para que se entienda sin leer:
//   destellos  pensar      · la chispa late y se encienden puntos al azar
//   contorno   trabajar    · una estela da vueltas al borde
//   lineas     leer        · un cursor recorre el rombo fila a fila
//   escribir   escribir    · los puntos se llenan uno a uno
//   ondas      buscar      · un anillo sale de la chispa y vuelve, como un radar
//   prisma     planear     · una banda cruza de lado a lado en dos colores
// Se dibuja en un <canvas> (81 puntos con su halo, a 20 cuadros por segundo como el original).
// Con movimiento reducido queda quieto: el rombo entero a media luz.
import { useEffect, useRef } from 'react';

const N = 9;
const SPARK = new Set(['5,5', '4,5', '6,5', '5,4', '5,6']);
const PAL = {
  dim: [180, 198, 78], mid: [134, 201, 160], hot: [246, 238, 198],
  b: { dim: [176, 128, 46], mid: [232, 190, 108], hot: [255, 240, 204] },
};
const inside = (x, y) => Math.abs(x - 4) + Math.abs(y - 4) <= 4;

// Orden del borde (para «contorno») y de lectura (para «lineas» y «escribir»).
const PER = {};
{
  const dirs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  let x = 4; let y = 0; let i = 0;
  for (const [dx, dy] of dirs) for (let k = 0; k < 4; k += 1) { PER[`${x},${y}`] = i; i += 1; x += dx; y += dy; }
}
const ORD = {};
const ROW_OF = [];
let ORD_N = 0;
for (let y = 0; y < N; y += 1) {
  for (let x = 0; x < N; x += 1) {
    if (inside(x, y) && !SPARK.has(`${x},${y}`)) { ORD[`${x},${y}`] = ORD_N; ROW_OF[ORD_N] = y; ORD_N += 1; }
  }
}

const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ramp = (r, v) => (v < 0.5 ? mix(r.dim, r.mid, v / 0.5) : mix(r.mid, r.hot, (v - 0.5) / 0.5));
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;

/** Cuánto pesa el segundo color (ámbar) en cada punto. */
function weight(mode, x, y, t) {
  const key = `${x},${y}`;
  if (mode === 'destellos') {
    if (x === 5 && y === 5) return 0;
    if (SPARK.has(key)) return 1;
    const cycle = Math.floor((t * 0.07 + hash(x, y) * 40) / (2 * Math.PI));
    return hash(cycle, x + y * 9) > 0.5 ? 1 : 0;
  }
  if (mode === 'ondas') return (Math.abs(x - 5) + Math.abs(y - 5)) / 8;
  if (mode === 'contorno') {
    if (PER[key] === undefined) return 0;
    const head = (t * 0.28) % 16;
    return Math.min(1, ((((head - PER[key]) % 16) + 16) % 16) / 5);
  }
  if (mode === 'lineas') return y / 8;
  if (mode === 'escribir') {
    const i = ORD[key];
    if (i === undefined) return 0;
    const p = (t * 0.3) % (ORD_N + 16);
    return Math.max(0, Math.min(1, (p - i) / 2));
  }
  const k = (x - y + 8) / 16;
  const f = 0.5 + 0.5 * Math.max(-1, Math.min(1, Math.sin(t * 0.06) * 3));
  return k * f + (1 - k) * (1 - f);
}

/** Intensidad de cada punto (null = la chispa calada). */
function intensity(mode, x, y, t) {
  const key = `${x},${y}`;
  if (mode === 'destellos') {
    if (SPARK.has(key)) {
      const p = Math.sin(t * 0.11) ** 2;
      return key === '5,5' ? 0.55 + 0.45 * p : 0.2 + 0.55 * p;
    }
    return Math.max(0, Math.sin(t * 0.07 + hash(x, y) * 40)) ** 14 * 0.95;
  }
  if (SPARK.has(key)) return null;
  if (mode === 'ondas') {
    const d = Math.abs(x - 5) + Math.abs(y - 5);
    const ph = -1.5 + 11.5 * (0.5 - 0.5 * Math.cos(t * 0.04));
    return Math.max(0, 1 - Math.abs(d - ph) * 0.7) ** 1.5 * 0.95;
  }
  if (mode === 'contorno') {
    if (PER[key] === undefined) return 0.04 + 0.04 * Math.sin(t * 0.08);
    const dist = ((((t * 0.28) % 16) - PER[key]) % 16 + 16) % 16;
    return dist < 6 ? (1 - dist / 6) ** 1.4 : 0;
  }
  if (mode === 'lineas') {
    const i = ORD[key];
    const pos = (t * 0.22) % (ORD_N + 4);
    const dist = pos - i;
    if (dist >= 0 && dist < 4) return (1 - dist / 4) ** 1.3;
    const row = ROW_OF[Math.min(ORD_N - 1, Math.floor(pos))] ?? -1;
    return y === row && dist > 0 ? 0.14 : 0;
  }
  if (mode === 'escribir') {
    const i = ORD[key];
    const p = (t * 0.3) % (ORD_N + 16);
    const fade = p > ORD_N ? Math.max(0, 1 - (p - ORD_N) / 16) : 1;
    if (p < i) return 0;
    return (0.32 + 0.68 * Math.max(0, 1 - (p - i) / 2)) * fade;
  }
  const s = 4 + 8 * (0.5 - 0.5 * Math.cos(t * 0.06));
  return Math.max(0, 1 - Math.abs(x + y - s) / 2) ** 1.3;
}

export const MATRIX_MODES = ['destellos', 'contorno', 'lineas', 'escribir', 'ondas', 'prisma'];

// En claro los colores del original (casi blancos en lo más encendido) desaparecen sobre el fondo:
// la misma rampa, oscura y saturada.
const PAL_LIGHT = {
  dim: [112, 128, 36], mid: [22, 122, 80], hot: [38, 56, 0],
  b: { dim: [190, 128, 30], mid: [176, 98, 6], hot: [120, 60, 0] },
};
// El tema que manda es el más cercano al lienzo (la app lo pone en <html>).
const isLight = (el) => (el?.closest?.('[data-theme]') ?? document.documentElement).getAttribute('data-theme') === 'light';

function draw(ctx, size, dpr, mode, t, still) {
  // Rejilla en píxeles enteros del dispositivo para que los puntos no salgan borrosos: celda de
  // 2 y hueco de 1 a 26 px como el original, y lo más grande que quepa a otros tamaños.
  const px = Math.round(size * dpr);
  const step = Math.max(2, Math.floor(px / 9));
  const gap = Math.max(1, Math.round(step / 3));
  const cell = step - gap;
  const off = Math.floor((px - (8 * step + cell)) / 2);
  const light = isLight(ctx.canvas);
  const pal = light ? PAL_LIGHT : PAL;
  ctx.clearRect(0, 0, px, px);
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      if (!inside(x, y)) continue;
      const raw = still ? (SPARK.has(`${x},${y}`) ? null : 0.55) : intensity(mode, x, y, t);
      if (raw === null) continue;
      const v = Math.max(0, Math.min(1, raw));
      const w = still ? 0.2 : weight(mode, x, y, t);
      const c = mix(ramp(pal, v), ramp(pal.b, v), w);
      // Los apagados se ven (antes 0,14): el rombo entero se lee siempre y lo encendido destaca.
      const a = (light ? 0.42 : 0.26) + (light ? 0.58 : 0.74) * Math.min(1, v * 1.5);
      ctx.shadowBlur = v > 0.08 ? (1.5 + 4 * v) * dpr * (light ? 0.5 : 1) : 0;
      ctx.shadowColor = rgba(mix(pal.mid, pal.b.mid, w), (light ? 0.5 : 0.95) * v);
      ctx.fillStyle = rgba(c, a);
      ctx.beginPath();
      const r = cell >= 3 ? Math.round(cell / 3) : 0;
      if (r && ctx.roundRect) ctx.roundRect(off + x * step, off + y * step, cell, cell, r); else ctx.rect(off + x * step, off + y * step, cell, cell);
      ctx.fill();
    }
  }
}

export function LixbonMatrix({ size = 16, mode = 'contorno', className = '' }) {
  const ref = useRef(null);
  const modeRef = useRef(mode);
  modeRef.current = MATRIX_MODES.includes(mode) ? mode : 'contorno';

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return undefined;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.imageSmoothingEnabled = false;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still) { draw(ctx, size, dpr, modeRef.current, 0, true); return undefined; }
    const start = performance.now();
    let last = -1;
    let frame = 0;
    const tick = (now) => {
      const t = (now - start) / 50; // una unidad cada 50 ms, como el original
      if (Math.floor(t) !== last) { last = Math.floor(t); draw(ctx, size, dpr, modeRef.current, t, false); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [size]);

  return <canvas ref={ref} className={`lx-matrix ${className}`.trim()} style={{ width: size, height: size }} aria-hidden="true" />;
}

/** El movimiento que corresponde a una herramienta del agente (por su nombre). */
export function matrixModeForTool(name = '') {
  const n = String(name).toLowerCase();
  if (/search|grep|find|glob|web_search|fetch/.test(n)) return 'ondas';
  if (/read|list|outline|view|cat|open/.test(n)) return 'lineas';
  if (/edit|write|create|rename|patch|replace|delete/.test(n)) return 'escribir';
  if (/plan|todo|think/.test(n)) return 'prisma';
  return 'contorno';
}
