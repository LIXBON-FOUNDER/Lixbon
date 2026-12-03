// ToolGroup.jsx — la actividad del agente en un tramo de herramientas (tableros 05 y 06):
// · trabajando: una línea con la ola, la frase de lo que hace ahora y el tiempo, y debajo
//   las fichas de los archivos que toca (icono del lenguaje, nombre y +/−);
// · terminado: el resumen plegado, una línea tenue en 400 sin icono delante y con el
//   chevron al final («Editó 3 archivos y ejecutó 4 comandos +426 −31 ›»). Se abre al
//   tocarla y enseña cada paso (salida, diff, revertir, reintentar).
import { useEffect, useMemo, useState } from 'react';
import { describeTool, summarizeTools } from '../lib/toolText';
import { IconChevronRight } from '../components/Icons';
import { LogoMark, ClaudeMark } from '../components/Logo';
import { FileIcon } from '../editor/FileIcon';
import { useChatStore } from '../store/chatStore';
import { useAppStore } from '../store/appStore';
import { absFromRoot, openFilePreview, previewKind } from '../lib/preview';
import { matrixModeForTool } from '../components/LixbonMatrix';

const WRITES = new Set(['write_file', 'edit_file', 'multi_edit', 'append_file', 'insert_at_line']);
const MAX_CHIPS = 4;

const VERB = {
  read_file: 'Leyó', write_file: 'Escribió', edit_file: 'Editó', multi_edit: 'Editó', append_file: 'Añadió a',
  insert_at_line: 'Editó', delete_file: 'Eliminó', rename_file: 'Movió', mkdir: 'Creó la carpeta', search: 'Buscó',
  list_files: 'Listó', run_command: 'Ejecutó', ask_user: 'Preguntó',
};

export const fmtMs = (ms) => (ms < 10000 ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : `${Math.round(ms / 1000)} s`);

const baseName = (p) => String(p || '').replace(/\\/g, '/').split('/').pop();

/** `mcp__github__create_issue` → { server: 'github', tool: 'create_issue' } */
const mcpParts = (tool) => {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool || '');
  return m ? { server: m[1], tool: m[2] } : null;
};

function Counts({ added, removed }) {
  if (!added && !removed) return null;
  return (
    <>
      {added > 0 && <span className="x-add">+{added}</span>}
      {removed > 0 && <span className="x-del">−{removed}</span>}
    </>
  );
}

function PreviewButton({ path }) {
  const root = useAppStore((s) => s.workspaceRoot);
  const kind = previewKind(path);
  return (
    <button type="button" className="x-btn x-gho x-sm" onClick={() => openFilePreview(absFromRoot(root, path))}>
      {kind === 'markdown' ? 'Vista previa' : 'Ver visual'}
    </button>
  );
}

/** Un paso del tramo, dentro del resumen abierto. */
function Step({ message, index }) {
  const [showDiff, setShowDiff] = useState(false);
  const [showOut, setShowOut] = useState(false);
  const a = message.args || {};
  const mcp = mcpParts(message.tool);
  const target = message.tool === 'ask_user' ? '' : mcp ? mcp.tool : a.command || a.path || a.pattern || (a.src ? `${a.src} → ${a.dst}` : '');
  const failed = message.ok === false;
  const change = message.change;
  const hasDiff = change && (change.sampleOld?.length > 0 || change.sampleNew?.length > 0);
  const hiddenLines = change
    ? Math.max(0, change.removed - (change.sampleOld?.length || 0)) + Math.max(0, change.added - (change.sampleNew?.length || 0))
    : 0;
  const verb = mcp ? `MCP · ${mcp.server}` : VERB[message.tool] || message.tool;

  return (
    <div className={`x-step ${failed ? 'is-err' : ''}`}>
      <div className="x-step-line">
        <span className="x-step-verb">{verb}</span>
        {target && <span className="x-step-target">{target}</span>}
        <Counts added={change?.added} removed={change?.removed} />
        {hasDiff && <button type="button" className="x-btn x-gho x-sm" onClick={() => setShowDiff((v) => !v)}>{showDiff ? 'Ocultar' : 'Ver el cambio'}</button>}
        {!failed && message.content && !hasDiff && (message.tool === 'run_command' || mcp) && (
          <button type="button" className="x-btn x-gho x-sm" onClick={() => setShowOut((v) => !v)}>{showOut ? 'Ocultar la salida' : 'Salida'}</button>
        )}
        {!failed && WRITES.has(message.tool) && previewKind(a.path) && <PreviewButton path={a.path} />}
        {message.snapshot && !failed && message.accepted && !message.reverted && <span className="x-step-ms">Aceptado</span>}
        {message.snapshot && !failed && !message.accepted && (
          <button type="button" className="x-btn x-gho x-sm" disabled={message.reverted} onClick={() => useChatStore.getState().revertTool(index)} title="Deshace este cambio en el disco (punto de control)">
            {message.reverted ? 'Revertido' : 'Revertir'}
          </button>
        )}
        {message.ms >= 100 && <span className="x-step-ms">{fmtMs(message.ms)}</span>}
      </div>
      {failed && message.content && (
        <p className="x-step-err">
          {message.content}
          {message.content !== 'rechazado por el usuario' && (
            <button type="button" className="x-btn x-sm" onClick={() => useChatStore.getState().retryTool(index)}>Reintentar</button>
          )}
        </p>
      )}
      {showDiff && hasDiff && (
        <div className="x-code x-step-diff">
          {change.sampleOld.map((line, i) => <div key={`o${i}`} className="x-ln x-del"><span>−</span><span>{line}</span></div>)}
          {change.sampleNew.map((line, i) => <div key={`n${i}`} className="x-ln x-add"><span>+</span><span>{line}</span></div>)}
          {hiddenLines > 0 && <div className="x-ln"><span /><span className="x-step-ms">… {hiddenLines} líneas más</span></div>}
        </div>
      )}
      {showOut && <pre className="x-cmd x-step-out">{message.content}</pre>}
    </div>
  );
}

function Answers({ list }) {
  return list.map((m, k) => (
    <dl key={k} className="x-answers">
      {m.answers.map((p, i) => <div key={i}><dt>{p.question}</dt><dd>{p.answer}</dd></div>)}
    </dl>
  ));
}

/** Segundos desde que empezó el paso en curso, al segundo. */
function useElapsed(since) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.round((now - since) / 1000)) : null;
}

/** Fichas de lo que toca el tramo: un archivo por ficha, con su icono y sus líneas. */
function Chips({ messages }) {
  const files = new Map();
  for (const m of messages) {
    const path = m.args?.path;
    if (!path) continue;
    const prev = files.get(path) || { added: 0, removed: 0 };
    files.set(path, { added: prev.added + (m.change?.added || 0), removed: prev.removed + (m.change?.removed || 0) });
  }
  if (!files.size) return null;
  const list = [...files.entries()];
  const rest = list.length - MAX_CHIPS;
  return (
    <div className="x-chips">
      {list.slice(0, MAX_CHIPS).map(([path, c]) => (
        <span key={path} className="x-chf" title={path}>
          <FileIcon name={baseName(path)} size={16} />
          {baseName(path)} <Counts added={c.added} removed={c.removed} />
        </span>
      ))}
      {rest > 0 && <span className="x-chf x-chf--more">y {rest} más</span>}
    </div>
  );
}

export function ToolGroup({ messages, startIndex }) {
  const [open, setOpen] = useState(false);
  const engine = useChatStore((s) => s.engine);
  const pendingIdx = messages.reduce((acc, m, i) => (m.pending ? i : acc), -1);
  const running = pendingIdx >= 0;
  const failed = messages.filter((m) => m.ok === false).length;
  const { added, removed } = useMemo(() => messages.reduce((t, m) => ({
    added: t.added + (m.change?.added || 0),
    removed: t.removed + (m.change?.removed || 0),
  }), { added: 0, removed: 0 }), [messages]);
  const answered = messages.filter((m) => m.answers?.length > 0);
  const elapsed = useElapsed(running ? messages[pendingIdx].startedAt || messages[0].startedAt : null);

  if (running) {
    const phrase = describeTool(messages[pendingIdx]);
    // El rombo de luces y la nube son de Lixbon; Claude Code conserva su asterisco y su brillo.
    const claude = engine === 'claude';
    return (
      <div className="x-workblock">
        <span className="x-work">
          {claude
            ? <ClaudeMark size={18} className="claudemark--live" />
            : <LogoMark size={27} working mode={matrixModeForTool(messages[pendingIdx].tool)} />}
          <span className={claude ? 'x-shim' : 'lx-nube'}>{phrase}</span>
          {elapsed !== null && <span className="t">{elapsed} s</span>}
        </span>
        <Chips messages={messages} />
      </div>
    );
  }

  return (
    <div className="x-foldblock">
      <button type="button" className="x-fold" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {summarizeTools(messages)}
        <Counts added={added} removed={removed} />
        {failed > 0 && <span className="x-fold-fail">{failed === 1 ? '1 falló' : `${failed} fallaron`}</span>}
        <IconChevronRight size={14} className={`x-chev ico-giro90 ${open ? 'is-open' : ''}`} />
      </button>
      {open && (
        <div className="x-steps">
          {messages.map((m, k) => <Step key={k} message={m} index={startIndex + k} />)}
        </div>
      )}
      {!open && answered.length > 0 && <Answers list={answered} />}
    </div>
  );
}
