// SharePanel.jsx — «Compartir» en la barra inferior: crea un enlace público a la app en desarrollo
// (Cloudflare Tunnel) para enseñársela a otra persona sin desplegarla. Tienen que estar en marcha
// el frontend y, si lo hay, el backend; el enlace solo expone el frontend y el IDE lleva las
// llamadas del frontend a su backend (share.rs). El enlace lleva una llave y muere al pararlo o
// al cerrar el IDE.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Icono } from '@lixbon/icons';
import { create } from 'zustand';
import { useAppStore } from '../store/appStore';
import { detectSharePorts } from '../lib/shareLink';
import { ActionButton } from './ActionButton';
import { SpinRing } from './Ring';

export const useShareStore = create((set) => ({
  open: false,
  status: null, // { active, url, front, back, cloudflared }
  setOpen: (open) => set({ open }),
  setStatus: (status) => set({ status }),
}));

const parsePort = (v) => { const n = Number(String(v).trim()); return Number.isInteger(n) && n > 0 && n < 65536 ? n : null; };

/**
 * Un puerto escrito a mano (cualquier servidor, aunque no sea del proyecto abierto), con los que
 * encontró el IDE como atajos. `state`: 'on' | 'off' | 'checking' | 'bad' | 'empty'.
 */
function PortField({ id, text, onText, state, found, optional }) {
  const hint = {
    on: 'En marcha',
    off: 'No responde: arráncalo antes',
    checking: 'Comprobando…',
    bad: 'Escribe un puerto entre 1 y 65535',
    empty: optional ? 'Déjalo vacío si no hay backend' : 'Escribe el puerto donde corre',
    same: 'Es el mismo que el frontend: déjalo vacío',
  }[state];
  return (
    <div className="shr-field">
      <div className="shr-field__in">
        <span className="shr-field__pre mono">localhost:</span>
        <input id={id} className="mono" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder={optional ? '—' : '5173'}
          value={text} onChange={(e) => onText(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))} />
        <span className={`shr-state shr-state--${state}`} title={hint}>{state === 'checking' ? <SpinRing size={12} /> : <span className="shr-state__dot" />}</span>
      </div>
      <div className="shr-field__sub">
        <span>{hint}</span>
        {found.length > 0 && (
          <span className="shr-chips">
            {found.slice(0, 4).map((c) => (
              <button key={c.port} type="button" className={`shr-chip ${String(c.port) === text ? 'is-on' : ''}`} onClick={() => onText(String(c.port))} title={c.why.length ? `Lo nombra ${c.why[0]}` : 'Hay algo escuchando aquí'}>
                {c.active && <span className="shr-state__dot" />}{c.port}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** Estado de un puerto escrito: lo pregunta al sistema un momento después de dejar de escribir. */
function usePortState(text, tick) {
  const [state, setState] = useState('empty');
  useEffect(() => {
    if (!text) { setState('empty'); return undefined; }
    const port = parsePort(text);
    if (!port) { setState('bad'); return undefined; }
    setState('checking');
    let live = true;
    const t = setTimeout(async () => {
      const res = await invoke('share_probe', { ports: [port] }).catch(() => []);
      if (live) setState(new Map(res).get(port) ? 'on' : 'off');
    }, 280);
    return () => { live = false; clearTimeout(t); };
  }, [text, tick]);
  return state;
}

function Panel() {
  const root = useAppStore((s) => s.workspaceRoot);
  const { status, setStatus, setOpen } = useShareStore();
  const [ports, setPorts] = useState(null);
  const [frontText, setFrontText] = useState('');
  const [backText, setBackText] = useState('');
  const [probeTick, setProbeTick] = useState(0);
  const frontState = usePortState(frontText, probeTick);
  const backState0 = usePortState(backText, probeTick);
  const front = parsePort(frontText);
  const back = backText ? parsePort(backText) : null;
  const backState = back && back === front ? 'same' : backState0;
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const ref = useRef(null);

  const refresh = useCallback(async () => {
    setError('');
    const found = await detectSharePorts(root, { exclude: [Number(window.location.port) || 0] });
    setPorts(found);
    // Solo se rellena lo que está vacío: lo que escribió la persona manda.
    const f = found.front.find((c) => c.active)?.port;
    const b = found.back.find((c) => c.active)?.port;
    setFrontText((cur) => cur || (f ? String(f) : ''));
    setBackText((cur) => cur || (b ? String(b) : ''));
    setProbeTick((n) => n + 1);
  }, [root]);

  useEffect(() => { if (!status?.active) refresh(); }, [refresh, status?.active]);
  useEffect(() => {
    const fuera = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest?.('.shr-btn')) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', fuera);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', fuera); window.removeEventListener('keydown', esc); };
  }, [setOpen]);

  const install = async () => {
    setError('');
    try { await invoke('share_install_cloudflared'); setStatus(await invoke('share_status')); } catch (e) { setError(String(e?.message || e)); }
  };
  const start = async () => {
    setError('');
    try { setStatus(await invoke('share_start', { front, back })); } catch (e) { setError(String(e?.message || e)); }
  };
  const stop = async () => { await invoke('share_stop').catch(() => {}); setStatus(await invoke('share_status').catch(() => null)); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(status.url); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* sin portapapeles */ }
  };

  const ready = front && frontState === 'on' && (!backText || backState === 'on');

  return (
    <div className="shr-win" ref={ref} role="dialog" aria-label="Compartir la app en desarrollo">
      <div className="shr-head">
        <span className="shr-head__ic"><Icono nombre="globo" size={18} /></span>
        <div className="shr-head__t"><b>Compartir la app en desarrollo</b><span>Un enlace para enseñarla sin desplegarla</span></div>
        <button type="button" className="x-ib" aria-label="Cerrar" onClick={() => setOpen(false)}><Icono nombre="cerrar" size={16} /></button>
      </div>

      {status?.active && status.url ? (
        <div className="shr-body">
          <div className="shr-live"><span className="shr-dot" />Compartiendo el puerto {status.front}{status.back ? ` con su backend en el ${status.back}` : ''}</div>
          <div className="shr-url">
            <span className="mono" title={status.url}>{status.url}</span>
            <button type="button" className="x-btn x-sm" onClick={copy}><Icono nombre={copied ? 'hecho' : 'copiar'} size={14} />{copied ? 'Copiado' : 'Copiar'}</button>
          </div>
          <p className="shr-note">Quien tenga el enlace ve tu app mientras el IDE esté abierto y el frontend en marcha. Lleva una llave: sin ella no entra nadie.</p>
          <div className="shr-acts">
            <button type="button" className="x-btn x-sm" onClick={() => window.open(status.url, '_blank')}><Icono nombre="externo" size={14} />Abrir</button>
            <span className="x-vacio" />
            <ActionButton className="x-btn x-dan x-sm" onClick={stop}>Dejar de compartir</ActionButton>
          </div>
        </div>
      ) : status && !status.cloudflared ? (
        <div className="shr-body">
          <p className="shr-note">Para crear el enlace hace falta <b>cloudflared</b>, el túnel gratuito de Cloudflare (sin cuenta). Se descarga una vez, unos 30 MB, desde la página oficial de Cloudflare en GitHub.</p>
          {error && <p className="shr-err">{error}</p>}
          <div className="shr-acts"><ActionButton className="x-btn x-pri x-sm" onClick={install}><Icono nombre="descargar" size={14} />Instalar cloudflared</ActionButton></div>
        </div>
      ) : (
        <div className="shr-body">
          <div className="shr-row">
            <label className="shr-row__t" htmlFor="shr-front"><b>Frontend</b><span>El puerto que verá la otra persona</span></label>
            <PortField id="shr-front" text={frontText} onText={setFrontText} state={frontState} found={ports?.front ?? []} />
          </div>
          <div className="shr-row">
            <label className="shr-row__t" htmlFor="shr-back"><b>Backend</b><span>Opcional · el IDE le pasa las llamadas del frontend</span></label>
            <PortField id="shr-back" text={backText} onText={setBackText} state={backState} found={ports?.back ?? []} optional />
          </div>
          {!ports && <p className="shr-note shr-note--load"><SpinRing size={14} /> Buscando puertos en el proyecto…</p>}
          {error && <p className="shr-err">{error}</p>}
          <div className="shr-acts">
            <button type="button" className="x-btn x-gho x-sm" onClick={refresh}><Icono nombre="refrescar" size={14} />Volver a buscar</button>
            <span className="x-vacio" />
            <ActionButton className="x-btn x-pri x-sm" disabled={!ready} onClick={start}>Crear enlace</ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

/** El botón de la barra inferior y su panel. */
export function ShareButton() {
  const { open, setOpen, status, setStatus } = useShareStore();
  useEffect(() => {
    invoke('share_status').then(setStatus).catch(() => {});
    const offs = [
      listen('share:url', () => invoke('share_status').then(setStatus).catch(() => {})),
      listen('share:stopped', () => invoke('share_status').then(setStatus).catch(() => {})),
    ];
    return () => offs.forEach((p) => p.then((off) => off()).catch(() => {}));
  }, [setStatus]);
  const live = status?.active && status.url;
  return (
    <>
      <button type="button" className={`x-sbar-btn shr-btn ${live ? 'is-live' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} title={live ? 'Compartiendo la app en desarrollo' : 'Compartir la app en desarrollo con un enlace'}>
        {live ? <span className="shr-dot" /> : <Icono nombre="globo" size={15} />}
        {live ? 'Compartiendo' : 'Compartir'}
      </button>
      {open && createPortal(<Panel />, document.body)}
    </>
  );
}
