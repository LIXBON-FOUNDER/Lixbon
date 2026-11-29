// AgentMode.jsx — el agente a pantalla completa (tablero «IDE · Modo Agente»):
// conversaciones a la izquierda, el hilo en el centro y los cambios a la derecha.
import { SideViews } from '../layout/SideViews';
import { useCallback, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { useChatStore, newSession, useSessionsStore } from '../store/chatStore';
import { Popover } from '../components/Popover';
import { LogoMark } from '../components/Logo';
import { StatusLabel } from '../components/StatusIcon';
import { useProviders } from '../orch/providers/RolesSettings';
import { listProviders } from '../orch/providers/providersContract';
import { NewAgentItems } from '../orch/providers/NewAgentItems';
import { useCodexTermStore, useLeaveCodexOnChatChange } from '../orch/codexterm/codexTermStore';
import { CodexTabList, CodexTermArea } from '../orch/codexterm/CodexTabs';
import { CodexLaunchPanel } from '../orch/codexterm/CodexLaunchPanel';
import { useWorkbenchStore } from '../store/workbenchStore';
import { Panel } from '../layout/Panel';
import { Gutter } from '../layout/Gutter';
import { Collapse } from '../layout/Collapse';
import { RightDock } from '../layout/RightDock';
import { ChatPanel } from '../chat/ChatPanel';
import { HistoryList } from '../chat/HistoryList';
import { ChangesPanel } from '../chat/ChangesPanel';
import { runCommand } from '../lib/commands';
import { IconNew, IconDevice, IconDownload, IconDots } from '../components/Icons';

const GAP = 8;

function NewMenu({ providers }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  // Solo motores con chat llegan aquí; Codex va por openCodex (nunca newSession).
  const pick = (engine) => { close(); useCodexTermStore.getState().deactivate(); newSession(engine); };
  const openCodex = () => { close(); useCodexTermStore.getState().openLauncher(); };
  return (
    <>
      <button ref={ref} type="button" className="x-btn x-sm" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        <IconNew size={15} /> Nueva
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} align="right" className="menu newagent">
        <button className="menu__item" onClick={() => pick('lixbon')}><LogoMark size={16} /><span className="menu__main">Agente de Lixbon</span><span className="menu__kbd">Ctrl N</span></button>
        <NewAgentItems providers={providers} onPick={pick} onOpenTerminal={openCodex} />
      </Popover>
    </>
  );
}

/** «…» de la cabecera: seguir desde el móvil y exportar la conversación. */
function ThreadMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const openModal = useAppStore((s) => s.openModal);
  return (
    <>
      <button ref={ref} type="button" className={`x-ib ${open ? 'on' : ''}`} onClick={() => setOpen((v) => !v)} aria-label="Más opciones" aria-haspopup="menu" aria-expanded={open}>
        <IconDots size={15} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} align="right" className="menu">
        <button className="menu__item" onClick={() => { close(); openModal('remote'); }}><IconDevice size={16} /><span className="menu__main">Seguir desde el móvil</span></button>
        <button className="menu__item" onClick={() => { close(); runCommand('chat.saveMarkdown'); }}><IconDownload size={16} /><span className="menu__main">Exportar a Markdown</span></button>
      </Popover>
    </>
  );
}

export function AgentMode() {
  const sizes = useWorkbenchStore((s) => s.sizes);
  const panels = useWorkbenchStore((s) => s.modePanels.agent);
  const side = useWorkbenchStore((s) => s.modeSide.agent);
  const { workspaceRoot } = useAppStore();
  const { conversationTitle } = useChatStore();
  const streaming = useChatStore((s) => s.streaming);
  const waiting = useChatStore((s) => !!s.pendingApproval || !!s.pendingQuestion);
  const { providers } = useProviders(listProviders);
  const codexView = useCodexTermStore((s) => (s.launcher ? 'launcher' : s.activeKey ? 'term' : null));
  const codexTab = useCodexTermStore((s) => s.tabs.find((t) => t.key === s.activeKey));
  const codexResume = useCodexTermStore((s) => s.launcherResume);
  // Elegir una sesión de chat vuelve del terminal de Codex al chat.
  const chatKey = useSessionsStore((s) => s.activeKey);
  useLeaveCodexOnChatChange(chatKey);

  return (
    <div className="wb wb--agent">
      <Collapse open={panels.left} size={sizes.sessions + GAP}>
        <Panel id="sessions" className="sessions">
          {side === 'sessions' ? (
            <>
              <div className="x-ph">
                <span className="t">Conversaciones</span>
                <NewMenu providers={providers} />
              </div>
              <CodexTabList />
              <HistoryList />
            </>
          ) : <SideViews view={side} />}
        </Panel>
        <Gutter sizeKey="sessions" />
      </Collapse>

      <Panel id="chat" className="wb__grow agentmain">
        <div className="x-ph">
          <span className="t" title={codexView === 'term' && codexTab ? codexTab.cwd : undefined}>
            {codexView === 'launcher' ? (codexResume ? 'Reanudar sesión de Codex' : 'Codex en una terminal') : codexView === 'term' ? 'Codex' : (conversationTitle || 'Nueva conversación')}
          </span>
          {!codexView && waiting && <StatusLabel status="permission">Te pide permiso</StatusLabel>}
          {!codexView && streaming && !waiting && <StatusLabel status="active">Trabajando</StatusLabel>}
          <ThreadMenu />
        </div>
        <div className="agentmain__body">
          {codexView === 'launcher' && (
            <CodexLaunchPanel cwd={codexResume?.cwd || workspaceRoot} resume={codexResume} codex={providers?.find((p) => p.id === 'codex') || null}
              onOpened={(res, args) => useCodexTermStore.getState().addTab(res, args)} onCancel={() => useCodexTermStore.getState().cancelLauncher()} />
          )}
          <div style={codexView ? { display: 'none' } : { display: 'contents' }}><ChatPanel wide /></div>
          <CodexTermArea />
        </div>
      </Panel>

      <RightDock open={panels.right} id="changes" sizeKey="changes">
        <ChangesPanel />
      </RightDock>
    </div>
  );
}
