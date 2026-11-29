// adeView.js — cómo se cuenta el trabajo del Core en el ADE (tableros 05): el icono de estado,
// la línea de detalle, la letra del intento, las fases y los números. Funciones puras: el Core
// manda los códigos y aquí solo se eligen palabras e iconos.
import { providerName } from '../orch/agent/agentIdentity';

const FINAL = new Set(['done', 'failed', 'stopped', 'exited']);
const WORKING = new Set(['starting', 'running']);

/** A, B, C… según el número del intento. */
export const attemptLetter = (n) => (Number.isSafeInteger(n) && n >= 1 ? String.fromCharCode(64 + ((n - 1) % 26) + 1) : '?');

export const isWorking = (status) => WORKING.has(status);
export const isFinalStatus = (status) => FINAL.has(status);

/** Tarea a partir de un id de intento (`<task>-a<n>`, migración 008). */
export const taskIdOfAttempt = (attemptId) => (typeof attemptId === 'string' ? attemptId.replace(/-a\d+$/, '') : null);

/** La Attention más urgente de una lista: lo que decide el icono y la frase de la fila. */
const ATTENTION_ORDER = ['environment_blocked', 'approval', 'question', 'conflict', 'failed', 'risk', 'review_ready'];
export function topAttention(items = []) {
  return [...items].sort((a, b) => ATTENTION_ORDER.indexOf(a.category) - ATTENTION_ORDER.indexOf(b.category))[0] ?? null;
}

/** Icono (StatusIcon) y frase de una Attention. */
export function attentionLook(item) {
  switch (item?.category) {
    case 'approval': return { icon: item.severity === 'critical' || item.severity === 'high' ? 'permission-high' : 'permission', line: 'te pide permiso' };
    case 'question': return { icon: 'question', line: 'te hizo una pregunta' };
    case 'environment_blocked': return { icon: 'network', line: 'en pausa: entorno bloqueado' };
    case 'conflict': return { icon: 'failed', line: 'conflicto al integrar' };
    case 'failed': return { icon: 'failed', line: 'falló' };
    case 'review_ready': return { icon: 'review', line: 'para revisar' };
    case 'risk': return { icon: 'need', line: 'aviso de riesgo' };
    default: return null;
  }
}

/** Icono y frase de un estado de ejecución (Task F2 o intento). */
export function statusLook(status) {
  switch (status) {
    case 'not_started': return { icon: 'paused', line: 'sin empezar' };
    case 'pending_approval': return { icon: 'permission', line: 'espera tu aprobación' };
    case 'starting': return { icon: 'active', line: 'arrancando' };
    case 'running': return { icon: 'active', line: 'trabajando' };
    case 'waiting': return { icon: 'need', line: 'esperando' };
    case 'awaiting_terminal_approval': return { icon: 'permission', line: 'te pide permiso en la terminal' };
    case 'done': return { icon: 'done', line: 'terminada' };
    case 'failed': return { icon: 'failed', line: 'falló' };
    case 'stopped': return { icon: 'paused', line: 'en pausa' };
    case 'exited': return { icon: 'paused', line: 'cerrada' };
    default: return { icon: 'idle', line: 'estado desconocido' };
  }
}

/**
 * Icono y frase de una fila de Task: lo que te pide manda; si solo hay algo para revisar y la Task
 * sigue trabajando con otro intento, manda el trabajo (la revisión se ve en Atención).
 */
export function rowLook(task, attention, vNext) {
  const signal = topAttention(attention);
  const own = vNext ? taskLook(task) : statusLook(task.status);
  if (!signal) return own;
  if ((signal.category === 'review_ready' || signal.category === 'risk') && own.icon === 'active') return own;
  return attentionLook(signal);
}

/** Icono y frase de una Task del modelo Task/Attempt. */
export function taskLook(task) {
  const current = task?.current_attempt ?? null;
  if (task?.intent === 'discarded' || task?.state === 'discarded') return { icon: 'paused', line: 'descartada' };
  if (task?.state === 'integrated') return { icon: 'done', line: 'integrada' };
  if (!current) return { icon: 'paused', line: 'sin intentos' };
  if (WORKING.has(current.status) && task.attempt_count > 1) return { icon: 'active', line: `${task.attempt_count} intentos` };
  if (task?.state === 'in_review') return { icon: 'review', line: 'para revisar' };
  return statusLook(current.status);
}

/** Nombre del proveedor tal como lo enseña el ADE. */
export const agentName = (provider) => providerName(provider);

/** «18 min», «1 h 12 min», «40 s». */
export function shortDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** «hace 3 min», «ayer»… para filas de Atención y Hosts. */
export function ago(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return null;
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'ahora';
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  if (s < 172800) return 'ayer';
  return new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

/** «ahora», «hace 3 min», «ayer»: para frases. */
export function since(ms, now = Date.now()) {
  const t = ago(ms, now);
  if (!t) return null;
  return t === 'ahora' || t === 'ayer' || /\d [a-z]{3}\.?$/.test(t) ? t : `hace ${t}`;
}

/** Tiempo de un intento: en marcha (hasta ahora) o en total (hasta que terminó). */
export function attemptElapsed(attempt, now = Date.now()) {
  if (!attempt) return null;
  const start = attempt.started_at ?? attempt.created_at;
  if (!Number.isFinite(start)) return null;
  const end = Number.isFinite(attempt.ended_at) ? attempt.ended_at : now;
  return { text: shortDuration(end - start), running: !Number.isFinite(attempt.ended_at) };
}

export const PHASES = ['Preparación', 'Ejecución', 'Verificación', 'Revisión · tú', 'Integración · tú'];

/**
 * Fases del intento (Preparación → Integración). El Core da el estado, la revisión y si se integró;
 * de ahí sale en qué etapa está. Devuelve un estado por fase: 'ok' | 'cur' | 'err' | ''.
 */
export function attemptPhases({ status, review = null, integrated = false, acceptance = null }) {
  const accepted = review?.verdict === 'accepted' || acceptance === 'accepted';
  const rejected = review?.verdict === 'rejected' || acceptance === 'rejected';
  if (integrated) return ['ok', 'ok', 'ok', 'ok', 'ok'];
  switch (status) {
    case 'pending_approval':
    case 'starting': return ['cur', '', '', '', ''];
    case 'running':
    case 'waiting':
    case 'awaiting_terminal_approval': return ['ok', 'cur', '', '', ''];
    case 'failed': return ['ok', 'err', '', '', ''];
    case 'stopped':
    case 'exited': return ['ok', 'err', '', '', ''];
    case 'done':
      if (accepted) return ['ok', 'ok', 'ok', 'ok', 'cur'];
      if (rejected) return ['ok', 'ok', 'ok', 'err', ''];
      return ['ok', 'ok', 'ok', 'cur', ''];
    default: return ['', '', '', '', ''];
  }
}

/** Texto y forma de la pastilla de estado de la cabecera. */
export function headerState({ status, review = null, integrated = false, attention = null }) {
  if (attention?.category === 'approval') return { text: 'Te pide permiso', tone: 'warn' };
  if (attention?.category === 'question') return { text: 'Te hizo una pregunta', tone: 'warn' };
  if (attention?.category === 'environment_blocked') return { text: 'En pausa: entorno bloqueado', tone: 'danger' };
  if (integrated) return { text: 'Integrado', tone: 'ok' };
  switch (status) {
    case 'pending_approval': return { text: 'Espera tu aprobación', tone: 'warn' };
    case 'starting': return { text: 'Arrancando', working: true };
    case 'running': return { text: 'Trabajando', working: true };
    case 'waiting': return { text: 'Esperando', tone: 'warn' };
    case 'awaiting_terminal_approval': return { text: 'Te pide permiso', tone: 'warn' };
    case 'done': return review?.verdict === 'accepted' ? { text: 'Revisado', tone: 'ok' } : { text: 'Para revisar', tone: 'warn' };
    case 'failed': return { text: 'Falló', tone: 'danger' };
    case 'stopped': return { text: 'En pausa', tone: 'muted' };
    case 'exited': return { text: 'Cerrado', tone: 'muted' };
    default: return { text: 'Estado desconocido', tone: 'muted' };
  }
}

/** Un dato con procedencia del Core (`{provenance, value}`): su valor solo si se conoce. */
export const known = (evidence) => (evidence && evidence.provenance !== 'unknown' ? evidence.value : null);

/** «880 k», «1,2 M» tokens. */
export function tokens(n) {
  if (!Number.isFinite(n)) return null;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('es', { maximumFractionDigits: 1 })} M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} k`;
  return String(n);
}

/** «1,42 USD». */
export const usd = (n) => (Number.isFinite(n) ? `${n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD` : null);

/** Riesgo de un archivo cambiado según su ruta: lo que toca configuración, CI o dependencias pesa más. */
export function fileRisk(path) {
  const p = String(path || '').toLowerCase();
  if (/(^|\/)(\.github|ci|deploy|infra|migrations?)\//.test(p) || /(secret|auth|token|password|\.env)/.test(p)) return 'high';
  if (/(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|\.md$/.test(p)) return 'low';
  return 'medium';
}
