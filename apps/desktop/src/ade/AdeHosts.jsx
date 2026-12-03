// AdeHosts.jsx — Hosts e Integraciones del ADE (tableros «ADE · Hosts» e «ADE · Integraciones»).
// Hosts: cada equipo registrado por el Core (`hosts_list`), con su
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
import { agentName, attemptElapsed, attemptLetter, since, statusLook } from './adeView';

export function useHosts(active) {
  const directory = useCoreQuery('hosts_list', {}, { enabled: active, pollMs: 15000 });
  const overview = useCoreQuery('projects_overview', { archived: 'exclude' }, { enabled: active, pollMs: 15000 });
  const hosts = useMemo(() => {
    const projects = new Map((overview.data?.projects ?? []).map((project) => [project.id, project.name]));
    return (directory.data?.hosts ?? []).map((entry) => {
      const byId = new Map();
      for (const location of entry.locations) {
        const id = location.project_id;
        const project = byId.get(id) ?? { id, name: projects.get(id) ?? id, locations: [] };
        project.locations.push(location);
        byId.set(id, project);
      }
      return {
        id: entry.host_id,
        name: entry.label,
        version: entry.app_version,
        os: entry.os,
        arch: entry.arch,
        availability: entry.availability,
        local: directory.data.self === entry.host_id,
        lastSeen: entry.last_seen,
        verified: entry.verified,
        projects: [...byId.values()],
      };
    });
  }, [directory.data, overview.data]);
  return { hosts, loading: directory.status === 'loading', error: directory.error, retry: directory.retry };
}

function hostState(host) {
  if (host.availability === 'stale') return { kind: 'offline', line: 'sin señal reciente' };
  return { kind: 'ok', line: host.local ? 'este equipo' : 'en línea' };
}

export function AdeHostsPane({ directory, selected, onSelect }) {
  const { hosts, loading, error, retry } = directory;
  const defaultHost = hosts.find((host) => host.local) ?? hosts[0];
  useEffect(() => {
    if (!selected && defaultHost) onSelect(defaultHost.id);
  }, [selected, defaultHost, onSelect]);
  return (
    <>
      <div className="x-ph">
        <span className="t">Hosts</span>
        <button type="button" className="x-btn x-sm" onClick={() => useWorkbenchStore.getState().openSettings('orch')}><Icono nombre="mas" size={15} />Conectar un host</button>
      </div>
      <div className="x-pane-scroll">
        {loading && <p className="x-dock-note">Buscando hosts…</p>}
        {error && <p role="status" className="x-dock-note">{hosts.length ? 'Última lista conocida. ' : ''}{error} <button type="button" className="x-btn x-sm" onClick={retry}>Reintentar</button></p>}
        {!loading && !error && hosts.length === 0 && <p className="x-dock-note">El Core aún no conoce ningún host: abre un proyecto para registrar este equipo.</p>}
        {hosts.map((host) => {
          const state = hostState(host);
          return (
            <button key={host.id} type="button" aria-pressed={selected === host.id} className={`x-row2 x-row2-btn ${selected === host.id ? 'on' : ''}`} onClick={() => onSelect(host.id)}>
              <span className={`x-st x-st-${state.kind === 'offline' ? 'halt' : 'ok'}`}>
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
  if (machine ? machine !== host.id : !host.local) return null;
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

export function AdeHostDetail({ active, hostId, directory, onOpenTask }) {
  const host = directory.hosts.find(({ id }) => id === hostId);
  if (!host) return <div className="ade-center-note"><p className="x-dock-note">Elige un host a la izquierda.</p></div>;
  const locationCount = host.projects.reduce((total, project) => total + project.locations.length, 0);
  const state = hostState(host);
  return (
    <div className="ade-host">
      <div className="x-ph ade-host-h">
        <span className="t ade-h1">{host.name}</span>
        <button type="button" className="x-btn x-sm" onClick={directory.retry}>Actualizar</button>
      </div>
      <div className="ade-host-b">
        <span className="ds-cap">{[
          host.id, host.verified ? 'Identidad verificada' : 'Identidad sin verificar',
          [host.os, host.arch].filter(Boolean).join(' '), host.version,
          host.lastSeen ? `Visto por el Core ${since(host.lastSeen)}` : null,
        ].filter(Boolean).join(' · ')}</span>
        <div className="ade-stats">
          <div className="x-stat"><span className="ds-cap">Proyectos</span><b>{host.projects.length}</b></div>
          <div className="x-stat"><span className="ds-cap">Ubicaciones</span><b>{locationCount}</b></div>
          <div className="x-stat"><span className="ds-cap">Estado</span><b>{state.line}</b></div>
        </div>
        <div className="ade-host-list">
          <span className="ds-cap">En este host</span>
          {host.projects.flatMap((project) => project.locations.map((location) => (
            <div key={JSON.stringify([project.id, location.path])} className="x-row ade-host-row">
              <Icono nombre="carpeta" size={16} />
              <span className="x-tx">{project.name}</span>
              <span className="x-r ade-mono-cap">{location.path}{location.state === 'missing' ? ' · Ausente' : ''}</span>
            </div>
          )))}
          {host.projects.map((project) => <HostProject key={project.id} project={project} host={host} active={active} onOpenTask={onOpenTask} />)}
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
