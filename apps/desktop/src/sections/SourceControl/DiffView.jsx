// DiffView.jsx — patch unified de git (archivo o commit) con números de
// línea, en línea o lado a lado. Se usa en el modo Git y en la ventana
// flotante de diff.
import { useMemo } from 'react';
import { useAppStore } from '../../store/appStore';
import { useHighlightedLines } from '../../editor/highlightLines';

function parsePatch(text) {
  const files = [];
  let file = null;
  let hunk = null;
  let oldNo = 0;
  let newNo = 0;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('diff --git')) {
      file = { name: line.replace(/^diff --git a\/(.*) b\/.*$/, '$1'), hunks: [], meta: [] };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) { file = { name: '', hunks: [], meta: [] }; files.push(file); }
    const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/);
    if (m) {
      oldNo = +m[1];
      newNo = +m[3];
      hunk = { head: line, ctx: m[5].trim(), lines: [], oldLeft: m[2] == null ? 1 : +m[2], newLeft: m[4] == null ? 1 : +m[4] };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) { if (line.trim() && !/^(index |--- |\+\+\+ )/.test(line)) file.meta.push(line); continue; }
    if (line.startsWith('\\')) continue;
    // Una línea vacía (sin el espacio de contexto) es el salto final del parche, no una línea del
    // archivo; y lo que sobra tras agotar las cuentas de la cabecera tampoco pertenece al hunk.
    if (line === '' || (hunk.oldLeft <= 0 && hunk.newLeft <= 0)) continue;
    if (line.startsWith('+')) hunk.newLeft -= 1;
    else if (line.startsWith('-')) hunk.oldLeft -= 1;
    else { hunk.oldLeft -= 1; hunk.newLeft -= 1; }
    if (line.startsWith('+')) hunk.lines.push({ kind: 'add', text: line.slice(1), n: newNo++ });
    else if (line.startsWith('-')) hunk.lines.push({ kind: 'del', text: line.slice(1), o: oldNo++ });
    else hunk.lines.push({ kind: 'ctx', text: line.slice(1), o: oldNo++, n: newNo++ });
  }
  return files.filter((f) => f.hunks.length || f.meta.length);
}

/** Empareja borradas y añadidas consecutivas en filas izquierda/derecha. */
function splitRows(lines) {
  const rows = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind === 'ctx') { rows.push([lines[i], lines[i]]); i++; continue; }
    const dels = [];
    const adds = [];
    while (i < lines.length && lines[i].kind === 'del') dels.push(lines[i++]);
    while (i < lines.length && lines[i].kind === 'add') adds.push(lines[i++]);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push([dels[k] || null, adds[k] || null]);
  }
  return rows;
}

/** El texto de una línea, con sus colores de sintaxis si ya están. */
const Code = ({ text, parts }) => (parts?.length ? parts.map(([s, cls], i) => <span key={i} className={cls || undefined}>{s}</span>) : text || ' ');

const Cell = ({ l, side, parts }) => {
  if (!l) return <><span className="dv__no" /><span className="dv__code dv__code--empty" /></>;
  const kind = l.kind === 'ctx' ? 'ctx' : l.kind;
  return (
    <>
      <span className={`dv__no dv__no--${kind}`}>{side === 'old' ? l.o : l.n}</span>
      <span className={`dv__code dv__code--${kind}`}><Code text={l.text} parts={parts} /></span>
    </>
  );
};

function Hunk({ hunk, mode, fileName }) {
  const texts = useMemo(() => hunk.lines.map((l) => l.text), [hunk]);
  const colored = useHighlightedLines(fileName, texts);
  const partsOf = (l) => colored?.[hunk.lines.indexOf(l)];
  return (
    <div className="dv__hunk">
      <div className="dv__head">{(hunk.head.match(/^@@[^@]*@@/) || [hunk.head])[0]}<span>{hunk.ctx}</span></div>
      {mode === 'split'
        ? splitRows(hunk.lines).map(([a, b], i) => (
          <div key={i} className="dv__row dv__row--split">
            <Cell l={a && (a.kind === 'add' ? null : a)} side="old" parts={a && partsOf(a)} />
            <Cell l={b && (b.kind === 'del' ? null : b)} side="new" parts={b && partsOf(b)} />
          </div>
        ))
        : hunk.lines.map((l, i) => (
          <div key={i} className={`dv__row dv__row--${l.kind}`}>
            {/* Una sola columna, alineada a la derecha: la línea en el archivo nuevo, o en el viejo si se borró. */}
            <span className="dv__no" title={l.kind === 'ctx' && l.o !== l.n ? `Antes línea ${l.o}` : undefined}>{l.kind === 'del' ? l.o : l.n}</span>
            <span className={`dv__code dv__code--${l.kind}`}>{l.kind === 'add' ? '+ ' : l.kind === 'del' ? '− ' : '  '}<Code text={l.text} parts={colored?.[i]} /></span>
          </div>
        ))}
    </div>
  );
}

export function DiffView({ mode = 'inline', patch, fileName = null }) {
  const diffData = useAppStore((s) => s.diffData);
  const text = patch ?? diffData?.patch ?? '';
  const files = useMemo(() => (text.trim() ? parsePatch(text) : []), [text]);

  if (!files.length) {
    const note = text.trim().startsWith('#') ? text.trim().replace(/^#\s*/, '') : 'Sin diferencias.';
    return <div className="changes__empty">{note}</div>;
  }

  return (
    <div className={`dv dv--${mode} mono`}>
      {files.map((f, fi) => (
        <section key={fi} className="dv__file">
          {files.length > 1 && f.name && <div className="dv__filename">{f.name}</div>}
          {f.meta.map((m, i) => <div key={i} className="dv__meta">{m}</div>)}
          {f.hunks.map((h, hi) => <Hunk key={hi} hunk={h} mode={mode} fileName={f.name || fileName || diffData?.title} />)}
        </section>
      ))}
    </div>
  );
}
