// McpList.jsx — Extensiones del agente: servidores MCP instalados (config del
// usuario y del proyecto) y un catálogo para añadir los más comunes.
import { useMemo, useState } from 'react';
import { useMcpStore } from '../../store/mcpStore';
import { useAppStore } from '../../store/appStore';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { useFileViewStore } from '../../store/fileViewStore';
import { MCP_CATALOG } from '../../lib/mcp';
import { SpinRing } from '../../components/Ring';
import { IconSearch, IconRefresh, IconGear } from '../../components/Icons';
import { StatusIcon } from '../../components/StatusIcon';
import { BrandLogo, brandOf } from '../../components/BrandLogo';

export function StatusMark({ status }) {
  if (status === 'starting') return <SpinRing size={12} />;
  const tone = status === 'ready' ? 'dot--accent' : status === 'error' ? 'dot--danger' : '';
  return <span className={`dot ${tone}`} />;
}

export function McpList() {
  const { servers, errors, load } = useMcpStore();
  const root = useAppStore((s) => s.workspaceRoot);
  const activePath = useFileViewStore((s) => s.activePath);
  const openVirtual = useFileViewStore((s) => s.openVirtual);
  const [tab, setTab] = useState('installed');
  const [query, setQuery] = useState('');
  const [reloading, setReloading] = useState(false);

  const q = query.trim().toLowerCase();
  const installed = useMemo(
    () => Object.values(servers).filter((s) => !q || s.name.toLowerCase().includes(q)),
    [servers, q],
  );
  const catalog = MCP_CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q));

  const reload = async () => {
    setReloading(true);
    await load(root).finally(() => setReloading(false));
  };

  return (
    <div className="extlist">
      <div className="x-ph">
        <span className="t">Integraciones</span>
        <button type="button" className="x-ib" onClick={reload} title="Releer mcp.json" aria-label="Releer mcp.json">
          {reloading ? <SpinRing size={13} /> : <IconRefresh size={15} />}
        </button>
        <button type="button" className="x-ib" onClick={() => useWorkbenchStore.getState().openSettings('mcp')} title="Añadir, importar o editar servidores" aria-label="Gestionar servidores MCP"><IconGear size={15} /></button>
      </div>
      <label className="x-search">
        <IconSearch size={15} />
        <input value={query} placeholder="Buscar servidores MCP" aria-label="Buscar servidores MCP" onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="c-tabs extlist__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'installed'} className={`c-tab ${tab === 'installed' ? 'on' : ''}`} onClick={() => setTab('installed')}>
          Instaladas{installed.length ? <span className="c-count">{installed.length}</span> : null}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'catalog'} className={`c-tab ${tab === 'catalog' ? 'on' : ''}`} onClick={() => setTab('catalog')}>Catálogo</button>
      </div>

      <div className="x-pane-scroll">
        {errors.map((e) => <p key={e} className="x-dock-note extlist__error">{e}</p>)}

        {tab === 'installed' && installed.length === 0 && (
          <p className="x-dock-note">
            Aún no tienes servidores MCP. Añade uno del catálogo o desde{' '}
            <button type="button" className="lk" onClick={() => useWorkbenchStore.getState().openSettings('mcp')}>Ajustes › Servidores MCP</button>.
          </p>
        )}
        {tab === 'installed' && installed.map((s) => (
          <button
            key={s.name}
            type="button"
            className={`x-row2 x-row2-btn extrow ${activePath === `mcp://${s.name}` ? 'on' : ''}`}
            onClick={() => openVirtual(`mcp://${s.name}`, s.name)}
          >
            <span className="extrow__tile"><BrandLogo brand={brandOf(s)} size={18} /></span>
            <span className="x-row2-t">
              <span className="x-tt">{s.name}</span>
              <span className="x-mt">
                {!s.enabled ? 'Desactivado' : s.status === 'ready' ? `${s.tools.length} herramientas · ${s.source}` : s.status === 'error' ? s.error : s.status === 'starting' ? 'Arrancando…' : 'Detenido'}
              </span>
            </span>
            <StatusMark status={s.enabled ? s.status : 'stopped'} />
          </button>
        ))}

        {tab === 'catalog' && catalog.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`x-row2 x-row2-btn extrow ${activePath === `mcp-catalog://${c.id}` ? 'on' : ''}`}
            onClick={() => openVirtual(`mcp-catalog://${c.id}`, c.name)}
          >
            <span className="extrow__tile"><BrandLogo brand={brandOf(c)} size={18} /></span>
            <span className="x-row2-t">
              <span className="x-tt">{c.name}</span>
              <span className="x-mt">{c.desc}</span>
            </span>
            {servers[c.id] && <StatusIcon status="done" size={16} />}
          </button>
        ))}
      </div>
    </div>
  );
}
