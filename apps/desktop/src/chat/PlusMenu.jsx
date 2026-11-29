// PlusMenu.jsx — el «+» de la caja del chat: añadir algo a lo que se pide. Adjuntar archivos o fotos,
// mencionar un archivo o una carpeta, nombrar una integración (servidor MCP) o abrir los comandos «/».
import { useEffect, useRef, useState } from 'react';
import { useViewActive } from '../layout/ViewActive';
import { Icono } from '@lixbon/icons';
import { Popover } from '../components/Popover';
import { useMcpStore } from '../store/mcpStore';

export function PlusMenu({ disabled, onAttach, onAttachFiles, onMentionFile, onMentionFolder, onMentionIntegration, onSlash }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  // Al ocultarse el modo (otra sección), el menú no se queda flotando encima.
  const viewActive = useViewActive();
  useEffect(() => { if (!viewActive) setOpen(false); }, [viewActive]);
  const [subOpen, setSubOpen] = useState(false);
  const subTimer = useRef(null);
  const servers = useMcpStore((s) => s.servers);
  const integrations = Object.values(servers || {}).filter((s) => s && s.enabled !== false);
  useEffect(() => () => clearTimeout(subTimer.current), []);
  useEffect(() => { if (!open) { clearTimeout(subTimer.current); setSubOpen(false); } }, [open]);

  const close = () => setOpen(false);
  const pick = (fn) => () => { close(); fn?.(); };
  const Item = ({ icon, label, hint, onClick, ...rest }) => (
    <button type="button" role="menuitem" className="cs-mi" onClick={onClick} onPointerEnter={() => setSubOpen(false)} {...rest}>
      <span className="cs-mi-ic"><Icono nombre={icon} size={18} /></span>
      <span className="cs-mi-t"><b>{label}</b></span>
      {hint && <span className="cs-mi-v">{hint}</span>}
    </button>
  );

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`x-ib x-comp-ib ${open ? 'on' : ''}`}
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Añadir al mensaje"
        title="Añadir archivos, carpetas, integraciones o comandos"
      >
        <Icono nombre="mas" size={18} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} below={false} align="left" className="cs-menu cs-plus-menu">
        <div role="menu" aria-label="Añadir al mensaje" className="cs-plus-list">
          <Item icon="archivo" label="Adjuntar archivos" onClick={pick(onAttachFiles)} />
          <Item icon="imagen" label="Adjuntar fotos" onClick={pick(onAttach)} />
          <Item icon="mencion" label="Mencionar un archivo" hint="@" onClick={pick(onMentionFile)} />
          <Item icon="carpeta" label="Mencionar una carpeta" onClick={pick(onMentionFolder)} />
          <div
            className="cs-sub-wrap"
            onPointerEnter={() => clearTimeout(subTimer.current)}
            onPointerLeave={() => { clearTimeout(subTimer.current); subTimer.current = setTimeout(() => setSubOpen(false), 180); }}
          >
            <button
              type="button"
              role="menuitem"
              className="cs-mi"
              aria-haspopup="menu"
              aria-expanded={subOpen}
              onPointerEnter={() => setSubOpen(true)}
              onClick={() => setSubOpen((v) => !v)}
            >
              <span className="cs-mi-ic"><Icono nombre="apps" size={18} /></span>
              <span className="cs-mi-t"><b>Integraciones</b></span>
              {integrations.length > 0 && <span className="cs-mi-v">{integrations.length}</span>}
              <Icono nombre="siguiente" size={15} />
            </button>
            {subOpen && (
              <div className="cs-sub cs-sub--right" role="menu" aria-label="Integraciones">
                {integrations.length === 0 && <div className="cs-mi cs-mi--info">No hay integraciones en este proyecto</div>}
                {integrations.map((s) => (
                  <button key={s.name} type="button" role="menuitem" className="cs-mi" onClick={pick(() => onMentionIntegration?.(s.name))}>
                    <span className="cs-mi-t"><b>{s.name}</b></span>
                    {s.status === 'error' && <span className="cs-mi-v">Con error</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="cs-sep" role="separator" />
          <Item icon="comando" label="Comandos" hint="/" onClick={pick(onSlash)} />
        </div>
      </Popover>
    </>
  );
}
