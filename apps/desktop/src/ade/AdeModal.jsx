// AdeModal.jsx — ventana modal del ADE para los formularios largos (bifurcar, Race): sale encima
// de todo, centrada, con su título y su cierre; Esc o un clic fuera la cierran. Así rellenar un
// intento nuevo no ocurre apretado dentro del Inspector.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Icono } from '@lixbon/icons';

export function AdeModal({ title, sub, icon, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="ade-modal-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ade-modal ${wide ? 'ade-modal--wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="ade-modal__head">
          {icon && <span className="ade-modal__icon"><Icono nombre={icon} size={20} /></span>}
          <div className="ade-modal__t">
            <b>{title}</b>
            {sub && <span>{sub}</span>}
          </div>
          <button type="button" className="x-ib" aria-label="Cerrar" title="Cerrar (Esc)" onClick={onClose}><Icono nombre="cerrar" size={17} /></button>
        </div>
        <div className="ade-modal__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
