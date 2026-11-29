// RunMark.jsx — cómo va un agente o un servicio, a la derecha de su fila (como los estados de
// Linear, sin copiarlos): en curso (anillo con medio círculo que gira despacio), hecho (círculo
// lleno con check, en gris: el color queda para lo que te necesita o falla), error (círculo lleno con cruz) y en pausa (anillo con
// dos barras). Sustituye a la ola y al verde de «terminado» en los laterales.
const LABEL = { progress: 'En curso', done: 'Hecho', error: 'Con error', paused: 'En pausa' };

/** Estado de un intento, una tarea o una sesión del Core → estado de la marca. */
export function runState(status) {
  if (['running', 'starting', 'waiting', 'awaiting_terminal_approval', 'active', 'working', 'in_progress', 'streaming'].includes(status)) return 'progress';
  if (['done', 'integrated', 'completed', 'ok'].includes(status)) return 'done';
  if (['failed', 'error'].includes(status)) return 'error';
  return 'paused';
}

export function RunMark({ state, size = 18, title }) {
  const label = title ?? LABEL[state] ?? LABEL.paused;
  return (
    <span className={`runmark runmark--${state}`} title={label} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {state === 'progress' && (
          <>
            <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path className="runmark__pie" d="M8 4.25A3.75 3.75 0 0 1 8 11.75Z" fill="currentColor" />
          </>
        )}
        {state === 'done' && (
          <>
            <circle cx="8" cy="8" r="7" fill="currentColor" />
            <path d="m5.1 8.2 2 2 3.8-4" fill="none" stroke="var(--runmark-on)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {state === 'error' && (
          <>
            <circle cx="8" cy="8" r="7" fill="currentColor" />
            <path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8" fill="none" stroke="var(--runmark-on)" strokeWidth="1.6" strokeLinecap="round" />
          </>
        )}
        {state === 'paused' && (
          <>
            <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M6.5 5.8v4.4m3-4.4v4.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
      </svg>
    </span>
  );
}
