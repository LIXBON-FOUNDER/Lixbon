// IdeIcons.jsx — iconos del marco del IDE (modos, paneles, equipo y ventana) sobre
// @lixbon/icons. Los tres de panel tienen gemela rellena: se ve de un vistazo si
// el panel está abierto. Los modos usan los iconos del selector de los tableros.
import { Icono } from '@lixbon/icons';

const icono = (nombre) => {
  const C = ({ size = 16, filled = false, ...p }) => <Icono nombre={nombre} size={size} relleno={filled} {...p} />;
  C.displayName = `Icono(${nombre})`;
  return C;
};

export const IconModeAgent = icono('agente');
export const IconModeEditor = icono('codigo');
export const IconModeDesign = icono('paleta');
export const IconModeGit = icono('git');
export const IconModeOrch = icono('carriles'); // intentos avanzando en paralelo

export const IconPanelLeft = icono('panel');
export const IconPanelBottom = icono('panel-inf');
export const IconPanelRight = icono('panel-der');

export const IconGear = icono('ajustes');
export const IconTeamPeople = icono('equipo');
export const IconFolderBar = icono('carpeta');

export const IconMinimize = icono('minimizar');
export const IconMaximize = icono('maximizar');
export const IconRestore = icono('restaurar');
export const IconClose = icono('cerrar');
