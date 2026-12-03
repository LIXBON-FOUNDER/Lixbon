// ChatPanel.jsx — panel central: conversación con streaming. El historial
// vive siempre visible en el sidebar (Recientes); nueva conversación es
// Ctrl+N o /clear — aquí no hay cabecera flotante, como en el diseño.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useChatStore, useSessionsStore } from '../store/chatStore';
import { ChatMessage, CompactLive, WaitingLive } from './ChatMessage';
import { ToolGroup } from './ToolGroup';
import { ChatInputBar } from './ChatInputBar';
import { EmptyState, BrokenChatIllustration } from '../components/EmptyState';
import { ApprovalCard } from './ApprovalCard';
import { QuestionCard } from './QuestionCard';
import { ClaudeDock } from './ClaudeDock';
import { engineOf } from '../lib/engines';
import { MascotaAgente, PistaAgente } from './MascotaAgente';
import { ObraAgente, useModoObra } from './ObraAgente';
import { useAppStore } from '../store/appStore';

const SUGGESTIONS = ['Explícame cómo está organizado el proyecto', 'Busca y arregla un error', 'Escribe tests para el archivo abierto'];

const baseName = (p) => (p ? p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '');

/** Agrupa las filas de herramienta CONSECUTIVAS en un ToolGroup plegable;
    el resto se renderiza como mensajes normales. */
function renderMessages(messages, streaming) {
  const out = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === 'tool') {
      const start = i;
      const run = [];
      while (i < messages.length && messages[i].role === 'tool') { run.push(messages[i]); i++; }
      i--; // el for vuelve a incrementar
      out.push(<ToolGroup key={`g${start}`} messages={run} startIndex={start} />);
    } else {
      out.push(
        <ChatMessage
          key={i}
          message={messages[i]}
          index={i}
          streaming={streaming && i === messages.length - 1}
        />,
      );
    }
  }
  return out;
}
// Posición de lectura de cada sesión: al cambiar de pestaña (Editor, Git…)
// el panel se desmonta, y al volver tiene que quedar donde estaba.
const scrollMemory = new Map();

const jumpTo = (el, top) => {
  // Sin esto el `scroll-behavior: smooth` recorría toda la sesión desde arriba.
  el.style.scrollBehavior = 'auto';
  el.scrollTop = top;
  el.style.scrollBehavior = '';
};

export function ChatPanel({ wide = false }) {
  const { messages, streaming, engine, loadError } = useChatStore();
  const info = engineOf(engine);
  const EngineMark = info.Mark;
  const compacting = useChatStore((s) => s.ccCompacting);
  const background = useChatStore((s) => s.ccBackground);
  const activeKey = useSessionsStore((s) => s.activeKey);
  const workspace = baseName(useAppStore((s) => s.workspaceRoot));
  const modoObra = useModoObra();
  const feedRef = useRef(null);
  const stickToBottom = useRef(true);
  const restoredKey = useRef(null);

  useLayoutEffect(() => {
    const el = feedRef.current;
    if (!el || restoredKey.current === activeKey) return;
    restoredKey.current = activeKey;
    const saved = scrollMemory.get(activeKey);
    stickToBottom.current = !saved || saved.atBottom;
    jumpTo(el, saved && !saved.atBottom ? saved.top : el.scrollHeight);
  }, [activeKey, messages]);

  // Autoscroll solo si el usuario ya estaba abajo
  useEffect(() => {
    const el = feedRef.current;
    if (el && stickToBottom.current && restoredKey.current === activeKey) jumpTo(el, el.scrollHeight);
  }, [messages, compacting, background]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    scrollMemory.set(activeKey, { top: el.scrollTop, atBottom: stickToBottom.current });
  };

  return (
    <div className={`chatpanel ${wide ? 'chatpanel--wide' : ''}`}>
      <div className="x-thread chatpanel__feed" ref={feedRef} onScroll={onScroll}>
        {messages.length === 0 && loadError ? (
          <EmptyState
            illustration={<BrokenChatIllustration />}
            title="No se pudo cargar la conversación"
            text={loadError.message}
            action={{ label: 'Reintentar', onClick: () => useChatStore.getState().loadConversation(loadError.id) }}
          />
        ) : messages.length === 0 && !wide ? (
          // En el panel lateral no cabe la portada: solo unas sugerencias de una línea.
          <div className="x-empty-side" aria-label="Sugerencias">
            {SUGGESTIONS.map((text) => (
              <button key={text} type="button" className="x-sugg" onClick={() => window.dispatchEvent(new CustomEvent('lixbon:restore-drafts', { detail: { drafts: [{ text }] } }))}>{text}</button>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="x-empty">
            <EngineMark size={28} className="x-empty-mark" />
            <h2 className="x-empty-t">{workspace ? `¿Qué hacemos en ${workspace}?` : info.emptyTitle}</h2>
            <p className="x-empty-hint">{info.emptyHint}</p>
          </div>
        ) : (
          renderMessages(messages, streaming)
        )}
        {compacting && <CompactLive since={compacting} />}
        {!streaming && !compacting && background?.length > 0 && <WaitingLive tasks={background} />}
      </div>
      <ApprovalCard />
      <QuestionCard />
      {info.dock && <ClaudeDock />}
      {/* La mascota se apoya en el borde superior del compositor, a la
          derecha; en el panel lateral del Editor, en pequeño. */}
      <div className="mascota-anclaje">
        {modoObra ? <ObraAgente tam={wide ? 96 : 48} /> : (
          <>
            <PistaAgente tam={wide ? 96 : 48} />
            <MascotaAgente tam={wide ? 96 : 48} />
          </>
        )}
      </div>
      <ChatInputBar placeholder={wide ? undefined : 'Pide algo, @ para archivos, / para comandos'} />
    </div>
  );
}
