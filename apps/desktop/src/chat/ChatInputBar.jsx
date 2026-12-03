// ChatInputBar.jsx — el compositor de los tableros 05 y 06: el texto arriba y, debajo,
// adjuntar, el modo («Preguntar ⌄»), el modelo con su razonamiento («lixbon-coder ·
// Medio ⌄») y enviar. Con menciones de archivo (@) y comandos (/).
//
// El menú "/", el de @-menciones y el de opciones del agente se montan en un
// portal sobre <body> con posición fija: `.shell__center` tiene overflow:hidden
// (lo necesita el panel redondeado) y eso los recortaba — igual que Select.jsx.
import { UsageNotice } from '../components/ComposerNotice';
import { ContextRing } from '../components/ContextRing';
import { Kbd } from '../components/Kbd';
import { useClaudeUsage } from '../store/claudeSession';
import { liveWindow } from '../lib/claudeUsage';
import { Fragment, useRef, useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useChatStore, useSessionsStore } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { listFiles, pickDirectory } from '../lib/tauri';
import { open as openFilesDialog } from '@tauri-apps/plugin-dialog';
import { runCommand } from '../lib/commands';
import { useAnchoredAbove } from '../lib/useAnchoredPopover';
import { ModelMenu } from './ModelMenu';
import { PlusMenu } from './PlusMenu';
import { Icono } from '@lixbon/icons';
import { LIXBON_MODES, CLAUDE_COMPOSER_MODES, lixbonModeOf, applyLixbonMode } from './composerModes';
import { FileIcon } from '../editor/FileIcon';
import { SLASH_COMMANDS, GROUP_LABELS, CLAUDE_ALIASES, claudeSlashCommands } from './slashCommands';
import { prepareOrchestrate } from '../store/orchStore';
import { useDraftStore, EMPTY_DRAFT, setDraftText, setDraftImages, setDraftMentions } from '../store/draftStore';
import {
  IconStop, IconX, IconFileCode, IconHammer, IconArrowUp,
  IconPlus, IconTerminal, IconHistory, IconFolder, IconSun,
  IconGitCommit, IconChart, IconList, IconCheck, IconUser,
  IconPuzzle, IconGear,
} from '../components/Icons';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;


/** Fuzzy match por subsecuencia (igual que QuickOpen). -1 = no coincide. */
function fuzzyScore(text, q) {
  const t = text.toLowerCase();
  let ti = 0, score = 0, streak = 0;
  for (const ch of q) {
    const idx = t.indexOf(ch, ti);
    if (idx === -1) return -1;
    streak = idx === ti ? streak + 3 : 1;
    score += streak - Math.min(idx - ti, 20) * 0.05;
    ti = idx + 1;
  }
  return score - t.length * 0.01;
}

/** Blob/File → base64 (sin el prefijo data:) + dataUrl para la miniatura. */
function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('No es una imagen'));
    if (file.size > MAX_IMAGE_BYTES) return reject(new Error('La imagen supera los 8 MB'));
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const base64 = String(dataUrl).split(',')[1] || '';
      resolve({ name: file.name || 'imagen.png', dataUrl, base64 });
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.readAsDataURL(file);
  });
}

export function ChatInputBar({ placeholder } = {}) {
  const draftKey = useSessionsStore((s) => s.activeKey);
  const draft = useDraftStore((s) => s.drafts[draftKey]) || EMPTY_DRAFT;
  const { text, images, mentions } = draft; // images: { name, dataUrl, base64 } · mentions: { name, path, rel }
  const setText = setDraftText;
  const setImages = setDraftImages;
  const setMentions = setDraftMentions;
  const [mentionQuery, setMentionQuery] = useState(null); // null = menú cerrado
  const [mentionSel, setMentionSel] = useState(0);
  const [allFiles, setAllFiles] = useState([]);
  const [slashSel, setSlashSel] = useState(0);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const barRef = useRef(null);
  const agentBtnRef = useRef(null);
  const agentPopRef = useRef(null);

  const {
    send, stop, streaming, chatMode, autoApprove, autoRunCommands,
  } = useChatStore();
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  // La ventana la fija lixbon por modelo; se recalcula al cambiar de modelo o llegar el catálogo.
  const contextWindow = useAppStore((s) => s.effectiveContextWindow(s.currentModel));
  const messages = useChatStore((s) => s.messages);
  const engine = useChatStore((s) => s.engine);
  const ccContext = useChatStore((s) => s.ccContext);
  const contextUsage = useChatStore((s) => s.contextUsage);
  const ccCommands = useChatStore((s) => s.ccCommands);
  const ccMode = useChatStore((s) => s.ccMode);
  const setCcMode = useChatStore((s) => s.setCcMode);
  const activeKey = useSessionsStore((s) => s.activeKey);
  const isClaude = engine === 'claude';
  const locked = streaming && !isClaude;
  const agentActive = !!workspaceRoot;
  const modes = isClaude ? CLAUDE_COMPOSER_MODES : LIXBON_MODES;
  const currentMode = isClaude ? ccMode : lixbonModeOf({ chatMode, autoApprove, autoRunCommands });
  const mode = modes.find((m) => m.id === currentMode) || modes[0];
  const pickMode = isClaude ? setCcMode : applyLixbonMode;
  // Mayús Tab recorre los modos en el orden del menú (Claude Code, solo los de su ciclo).
  const cycleMode = () => {
    const ring = isClaude ? modes.filter((m) => m.cycle) : modes;
    const i = ring.findIndex((m) => m.id === currentMode);
    pickMode(ring[(i + 1) % ring.length].id);
  };

  // Claude Code arranca al abrir su sesión: así anuncia modelos y comandos
  // antes del primer mensaje y la primera respuesta no espera al arranque.
  useEffect(() => {
    if (isClaude && workspaceRoot) useChatStore.getState().warmup?.();
  }, [isClaude, workspaceRoot, activeKey]);

  // Estimación gruesa (≈4 caracteres por token): basta para avisar antes de
  // que el modelo empiece a recortar la conversación.
  const ctxWindow = isClaude ? ccContext.window : contextWindow;
  // Con Claude Code, el límite que cuenta es el de su plan (lo que dice /usage).
  const ccUsage = useClaudeUsage();
  const claudeBuckets = useMemo(() => {
    const w = (x) => { const v = liveWindow(x); return v ? { percent: v.percent ?? 0, reset_at: v.resetAt ? new Date(v.resetAt * 1000).toISOString() : null } : null; };
    return { session: w(ccUsage.session), week: w(ccUsage.week) };
  }, [ccUsage.session, ccUsage.week]);
  const contextPct = useMemo(() => {
    if (isClaude) return Math.min(100, Math.round((ccContext.used / ccContext.window) * 100));
    if (contextUsage) return Math.min(100, Math.round((contextUsage.used / (contextUsage.total || contextWindow)) * 100));
    const chars = messages.reduce((n, m) => n + (m.content?.length || 0), 0) + text.length;
    return Math.min(100, Math.round((chars / 4 / contextWindow) * 100));
  }, [messages, text, contextWindow, isClaude, ccContext, contextUsage]);

  // Reparto del contexto para el anillo. Lixbon: el que manda el gateway en cada turno (sistema,
  // herramientas y MCP, resumen, mensajes) o, antes del primer turno, una estimación por caracteres.
  // Claude Code: entrada nueva, escrita en caché y leída de caché, del último mensaje.
  const contextDetail = useMemo(() => {
    if (isClaude) {
      const p = ccContext.parts;
      const parts = p ? [
        { id: 'cached', label: 'Leído de caché', n: p.cached },
        { id: 'cacheWrite', label: 'Escrito en caché', n: p.cacheWrite },
        { id: 'messages', label: 'Entrada nueva', n: p.input },
      ] : [{ id: 'messages', label: 'Conversación', n: ccContext.used }];
      return { used: ccContext.used, total: ccContext.window, parts, estimated: !p, turn: p ? { input: p.input + p.cacheWrite, cached: p.cached, output: p.output } : null };
    }
    const total = contextUsage?.total || contextWindow;
    if (contextUsage) {
      const b = contextUsage.breakdown || {};
      const parts = [
        { id: 'system', label: 'Sistema', n: b.system || 0 },
        { id: 'tools', label: 'Herramientas y MCP', n: b.tools || 0 },
        { id: 'summary', label: 'Resumen', n: b.summary || 0 },
        { id: 'messages', label: 'Mensajes', n: b.messages || 0 },
      ];
      const sum = parts.reduce((a, x) => a + x.n, 0);
      if (sum < contextUsage.used) parts[3].n += contextUsage.used - sum; // la respuesta va con los mensajes
      return { used: contextUsage.used, total, parts, estimated: false, turn: contextUsage.turn };
    }
    const chars = messages.reduce((n, m) => n + (m.content?.length || 0), 0);
    const parts = [
      { id: 'messages', label: 'Mensajes', n: Math.round(chars / 4) },
      { id: 'draft', label: 'Borrador', n: Math.round(text.length / 4) },
    ];
    return { used: parts[0].n + parts[1].n, total, parts, estimated: true, turn: null };
  }, [isClaude, ccContext, contextUsage, contextWindow, messages, text]);

  // Otros paneles (Diseño, búsqueda…) pueden dejar texto preparado aquí.
  useEffect(() => {
    const onCompose = (e) => {
      if (!barRef.current || barRef.current.offsetParent === null || barRef.current.closest('[inert]')) return; // instancia oculta (display:none o modo retenido e inerte)
      const add = e.detail?.text || '';
      setText((prev) => (prev ? `${prev}\n${add}` : add));
      requestAnimationFrame(() => textareaRef.current?.focus());
    };
    window.addEventListener('lixbon:compose', onCompose);
    return () => window.removeEventListener('lixbon:compose', onCompose);
  }, []);

  // Mensajes en cola que vuelven a la caja (editar, o Detener antes de entregarlos).
  useEffect(() => {
    const onRestore = (e) => {
      if (!barRef.current || barRef.current.offsetParent === null || barRef.current.closest('[inert]')) return;
      const drafts = e.detail?.drafts || [];
      if (!drafts.length) return;
      setText((prev) => [...drafts.map((d) => d.text.trim()).filter(Boolean), prev].filter(Boolean).join('\n\n'));
      setImages((prev) => [...drafts.flatMap((d) => d.images || []), ...prev]);
      setMentions((prev) => {
        const all = [...drafts.flatMap((d) => d.mentions || []), ...prev];
        return all.filter((m, i) => all.findIndex((x) => x.path === m.path) === i);
      });
      requestAnimationFrame(() => textareaRef.current?.focus());
    };
    window.addEventListener('lixbon:restore-drafts', onRestore);
    return () => window.removeEventListener('lixbon:restore-drafts', onRestore);
  }, []);

  // La lista de @-menciones es del workspace ABIERTO: si se cambia de
  // carpeta, la caché vieja no vale — sin esto, mencionar mostraba archivos
  // del proyecto anterior hasta reiniciar la app.
  useEffect(() => { setAllFiles([]); }, [workspaceRoot]);

  // El botón de opciones también se abre desde el comando /mode.
  useEffect(() => {
    const onToggle = () => { if (!agentBtnRef.current?.closest('[inert]')) setAgentMenuOpen((v) => !v); };
    window.addEventListener('lixbon:toggle-agent-menu', onToggle);
    return () => window.removeEventListener('lixbon:toggle-agent-menu', onToggle);
  }, []);

  const agentMenuAnchor = useAnchoredAbove(agentBtnRef, agentMenuOpen, { align: 'right', gap: 6 });
  const agentMenuPos = agentMenuAnchor ? { ...agentMenuAnchor, right: Math.max(8, agentMenuAnchor.right) } : null;

  useEffect(() => {
    if (!agentMenuOpen) return;
    const onDown = (e) => {
      if (agentBtnRef.current?.contains(e.target) || agentPopRef.current?.contains(e.target)) return;
      setAgentMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { setAgentMenuOpen(false); return; }
      // 1..n eligen el modo de esa fila.
      if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = modes[Number(e.key) - 1];
        if (target) { e.preventDefault(); pickMode(target.id); setAgentMenuOpen(false); textareaRef.current?.focus(); }
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [agentMenuOpen, modes, pickMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const addFiles = async (files) => {
    for (const f of files) {
      try {
        const img = await readImage(f);
        setImages((prev) => [...prev, img]);
      } catch { /* ignora no-imágenes / demasiado grandes */ }
    }
  };

  const onPaste = (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const imgs = items.filter((it) => it.type.startsWith('image/'));
    if (imgs.length) {
      e.preventDefault();
      addFiles(imgs.map((it) => it.getAsFile()).filter(Boolean));
    }
  };

  // Autocrecer: se ve todo lo escrito hasta ~45% de la ventana, luego scroll.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const max = Math.min(window.innerHeight * 0.45, 360);
    el.style.height = 'auto';
    // +1: con interlineado fraccionario scrollHeight redondea y asomaba una barra.
    el.style.height = Math.min(el.scrollHeight + 1, max) + 'px';
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [text]);

  // ── @-menciones: detecta "@token" ANTES del cursor y abre el menú ────────
  const detectMention = (value, caret) => {
    const before = value.slice(0, caret);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/);
    if (!m) { setMentionQuery(null); return; }
    setMentionQuery(m[1]);
    setMentionSel(0);
    if (!allFiles.length && workspaceRoot) {
      listFiles().then(setAllFiles).catch(() => {});
    }
  };

  const onChange = (e) => {
    setText(e.target.value);
    detectMention(e.target.value, e.target.selectionStart);
    setSlashSel(0);
  };

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const pool = allFiles.filter((f) => !mentions.some((mn) => mn.path === f.path));
    if (!q) return pool.slice(0, 8);
    return pool
      .map((f) => ({ f, s: fuzzyScore(f.rel, q) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 8)
      .map((x) => x.f);
  }, [allFiles, mentions, mentionQuery]);

  // Menú "/": solo cuando TODO el mensaje es un token "/algo" sin espacios —
  // en cuanto se completa la frase (aparece un espacio) el menú se cierra solo.
  const slashMatches = useMemo(() => {
    const m = /^\/([\w:-]*)$/.exec(text);
    if (!m) return [];
    const q = m[1].toLowerCase();
    const list = isClaude ? claudeSlashCommands(ccCommands) : SLASH_COMMANDS;
    return list.filter((c) => c.cmd.toLowerCase().startsWith(q)).slice(0, 60);
  }, [text, isClaude, ccCommands]);
  const slashOpen = slashMatches.length > 0;
  useEffect(() => {
    if (slashOpen) document.querySelector('.x-cmdmenu .x-cmdrow.on')?.scrollIntoView({ block: 'nearest' });
  }, [slashSel, slashOpen]);
  const menuOpen = mentionQuery !== null && mentionMatches.length > 0;
  const cmdmenuPos = useAnchoredAbove(barRef, slashOpen, { matchWidth: true });
  const mentionMenuPos = useAnchoredAbove(barRef, menuOpen, { matchWidth: true });

  const pickSlash = (entry) => {
    if (!entry) return;
    if (entry.claude) {
      if (!entry.direct) {
        setText(`/${entry.cmd} `);
        requestAnimationFrame(() => textareaRef.current?.focus());
        return;
      }
      setText('');
      send(`/${entry.cmd}`, null, [], []);
      return;
    }
    if (!entry.run) {
      setText(`/${entry.cmd} `);
      requestAnimationFrame(() => textareaRef.current?.focus());
      return;
    }
    setText('');
    entry.run();
  };

  const pickMention = (file) => {
    // Quita el "@token" que disparó el menú del texto.
    const el = textareaRef.current;
    const caret = el ? el.selectionStart : text.length;
    const before = text.slice(0, caret).replace(/(^|\s)@([^\s@]*)$/, '$1');
    const after = text.slice(caret);
    setText(before + after);
    setMentions((prev) => prev.some((m) => m.path === file.path)
      ? prev : [...prev, { name: file.name, path: file.path, rel: file.rel }]);
    setMentionQuery(null);
    requestAnimationFrame(() => el?.focus());
  };

  // ── Menú «+» ───────────────────────────────────────────────────────────
  const relOf = (path) => (workspaceRoot && path.startsWith(workspaceRoot) ? path.slice(workspaceRoot.length).replace(/^[\\/]/, '') : path);
  const nameOf = (path) => path.split(/[\\/]/).filter(Boolean).pop() || path;
  const addMention = (m) => setMentions((prev) => (prev.some((x) => x.path === m.path) ? prev : [...prev, m]));
  const insertAtCaret = (str) => {
    const el = textareaRef.current;
    const caret = el ? el.selectionStart : text.length;
    const before = text.slice(0, caret);
    const pad = before && !/\s$/.test(before) ? ' ' : '';
    const value = before + pad + str + text.slice(caret);
    setText(value);
    detectMention(value, caret + pad.length + str.length);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret + pad.length + str.length, caret + pad.length + str.length); });
  };
  const attachFiles = async () => {
    try {
      const picked = await openFilesDialog({ multiple: true, directory: false, defaultPath: workspaceRoot || undefined });
      for (const path of [].concat(picked || [])) addMention({ name: nameOf(path), path, rel: relOf(path) });
    } catch { /* cancelado o sin diálogo nativo */ }
  };
  const mentionFolder = async () => {
    try {
      const path = await pickDirectory({ defaultPath: workspaceRoot || undefined });
      if (path) addMention({ name: nameOf(path), path, rel: relOf(path), kind: 'folder' });
    } catch { /* cancelado */ }
  };
  const mentionIntegration = (name) => addMention({ name, path: `mcp:${name}`, rel: name, kind: 'integration' });

  const handleSend = () => {
    if (locked || (!text.trim() && !images.length)) return;
    // /remote con argumentos extra (el menú "/" solo cubre el token solo):
    // sigue abriendo el control remoto en vez de mandarlo al modelo.
    if (/^\/remote(\s|$)/i.test(text.trim())) {
      runCommand('remote.open');
      setText('');
      return;
    }
    const alias = isClaude && CLAUDE_ALIASES.find((c) => new RegExp(`^/${c.cmd}(\\s|$)`, 'i').test(text.trim()));
    if (alias) {
      alias.run();
      setText('');
      return;
    }
    const orch = /^\/(?:orquestar|adversary)(?:\s+([\s\S]+))?$/i.exec(text.trim());
    if (orch) {
      if (!orch[1]?.trim()) return;
      // Este mismo chat es el coordinador: el mensaje sigue su camino normal
      // (Claude Code lo resuelve con las skills /orquestar y /adversary; el agente de Lixbon, con su prompt).
      const message = text;
      setText('');
      prepareOrchestrate().then((ok) => { if (ok) send(message, null, [], []); else setText(message); });
      return;
    }
    send(text, null, images, mentions);
    setText('');
    setImages([]);
    setMentions([]);
  };

  const onKeyDown = (e) => {
    if (slashOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashSel((s) => Math.min(s + 1, slashMatches.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashSel((s) => Math.max(s - 1, 0)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSlash(slashMatches[slashSel] || slashMatches[0]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setText(''); return; }
    }
    if (menuOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setMentionSel((s) => Math.min(s + 1, mentionMatches.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setMentionSel((s) => Math.max(s - 1, 0)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mentionMatches[mentionSel]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setMentionQuery(null); return; }
    }
    if (e.key === 'Tab' && e.shiftKey && workspaceRoot) {
      e.preventDefault();
      cycleMode();
      return;
    }
    // Mientras el agente trabaja: Esc lo detiene (Enter sigue poniendo en cola).
    if (e.key === 'Escape' && streaming) {
      e.preventDefault();
      stop();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <>
    {!isClaude && <UsageNotice />}
    <div className={`x-comp chat-inputbar ${isClaude ? 'chat-inputbar--claude' : ''}`} ref={barRef}>
      {slashOpen && cmdmenuPos && createPortal(
        <div className="c-menu x-cmdmenu" style={cmdmenuPos} role="listbox" aria-label="Comandos">
          {slashMatches.map((c, i) => (
            <Fragment key={c.cmd}>
              {c.group && c.group !== slashMatches[i - 1]?.group && <div className="c-menu-l">{GROUP_LABELS[c.group]}</div>}
              <div
                role="option"
                aria-selected={i === slashSel}
                className={`c-mi x-cmdrow ${i === slashSel ? 'on' : ''}`}
                onPointerEnter={() => setSlashSel(i)}
                onMouseDown={(e) => { e.preventDefault(); pickSlash(c); }}
              >
                <c.Icon size={15} />
                <span className="x-cmdrow-name">/{c.cmd}{c.hint ? <span className="x-cmdrow-hint"> {c.hint}</span> : null}</span>
                <span className="k x-cmdrow-desc" title={c.desc}>{c.desc}</span>
              </div>
            </Fragment>
          ))}
        </div>,
        document.body,
      )}

      {menuOpen && mentionMenuPos && createPortal(
        <div className="c-menu x-cmdmenu" style={mentionMenuPos} role="listbox" aria-label="Archivos">
          {mentionMatches.map((f, i) => (
            <div
              key={f.path}
              role="option"
              aria-selected={i === mentionSel}
              className={`c-mi x-cmdrow ${i === mentionSel ? 'on' : ''}`}
              onPointerEnter={() => setMentionSel(i)}
              onMouseDown={(e) => { e.preventDefault(); pickMention(f); }}
            >
              <FileIcon name={f.name} size={18} />
              <span className="x-cmdrow-name">{f.name}</span>
              <span className="k x-cmdrow-desc">{f.rel}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }}
      />

      {(images.length > 0 || mentions.length > 0) && (
        <div className="x-chips x-comp-chips">
          {mentions.map((m) => (
            <span key={m.path} className="x-chf x-comp-att" title={m.rel}>
              {m.kind === 'folder' ? <Icono nombre="carpeta" size={16} /> : m.kind === 'integration' ? <Icono nombre="apps" size={16} /> : <FileIcon name={m.name} size={16} />}
              {m.name}
              <button type="button" onClick={() => setMentions((prev) => prev.filter((x) => x.path !== m.path))} aria-label={`Quitar ${m.name}`} title="Quitar">
                <IconX size={13} />
              </button>
            </span>
          ))}
          {images.map((img, i) => (
            <span key={i} className="x-comp-img" title={img.name}>
              <img src={img.dataUrl} alt={img.name} />
              <button type="button" onClick={() => setImages((prev) => prev.filter((_, k) => k !== i))} aria-label={`Quitar ${img.name}`} title="Quitar">
                <IconX size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      <textarea
        ref={textareaRef}
        className="x-p x-comp-field chat-inputbar__textarea"
        aria-label="Mensaje para el agente"
        placeholder={isClaude ? (!agentActive ? 'Abre una carpeta de trabajo para usar Claude Code'
          : streaming ? 'Claude está trabajando: lo que envíes queda en cola, /btw para preguntar al margen'
            : 'Responde o pide un cambio, @ para archivos, / para comandos')
          : !agentActive ? 'Pregunta lo que quieras, / para comandos'
            : messages.length ? 'Responde o pide un cambio…' : 'Pide algo, @ para archivos, / para comandos'}
        rows={1}
        value={text}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        disabled={locked}
      />

      <div className="x-r cs-tools">
        <PlusMenu
          disabled={locked}
          onAttach={() => fileInputRef.current?.click()}
          onAttachFiles={attachFiles}
          onMentionFile={() => insertAtCaret('@')}
          onMentionFolder={mentionFolder}
          onMentionIntegration={mentionIntegration}
          onSlash={() => { setText('/'); setSlashSel(0); requestAnimationFrame(() => textareaRef.current?.focus()); }}
        />

        {streaming && (
          <span className="aq-keys" role="group" aria-label="Atajos mientras trabaja">
            <button type="button" className="aq-key is-default" disabled={!text.trim() && !images.length} onClick={handleSend} title="Se envía cuando termine el turno (Enter)"><Kbd keys={['enter']} /><span>En cola</span></button>
            <button type="button" className="aq-key" onClick={stop} title="Detener al agente (Esc)"><Kbd keys={['esc']} /><span>Detener</span></button>
          </span>
        )}

        {streaming && (!isClaude || (!text.trim() && !images.length)) ? (
          <button type="button" className="x-send" onClick={stop} title="Detener (Esc) · Enter pone tu mensaje en cola" aria-label="Detener">
            <IconStop size={15} />
          </button>
        ) : (
          <button
            type="button"
            className="x-send"
            onClick={handleSend}
            disabled={!text.trim() && !images.length}
            title={streaming ? 'Poner en cola (Enter)' : 'Enviar (Enter)'}
            aria-label={streaming ? 'Poner en cola' : 'Enviar'}
          >
            <IconArrowUp size={15} />
          </button>
        )}
      </div>
    </div>

    <div className="cs-row">
      <ModelMenu contextPct={contextPct} contextWindow={ctxWindow} />
      <button
        ref={agentBtnRef}
        type="button"
        className={`cs-sel cs-sel--mode ${agentMenuOpen ? 'on' : ''}`}
        onClick={() => setAgentMenuOpen((v) => !v)}
        disabled={!agentActive}
        aria-haspopup="menu"
        aria-expanded={agentMenuOpen}
        aria-label={`Modo del chat: ${agentActive ? mode.label : 'Chat'}`}
        title={agentActive ? `${mode.label} · Mayús Tab para cambiar` : 'Abre una carpeta de trabajo para usar los modos'}
      >
        <span className="cs-sel-t">{agentActive ? mode.label : 'Chat'}</span>
      </button>
      {agentMenuOpen && agentMenuPos && createPortal(
        <div className="cs-menu cs-mode-menu" ref={agentPopRef} style={agentMenuPos} role="menu" aria-label="Modo">
          <div className="cs-l">Modo<span>Mayús Tab</span></div>
          {modes.map((m, i) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={m.id === currentMode}
              className={`cs-mi cs-mi--two ${m.id === currentMode ? 'on' : ''} ${m.tone === 'danger' ? 'cs-mi--dan' : ''}`}
              onClick={() => { pickMode(m.id); setAgentMenuOpen(false); textareaRef.current?.focus(); }}
            >
              <span className="cs-mi-t"><b>{m.label}</b><span className="cs-mi-d">{m.desc}</span></span>
              <span className="cs-mi-ck">{m.id === currentMode && <IconCheck size={16} />}</span>
              {i < 9 && <span className="cs-mi-n" aria-hidden="true">{i + 1}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
      <ContextRing compact context={contextPct} window={ctxWindow} detail={contextDetail} usage={isClaude ? claudeBuckets : null} />
    </div>
    </>
  );
}
