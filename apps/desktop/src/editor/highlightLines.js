// highlightLines.js — colorea líneas de código fuera de CodeMirror (el diff de Git) con el mismo
// parser y el mismo resaltado que el editor. Devuelve, por línea, trozos [texto, clase].
import { useEffect, useMemo, useState } from 'react';
import { highlightCode } from '@lezer/highlight';
import { StyleModule } from 'style-mod';
import { loadLanguage } from './languages';
import { highlightStyleFor } from './cmTheme';
import { useThemeMode } from './themeMode';

const mounted = new Set();

function mount(style) {
  if (mounted.has(style) || !style.module) return;
  StyleModule.mount(document, style.module);
  mounted.add(style);
}

/** Trozos coloreados de cada línea; null mientras carga el lenguaje o si no lo hay. */
export function highlight(parser, style, lines) {
  const code = lines.join('\n');
  const out = [[]];
  highlightCode(code, parser.parse(code), style, (text, cls) => out.at(-1).push([text, cls]), () => out.push([]));
  return out;
}

/** Hook: las líneas de un archivo (por su nombre) coloreadas con el tema actual. */
export function useHighlightedLines(fileName, lines) {
  const mode = useThemeMode();
  const [parser, setParser] = useState(null);
  useEffect(() => {
    let live = true;
    setParser(null);
    if (!fileName) return undefined;
    loadLanguage(fileName).then((lang) => { if (live) setParser(lang?.language?.parser ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [fileName]);
  return useMemo(() => {
    if (!parser || !lines.length) return null;
    const style = highlightStyleFor(mode);
    mount(style);
    try { return highlight(parser, style, lines); } catch { return null; }
  }, [parser, mode, lines]);
}
