// ComposerNotice.jsx — un aviso como pestaña detrás de la caja del chat: asoma por encima, un tono
// más claro y algo más estrecho, y la caja tapa su borde de abajo. No empuja el hilo ni la caja.
// Lo usan «En cola» (ADE) y el aviso de que te acercas al límite de uso (todos los chats).
import { Icono } from '@lixbon/icons';
import { useUsageStore, resetLabel } from '../store/usageStore';
import { useState } from 'react';

export function ComposerNotice({ icon = 'reloj', tone = '', children, action, onClose, testId }) {
  return (
    <div className={`cnotice ${tone ? `cnotice--${tone}` : ''}`} role="status" data-testid={testId}>
      <Icono nombre={icon} size={15} />
      <span className="cnotice__t">{children}</span>
      {action}
      {onClose && <button type="button" className="x-ib cnotice__x" aria-label="Cerrar el aviso" onClick={onClose}><Icono nombre="cerrar" size={14} /></button>}
    </div>
  );
}

const STEPS = [90, 75];
const seenKey = (bucket, step) => `lx_usage_notice_${bucket}_${step}`;
const dismissed = (k) => { try { return sessionStorage.getItem(k) === '1'; } catch { return false; } };

/**
 * «Has usado el 78 % de tu límite de la sesión»: aparece desde el 75 % (y otra vez desde el 90 %) del cupo
 * de Lixbon, de la sesión o de la semana. Se cierra hasta el siguiente umbral.
 */
export function UsageNotice() {
  const buckets = useUsageStore((s) => s.buckets);
  const [, force] = useState(0);
  const pick = ['session', 'week'].map((name) => {
    const b = buckets?.[name];
    if (!b || b.unlimited) return null;
    const pct = Math.round(b.percent || 0);
    const step = STEPS.find((s) => pct >= s);
    return step ? { name, pct, step, reset: b.reset_at } : null;
  }).filter(Boolean).sort((a, b) => b.pct - a.pct)[0];
  if (!pick || dismissed(seenKey(pick.name, pick.step))) return null;
  const close = () => { try { sessionStorage.setItem(seenKey(pick.name, pick.step), '1'); } catch { /* sin almacenamiento */ } force((n) => n + 1); };
  return (
    <ComposerNotice icon="alerta" tone={pick.pct >= 90 ? 'danger' : 'warn'} onClose={close} testId="usage-notice">
      Has usado el {pick.pct} % de tu límite {pick.name === 'week' ? 'semanal' : 'de la sesión'} · {resetLabel(pick.reset)}
    </ComposerNotice>
  );
}
