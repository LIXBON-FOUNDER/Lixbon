// RemoteModal.jsx — contenido de la ventana de control remoto (/remote).
// Muestra el QR y el link de la sesión activa, o el arranque si no hay ninguna.
// Rotula el agente que se va a manejar (Lixbon o Claude Code): la app móvil
// muestra la sesión con esa misma marca.
import { useState } from 'react';
import { useRemoteStore } from '../store/remoteStore';
import { useChatStore } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { ClaudeMark, LogoMark } from './Logo';
import { IconCopy, IconCheck } from './Icons';
import { Icono } from '@lixbon/icons';

const AGENTS = {
  lixbon: { name: 'Lixbon', lead: 'el agente de Lixbon' },
  claude: { name: 'Claude Code', lead: 'Claude Code' },
};

// Lo que se puede hacer desde el teléfono, en una palabra o dos cada cosa.
const CAPS = [
  { icon: 'ojo', label: 'Verlo en vivo' },
  { icon: 'hecho', label: 'Aprobar cambios' },
  { icon: 'clip', label: 'Mandar archivos' },
  { icon: 'comando', label: 'Usar comandos' },
];

function AgentMark({ agent, size }) {
  return agent === 'claude' ? <ClaudeMark size={size} /> : <LogoMark size={size} />;
}

export function RemoteModal() {
  const { active, starting, session, shareUrl, qrSvg, error, start, stop } = useRemoteStore();
  const agent = useChatStore((s) => (s.engine === 'claude' ? 'claude' : 'lixbon'));
  const conversationTitle = useChatStore((s) => s.conversationTitle);
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  const workspace = workspaceRoot ? workspaceRoot.replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '';
  const [copied, setCopied] = useState(false);
  const info = AGENTS[agent];

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* portapapeles no disponible */ }
  };

  const badge = (
    <span className={`remote__agent remote__agent--${agent}`}>
      <AgentMark agent={agent} size={12} />
      {info.name}
      {workspace && <span className="remote__agent-ws">{workspace}</span>}
    </span>
  );

  if (!active) {
    return (
      <div className={`rmt rmt--${agent}`}>
        <div className="rmt__art" aria-hidden="true">
          <span className="rmt__dev"><Icono nombre="monitor" size={26} /></span>
          <span className="rmt__wire" />
          <span className="rmt__dev rmt__dev--phone"><Icono nombre="movil" size={26} /></span>
        </div>
        <h3 className="rmt__title">Maneja {info.lead} desde el teléfono</h3>
        <p className="rmt__lead">Ábrelo en la app Lixbon › <strong>Remoto</strong> o escanea el QR. Todo se sigue ejecutando en esta máquina.</p>
        <div className="rmt__ctx">
          <AgentMark agent={agent} size={14} />
          <span>{info.name}</span>
          {workspace && <><span className="rmt__dot">·</span><code>{workspace}</code></>}
        </div>
        <ul className="rmt__caps">
          {CAPS.map(({ icon, label }) => (
            <li key={label}><Icono nombre={icon} size={16} />{label}</li>
          ))}
        </ul>
        {error && (
          <p className="rmt__error" role="alert"><Icono nombre="sin-conexion" size={16} />{error}</p>
        )}
        <button className="x-btn x-pri rmt__go" onClick={start} disabled={starting} aria-busy={starting || undefined}>
          {starting ? 'Creando sesión…' : error ? 'Reintentar' : 'Crear sesión remota'}
        </button>
      </div>
    );
  }

  return (
    <div className={`remote remote--live remote--${agent}`}>
      <div className="remote__qr">
        {qrSvg ? <img src={qrSvg} alt="QR de la sesión remota" /> : <span className="skeleton remote__qrph" />}
      </div>
      <div className="remote__side">
        <div className="remote__live"><span className="remote__pulse" />En vivo</div>
        {badge}
        <h3 className="remote__title">{conversationTitle || session?.title || 'Conversación nueva'}</h3>
        <ol className="remote__steps">
          <li>Abre la app Lixbon y entra en <strong>Remoto</strong>.</li>
          <li>O escanea el QR con la cámara e inicia sesión con tu cuenta.</li>
        </ol>
        <button className="remote__link" onClick={copyLink} title="Copiar link">
          <code>{shareUrl}</code>
          {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
        </button>
        <p className="remote__note">Sigue a la conversación que tengas abierta. El link caduca en 24 h o al terminar la sesión.</p>
        <div className="remote__actions">
          <button className="pill-btn pill-btn--outline" onClick={copyLink}>{copied ? 'Copiado' : 'Copiar link'}</button>
          <button className="pill-btn pill-btn--outline remote__end" onClick={stop}>Terminar</button>
        </div>
      </div>
    </div>
  );
}
