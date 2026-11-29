// Tooltips.jsx — la etiqueta al dejar el cursor sobre un botón, con el mismo estilo que la de la
// barra lateral (`.x-rail [data-tip]`). Una sola capa para toda la app: toma el `title` del botón
// (y lo quita para que no salga también el nativo) o, en un botón solo de icono, su `aria-label`.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const TARGET = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [data-lx-tip]';
const DELAY = 420;
const GAP = 8;

function tipFor(el) {
  if (!el || el.closest('.x-rail, .lx-tip, [data-no-tip]')) return '';
  const title = el.getAttribute('title');
  if (title) {
    el.setAttribute('data-lx-tip', title);
    el.removeAttribute('title');
  }
  const own = el.getAttribute('data-lx-tip');
  if (own) return own;
  // Solo de icono: sin texto visible, el nombre accesible es lo único que lo explica.
  const label = el.getAttribute('aria-label');
  if (label && !el.textContent.trim()) return label;
  return '';
}

export function Tooltips() {
  const [tip, setTip] = useState(null); // { text, x, y, below }
  const timer = useRef(0);
  const current = useRef(null);
  const tipRef = useRef(null);

  useEffect(() => {
    const hide = () => { clearTimeout(timer.current); current.current = null; setTip(null); };
    const over = (e) => {
      const el = e.target.closest?.(TARGET);
      if (el === current.current) return;
      hide();
      const text = tipFor(el);
      if (!text) return;
      current.current = el;
      timer.current = setTimeout(() => {
        if (current.current !== el || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 48 || r.bottom + 40 < window.innerHeight && r.top < window.innerHeight / 2;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + GAP : r.top - GAP, below });
      }, DELAY);
    };
    const out = (e) => {
      if (!current.current) return;
      if (e.relatedTarget && current.current.contains(e.relatedTarget)) return;
      hide();
    };
    window.addEventListener('pointerover', over, true);
    window.addEventListener('pointerout', out, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('wheel', hide, { capture: true, passive: true });
    window.addEventListener('blur', hide);
    return () => {
      hide();
      window.removeEventListener('pointerover', over, true);
      window.removeEventListener('pointerout', out, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('wheel', hide, { capture: true });
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Si el botón desaparece o deja de estar bajo el cursor sin un pointerout (cambio de vista,
  // atajo de teclado), la etiqueta se va igual.
  useEffect(() => {
    if (!tip) return undefined;
    const id = setInterval(() => {
      const el = current.current;
      if (!el || !el.isConnected || !el.matches(':hover')) { current.current = null; setTip(null); }
    }, 250);
    return () => clearInterval(id);
  }, [tip]);

  // Que no se salga de la ventana: se mide ya pintada y se corre hacia dentro.
  useEffect(() => {
    const node = tipRef.current;
    if (!tip || !node) return;
    const w = node.offsetWidth;
    const left = Math.min(Math.max(8, tip.x - w / 2), window.innerWidth - w - 8);
    node.style.left = `${left}px`;
    node.classList.add('is-on');
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div ref={tipRef} className={`lx-tip ${tip.below ? 'lx-tip--below' : 'lx-tip--above'}`} role="tooltip" style={{ top: tip.y }}>
      {tip.text}
    </div>,
    document.body,
  );
}
