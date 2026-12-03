// McpSubPages.jsx — subpáginas de Ajustes → Integraciones (tablero «IDE · Ajustes rediseñados ·
// integración abierta sin salir»): un servidor MCP y el archivo mcp.json. Se abren dentro de
// Ajustes, con migas y «volver»; nada se abre detrás de la ventana.
import { useEffect, useState } from 'react';
import { useMcpStore } from '../../../store/mcpStore';
import { useAppStore } from '../../../store/appStore';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import { readConfigText, writeConfigText, removeMcpServer, toolName } from '../../../lib/mcp';
import { BrandLogo, brandOf } from '../../../components/BrandLogo';
import { StatusIcon } from '../../../components/StatusIcon';
import { ActionButton } from '../../../components/ActionButton';
import { Switch } from '../../../components/Switch';
import { IconRefresh, IconTrash } from '../../../components/Icons';

const SCOPE = { usuario: 'Global', proyecto: 'Este proyecto' };
const STATE = { ready: ['done', 'En marcha'], starting: ['working', 'Arrancando…'], error: ['failed', 'No arranca'], stopped: ['paused', 'Detenido'] };
const mask = (v) => (v.length > 8 ? `${v.slice(0, 4)}••••${v.slice(-2)}` : '••••');

export function McpServerPage({ name }) {
  const entry = useMcpStore((s) => s.servers[name]);
  const { start, stop, setEnabled, load } = useMcpStore();
  const root = useAppStore((s) => s.workspaceRoot);
  const wb = useWorkbenchStore.getState;

  if (!entry) return <p className="srow__hint">Este servidor ya no está en la configuración.</p>;
  const [icon, label] = entry.enabled ? STATE[entry.status] ?? STATE.stopped : ['paused', 'Desactivado'];
  const env = Object.entries(entry.spec.env ?? {});
  const remove = async () => {
    await removeMcpServer(entry.source, root, name);
    await stop(name);
    await load(root);
    wb().settingsBack();
  };

  return (
    <div className="spage">
      <div className="spage__head spage__head--logo">
        <span className="spage__logo"><BrandLogo brand={brandOf(entry)} size={28} /></span>
        <div className="spage__title">
          <span className="spage__h1">{name}</span>
          <span className="ds-cap mono">{[entry.spec.command, ...(entry.spec.args ?? [])].join(' ') || entry.spec.url}</span>
        </div>
        <span className={`spage__state is-${icon}`}><StatusIcon status={icon} size={14} />{label}</span>
      </div>
      {entry.enabled && entry.error && <p className="srow__hint is-warn">{entry.error}</p>}

      <section className="ssec">
        <span className="ssec__label">Estado</span>
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Activado</span>
              <span className="srow__hint">{entry.status === 'ready' ? `El agente puede usar sus ${entry.tools.length} herramientas.` : 'El agente no lo usa mientras esté apagado.'}</span>
            </div>
            <Switch checked={entry.enabled} onChange={(v) => setEnabled(name, v)} label="Activado" />
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">{SCOPE[entry.source] ?? entry.source}</span>
              <span className="srow__hint">Los permisos de todos los MCP están en Permisos.</span>
            </div>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => wb().setSettingsSection('agent')}>Ir a Permisos</button>
          </div>
        </div>
      </section>

      <section className="ssec">
        <span className="ssec__label">Herramientas{entry.tools.length ? ` · ${entry.tools.length}` : ''}</span>
        {entry.tools.length === 0
          ? <p className="srow__hint">{entry.status === 'ready' ? 'Este servidor no declara herramientas.' : 'Aparecen cuando el servidor arranca.'}</p>
          : <div className="spage__chips">{entry.tools.map((t) => <span key={t.name} className="mono" title={t.description || toolName(name, t.name)}>{t.name}</span>)}</div>}
      </section>

      {env.length > 0 && (
        <section className="ssec">
          <span className="ssec__label">Variables de entorno</span>
          <div className="ssec ssec--card ssec--rows">
            {env.map(([k, v]) => <div key={k} className="srow"><span className="srow__label mono">{k}</span><span className="srow__value mono">{mask(v)}</span></div>)}
          </div>
        </section>
      )}

      <div className="spage__actions">
        {entry.enabled && <ActionButton className="btn btn--ghost" onClick={() => start(name)}><IconRefresh size={14} />Reiniciar</ActionButton>}
        <button type="button" className="btn btn--ghost" onClick={() => wb().openSettingsSub({ kind: 'mcp-config', scope: entry.source })}>Editar su configuración</button>
        <span className="panelhead__fill" />
        <ActionButton className="btn btn--ghost spage__danger" onClick={remove}><IconTrash size={14} />Quitar</ActionButton>
      </div>
    </div>
  );
}

export function McpConfigPage({ scope }) {
  const root = useAppStore((s) => s.workspaceRoot);
  const load = useMcpStore((s) => s.load);
  const [text, setText] = useState(null);
  const [saved, setSaved] = useState('');
  const [note, setNote] = useState(null);

  useEffect(() => {
    let alive = true;
    readConfigText(scope, root).then((t) => { if (alive) { setText(t || '{\n  "mcpServers": {}\n}\n'); setSaved(t || ''); } });
    return () => { alive = false; };
  }, [scope, root]);

  const save = async () => {
    try { JSON.parse(text); } catch (e) { setNote({ tone: 'warn', text: `El JSON no es válido: ${e.message}` }); return; }
    try {
      await writeConfigText(scope, root, text);
      setSaved(text);
      await load(root);
      setNote({ tone: 'ok', text: 'Guardado. Los servidores se reinician con la configuración nueva.' });
    } catch (e) {
      setNote({ tone: 'warn', text: `No pudimos guardarlo: ${String(e?.message || e)}` });
    }
  };

  return (
    <div className="spage">
      <div className="spage__head">
        <div className="spage__title">
          <span className="spage__h1">{scope === 'usuario' ? 'Configuración global' : 'Configuración del proyecto'}</span>
          <span className="ds-cap mono">{scope === 'usuario' ? '~/.lixbon/mcp.json' : '.lixbon/mcp.json'}</span>
        </div>
      </div>
      {text === null
        ? <p className="srow__hint">Cargando…</p>
        : <textarea className="spage__code mono" spellCheck={false} value={text} onChange={(e) => { setText(e.target.value); setNote(null); }} aria-label="mcp.json" />}
      {note && <p className={`srow__hint is-${note.tone}`}>{note.text}</p>}
      <div className="spage__actions">
        <ActionButton className="btn btn--primary" disabled={text === null || text === saved} onClick={save}>Guardar</ActionButton>
        <button type="button" className="btn btn--ghost" disabled={text === saved} onClick={() => { setText(saved); setNote(null); }}>Descartar cambios</button>
      </div>
    </div>
  );
}
