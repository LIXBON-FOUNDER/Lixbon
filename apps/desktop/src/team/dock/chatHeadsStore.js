// chatHeadsStore.js — qué chat de Team está desplegado sobre la barra inferior y si está abierto
// el selector de conversaciones. Sin dependencias de Team para poder usarlo desde cualquier sitio
// (comandos, menú de Team) sin cargar su código.
import { create } from 'zustand';

export const useChatHeads = create((set) => ({
  open: null, // id de la conversación desplegada
  choosing: false,
  abrir: (open) => set({ open, choosing: false }),
  alternar: (id) => set((s) => ({ open: s.open === id ? null : id, choosing: false })),
  cerrar: () => set({ open: null }),
  elegir: (choosing = true) => set((s) => ({ choosing, open: choosing ? null : s.open })),
}));
