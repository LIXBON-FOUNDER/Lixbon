// TerminalPanel.jsx — terminales integrados (xterm + PTY Rust). Cada sesión
// monta su propia Terminal; se ocultan (no se desmontan) al cambiar de
// pestaña para preservar el buffer. El PTY vive en el backend.
import { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { listen } from '@tauri-apps/api/event';

import { useTerminalStore } from '../store/terminalStore';
import { useAppStore } from '../store/appStore';
import { termOpen, termWrite, termResize, termClose } from '../lib/tauri';
import { currentXtermTheme } from './xtermThemes';
import { watchTheme } from './themeMode';
import { Select } from '../components/Select';
import { IconX, IconPlus } from '../components/Icons';

// Monoespaciada en la terminal: xterm reparte cada carácter en su celda y una proporcional deja
// huecos («W i n d o w s»). JetBrains Mono mientras no exista Lixbon Brand Mono (2026-11-28).
export const FONT = "'JetBrains Mono Variable', 'Cascadia Mono', Consolas, monospace";

const SHELLS = [
  { id: 'powershell', label: 'PowerShell' },
  { id: 'cmd', label: 'cmd' },
  { id: 'bash', label: 'bash' },
];

function TerminalInstance({ session, active }) {
  const hostRef = useRef(null);
  const fitRef = useRef(null);
  const idRef = useRef(null);
  const setSessionId = useTerminalStore((s) => s.setSessionId);

  useEffect(() => {
    const term = new Terminal({
      theme: currentXtermTheme(),
      fontFamily: FONT,
      fontSize: 14,
      lineHeight: 1.2,
      letterSpacing: 0,
      fontWeight: 400,
      fontWeightBold: 600,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      allowProposedApi: true,
      allowTransparency: true,
      // Dibuja bloques y líneas (logo de Claude Code, separadores ─) como
      // formas en vez de glifos de la fuente: con la fuente quedan huecos.
      customGlyphs: true,
      rescaleOverlappingGlyphs: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const unicode = new Unicode11Addon();
    term.loadAddon(unicode);
    term.unicode.activeVersion = '11';
    fitRef.current = fit;

    let disposed = false;
    let unlistenOut = null;
    let unlistenExit = null;

    // xterm mide la celda al abrir: si la fuente aún no cargó, mide la de
    // reserva y las columnas quedan desalineadas.
    const opened = Promise.race([document.fonts.load(`14px ${FONT}`), new Promise((r) => setTimeout(r, 400))]).catch(() => {}).then(() => {
      if (disposed) return;
      term.open(hostRef.current);
      // customGlyphs solo aplica con el renderer WebGL; el DOM usa la fuente.
      try {
        const webgl = new WebglAddon();
        webgl.onContextLoss(() => webgl.dispose());
        term.loadAddon(webgl);
      } catch { /* sin WebGL: renderer DOM */ }
    });

    const stopThemeWatch = watchTheme(() => { term.options.theme = currentXtermTheme(); });

    (async () => {
      try {
        await opened;
        if (disposed) return;
        // Se escucha ANTES de abrir el PTY (con un id propio): el prompt y lo primero que
        // escribe el shell ya no se pierden mientras se registraba el oyente.
        const wanted = `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        const ended = () => term.write('\r\n\x1b[90m[sesión finalizada]\x1b[0m\r\n');
        unlistenOut = await listen(`term:out:${wanted}`, (e) => term.write(e.payload));
        unlistenExit = await listen(`term:exit:${wanted}`, ended);
        if (disposed) return;
        try { fit.fit(); } catch { /* aún sin tamaño */ }
        // cwd explícito: el PTY nace con él y ya no se puede cambiar.
        const id = await termOpen(session.shell, session.cwd || useAppStore.getState().workspaceRoot || null, { id: wanted, cols: term.cols, rows: term.rows });
        if (disposed) { termClose(id).catch(() => {}); return; }
        idRef.current = id;
        setSessionId(session.key, id);
        if (id !== wanted) {
          // Un host anterior que no acepta el id: se escucha el suyo.
          unlistenOut?.(); unlistenExit?.();
          unlistenOut = await listen(`term:out:${id}`, (e) => term.write(e.payload));
          unlistenExit = await listen(`term:exit:${id}`, ended);
        }
        termResize(id, term.cols, term.rows).catch(() => {});

        const pending = useTerminalStore.getState().takePending(session.key);
        if (pending) termWrite(id, pending + '\r').catch(() => {});

        term.onData((data) => termWrite(id, data).catch(() => {}));
      } catch (e) {
        term.write(`\r\n\x1b[31mNo se pudo abrir el terminal: ${e}\x1b[0m\r\n`);
      }
    })();

    const ro = new ResizeObserver(() => {
      if (!idRef.current) return;
      try {
        fit.fit();
        termResize(idRef.current, term.cols, term.rows).catch(() => {});
      } catch { /* oculto */ }
    });
    ro.observe(hostRef.current);

    return () => {
      disposed = true;
      ro.disconnect();
      stopThemeWatch();
      if (unlistenOut) unlistenOut();
      if (unlistenExit) unlistenExit();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.key]);

  // Un div oculto no se puede medir: al volver a mostrarse hay que reajustar.
  useEffect(() => {
    if (!active || !fitRef.current || !idRef.current) return;
    const t = setTimeout(() => {
      try {
        fitRef.current.fit();
        const dims = fitRef.current.proposeDimensions();
        if (dims) termResize(idRef.current, dims.cols, dims.rows).catch(() => {});
      } catch { /* noop */ }
    }, 0);
    return () => clearTimeout(t);
  }, [active]);

  return <div className="terminal-instance" style={{ display: active ? 'block' : 'none' }} ref={hostRef} />;
}

/** Pestañas de sesión y acciones; BottomDock las coloca en su propia barra. */
export function TerminalTabs() {
  const { sessions: allSessions, activeKey, addSession, closeSession, setActive } = useTerminalStore();
  const root = useAppStore((s) => s.workspaceRoot);
  const sessions = allSessions.filter((s) => s.cwd === (root || null));
  return (
    <div className="x-dock-tools">
      {sessions.map((s, i) => (
        <div key={s.key} className={`x-tab x-tab--sm x-edtab ${s.key === activeKey ? 'on' : ''}`} role="tab" tabIndex={0} aria-selected={s.key === activeKey} onClick={() => setActive(s.key)} onKeyDown={(e) => { if (e.key === 'Enter') setActive(s.key); }}>
          {s.title}{sessions.length > 1 && <span className="x-dock-meta">{i + 1}</span>}
          <button type="button" className="x-edtab-x" onClick={(e) => { e.stopPropagation(); closeSession(s.key); }} aria-label={`Cerrar ${s.title}`} title="Cerrar terminal">
            <IconX size={13} />
          </button>
        </div>
      ))}
      <button type="button" className="x-ib" onClick={() => addSession()} title="Nueva terminal (Ctrl Mayús `)" aria-label="Nueva terminal">
        <IconPlus size={15} />
      </button>
      <Select
        className="select--compact terminal-tabs__shell"
        up
        value=""
        placeholder="Shell"
        title="Abrir un terminal con otra shell"
        options={SHELLS.map((sh) => ({ value: sh.id, label: sh.label }))}
        onChange={(shell) => addSession(shell)}
      />
    </div>
  );
}

export function TerminalPanel() {
  const { sessions, activeKey, addSession } = useTerminalStore();
  const root = useAppStore((s) => s.workspaceRoot);
  const workspaceReady = useAppStore((s) => s.workspaceReady);
  const terminalVisible = useAppStore((s) => s.panels.terminal);

  // No antes de conocer la carpeta de trabajo: el PTY hereda el cwd al nacer.
  useEffect(() => {
    if (!workspaceReady || !terminalVisible) return;
    const sameWorkspace = sessions.filter((s) => s.cwd === (root || null));
    if (!sameWorkspace.length) addSession();
    else if (!sameWorkspace.some((s) => s.key === activeKey)) useTerminalStore.getState().setActive(sameWorkspace[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceReady, terminalVisible, root]);

  return (
    <div className="terminal-panel">
      <div className="terminal-body">
        {sessions.map((s) => (
          <TerminalInstance key={s.key} session={s} active={s.key === activeKey && s.cwd === (root || null)} />
        ))}
        {sessions.length === 0 && <div className="terminal-empty">Sin terminales abiertos.</div>}
      </div>
    </div>
  );
}
