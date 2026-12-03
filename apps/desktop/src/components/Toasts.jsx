import { Icono } from '@lixbon/icons';
import { useToastStore } from '../store/toastStore';
import { IconX } from './Icons';

// Las decisiones (permiso concedido, rechazado…) salen abajo en el centro, en verde o rojo sólido
// con el icono y el texto en blanco: se ven de un vistazo sin buscarlas en la esquina.
const DECISION = { ok: 'completado', error: 'fallo' };

/** Avisos abajo a la derecha. `children` va encima de los toasts (el aviso de
    actualización), en la misma pila para que no se tapen entre sí. */
export function Toasts({ children }) {
  const { toasts, dismiss } = useToastStore();
  const decisions = toasts.filter((t) => DECISION[t.tone]);
  const rest = toasts.filter((t) => !DECISION[t.tone]);
  return (
    <>
      {decisions.length > 0 && (
        <div className="toasts-center" role="status">
          {decisions.map((t) => (
            <div key={t.id} className={`dtoast dtoast--${t.tone}`}>
              <Icono nombre={DECISION[t.tone]} size={18} />
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}
      {(rest.length > 0 || children) && <Stack toasts={rest} dismiss={dismiss}>{children}</Stack>}
    </>
  );
}

function Stack({ toasts, dismiss, children }) {
  return (
    <div className="toasts" role="status">
      {children}
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.tone}`}>
          <span className="toast__text">{t.text}</span>
          {t.action && (
            <button className="toast__action" onClick={() => { t.action.run(); dismiss(t.id); }}>{t.action.label}</button>
          )}
          <button className="ic toast__x" onClick={() => dismiss(t.id)} title="Cerrar"><IconX size={12} /></button>
        </div>
      ))}
    </div>
  );
}
