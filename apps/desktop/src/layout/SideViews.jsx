// SideViews.jsx — los paneles laterales comunes (Explorador, Buscar, Integraciones), los mismos
// en el Editor y dentro de Diseño, Git y Agente, para no salir del modo al abrirlos.
import { FileTree } from '../sections/Workspace/FileTree';
import { SearchPanel } from '../sections/Search/SearchPanel';
import { McpList } from '../sections/Extensions/McpList';

export const COMMON_SIDES = new Set(['files', 'search', 'extensions']);

export function SideViews({ view }) {
  if (view === 'files') return <FileTree />;
  if (view === 'search') return <SearchPanel />;
  if (view === 'extensions') return <McpList />;
  return null;
}
