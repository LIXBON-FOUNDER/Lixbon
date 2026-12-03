// AgentPanel.jsx — el agente como panel lateral (modos Editor y Diseño):
// cabecera con la conversación actual e historial, y el chat debajo.
import { useCallback, useRef, useState } from 'react';
import { useChatStore } from '../store/chatStore';
import { Popover } from '../components/Popover';
import { ChatPanel } from './ChatPanel';
import { HistoryList } from './HistoryList';
import { LogoMark } from '../components/Logo';
import { StatusIcon } from '../components/StatusIcon';
import { IconHistory, IconNew } from '../components/Icons';

/** El título de la conversación con su estado: la ola mientras trabaja, el escudo si te pide permiso. */
export function AgentHeaderTitle() {
  const title = useChatStore((s) => s.conversationTitle);
  const streaming = useChatStore((s) => s.streaming);
  const waiting = useChatStore((s) => !!s.pendingApproval || !!s.pendingQuestion);
  return (
    <span className="t x-ph-title">
      {waiting ? <StatusIcon status="permission" size={15} /> : streaming && <LogoMark size={18} working />}
      <span className="x-ph-title-t">{title || 'Nueva conversación'}</span>
    </span>
  );
}

/** Historial de conversaciones en un menú, desde el icono del reloj. */
function HistoryButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={ref} type="button" className={`x-ib ${open ? 'on' : ''}`} onClick={() => setOpen((v) => !v)} title="Conversaciones" aria-label="Conversaciones" aria-expanded={open}>
        <IconHistory size={15} />
      </button>
      <Popover anchorRef={ref} open={open} onClose={close} align="right" className="menu menu--history">
        <div onClick={(e) => { if (e.target.closest('.x-hist-btn')) close(); }}>
          <HistoryList />
        </div>
      </Popover>
    </>
  );
}

// Panel derecho del Editor y Diseño (tablero «IDE · Editor con agente»): título de la
// conversación, historial y nueva; debajo el hilo y el compositor.
export function AgentPanel() {
  const newConversation = useChatStore((s) => s.newConversation);
  return (
    <div className="agentpanel">
      <div className="x-ph">
        <AgentHeaderTitle />
        <HistoryButton />
        <button type="button" className="x-ib" onClick={newConversation} title="Nueva conversación (Ctrl N)" aria-label="Nueva conversación"><IconNew size={15} /></button>
      </div>
      <ChatPanel />
    </div>
  );
}
