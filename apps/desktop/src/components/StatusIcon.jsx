// StatusIcon.jsx — estados con significado (tableros 05 y 06, «Iconos con significado»).
// Todos los estados de avance son el mismo círculo r=9: hecho (check), en pausa, fallo y
// trabajando (anillo tenue con un tramo que gira; quieto con movimiento reducido).
// Lo que espera a la persona dice qué pasa: permiso = escudo con exclamación, pregunta =
// burbuja con interrogación, para revisar = ojo, red bloqueada = wifi con exclamación.
import { useId } from 'react';
import { Icono } from '@lixbon/icons';

const Svg = ({ size, children }) => (
  <svg className="ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>
);
const Dot = ({ cx, cy, r }) => <circle className="f" cx={cx} cy={cy} r={r} />;

const CUSTOM = {
  working: (size) => (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" opacity=".28" />
      <circle className="lx-gira" cx="12" cy="12" r="9" pathLength="100" strokeDasharray="26 74" />
    </Svg>
  ),
  permission: (size) => (
    <Svg size={size}>
      <path d="M11.3 3.27a2 2 0 0 1 1.4 0l5.6 2.1A2 2 0 0 1 19.6 7.24V11c0 4.4-2.9 7.9-7.04 9.66a1.4 1.4 0 0 1-1.12 0C7.3 18.9 4.4 15.4 4.4 11V7.24a2 2 0 0 1 1.3-1.87Z" />
      <path d="M12 8v4.4" /><Dot cx="12" cy="15.6" r="1.15" />
    </Svg>
  ),
  question: (size) => (
    <Svg size={size}>
      <path d="M12 4c4.97 0 9 3.36 9 7.5S16.97 19 12 19c-1.1 0-2.15-.16-3.12-.46l-4.28 1.4a.6.6 0 0 1-.75-.76l1.18-3.53C3.77 14.4 3 13 3 11.5 3 7.36 7.03 4 12 4Z" />
      <path d="M10.1 9.7a2 2 0 1 1 2.75 1.85c-.5.22-.85.7-.85 1.25v.2" /><Dot cx="12" cy="15.3" r="1.05" />
    </Svg>
  ),
  network: (size) => (
    <Svg size={size}>
      <path d="M2.5 10a10.6 10.6 0 0 1 14.5 0" /><path d="M5.6 13.2a6.2 6.2 0 0 1 8.3 0" />
      <Dot cx="9.75" cy="17" r="1.35" /><path d="M20.5 7v5.6" /><Dot cx="20.5" cy="17" r="1.2" />
    </Svg>
  ),
  'code-error': (size) => (
    <Svg size={size}>
      <path d="m7 8-4 4 4 4" /><path d="m13 8 4 4-4 4" /><path d="M11 6.5 9 17.5" />
      <path d="M21 7v5.8" /><Dot cx="21" cy="17" r="1.2" />
    </Svg>
  ),
};

// Estado → icono y tono (x-st-*). `need` sin más detalle usa el icono genérico «te necesita».
const STATUS = {
  done: ['completado', 'ok'],
  ok: ['completado', 'ok'],
  active: ['working', 'active'],
  working: ['working', 'active'],
  paused: ['en-pausa', 'neutral'],
  halt: ['en-pausa', 'neutral'],
  failed: ['fallo', 'err'],
  error: ['fallo', 'err'],
  need: ['te-necesita', 'need'],
  permission: ['permission', 'need'],
  'permission-high': ['permission', 'err'],
  question: ['question', 'need'],
  review: ['ojo', 'need'],
  'review-ready': ['pull-request', 'active'],
  network: ['network', 'err'],
  'code-error': ['code-error', 'err'],
  idle: ['en-pausa', 'neutral'],
};

/** Solo el icono, en el color de su estado. */
export function StatusIcon({ status, size = 16, className = '' }) {
  const [glyph, tone] = STATUS[status] || STATUS.idle;
  return (
    <span className={`x-st x-st-${tone} ${className}`.trim()}>
      {CUSTOM[glyph] ? CUSTOM[glyph](size) : <Icono nombre={glyph} size={size} />}
    </span>
  );
}

/** Icono + texto del estado (p. ej. «Te pide permiso»), en su color. */
export function StatusLabel({ status, children, size = 16 }) {
  const [glyph, tone] = STATUS[status] || STATUS.idle;
  return (
    <span className={`x-st x-st-${tone}`}>
      {CUSTOM[glyph] ? CUSTOM[glyph](size) : <Icono nombre={glyph} size={size} />}
      {children}
    </span>
  );
}

// Equipos de los hosts: el objeto real. Con `need`, servidor con exclamación; `offline`, tachado.
export function HostIcon({ kind = 'server', state, size = 16 }) {
  if (kind === 'laptop') {
    return <Svg size={size}><rect x="4" y="5" width="16" height="10.5" rx="2.5" /><path d="M2.5 19h19" /></Svg>;
  }
  if (kind === 'desktop') return <Icono nombre="monitor" size={size} />;
  if (state === 'need') {
    return (
      <Svg size={size}>
        <rect x="2.5" y="4" width="14" height="6.5" rx="2.25" /><rect x="2.5" y="13.5" width="14" height="6.5" rx="2.25" />
        <Dot cx="6.25" cy="7.25" r="1.1" /><Dot cx="6.25" cy="16.75" r="1.1" /><path d="M20.75 7v6" /><Dot cx="20.75" cy="17.2" r="1.2" />
      </Svg>
    );
  }
  if (state === 'offline') return <ServerOff size={size} />;
  return <Icono nombre="servidor" size={size} />;
}

// Servidor tachado: la raya corta el servidor con una máscara, como los calados de @lixbon/icons.
function ServerOff({ size }) {
  const id = `srv-off-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <Svg size={size}>
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="-2" y="-2" width="28" height="28">
          <rect x="-2" y="-2" width="28" height="28" fill="#fff" stroke="none" />
          <path d="M3.5 3.5l17 17" stroke="#000" strokeWidth="6" />
        </mask>
      </defs>
      <g mask={`url(#${id})`}>
        <rect x="3" y="3" width="18" height="7" rx="2.5" /><rect x="3" y="14" width="18" height="7" rx="2.5" />
        <Dot cx="7" cy="6.5" r="1.2" /><Dot cx="7" cy="17.5" r="1.2" />
      </g>
      <path d="M3.5 3.5l17 17" />
    </Svg>
  );
}
