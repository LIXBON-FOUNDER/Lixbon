// StatusBar.jsx — barra de estado de los tableros 05 y 06: rama, problemas, agente y cuota a
// la izquierda; cursor y lenguaje (en el Editor) y conexión a la derecha.
import { Suspense, lazy, useEffect } from 'react';
import { useAppStore } from '../store/appStore';
import { useUsageStore, resetLabel } from '../store/usageStore';
import { useClaudeUsage } from '../store/claudeSession';
import { liveWindow } from '../lib/claudeUsage';
import { useProblemsStore, problemCounts } from '../store/problemsStore';
import { useGitStore } from '../store/gitStore';
import { useChatStore, useOpenSessions, useSessionsStore } from '../store/chatStore';
import { useFileViewStore } from '../store/fileViewStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { languageLabel } from '../editor/languages';
import { LogoMark, ClaudeMark } from '../components/Logo';
import { StatusIcon } from '../components/StatusIcon';
import { IconModeOrch } from '../components/IdeIcons';
import { openInAde, useIdeAttempt } from '../ade/f6Navigation';
import { useHosts, isOnline } from '../ade/AdeHosts';
import { Icono } from '@lixbon/icons';
import { RunMark } from '../components/RunMark';
import { ShareButton } from '../components/SharePanel';
import { BranchSwitcher } from './BranchSwitcher';

// Los chats de Team en la barra (se cargan aparte: el código de Team pesa).
const ChatHeads = lazy(() => import('../team/dock/ChatHeads'));

/** ADE: «3 de 4 hosts en línea»; abre el lateral Hosts. */
function HostsStatus() {
  const { hosts } = useHosts(true);
  if (!hosts.length) return null;
  const now = Date.now();
  const online = hosts.filter((h) => isOnline(h, now)).length;
  return (
    <button type="button" className="x-sbar-btn" onClick={() => useWorkbenchStore.getState().showAdeSide('hosts')} title="Ver los hosts">
      <Icono nombre="servidor" size={15} />
      {online} de {hosts.length} {hosts.length === 1 ? 'host' : 'hosts'} en línea
    </button>
  );
}

/** «Claude Code ▬ 72 % usado»: la barra pasa a ámbar desde el 70 % y a rojo desde el 90 %. */
function Usage({ mark, name, pct, title, onClick }) {
  const tone = pct >= 90 ? 'var(--danger)' : pct >= 70 ? 'var(--warn)' : 'var(--ink-soft)';
  return (
    <button type="button" className="x-sbar-btn" onClick={onClick} title={title}>
      {mark}
      {name}
      <span className="c-prog x-sbar-prog" aria-hidden="true"><i style={{ width: `${pct}%`, background: tone }} /></span>
      {pct} % usado
    </button>
  );
}

function ClaudeUsage() {
  const usage = useClaudeUsage();
  const session = liveWindow(usage.session);
  const week = liveWindow(usage.week);
  if (!session && !week) return null;
  const pct = Math.min(100, Math.round(session?.percent ?? 0));
  const wk = Math.min(100, Math.round(week?.percent ?? 0));
  return <Usage mark={<ClaudeMark size={15} />} name="Claude Code" pct={pct} title={`Plan de Claude · sesión ${pct} % · semana ${wk} %. Escribe /usage para actualizarlo.`} />;
}

const CONN = { connected: 'Conectado', connecting: 'Conectando…', disconnected: 'Sin conexión' };
const CONN_TONE = { connected: 'var(--ok)', connecting: 'var(--warn)', disconnected: 'var(--danger)' };

export function StatusBar() {
  const { connectionStatus, latency, workspaceRoot } = useAppStore();
  const { branch, isRepo } = useGitStore();
  const ideScope = useIdeAttempt((s) => s.scope);
  const streaming = useChatStore((s) => s.streaming);
  const waiting = useChatStore((s) => !!s.pendingApproval || !!s.pendingQuestion);
  const activePath = useFileViewStore((s) => s.activePath);
  const cursor = useFileViewStore((s) => s.cursor);
  const mode = useWorkbenchStore((s) => s.mode);
  const engine = useChatStore((s) => s.engine);
  const setMode = useWorkbenchStore((s) => s.setMode);
  const title = useChatStore((s) => s.conversationTitle);
  const background = useOpenSessions().filter((o) => !o.active && (o.streaming || o.waiting));
  const bgWaiting = background.find((o) => o.waiting);
  const session = useUsageStore((s) => s.buckets?.session);
  const loadUsage = useUsageStore((s) => s.load);
  const checker = useProblemsStore((s) => s.checker);
  const { errors, warnings } = problemCounts(useProblemsStore((s) => s.problems));
  const showProblems = () => {
    setMode('editor');
    useWorkbenchStore.getState().setDockTab('problems');
    useAppStore.getState().showTerminal();
  };

  useEffect(() => { if (!streaming) loadUsage(true); }, [streaming, loadUsage]);

  const problems = errors
    ? { tone: 'var(--danger)', status: 'code-error', text: `${errors} ${errors === 1 ? 'error' : 'errores'}` }
    : warnings
      ? { tone: 'var(--warn)', status: 'need', text: `${warnings} ${warnings === 1 ? 'aviso' : 'avisos'}` }
      : null;

  return (
    <footer className="x-sbar">
      {workspaceRoot && isRepo && branch && <BranchSwitcher />}
      {ideScope && ideScope.root === workspaceRoot && mode !== 'orch' && (
        <button type="button" className="x-sbar-btn" onClick={() => openInAde(ideScope)} title={`Tarea ${ideScope.task_id} · ${ideScope.host ?? 'equipo no informado'} · Abrir en el ADE`}>
          <IconModeOrch size={15} />
          Intento del ADE
        </button>
      )}
      {checker && problems && (
        <button type="button" className="x-sbar-btn" style={{ color: problems.tone }} onClick={showProblems} title="Problemas">
          <StatusIcon status={problems.status} size={15} />
          {problems.text}
        </button>
      )}
      {(streaming || waiting) && (
        <button type="button" className="x-sbar-btn" onClick={() => setMode('agent')}>
          {waiting ? <StatusIcon status="permission" size={15} /> : <RunMark state="progress" size={15} />}
          {waiting ? 'El agente espera tu respuesta' : title ? `${title} · trabajando` : 'El agente está trabajando'}
        </button>
      )}
      {background.length > 0 && (
        <button
          type="button"
          className="x-sbar-btn"
          onClick={() => { useSessionsStore.getState().activate((bgWaiting || background[0]).key); setMode('agent'); }}
          title="Agentes trabajando en otras conversaciones"
        >
          {bgWaiting ? <StatusIcon status="permission" size={15} /> : <RunMark state="progress" size={15} />}
          {bgWaiting ? `«${bgWaiting.title || 'Otro agente'}» te pide permiso` : `${background.length} ${background.length === 1 ? 'agente más' : 'agentes más'} trabajando`}
        </button>
      )}
      {engine === 'claude' && <ClaudeUsage />}
      {engine !== 'claude' && session && !session.unlimited && (
        <Usage
          mark={<LogoMark size={15} />}
          name="Lixbon"
          pct={Math.min(100, Math.round(session.percent || 0))}
          title={`Sesión ${Math.round(session.percent || 0)} % · ${resetLabel(session.reset_at)}`}
          onClick={() => useAppStore.getState().openModal('settings', 'usage')}
        />
      )}
      <span className="x-sp" />
      <ShareButton />
      <Suspense fallback={null}><ChatHeads /></Suspense>
      {mode === 'orch' && <HostsStatus />}
      {mode === 'editor' && activePath && (
        <>
          {cursor && <span>Lín. {cursor.line}, col. {cursor.col}{cursor.selected ? ` (${cursor.selected} sel.)` : ''}</span>}
          <span>{languageLabel(activePath)}</span>
        </>
      )}
      <span title={connectionStatus === 'connected' && latency > 0 ? `${latency} ms` : undefined}>
        <span style={{ color: CONN_TONE[connectionStatus] || 'var(--ink-muted)' }} aria-hidden="true">●</span>
        {CONN[connectionStatus] || connectionStatus}
      </span>
    </footer>
  );
}
