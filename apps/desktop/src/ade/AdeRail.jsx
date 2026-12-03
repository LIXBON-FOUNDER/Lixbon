// AdeRail.jsx — barra de actividad del ADE (tableros 05): la misma que la del IDE, con
// Trabajo, Archivos, Cambios, Hosts e Integraciones; cada una cambia el lateral. Ajustes abajo.
// El punto ámbar de Trabajo avisa de que algo espera tu decisión.
import { Icono } from '@lixbon/icons';
import { useWorkbenchStore, selectSidePanels } from '../store/workbenchStore';
import { useCoreQuery } from './useCoreQuery';

const ITEMS = [
  { id: 'work', label: 'Trabajo', icon: 'tablero' },
  { id: 'files', label: 'Archivos', icon: 'carpeta' },
  { id: 'changes', label: 'Cambios', icon: 'git' },
  { id: 'hosts', label: 'Hosts', icon: 'servidor' },
  { id: 'integrations', label: 'Integraciones', icon: 'apps' },
];

export function AdeRail() {
  const side = useWorkbenchStore((s) => s.adeSide);
  const leftOpen = useWorkbenchStore((s) => selectSidePanels(s).left);
  const page = useWorkbenchStore((s) => s.page);
  const attention = useCoreQuery('attention_list', {}, { pollMs: 10000 });
  const waiting = (attention.data?.items ?? []).length > 0;
  const toggleSettings = () => {
    const wb = useWorkbenchStore.getState();
    if (wb.page === 'settings') wb.closePage();
    else wb.openSettings('orch');
  };
  return (
    <nav className="x-rail" aria-label="Barra de actividad del ADE">
      {ITEMS.map(({ id, label, icon }) => {
        const on = leftOpen && side === id;
        return (
          <button key={id} type="button" className={on ? 'on' : ''} aria-label={label} aria-current={on ? 'true' : undefined} data-tip={label} onClick={() => useWorkbenchStore.getState().showAdeSide(id)}>
            <Icono nombre={icon} size={19} />
            {id === 'work' && waiting && <i aria-label="Algo espera tu decisión" />}
          </button>
        );
      })}
      <button type="button" className={`x-rail-end ${page === 'settings' ? 'on' : ''}`} onClick={toggleSettings} aria-label="Ajustes" aria-pressed={page === 'settings'} data-tip="Ajustes · Ctrl ,">
        <Icono nombre="ajustes" size={19} />
      </button>
    </nav>
  );
}
