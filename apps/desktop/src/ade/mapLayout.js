// mapLayout.js — las tarjetas del mapa no se pisan: cuando una crece («Ver qué necesita») o se
// arrastra sobre otra, la otra se aparta. Puro: recibe dónde quiere estar cada tarjeta y su
// tamaño, devuelve dónde se dibuja.

export const MAP_GAP = 16;
export const MAP_EDGE = 8;

const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

/**
 * Separa las tarjetas que se pisan. La que se arrastra (`pinned`) no se mueve; entre las demás
 * se queda la que está más arriba (y, a igual altura, más a la izquierda) y se aparta la otra por
 * el eje en que menos se pisan, hacia el lado en que ya estaba.
 * @param {Record<string,{x:number,y:number}>} wanted
 * @param {Record<string,{w:number,h:number}>} size
 * @param {string|null} pinned
 */
export function separate(wanted, size, pinned = null, gap = MAP_GAP) {
  const ids = Object.keys(wanted);
  const pos = Object.fromEntries(ids.map((id) => [id, { ...wanted[id] }]));
  const rank = new Map(
    [...ids]
      .sort((a, b) => (a === pinned ? -1 : b === pinned ? 1 : wanted[a].y - wanted[b].y || wanted[a].x - wanted[b].x || (a < b ? -1 : 1)))
      .map((id, i) => [id, i]),
  );
  const box = (id) => ({ ...pos[id], w: size[id]?.w ?? 330, h: size[id]?.h ?? 120 });

  for (let round = 0; round < 80; round += 1) {
    let moved = false;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const [keep, move] = rank.get(ids[i]) < rank.get(ids[j]) ? [ids[i], ids[j]] : [ids[j], ids[i]];
        const a = box(keep);
        const b = box(move);
        const ox = overlap(a.x, a.x + a.w, b.x, b.x + b.w) + gap;
        const oy = overlap(a.y, a.y + a.h, b.y, b.y + b.h) + gap;
        if (ox <= 0 || oy <= 0) continue;
        const p = pos[move];
        if (ox < oy) {
          const left = b.x + b.w / 2 < a.x + a.w / 2;
          p.x = left && a.x - gap - b.w >= MAP_EDGE ? a.x - gap - b.w : a.x + a.w + gap;
        } else {
          const up = b.y + b.h / 2 < a.y + a.h / 2;
          p.y = up && a.y - gap - b.h >= MAP_EDGE ? a.y - gap - b.h : a.y + a.h + gap;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return pos;
}

/** Lo que ocupan todas las tarjetas juntas. */
export function bounds(pos, size) {
  const ids = Object.keys(pos);
  if (ids.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const id of ids) {
    const w = size[id]?.w ?? 330;
    const h = size[id]?.h ?? 120;
    x0 = Math.min(x0, pos[id].x); y0 = Math.min(y0, pos[id].y);
    x1 = Math.max(x1, pos[id].x + w); y1 = Math.max(y1, pos[id].y + h);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Hasta dónde se puede desplazar el tablero: lo bastante para ver cualquier tarjeta, nunca tanto
 * que todas se salgan de la vista.
 */
export function clampPan(pan, area, view, margin = 40) {
  const fit = (offset, lo, hi, length) => {
    const min = Math.min(margin - lo, length - margin - hi);
    const max = Math.max(margin - lo, length - margin - hi);
    return Math.max(min, Math.min(max, offset));
  };
  return { x: fit(pan.x, area.x0, area.x1, view.w), y: fit(pan.y, area.y0, area.y1, view.h) };
}
