import { StatusIcon } from '@lixbon/icons/status';
// Ring.jsx — anillo de progreso: girando para "en curso" o fijo para un %.
// El que gira es el de todo el IDE (StatusIcon «trabajando», botones ocupados): anillo tenue
// del mismo color y un tramo que gira, en el color del texto salvo que se pida otro.
export function SpinRing({ size = 14, color = 'currentColor' }) {
  return (
    <svg className="spinring" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ color }}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" opacity=".28" />
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeLinecap="round" pathLength="100" strokeDasharray="26 74" />
    </svg>
  );
}

export function ProgressRing({ value = 0, size = 18, stroke = 2.4, color }) {
  const r = 10 - stroke;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const tone = color || (v >= 80 ? 'var(--warn)' : 'var(--accent)');
  return (
    <svg className="progring" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r={r} fill="none" stroke="var(--surface-6)" strokeWidth={stroke} />
      <circle
        cx="10" cy="10" r={r} fill="none" stroke={tone} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 10 10)"
      />
    </svg>
  );
}
