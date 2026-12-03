// gitGraph.js — el árbol de commits en vertical (modo Git › Historial). Lee `git log --all` con
// padres y referencias y reparte cada commit en un carril, como `git log --graph`: el primer padre
// sigue en el mismo carril (y con el mismo color) y los demás padres abren o reutilizan uno.
// Puro: se prueba sin git.

export const US = '\x1f';
/** Formato de `git log` que entiende `parseGraphLog`. */
export const GRAPH_FORMAT = `--pretty=format:%H${'%x1f'}%P${'%x1f'}%an${'%x1f'}%ad${'%x1f'}%s${'%x1f'}%D`;

/** Una línea por commit: { hash, short, parents, author, date, subject, refs: [{ name, kind }] }. */
export function parseGraphLog(stdout) {
  return String(stdout ?? '').split('\n').filter((l) => l.trim()).map((line) => {
    const [hash, parents = '', author = '', date = '', subject = '', decor = ''] = line.split(US);
    return { hash, short: hash.slice(0, 7), parents: parents.split(' ').filter(Boolean), author, date, subject, refs: parseRefs(decor) };
  }).filter((c) => /^[0-9a-f]{7,64}$/i.test(c.hash));
}

/** `%D`: «HEAD -> main, origin/main, tag: v1.0» → [{name, kind: head|local|remote|tag}]. */
export function parseRefs(decor) {
  const out = [];
  for (let part of String(decor ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part === 'HEAD') { out.push({ name: 'HEAD', kind: 'head' }); continue; }
    if (part.startsWith('HEAD -> ')) { part = part.slice(8); out.push({ name: part, kind: 'head' }); continue; }
    if (part.startsWith('tag: ')) { out.push({ name: part.slice(5), kind: 'tag' }); continue; }
    if (part.endsWith('/HEAD')) continue; // origin/HEAD no aporta nada
    out.push({ name: part, kind: part.includes('/') && /^(origin|upstream)\//.test(part) ? 'remote' : 'local' });
  }
  return out;
}

export const LANE_COLORS = 6;

/**
 * Carriles: por fila, `col` del commit, `before`/`after` (hash que espera cada carril arriba y
 * abajo de la fila), sus colores, y `parentCols` (a qué carril baja cada padre).
 */
export function layoutGraph(commits) {
  let lanes = [];
  let colors = [];
  let nextColor = 0;
  const rows = [];
  const free = (arr) => { const i = arr.indexOf(null); return i < 0 ? arr.length : i; };

  for (const c of commits) {
    let col = lanes.indexOf(c.hash);
    if (col < 0) {
      col = free(lanes);
      lanes[col] = c.hash;
      colors[col] = nextColor++ % LANE_COLORS;
    }
    const before = lanes.slice();
    const beforeColors = colors.slice();
    const color = colors[col];

    // Los carriles que esperaban este commit terminan en él (una rama que se fusionó aquí).
    const after = lanes.map((h) => (h === c.hash ? null : h));
    const afterColors = colors.map((k, i) => (lanes[i] === c.hash ? null : k));
    const parentCols = [];
    c.parents.forEach((p, i) => {
      const existing = after.indexOf(p);
      if (existing >= 0) { parentCols.push(existing); return; }
      const at = i === 0 && after[col] == null ? col : free(after);
      after[at] = p;
      afterColors[at] = i === 0 ? color : nextColor++ % LANE_COLORS;
      parentCols.push(at);
    });
    while (after.length && after[after.length - 1] == null) { after.pop(); afterColors.pop(); }

    rows.push({ commit: c, col, color, before, beforeColors, after, afterColors, parentCols });
    lanes = after;
    colors = afterColors;
  }
  const width = rows.reduce((m, r) => Math.max(m, r.before.length, r.after.length, r.col + 1), 1);
  return { rows, width };
}
