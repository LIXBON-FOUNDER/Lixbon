// cmTheme.js — tema de CodeMirror del tablero «IDE · Editor con agente»: Lixbon Brand Sans
// con cifras tabulares, 13/23, canal de números de 58 px con el número a 18 del código, la línea actual apenas
// marcada y la paleta de sintaxis del lienzo (palabras clave lila, funciones azul,
// cadenas en el acento, números ámbar, tipos naranja y comentarios en gris).
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const PALETTES = {
  // .x-sk/.x-ss/.x-sy/.x-sn/.x-sc del exportado IdeNuevoEditor.dc.html.
  dark: {
    // Más vivos que los del lienzo (2026-11-28): los de antes se veían apagados.
    comment: '#858585',
    keyword: '#E2A6FF',
    string: '#C3D856',
    fn: '#6FC1FF',
    type: '#FFB66E',
    number: '#FFCC66',
    tag: '#FF8FA8',
    invalid: '#FF907A',
    accentRgb: '195, 216, 86',
    searchRgb: '255, 178, 36',
  },
  light: {
    comment: '#8A8A82',
    keyword: '#A12E8C',
    string: '#8A5A00',
    fn: '#1F5FB0',
    type: '#6B3FC4',
    number: '#9A6A00',
    tag: '#2A7A3E',
    invalid: '#B3362B',
    accentRgb: '110, 130, 20',
    searchRgb: '200, 150, 0',
  },
};

const C = {
  ink: 'var(--ink)',
  body: 'var(--ink-body)',
  muted: 'var(--ink-muted)',
  faint: 'var(--ink-disabled)',
};

const buildTheme = (mode) => {
  const P = PALETTES[mode];
  return EditorView.theme(
  {
    '&': { height: '100%', backgroundColor: 'transparent', color: C.ink },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6', fontVariantLigatures: 'none', fontVariantNumeric: 'tabular-nums' },
    '.cm-content': { caretColor: C.ink, padding: '8px 0 40vh' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: C.ink, borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(var(--ink-rgb), 0.2) !important',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(var(--ink-rgb), 0.05)', boxShadow: 'inset 2px 0 0 rgba(var(--ink-rgb), 0.55)' },
    '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--code-gutter)', border: 'none' },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 18px 0 0', minWidth: '58px', textAlign: 'right' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink)' },
    '.cm-foldGutter .cm-gutterElement': { color: C.faint, transition: 'color .15s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '20px' },
    '.cm-foldmark': { display: 'inline-flex', cursor: 'pointer', transition: 'transform .15s ease' },
    '.cm-foldmark:not(.is-open)': { transform: 'rotate(-90deg)' },
    '.cm-foldGutter .cm-gutterElement:hover': { color: C.ink },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-4)', color: C.muted, border: 'none', borderRadius: '7px', padding: '0 6px' },
    '&.cm-focused .cm-matchingBracket': { backgroundColor: `rgba(${P.accentRgb}, 0.18)`, outline: 'none' },
    '.cm-searchMatch': { backgroundColor: `rgba(${P.searchRgb}, 0.22)`, borderRadius: '2px' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: `rgba(${P.searchRgb}, 0.42)` },
    '.cm-selectionMatch': { backgroundColor: 'rgba(var(--ink-rgb), 0.07)' },
    '.cm-tooltip': { backgroundColor: 'var(--pop)', color: C.ink, border: 'none', borderRadius: '10px', overflow: 'hidden', boxShadow: 'var(--sombra-menu)', fontFamily: 'var(--font-ui)', fontSize: '14px' },
    '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--danger)', textUnderlineOffset: '4px', textDecorationThickness: '1px' },
    '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--warn)', textUnderlineOffset: '4px', textDecorationThickness: '1px' },
    '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', maxHeight: '260px', padding: '4px' },
    '.cm-tooltip-autocomplete > ul > li': { borderRadius: '5px', padding: '3px 8px' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--surface-6)', color: C.ink },
    '.cm-completionIcon': { opacity: 0.6 },
    '.cm-panels': { backgroundColor: 'var(--surface-2)', color: C.ink, border: 'none' },
    '.cm-panels.cm-panels-top': { borderBottom: 'none' },
    '.cm-panel.cm-search': { padding: '8px 12px', fontFamily: 'var(--font-ui)', fontSize: '14px' },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': {
      backgroundColor: 'var(--surface-4)', color: C.ink, border: 'none', borderRadius: '7px', padding: '4px 8px', fontFamily: 'inherit',
    },
    '.cm-panel.cm-search button:hover': { backgroundColor: 'var(--surface-5)' },
    '.cm-panel.cm-search label': { color: C.muted },
    '.cm-button': { backgroundImage: 'none' },
    '.cm-textfield': { border: 'none' },
  },
  { dark: mode === 'dark' },
  );
};

const buildStyle = (mode) => {
  const P = PALETTES[mode];
  return HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier], color: P.keyword },
    { tag: [t.string, t.special(t.string), t.regexp], color: P.string },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: P.fn },
    { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: P.type },
    { tag: [t.number, t.bool, t.null, t.atom], color: P.number },
    { tag: [t.variableName, t.definition(t.variableName)], color: C.ink },
    { tag: [t.propertyName, t.attributeValue], color: C.body },
    { tag: [t.attributeName], color: P.type },
    { tag: [t.tagName, t.angleBracket], color: P.tag },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: P.comment },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: 'var(--ink-soft)' },
    { tag: [t.heading], color: C.ink, fontWeight: '500' },
    { tag: [t.link, t.url], color: P.fn, textDecoration: 'underline' },
    { tag: [t.emphasis], fontStyle: 'italic' },
    { tag: [t.strong], fontWeight: '500' },
    { tag: [t.invalid], color: P.invalid },
  ]);
};

const STYLES = { dark: buildStyle('dark'), light: buildStyle('light') };

const THEMES = {
  dark: [buildTheme('dark'), syntaxHighlighting(STYLES.dark)],
  light: [buildTheme('light'), syntaxHighlighting(STYLES.light)],
};

export const cmThemeFor = (mode) => THEMES[mode];
/** El resaltado del editor, para pintar código fuera de CodeMirror (el diff de Git). */
export const highlightStyleFor = (mode) => STYLES[mode];
