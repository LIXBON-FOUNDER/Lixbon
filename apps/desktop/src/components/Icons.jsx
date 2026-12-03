// Icons.jsx — iconos del IDE sobre @lixbon/icons (rejilla 24, extremos redondos).
// Los nombres Icon* se conservan para no tocar cada llamada; cada uno es el
// icono del set compartido que usan los tableros del IDE y el ADE (lienzo 05 y 06).
// El trazo del IDE es 1,75 (marco.css, `.ico`). Todos heredan currentColor.
import { Icono } from '@lixbon/icons';

const icono = (nombre) => {
  const C = ({ size = 18, ...p }) => <Icono nombre={nombre} size={size} {...p} />;
  C.displayName = `Icono(${nombre})`;
  return C;
};

export const IconPlus = icono('mas');
export const IconNew = icono('nuevo');
export const IconSearch = icono('buscar');
export const IconList = icono('lista');
export const IconWarn = icono('alerta');
export const IconBook = icono('libro');
export const IconPanel = icono('panel');
export const IconChat = icono('chat');
export const IconDots = icono('opciones');
export const IconChevronRight = icono('siguiente');
export const IconChevronLeft = icono('anterior');
export const IconChevronDown = icono('abajo');
export const IconChevronUp = icono('arriba');
export const IconGear = icono('ajustes');
export const IconSend = icono('flecha-arriba');
export const IconArrowUp = icono('flecha-arriba');
export const IconArrowDown = icono('flecha-abajo');
export const IconArrowRight = icono('avanzar');
export const IconStop = icono('detener');
export const IconClip = icono('clip');
export const IconGlobe = icono('globo');
export const IconPencil = icono('editar');
export const IconTrash = icono('borrar');
export const IconArchive = icono('archivar');
export const IconLogout = icono('salir');
export const IconX = icono('cerrar');
export const IconCopy = icono('copiar');
export const IconCheck = icono('hecho');
export const IconUser = icono('usuario');
export const IconMascota = icono('mascota');
export const IconChart = icono('grafica');
export const IconEye = icono('ojo');
export const IconEyeOff = icono('ojo-off');
export const IconFolder = icono('carpeta');
export const IconFolderOpen = icono('carpeta-abierta');
export const IconFolderPlus = icono('carpeta-nueva');
export const IconFile = icono('archivo');
export const IconFileCode = icono('archivo-codigo');
export const IconFilePlus = icono('archivo-nuevo');
export const IconRefresh = icono('refrescar');
export const IconRotate = icono('girar');
export const IconTerminal = icono('terminal');
export const IconPlay = icono('reproducir');
export const IconHammer = icono('construir');
export const IconGitBranch = icono('git');
export const IconGitCommit = icono('commit');
export const IconPullRequest = icono('pull-request');
export const IconWinMin = icono('minimizar');
export const IconWinMax = icono('maximizar');
export const IconWinRestore = icono('restaurar');
export const IconDownload = icono('descargar');
export const IconPuzzle = icono('apps');
export const IconExtensions = icono('apps');
export const IconSun = icono('claro');
export const IconMoon = icono('oscuro');
export const IconExternal = icono('externo');
export const IconHistory = icono('historial');
export const IconLayoutLeft = icono('panel');
export const IconLayoutBottom = icono('panel-inf');
export const IconLayoutRight = icono('panel-der');
export const IconPanelRight = icono('panel-der');
export const IconSplit = icono('dividir');
export const IconExpand = icono('expandir');
export const IconCursor = icono('cursor');
export const IconSliders = icono('deslizadores');
export const IconAt = icono('mencion');
export const IconImage = icono('imagen');
export const IconDevice = icono('monitor');
export const IconCode = icono('codigo');
export const IconShield = icono('escudo');
export const IconCpu = icono('cpu');
export const IconNodes = icono('nodos');
export const IconKeyboard = icono('teclado');
export const IconDatabase = icono('base-datos');
export const IconServer = icono('servidor');

/** Chevron de los desplegables: gira hacia arriba con `open`. */
export function IconChevron({ open = false, size = 18, className = '', ...p }) {
  return <Icono nombre="abajo" size={size} className={`ico-giro ${open ? 'is-open' : ''} ${className}`.trim()} {...p} />;
}
