// composerModes.js — los modos del compositor como los nombran los tableros y Ajustes
// («Preguntar · Editar · Autónomo»), más Plan y Solo responder. Con el agente de Lixbon
// cada modo es una combinación de lo que ya existe: el modo del chat y si aplica
// cambios o ejecuta comandos sin preguntar (lo mismo que elige la bienvenida).
import { useChatStore } from '../store/chatStore';
import { CLAUDE_MODES } from '../lib/claudeCode';

export const LIXBON_MODES = [
  { id: 'preguntar', label: 'Preguntar', desc: 'Lee la carpeta y te pregunta antes de editar o ejecutar.', apply: { chatMode: 'agent', autoApprove: false, autoRunCommands: false } },
  { id: 'editar', label: 'Editar', desc: 'Edita sin preguntar; los comandos te preguntan.', apply: { chatMode: 'agent', autoApprove: true, autoRunCommands: false } },
  { id: 'autonomo', label: 'Autónomo', desc: 'Edita y ejecuta sin preguntar. Úsalo en carpetas que puedas rehacer.', apply: { chatMode: 'agent', autoApprove: true, autoRunCommands: true } },
  { id: 'plan', label: 'Plan', desc: 'Investiga y propone un plan antes de tocar nada.', apply: { chatMode: 'plan' } },
  { id: 'responder', label: 'Solo responder', desc: 'Responde sobre el código sin modificarlo.', apply: { chatMode: 'ask' } },
];

/** Modo de Lixbon que corresponde al estado del chat. */
export function lixbonModeOf({ chatMode, autoApprove, autoRunCommands }) {
  if (chatMode === 'plan') return 'plan';
  if (chatMode === 'ask') return 'responder';
  if (autoRunCommands) return 'autonomo';
  return autoApprove ? 'editar' : 'preguntar';
}

export function applyLixbonMode(id) {
  const mode = LIXBON_MODES.find((m) => m.id === id);
  if (!mode) return;
  const chat = useChatStore.getState();
  const { chatMode, autoApprove, autoRunCommands } = mode.apply;
  chat.setChatMode(chatMode);
  if (autoApprove !== undefined) chat.setAutoApprove(autoApprove);
  if (autoRunCommands !== undefined) chat.setAutoRunCommands(autoRunCommands);
}

/** Claude Code: sus modos de permisos, con «Editar» en vez de «Aceptar ediciones». */
export const CLAUDE_COMPOSER_MODES = CLAUDE_MODES.map((m) => (m.id === 'acceptEdits' ? { ...m, label: 'Editar' } : m));
