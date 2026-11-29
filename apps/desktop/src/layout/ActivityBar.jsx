// ActivityBar.jsx — barra de actividad del IDE: solo paneles, nunca saltos de modo (los modos
// están arriba). Explorador, Buscar e Integraciones, y Ajustes abajo. En Diseño, Git y Agente
// el primer icono es el panel propio del modo (Capas, Cambios, Conversaciones) y todos se abren
// sin salir del modo. El activo lleva su icono relleno, como en la web.
import { useWorkbenchStore } from '../store/workbenchStore';
import { Icono } from '@lixbon/icons';
import { IconFolder, IconSearch, IconExtensions, IconGear } from '../components/Icons';

const ico = (nombre) => ({ size, relleno }) => <Icono nombre={nombre} size={size} relleno={relleno} />;

const SIDE = [
  { id: 'files', label: 'Explorador', kbd: 'Ctrl Mayús E', Icon: IconFolder },
  { id: 'search', label: 'Buscar en archivos', kbd: 'Ctrl Mayús F', Icon: IconSearch },
  { id: 'extensions', label: 'Integraciones', kbd: 'Ctrl Mayús X', Icon: IconExtensions },
];

// El panel propio de cada modo, primero en su barra.
const OWN = {
  design: { id: 'layers', label: 'Capas', kbd: null, Icon: ico('capas') },
  git: { id: 'changes', label: 'Cambios', kbd: null, Icon: ico('git') },
  agent: { id: 'sessions', label: 'Conversaciones', kbd: null, Icon: ico('chat') },
};

/** Qué botón está encendido: el lateral del modo, si está abierto. */
function activeItem({ mode, sideOpen, sideView, modeLeft, modeSide }) {
  if (OWN[mode]) return modeLeft ? modeSide : null;
  if (mode === 'editor') return sideOpen ? sideView : null;
  return null;
}

export function ActivityBar() {
  const mode = useWorkbenchStore((s) => s.mode);
  const sideOpen = useWorkbenchStore((s) => s.sideOpen);
  const sideView = useWorkbenchStore((s) => s.sideView);
  const page = useWorkbenchStore((s) => s.page);
  const modeLeft = useWorkbenchStore((s) => s.modePanels[s.mode]?.left ?? true);
  const modeSide = useWorkbenchStore((s) => s.modeSide[s.mode]);
  const on = activeItem({ mode, sideOpen, sideView, modeLeft, modeSide });
  const items = OWN[mode] ? [OWN[mode], ...SIDE] : SIDE;

  const pick = (id) => {
    const wb = useWorkbenchStore.getState();
    if (OWN[wb.mode]) { wb.showModeSide(id); return; }
    if (wb.mode !== 'editor') wb.setMode('editor');
    if (wb.mode === 'editor' && wb.sideOpen && wb.sideView === id) wb.toggleSide();
    else wb.showSide(id);
  };
  const toggleSettings = () => {
    const wb = useWorkbenchStore.getState();
    if (wb.page === 'settings') wb.closePage();
    else wb.openSettings();
  };

  return (
    <nav className="x-rail" aria-label="Barra de actividad">
      {items.map(({ id, label, kbd, Icon }) => (
        <button
          key={id}
          type="button"
          className={on === id ? 'on' : ''}
          onClick={() => pick(id)}
          aria-label={label}
          aria-current={on === id ? 'true' : undefined}
          data-tip={kbd ? `${label} · ${kbd}` : label}
        >
          <Icon size={22} relleno={on === id} />
        </button>
      ))}
      <button
        type="button"
        className={`x-rail-end ${page === 'settings' ? 'on' : ''}`}
        onClick={toggleSettings}
        aria-label="Ajustes"
        aria-pressed={page === 'settings'}
        data-tip="Ajustes · Ctrl ,"
      >
        <IconGear size={22} relleno={page === 'settings'} />
      </button>
    </nav>
  );
}
