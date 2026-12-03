// Kbd.jsx — una combinación de teclas como chips. Las teclas con símbolo llevan su icono (Enter ⏎,
// Mayús ⇧, retroceso, flechas); las demás, su nombre corto. En Mac, Ctrl se muestra como ⌘.
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

const Svg = ({ children }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const ICONS = {
  enter: <Svg><path d="M20 5v7a3 3 0 0 1-3 3H5" /><path d="m9 11-4 4 4 4" /></Svg>,
  shift: <Svg><path d="M12 4 4 12h4v7h8v-7h4Z" /></Svg>,
  backspace: <Svg><path d="M20 6H9l-5 6 5 6h11Z" /><path d="m12 10 4 4m0-4-4 4" /></Svg>,
  up: <Svg><path d="M12 19V5m-6 6 6-6 6 6" /></Svg>,
  down: <Svg><path d="M12 5v14m6-6-6 6-6-6" /></Svg>,
};
const NAMES = { ctrl: isMac ? '⌘' : 'Ctrl', mod: isMac ? '⌘' : 'Ctrl', alt: isMac ? '⌥' : 'Alt', esc: 'Esc', tab: 'Tab', space: 'Espacio' };
const SPOKEN = { enter: 'Enter', shift: 'Mayús', backspace: 'Retroceso', up: 'Flecha arriba', down: 'Flecha abajo', ctrl: isMac ? 'Comando' : 'Ctrl', mod: isMac ? 'Comando' : 'Ctrl', alt: isMac ? 'Opción' : 'Alt' };

/** `keys`: ['ctrl', 'shift', 'enter'] o 'ctrl+enter'. */
export function Kbd({ keys, className = '' }) {
  const list = Array.isArray(keys) ? keys : String(keys).split('+');
  const label = list.map((k) => SPOKEN[k] ?? NAMES[k] ?? k.toUpperCase()).join(' + ');
  return (
    <span className={`kbd ${className}`.trim()} aria-label={label} role="img">
      {list.map((k) => <kbd key={k} className="kbd__k">{ICONS[k] ?? NAMES[k] ?? k.toUpperCase()}</kbd>)}
    </span>
  );
}

/** Texto plano de una combinación, para títulos y lectores de pantalla. */
export const kbdText = (keys) => (Array.isArray(keys) ? keys : String(keys).split('+')).map((k) => SPOKEN[k] ?? NAMES[k] ?? k.toUpperCase()).join('+');

/** Mientras se mantiene Ctrl (o Cmd), <html> lleva `kbd-ctrl`: los composers enseñan entonces sus
 * atajos y en reposo no muestran ninguno. Se instala una vez, desde App. */
export function installCtrlHint() {
  if (typeof document === 'undefined' || document.__lxCtrlHint) return;
  document.__lxCtrlHint = true;
  const root = document.documentElement;
  const sync = (e) => root.classList.toggle('kbd-ctrl', Boolean(e.ctrlKey || e.metaKey));
  window.addEventListener('keydown', sync, true);
  window.addEventListener('keyup', sync, true);
  window.addEventListener('blur', () => root.classList.remove('kbd-ctrl'));
}
