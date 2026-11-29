// AdeHosts.jsx — Hosts e Integraciones del ADE (tableros «ADE · Hosts» e «ADE · Integraciones»).
// Hosts: cada equipo donde viven los proyectos del Core (`projects_overview.locations`), con su
// icono real, y en el centro el elegido con lo que corre en él. Integraciones: GitHub (gh), los
// servidores MCP y lo que se conecta desde la cuenta de Lixbon (Linear, Slack).
import { useEffect, useMemo, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { HostIcon, StatusIcon } from '../components/StatusIcon';
import { BrandLogo, brandOf } from '../components/BrandLogo';
import { useMcpStore } from '../store/mcpStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { ghStatus } from '../lib/github';
import { openExternal } from '../lib/tauri';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { agentName, ago, attemptElapsed, attemptLetter, since, statusLook } from './adeView';

const ONLINE_MS = 10 * 60 * 1000;

/** Los hosts que conoce el Core: uno por máquina, con sus proyectos y cuándo se vio por última vez. */
export function useHosts(active) {
  const overview = useCoreQuery('projects_overview', { archived: 'exclude' }, { enabled: active, pollMs: 15000 });
  const attention = useCoreQuery('attention_list', {}, { enabled: active, pollMs: 15000 });
  return useMemo(() => {
    const map = new Map();
    for (const project of overview.data?.projects ?? []) {
      for (const loc of project.locations ?? []) {
        const name = loc.machine || 'Este equipo';
        const host = map.get(name) ?? { name, projects: [], lastSeen: null, local: !loc.machine, attention: 0 };
        host.projects.push({ ...project, path: loc.path });
        if (Number.isFinite(loc.last_seen_ms)) host.lastSeen = Math.max(host.lastSeen ?? 0, loc.last_seen_ms);
        map.set(name, host);
      }
    }
    for (const item of attention.data?.items ?? []) {
      for (const host of map.values()) if (host.projects.some((p) => p.id === item.project_id)) host.attention += 1;
    }
    return { hosts: [...map.values()], loading: overview.status === 'loading', error: overview.error && !overview.data };
  }, [overview.data, overview.status, overview.error, attention.data]);
}

export const isOnline = (host, now) => !(host.lastSeen && now - host.lastSeen > ONLINE_MS);

function hostState(host, now) {
  if (host.attention > 0) return { kind: 'need', line: host.attention === 1 ? '1 espera tu decisión' : `${host.attention} esperan tu decisión` };
  if (host.lastSeen && now - host.lastSeen > ONLINE_MS) return { kind: 'offline', line: `sin conexión desde hace ${ago(host.lastSeen, now)}` };
  return { kind: 'ok', line: host.local ? 'este equipo' : 'conectado' };
}

export function AdeHostsPane({ active, selected, onSelect }) {
  const { hosts, loading, error } = useHosts(active);
  const now = Date.now();
  useEffect(() => { if (!selected && hosts[0]) onSelect(hosts[0].name); }, [selected, hosts, onSelect]);
  return (
    <>
      <div className="x-ph">
        <span className="t">Hosts</span>
        <button type="button" className="x-btn x-sm" onClick={() => useWorkbenchStore.getState().openSettings('orch')}><Icono nombre="mas" size={15} />Conectar un host</button>
      </div>
      <div className="x-pane-scroll">
        {loading && <p className="x-dock-note">Buscando hosts…</p>}
        {error && <p className="x-dock-note">No se pudieron leer los hosts del Core.</p>}
        {!loading && !error && hosts.length === 0 && <p className="x-dock-note">El Core aún no conoce ningún host: abre un proyecto para registrar este equipo.</p>}
        {hosts.map((host) => {
          const state = hostState(host, now);
          return (
            <button key={host.name} type="button" className={`x-row2 x-row2-btn ${selected === host.name ? 'on' : ''}`} onClick={() => onSelect(host.name)}>
              <span className={`x-st x-st-${state.kind === 'need' ? 'need' : state.kind === 'offline' ? 'halt' : 'ok'}`}>
                <HostIcon kind={host.local && state.kind === 'ok' ? 'desktop' : 'server'} state={state.kind === 'ok' ? undefined : state.kind} size={16} />
              </span>
              <span className="x-row2-t">
                <span className="x-tt">{host.name}</span>
                <span className="x-mt">{host.projects.length === 1 ? '1 proyecto' : `${host.projects.length} proyectos`} · {state.line}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Una tarea cuyo intento actual vive en este host: «Tarea · Intento A», su agente y su tiempo. */
function HostAttempt({ task, projectId, host, active, onOpenTask }) {
  const current = task.current_attempt;
  const detail = useCoreQuery('attempt_detail', { attempt_id: current?.id ?? null }, { enabled: active && Boolean(current), pollMs: 30000 });
  const attempt = current && detail.data?.attempt?.id === current.id ? detail.data.attempt : null;
  if (!attempt) return null;
  const machine = attempt.worktree?.machine ?? null;
  if (machine ? machine !== host.name : !host.local) return null;
  const look = statusLook(attempt.status);
  const time = attemptElapsed(attempt);
  const when = time?.running ? time.text : attempt.ended_at ? `terminado ${since(attempt.ended_at)}` : null;
  return (
    <button type="button" className="x-row ade-host-row" onClick={() => onOpenTask(task.id, projectId)}>
      <StatusIcon status={look.icon} size={18} />
      <span className="x-tx">{task.title} · Intento {attemptLetter(attempt.n)}</span>
      <span className="x-r ade-host-who"><ProviderMark provider={attempt.provider} size={14} />{[agentName(attempt.provider), when].filter(Boolean).join(' · ')}</span>
    </button>
  );
}

function HostProject({ project, host, active, onOpenTask }) {
  const tasks = useCoreQuery('task_list_v2', { project_id: project.id }, { enabled: active, pollMs: 30000 });
  return (tasks.data?.items ?? []).filter((t) => t.current_attempt).map((t) => (
    <HostAttempt key={t.id} task={t} projectId={project.id} host={host} active={active} onOpenTask={onOpenTask} />
  ));
}

export function AdeHostDetail({ active, name, onOpenAttention, onOpenTask }) {
  const { hosts } = useHosts(active);
  const host = hosts.find((h) => h.name === name) ?? null;
  const attention = useCoreQuery('attention_list', {}, { enabled: active && Boolean(host), pollMs: 15000 });
  if (!host) return <div className="ade-center-note"><p className="x-dock-note">Elige un host a la izquierda.</p></div>;
  const ids = new Set(host.projects.map((p) => p.id));
  const waiting = (attention.data?.items ?? []).filter((i) => ids.has(i.project_id));
  const activeTasks = host.projects.reduce((s, p) => s + (p.counts?.active ?? 0), 0);
  const totalTasks = host.projects.reduce((s, p) => s + (p.counts?.tasks ?? 0), 0);
  return (
    <div className="ade-host">
      <div className="x-ph ade-host-h"><span className="t ade-h1">{host.name}</span></div>
      <div className="ade-host-b">
        <span className="ds-cap">{[host.local ? 'Este equipo' : null, host.lastSeen ? `Visto por el Core ${since(host.lastSeen)}` : null, host.projects.length === 1 ? '1 proyecto' : `${host.projects.length} proyectos`].filter(Boolean).join(' · ')}</span>
        {waiting.length > 0 && (
          <div className="c-aviso c-aviso--warn ade-aviso">
            <span className="ic"><StatusIcon status="permission" size={18} /></span>
            <span>{waiting.length === 1 ? 'Un intento en este host espera tu decisión' : `${waiting.length} intentos en este host esperan tu decisión`}</span>
            <span className="a"><button type="button" className="x-btn x-sm" onClick={() => onOpenAttention(waiting[0].target_id)}>Ver en Atención</button></span>
          </div>
        )}
        <div className="ade-stats">
          <div className="x-stat"><span className="ds-cap">Proyectos</span><b>{host.projects.length}</b></div>
          <div className="x-stat"><span className="ds-cap">Tareas en marcha</span><b>{activeTasks}</b><span className="ds-cap">de {totalTasks}</span></div>
          <div className="x-stat"><span className="ds-cap">Esperan tu decisión</span><b>{waiting.length}</b></div>
        </div>
        <div className="ade-host-list">
          <span className="ds-cap">En este host</span>
          {host.projects.map((p) => (
            <div key={p.id} className="x-row ade-host-row">
              <Icono nombre="carpeta" size={16} />
              <span className="x-tx">{p.name}</span>
              <span className="x-r ade-mono-cap">{p.path}</span>
            </div>
          ))}
          {host.projects.map((p) => <HostProject key={`t-${p.id}`} project={p} host={host} active={active} onOpenTask={onOpenTask} />)}
        </div>
      </div>
    </div>
  );
}

export function AdeIntegrationsPane({ active }) {
  const servers = useMcpStore((s) => s.servers);
  const [gh, setGh] = useState(null);
  useEffect(() => { if (active) ghStatus().then(setGh).catch(() => setGh('missing')); }, [active]);
  const mcp = Object.values(servers);
  const ready = mcp.filter((s) => s.status === 'ready').length;
  const rows = [
    { id: 'gh', name: 'GitHub', brand: 'github', ok: gh === 'ok', line: gh === null ? 'Comprobando…' : gh === 'ok' ? 'Conectado con gh' : gh === 'unauth' ? 'Inicia sesión en gh' : 'Instala gh para conectar', act: () => useWorkbenchStore.getState().setMode('git') },
    { id: 'linear', name: 'Linear', brand: 'linear', ok: false, line: 'Conéctalo desde tu cuenta de Lixbon', act: () => openExternal('https://lixbon.com') },
    { id: 'mcp', name: 'Servidores MCP', brand: 'mcp', ok: ready > 0, line: mcp.length ? `${ready} de ${mcp.length} activos` : 'Aún no hay ninguno', act: () => useWorkbenchStore.getState().openSettings('mcp') },
    { id: 'slack', name: 'Slack', brand: 'slack', ok: false, line: 'Conéctalo desde tu cuenta de Lixbon', act: () => openExternal('https://lixbon.com') },
  ];
  return (
    <>
      <div className="x-ph">
        <span className="t">Integraciones</span>
        <button type="button" className="x-ib" title="Gestionar integraciones" aria-label="Gestionar integraciones" onClick={() => useWorkbenchStore.getState().openSettings('mcp')}><Icono nombre="ajustes" size={16} /></button>
      </div>
      <div className="x-pane-scroll">
        <div className="x-lbl">Lo que pueden leer los intentos</div>
        {rows.map(({ id, name, brand, ok, line, act }) => (
          <button key={id} type="button" className="x-row2 x-row2-btn ade-int" onClick={act}>
            <span className="ade-int-logo"><BrandLogo brand={brand} size={18} /></span>
            <span className="x-row2-t">
              <span className="x-tt">{name}</span>
              <span className="x-mt">{line}</span>
            </span>
            <StatusIcon status={ok ? 'done' : 'paused'} size={18} />
          </button>
        ))}
        {mcp.length > 0 && <div className="x-lbl">Servidores MCP</div>}
        {mcp.map((s) => (
          <button key={s.name} type="button" className="x-row2 x-row2-btn ade-int" onClick={() => useWorkbenchStore.getState().openSettings('mcp')}>
            <span className="ade-int-logo"><BrandLogo brand={brandOf(s)} size={18} /></span>
            <span className="x-row2-t">
              <span className="x-tt">{s.name}</span>
              <span className="x-mt">{!s.enabled ? 'Desactivado' : s.status === 'ready' ? `${s.tools.length} herramientas` : s.status === 'error' ? 'No arranca. Revisa su configuración.' : s.status === 'starting' ? 'Arrancando…' : 'Detenido'}</span>
            </span>
            <StatusIcon status={s.enabled && s.status === 'ready' ? 'done' : s.enabled && s.status === 'error' ? 'failed' : 'paused'} size={18} />
          </button>
        ))}
      </div>
    </>
  );
}
