// ContextRing.jsx — el anillo junto a «Enviar» en los chats: cuánto contexto lleva la conversación y,
// al abrirlo, cuánto llevas de tu límite de uso (sesión y semana). Ámbar desde el 75 %, rojo desde el 90 %.
import { useRef, useState, useEffect } from 'react';
import { useViewActive } from '../layout/ViewActive';
import { Popover } from './Popover';
import { ProgressRing } from './Ring';
import { useUsageStore, resetLabel } from '../store/usageStore';

const tone = (v) => (v >= 90 ? 'var(--danger)' : v >= 75 ? 'var(--warn)' : 'var(--ink-soft)');
const kTokens = (n) => (n >= 1000 ? `${Math.round(n / 1000)} k` : String(n));

function Row({ label, pct, sub, compact }) {
  if (compact) {
    return (
      <div className="cs-u">
        <div className="cs-u-h"><b>{label}</b><span>{pct} %{sub ? ` · ${sub}` : ''}</span></div>
        <div className="cs-u-bar" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%`, background: tone(pct) }} /></div>
      </div>
    );
  }
  return (
    <div className="ctxr__row">
      <span className="ctxr__l">{label}</span>
      <span className="ctxr__bar" aria-hidden="true"><i style={{ width: `${pct}%`, background: tone(pct) }} /></span>
      <span className="ctxr__v">{pct} %</span>
      {sub && <span className="ctxr__sub">{sub}</span>}
    </div>
  );
}

const kShort = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

/** Contexto por partes: barra por tramos y leyenda (qué ocupa cuánto), como en la web. */
function ContextDetail({ detail }) {
  const total = detail.total || 1;
  const used = Math.min(detail.used, total);
  const parts = detail.parts.filter((p) => p.n > 0);
  const free = Math.max(0, total - used);
  const pct = Math.round((used / total) * 100);
  const rows = [...parts, { id: 'free', label: 'Libre', n: free }];
  return (
    <div className="cs-ctx">
      <div className="cs-u-h"><b>Contexto <span className="cs-ctx-pct">{pct} %</span></b><span>{kShort(used)} de {kShort(total)}</span></div>
      <div className="cs-ctx-bar" aria-hidden="true">
        {parts.map((p) => <i key={p.id} className={`is-${p.id}`} style={{ flexGrow: p.n }} />)}
        <i className="is-free" style={{ flexGrow: free }} />
      </div>
      <dl className="cs-ctx-leg">
        {rows.map((p) => (
          <div key={p.id}><dt><i className={`is-${p.id}`} />{p.label}</dt><dd>{kShort(p.n)}</dd></div>
        ))}
      </dl>
      {detail.turn && (
        <>
          <div className="cs-u-t">Última respuesta</div>
          <dl className="cs-ctx-leg cs-ctx-tok">
            <div><dt>Entrada</dt><dd>{kShort(Math.max(0, detail.turn.input))}</dd></div>
            <div><dt>En caché</dt><dd>{kShort(detail.turn.cached)}</dd></div>
            <div><dt>Salida</dt><dd>{kShort(detail.turn.output)}</dd></div>
          </dl>
        </>
      )}
      <div className="cs-u-n">{detail.estimated ? 'Estimado: el recuento real llega con la próxima respuesta.' : 'Al llenarse, se resume lo más antiguo.'}</div>
    </div>
  );
}

/**
 * `detail` (opcional): { used, total, parts: [{id,label,n}], estimated, turn } para el desglose.
 * `context`: % de la ventana usado (o null si no se sabe), `window`: tamaño de la ventana en tokens.
 * `usage`: { session, week } con `percent` y `reset_at`; si no se pasa, el del plan de Lixbon.
 */
export function ContextRing({ context = null, window: ctxWindow = null, usage = null, compact = false, detail = null }) {
  const own = useUsageStore((s) => s.buckets);
  const buckets = usage ?? own;
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  // Al ocultarse el modo (otra sección), el menú no se queda flotando encima.
  const viewActive = useViewActive();
  useEffect(() => { if (!viewActive) setOpen(false); }, [viewActive]);
  const session = buckets?.session && !buckets.session.unlimited ? Math.min(100, Math.round(buckets.session.percent || 0)) : null;
  const week = buckets?.week && !buckets.week.unlimited ? Math.min(100, Math.round(buckets.week.percent || 0)) : null;
  const main = context ?? session;
  if (main == null && week == null) return null;
  const shown = main ?? week;
  const label = context != null ? `Contexto ${context} %` : `Uso ${shown} %`;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={compact ? `cs-sel cs-sel--ring ${open ? 'on' : ''}` : 'x-ib ctxr'}
        aria-label={`${label}. Ver el contexto y el uso`}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ProgressRing value={shown} size={compact ? 16 : 18} stroke={compact ? 2.4 : 2.6} color={tone(shown)} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={() => setOpen(false)} below={false} align="right" className={compact ? 'cs-menu cs-ctx-pop' : 'c-menu ctxr__pop'}>
        {compact && detail && <ContextDetail detail={detail} />}
        {context != null && !(compact && detail) && (
          <>
            <div className={compact ? 'cs-u-t' : 'c-menu-l'}>Esta conversación</div>
            <Row compact={compact} label="Contexto" pct={context} sub={ctxWindow ? (compact ? `de ${kTokens(ctxWindow)} tokens` : `de ${kTokens(ctxWindow)} tokens · al llenarse se resume lo antiguo`) : null} />
            {compact && ctxWindow && <div className="cs-u-n">Al llenarse, se resume lo antiguo.</div>}
          </>
        )}
        {(session != null || week != null) && (
          <>
            <div className={compact ? 'cs-u-t' : 'c-menu-l'}>Tu límite de uso</div>
            {session != null && <Row compact={compact} label="Sesión" pct={session} sub={resetLabel(buckets.session.reset_at)} />}
            {week != null && <Row compact={compact} label="Semana" pct={week} sub={resetLabel(buckets.week.reset_at)} />}
          </>
        )}
      </Popover>
    </>
  );
}
