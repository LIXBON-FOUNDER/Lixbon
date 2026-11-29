// ViewActive.js — «¿esta vista se está viendo?». Los modos (y las pestañas de Git) se quedan
// montados aunque estén ocultos; las partes que sondean o escuchan el teclado preguntan aquí
// para callar mientras no se ven. Sin proveedor, todo se considera visible.
import { createContext, useContext } from 'react';

export const ViewActiveContext = createContext(true);
export const useViewActive = () => useContext(ViewActiveContext);
