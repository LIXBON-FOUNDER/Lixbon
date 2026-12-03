/**
 * Módulo ÚNICO de textos del ADE para el modelo Task/Attempt (F3): etiquetas de estado, tonos y
 * copia de errores. El estado siempre se muestra como texto; el color (tono) solo lo acompaña.
 * Un valor que el cliente no reconoce se presenta como «Estado no reconocido» en tono neutro: el
 * valor crudo va solo al detalle técnico, nunca al texto principal ni a un estilo de error.
 */

/** Estados de ejecución de una Task F2 (LXO-91). */
export const TASK_STATUS_LABELS = Object.freeze({
  not_started: 'Sin iniciar',
  pending_approval: 'Pendiente de aprobación',
  starting: 'Iniciando',
  running: 'En ejecución',
  waiting: 'Esperando',
  awaiting_terminal_approval: 'Esperando aprobación de terminal',
  done: 'Terminada',
  failed: 'Fallida',
  stopped: 'Detenida',
  exited: 'Cerrada',
});

/** Estados del Attempt (migración 008 / LXO-119). */
export const ATTEMPT_STATUS_LABELS = Object.freeze({
  pending_approval: 'Pendiente de aprobación',
  starting: 'Iniciando',
  running: 'En ejecución',
  waiting: 'Esperando',
  awaiting_terminal_approval: 'Esperando aprobación de terminal',
  done: 'Terminado',
  failed: 'Falló',
  stopped: 'Cancelado',
  exited: 'Cerrado',
});

const ATTEMPT_STATUS_TONES = Object.freeze({
  pending_approval: 'waiting',
  starting: 'active',
  running: 'active',
  waiting: 'waiting',
  awaiting_terminal_approval: 'waiting',
  done: 'done',
  failed: 'failed',
  stopped: 'stopped',
  exited: 'exited',
});

/** Estado derivado de la Task en vNext (ADR D17, `task_derived_state`). */
export const TASK_STATE_LABELS = Object.freeze({
  open: 'Abierta',
  in_progress: 'En curso',
  in_review: 'En revisión',
  integrated: 'Integrada',
  discarded: 'Descartada',
});

const TASK_STATE_TONES = Object.freeze({
  open: 'neutral', in_progress: 'active', in_review: 'waiting', integrated: 'done', discarded: 'stopped',
});

export const UNKNOWN_STATUS_LABEL = 'Estado no reconocido';

/** `{label, tone, known, raw}`. Nunca lanza: un valor raro (o ausente) es «no reconocido», neutro. */
function info(labels, tones, raw) {
  const known = typeof raw === 'string' && Object.hasOwn(labels, raw);
  return known
    ? { label: labels[raw], tone: tones[raw], known: true, raw }
    : { label: UNKNOWN_STATUS_LABEL, tone: 'neutral', known: false, raw: raw === undefined ? null : raw };
}
export const attemptStatusInfo = (raw) => info(ATTEMPT_STATUS_LABELS, ATTEMPT_STATUS_TONES, raw);
export const taskStateInfo = (raw) => info(TASK_STATE_LABELS, TASK_STATE_TONES, raw);

export const COPY = Object.freeze({
  noAttempts: 'Sin intentos todavía',
  lastFailed: 'Falló',
  modelInactive: 'Este Core aún no usa tareas e intentos',
  notFound: 'Esta tarea ya no existe o es de otro proyecto',
  backToProject: 'Volver al proyecto',
  unavailable: 'El Core no responde. Prueba otra vez en unos segundos.',
  retry: 'Reintentar',
  genericError: 'No pudimos cargar esto. Prueba otra vez.',
  technicalDetail: 'Detalle técnico',
  notAvailable: 'no disponible',
  unknown: 'desconocido',
  copyPath: 'Copiar ruta',
  pathCopied: 'Ruta copiada',
  pathCopyFailed: 'No se pudo copiar la ruta',
  attemptOtherTask: 'Este intento no pertenece a esta tarea',
  openAttemptTask: 'Ir a su tarea',
  attemptHistory: 'Historial de intentos',
  attemptDetail: 'Detalle del intento',
  durationUnavailable: 'duración no disponible',
  hostUnavailable: 'Host desconocido',
  noArtifacts: 'Sin artefactos',
  prUrlHidden: 'Enlace del pull request oculto por seguridad',
  attemptDetailV2Unsupported: 'Este Core es antiguo: verás menos detalle y no el enlace del pull request.',
  noReview: 'Sin revisión registrada',
  noWorktree: 'Sin worktree registrado',
  attemptActivity: 'Actividad del intento',
  activityPerAttemptPartial: 'Actividad parcial: faltan la sesión y el worktree',
  activityGroupedByRun: 'Por ejecución. Solo muestra cuándo empezó, paró o terminó, no los mensajes del agente.',
  runInProgress: 'en curso',
  noAttemptActivity: 'Sin eventos del intento todavía',
  loadingAttemptActivity: 'Cargando la actividad…',
  attemptActivityTruncated: (limit) => `Mostrando los ${limit} eventos más recientes`,
  unknownEvent: 'Evento desconocido',
  // LXO-234 · Corte Task/Attempt al arrancar.
  cutApplied: 'Actualizamos el Core a tareas e intentos. Antes guardamos una copia de seguridad en:',
  cutDismiss: 'Entendido',
  cutLegacyNumbering: 'El Core se actualizó con una numeración antigua y no se puede abrir. Restaura la copia «pre-f3-cut» para seguir.',
  cutFailed: 'No pudimos actualizar el Core a tareas e intentos. Deshicimos el cambio y tus datos están intactos.',
  navLegacyMigrated: 'Abrimos tu última selección con el nuevo modelo de tareas e intentos.',
  navLegacyExpired: 'Tu última selección era de la versión anterior y ya no sirve. Elige un proyecto o una tarea.',
  navLegacyInvalid: 'Tu última selección no era válida y la descartamos.',
  navAttemptNeedsModel: 'No se puede abrir este intento: el Core aún no usa tareas e intentos.',
  navAttemptInvalid: 'Este enlace no lleva a un intento válido.',
  navAttemptNoProject: 'No se puede abrir este intento porque no indica su proyecto.',
  showDiscarded: (n) => `Mostrar descartadas (${n})`,
  hideDiscarded: 'Ocultar descartadas',
  cutModelUnavailable: 'El Core no está abierto, así que no pudimos comprobar la actualización.',
});

/** LXO-123 · Texto de un destino de navegación rechazado (`resolveNavTarget`). */
export function navRejectText(reason) {
  if (reason === 'model_inactive') return COPY.navAttemptNeedsModel;
  if (reason === 'no_project') return COPY.navAttemptNoProject;
  return COPY.navAttemptInvalid;
}

/** LXO-123 · Aviso de la migración de la selección F2 (`migratePersistedSelection`). */
export function navNoticeCopy(notice) {
  if (notice === 'migrated') return { tone: 'info', text: COPY.navLegacyMigrated };
  if (notice === 'expired') return { tone: 'warn', text: COPY.navLegacyExpired };
  return { tone: 'warn', text: COPY.navLegacyInvalid };
}

/** LXO-234 · Copia del aviso de arranque por código del corte. */
export function startupCutCopy(code) {
  if (code === 'core_cut_legacy_numbering') return { tone: 'error', text: COPY.cutLegacyNumbering };
  if (code === 'model_unavailable') return { tone: 'error', text: COPY.cutModelUnavailable };
  return { tone: 'error', text: COPY.cutFailed };
}

/** Copia por código de error estructurado (`coreErrorCode`). */
export function errorCopy(code) {
  if (code === 'core_model_inactive' || code === 'query_unsupported') return { tone: 'info', text: COPY.modelInactive, retry: false, back: false };
  if (code === 'model_not_found') return { tone: 'error', text: COPY.notFound, retry: false, back: true };
  if (code === 'model_unavailable') return { tone: 'error', text: COPY.unavailable, retry: true, back: false };
  return { tone: 'error', text: COPY.genericError, retry: true, back: false };
}

/** Frescura de la revisión: solo `review.status` del Core; si no se puede decidir, «desconocida». */
export const REVIEW_FRESHNESS_LABELS = Object.freeze({
  active: 'Vigente para este head',
  stale: 'Desactualizada: el head cambió desde la revisión',
  superseded: 'Reemplazada por una revisión posterior',
});
export function reviewFreshnessInfo(review) {
  if (!review || typeof review !== 'object') return { label: COPY.noReview, tone: 'neutral', known: true, raw: null };
  const known = typeof review.status === 'string' && Object.hasOwn(REVIEW_FRESHNESS_LABELS, review.status) && typeof review.head_commit === 'string' && review.head_commit !== '';
  return known
    ? { label: REVIEW_FRESHNESS_LABELS[review.status], tone: review.status === 'active' ? 'ok' : 'warn', known: true, raw: review.status }
    : { label: 'Frescura desconocida', tone: 'neutral', known: false, raw: review.status ?? null };
}

/** LXO-121 · Texto corto de cada evento `activity.attempt.*`; cualquier otra clave, COPY.unknownEvent. */
export const ATTEMPT_ACTIVITY_LABELS = Object.freeze({
  'activity.attempt.requested': 'Solicitado',
  'activity.attempt.approved': 'Aprobado',
  'activity.attempt.rejected': 'Rechazado',
  'activity.attempt.started': 'Iniciado',
  'activity.attempt.completed': 'Completado',
  'activity.attempt.failed': 'Falló',
  'activity.attempt.stopped': 'Detenido',
});

/**
 * Resto de los eventos `activity.attempt.*` que el catálogo del Core ya valida (ACTIVITY_V1_MESSAGE_KEYS). Van aparte de
 * ATTEMPT_ACTIVITY_LABELS porque el transporte valida esas claves por su cuenta: esta tabla solo pone texto corto.
 */
export const ATTEMPT_ACTIVITY_MORE_LABELS = Object.freeze({
  'activity.attempt.waiting': 'Esperando una respuesta',
  'activity.attempt.awaiting_terminal_approval': 'Esperando aprobación de terminal',
  'activity.attempt.resumed': 'Siguió en ejecución',
  'activity.attempt.exited': 'Salió sin cerrarse',
  'activity.attempt.integrated': 'Integrado',
  'activity.attempt.adopted': 'Adoptado',
  'activity.attempt.continued': 'Continuado',
  'activity.attempt.retried': 'Reintentado',
  'activity.attempt.forked': 'Bifurcado',
  'activity.attempt.queued': 'Instrucción en cola',
  'activity.attempt.queue_delivered': 'Instrucción de la cola entregada',
  'activity.attempt.queue_cancelled': 'Instrucción de la cola cancelada',
  'activity.attempt.queue_failed': 'No se pudo entregar la instrucción de la cola',
  'activity.attempt.instruction_requested': 'Instrucción al turno en curso pedida',
  'activity.attempt.instruction_result': 'Resultado de la instrucción al turno en curso',
  'activity.attempt.question_requested': 'Pregunta del proveedor',
  'activity.attempt.request_answered': 'Respuesta al proveedor',
  'activity.attempt.usage_reported': 'Uso informado por el proveedor',
  'activity.attempt.ownership_changed': 'Control del workspace cambiado',
  'activity.attempt.delegated': 'Trabajo delegado',
  'activity.attempt.dispatch_ambiguous': 'No se sabe si llegó a lanzarse',
});

/** Título de cada grupo de la actividad del intento (ver attemptTimeline.js). */
export const ATTEMPT_GROUP_LABELS = Object.freeze({ before: 'Solicitud y aprobación', closing: 'Cierre', after: 'Después' });
export const attemptRunLabel = (n) => `Ejecución ${n}`;

export function attemptActivityLabel(messageKey) {
  if (Object.hasOwn(ATTEMPT_ACTIVITY_LABELS, messageKey)) return ATTEMPT_ACTIVITY_LABELS[messageKey];
  if (Object.hasOwn(ATTEMPT_ACTIVITY_MORE_LABELS, messageKey)) return ATTEMPT_ACTIVITY_MORE_LABELS[messageKey];
  return COPY.unknownEvent;
}

export function isKnownAttemptActivity(messageKey) {
  return Object.hasOwn(ATTEMPT_ACTIVITY_LABELS, messageKey) || Object.hasOwn(ATTEMPT_ACTIVITY_MORE_LABELS, messageKey);
}
