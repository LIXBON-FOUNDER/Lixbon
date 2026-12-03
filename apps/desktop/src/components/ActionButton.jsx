// ActionButton.jsx — botón de una acción que tarda (aceptar, rechazar, reintentar, enviar…).
// Mientras su promesa corre enseña un giro en su sitio, conserva su ancho y su color, y no
// acepta otro clic. `busy` lo fuerza desde fuera (cuando el trabajo lo lleva otro componente).
import { useEffect, useRef, useState } from 'react';

export function ActionButton({ onClick, busy = false, disabled = false, className = 'x-btn', children, ...rest }) {
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  // En StrictMode el efecto se monta, se limpia y se vuelve a montar: hay que volver a marcarlo vivo,
  // o el giro no se quitaría nunca.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const running = busy || pending;

  const run = async (event) => {
    if (running) return;
    setPending(true);
    try {
      await onClick?.(event);
    } finally {
      if (alive.current) setPending(false);
    }
  };

  return (
    <button
      type="button"
      {...rest}
      className={className}
      // El que corre no se ve deshabilitado aunque sus hermanos sí lo estén (comparten `busy`).
      disabled={disabled && !running}
      aria-busy={running || undefined}
      onClick={run}
    >
      {children}
    </button>
  );
}
