// EmptyState.jsx — estado vacío centrado: ilustración con la iconografía de Lixbon (objeto + marca),
// título, frase en gris y, si hace falta, una acción (con estado de carga si es asíncrona).
import { Icono } from '@lixbon/icons';
import { ActionButton } from './ActionButton.jsx';
import './EmptyState.css';

/** Objeto grande y tenue (icono de línea de Lixbon) con una marca de estado en su esquina. */
export function StatusIllustration({ objeto = 'chat', marca = 'sin-conexion', tono = 'danger' }) {
  return (
    <span className="c-empty__art" aria-hidden="true">
      <span className="c-empty__halo" />
      <span className="c-empty__tile"><Icono nombre={objeto} size={36} /></span>
      <span className={`c-empty__mark c-empty__mark--${tono}`}><Icono nombre={marca} size={16} /></span>
    </span>
  );
}

/** La conversación no se pudo abrir porque no hay conexión con Lixbon. */
export function BrokenChatIllustration() {
  return <StatusIllustration objeto="chat" marca="sin-conexion" tono="danger" />;
}

const MIN_BUSY_MS = 600; // el giro se ve aunque el fallo llegue al instante

export function EmptyState({ illustration, title, text, action }) {
  const run = async () => {
    const started = Date.now();
    try { await action.onClick(); } finally {
      const left = MIN_BUSY_MS - (Date.now() - started);
      if (left > 0) await new Promise((r) => setTimeout(r, left));
    }
  };
  return (
    <div className="c-empty" role="status">
      {illustration}
      <h2 className="c-empty__t">{title}</h2>
      {text && <p className="c-empty__p">{text}</p>}
      {action && <ActionButton className="x-btn c-empty__act" onClick={run}>{action.label}</ActionButton>}
    </div>
  );
}
