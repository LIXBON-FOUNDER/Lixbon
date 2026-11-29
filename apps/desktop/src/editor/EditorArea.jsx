// EditorArea.jsx — pestañas, ruta y editor del archivo activo.
import { useEffect, useMemo, useState } from 'react';
import { useFileViewStore } from '../store/fileViewStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useAppStore } from '../store/appStore';
import { useChatStore } from '../store/chatStore';
import { CodeEditor, forgetEditorState } from './CodeEditor';
import { InlineEdit } from './InlineEdit';
import { getActiveView } from './CodeEditor';
import { acceptFile, acceptHunk, rejectFile, rejectHunk, jumpHunk } from './reviewActions';
import { useBaseline } from '../store/reviewStore';
import { useProblemsStore } from '../store/problemsStore';
import { diffHunks, diffStats } from '../lib/lineDiff';
import { LogoMark } from '../components/Logo';
import { IconX, IconChevronRight, IconChevronUp, IconChevronDown, IconFolderOpen, IconSplit } from '../components/Icons';
import { FileIcon } from './FileIcon';
import { chordForCommand, prettyChord } from '../lib/keymap';
import { runCommand } from '../lib/commands';
import { McpDetail } from '../sections/Extensions/McpDetail';
import { FilePreview, VisualFrame } from './FilePreview';
import { Segmented } from '../components/Segmented';
import { previewKind, viewOf } from '../lib/preview';

const VIEWS = [
  { value: 'code', label: 'Código', title: 'Solo el código' },
  { value: 'split', label: 'Dividido', title: 'Código y vista previa' },
  { value: 'preview', label: 'Vista', title: 'Solo la vista previa (Ctrl Mayús V)' },
];


const AGENT_MARK_MS = 20000;

function relPath(root, path) {
  if (!root || !path.startsWith(root)) return path;
  return path.slice(root.length).replace(/^[\\/]/, '');
}

function onReview(path, action, index) {
  const view = getActiveView();
  if (!view) return;
  if (action === 'accept') acceptHunk(view, path, index);
  else if (action === 'reject') rejectHunk(view, path, index);
  else if (action === 'acceptAll') acceptFile(path);
  else if (action === 'rejectAll') rejectFile(view, path);
  else if (action === 'next') jumpHunk(view, 1);
  else if (action === 'prev') jumpHunk(view, -1);
}

function ReviewBar({ path, baseline, content }) {
  const hunks = useMemo(() => diffHunks(baseline ?? '', content), [baseline, content]);
  const { added, removed } = diffStats(hunks);
  if (!hunks.length) return null;
  return (
    <div className="x-review">
      <LogoMark size={15} />
      <span className="x-review-t">
        {baseline === null ? 'El agente creó este archivo' : 'El agente cambió este archivo'}
        <span className="x-review-m">{hunks.length} {hunks.length === 1 ? 'bloque' : 'bloques'} · <span className="x-add">+{added}</span> <span className="x-del">−{removed}</span></span>
      </span>
      <button type="button" className="x-ib" onClick={() => onReview(path, 'prev')} title="Bloque anterior (Alt ↑)" aria-label="Bloque anterior"><IconChevronUp size={15} /></button>
      <button type="button" className="x-ib" onClick={() => onReview(path, 'next')} title="Bloque siguiente (Alt ↓)" aria-label="Bloque siguiente"><IconChevronDown size={15} /></button>
      <span className="x-vacio" />
      <button type="button" className="x-btn x-gho x-sm" onClick={() => onReview(path, 'rejectAll')} title="Ctrl Mayús Retroceso">Rechazar todo</button>
      <button type="button" className="x-btn x-pri x-sm" onClick={() => onReview(path, 'acceptAll')} title="Ctrl Enter">Aceptar todo</button>
    </div>
  );
}

// Pestañas del tablero: icono del lenguaje, nombre y un punto si hay cambios sin guardar;
// el aspa aparece al pasar por encima. El agente que edita el archivo lo marca con la ola.
function Tabs({ canSplit, split, onSplit }) {
  const { tabs, activePath, activate, close, agentTouched } = useFileViewStore();
  const streaming = useChatStore((s) => s.streaming);
  const now = Date.now();

  const closeTab = (path) => close(path).then(() => {
    if (!useFileViewStore.getState().tabs.some((t) => t.path === path)) forgetEditorState(path);
  });

  return (
    <div className="x-tabs" role="tablist" aria-label="Archivos abiertos">
      {tabs.map((t) => {
        const dirty = !t.loading && t.content !== t.saved;
        const byAgent = streaming && agentTouched[t.path] && now - agentTouched[t.path] < AGENT_MARK_MS;
        const on = t.path === activePath;
        return (
          <div
            key={t.path}
            role="tab"
            tabIndex={on ? 0 : -1}
            aria-selected={on}
            className={`x-tab x-edtab ${on ? 'on' : ''}`}
            onClick={() => activate(t.path)}
            onKeyDown={(e) => { if (e.key === 'Enter') activate(t.path); }}
            onAuxClick={(e) => { if (e.button === 1) closeTab(t.path); }}
            title={t.path}
          >
            {t.virtual ? null : <FileIcon name={t.name} size={18} />}
            {t.name}
            {byAgent && <LogoMark size={14} working />}
            <button
              type="button"
              className={`x-edtab-x ${dirty ? 'is-dirty' : ''}`}
              onClick={(e) => { e.stopPropagation(); closeTab(t.path); }}
              aria-label={dirty ? `Cerrar ${t.name} (sin guardar)` : `Cerrar ${t.name}`}
            >
              <span className="x-dot" />
              <IconX size={13} />
            </button>
          </div>
        );
      })}
      <span className="x-vacio" />
      {canSplit && (
        <button type="button" className={`x-ib ${split ? 'on' : ''}`} onClick={onSplit} title="Lado a lado: código y vista previa" aria-label="Lado a lado" aria-pressed={split}>
          <IconSplit size={15} />
        </button>
      )}
    </div>
  );
}

const EMPTY_KEYS = [
  { id: 'workbench.focusSearch', label: 'Buscar archivos, comandos o agentes' },
  { id: 'workbench.quickOpen', label: 'Ir a archivo' },
  { id: 'workbench.search', label: 'Buscar en el proyecto' },
  { id: 'mode.agent', label: 'Pedirle algo al agente' },
];

function EmptyEditor() {
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  return (
    <div className="x-empty">
      <LogoMark size={32} className="x-empty-mark" />
      <h2 className="x-empty-t">{workspaceRoot ? 'Abre un archivo para empezar' : 'Abre una carpeta de trabajo'}</h2>
      <div className="x-empty-keys">
        {workspaceRoot ? EMPTY_KEYS.map((k) => (
          <button key={k.id} type="button" className="x-row" onClick={() => runCommand(k.id)}>
            <span className="x-tx">{k.label}</span>
            <span className="x-r">{prettyChord(chordForCommand(k.id))}</span>
          </button>
        )) : (
          <button type="button" className="x-btn x-pri" onClick={() => runCommand('chat.openWorkspace')}><IconFolderOpen size={15} /> Abrir carpeta…</button>
        )}
      </div>
    </div>
  );
}

export function EditorArea() {
  const { tabs, activePath, update, save, setCursor, reveal, views, setView } = useFileViewStore();
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  const options = useWorkbenchStore((s) => s.editor);
  const streaming = useChatStore((s) => s.streaming);
  const tab = tabs.find((t) => t.path === activePath);
  const [inlinePath, setInlinePath] = useState(null);
  const baseline = useBaseline(tab && !tab.virtual ? tab.path : null);
  const problems = useProblemsStore((s) => s.problems);
  const diagnostics = useMemo(() => (tab ? problems.filter((p) => p.path === tab.path) : []), [problems, tab?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!activePath) setCursor(null); }, [activePath, setCursor]);

  const view = viewOf(tab, views, baseline !== undefined);
  const canPreview = tab && !tab.virtual && !!previewKind(tab.path);
  const showEditor = tab && !tab.virtual && !tab.loading && !(tab.error && !tab.content);

  const crumbs = tab && !tab.virtual ? relPath(workspaceRoot, tab.path).split(/[\\/]/) : [];

  return (
    <div className="editorarea">
      {tabs.length > 0 && (
        <Tabs canSplit={canPreview} split={view === 'split'} onSplit={() => setView(tab.path, view === 'split' ? 'code' : 'split')} />
      )}
      {tab && !tab.virtual && (
        <div className="x-crumb">
          {crumbs.map((c, i) => (
            <span key={i} className={i === crumbs.length - 1 ? 'x-crumb-last' : ''}>
              {i > 0 && <IconChevronRight size={11} />}
              {c}
            </span>
          ))}
          {streaming && <span className="x-crumb-agent"><LogoMark size={14} working /> El agente está trabajando</span>}
          {canPreview && (
            <Segmented className="x-crumb-views" size="sm" width={64} options={VIEWS} value={view} onChange={(v) => setView(tab.path, v)} />
          )}
        </div>
      )}
      {tab && !tab.virtual && !tab.loading && baseline !== undefined && (
        <ReviewBar path={tab.path} baseline={baseline} content={tab.content} />
      )}
      <div className="editorarea__body">
        {!tab && <EmptyEditor />}
        {tab?.virtual && tab.path.startsWith('visual://') && <VisualFrame url={tab.url} label={tab.name} />}
        {tab?.virtual && !tab.path.startsWith('visual://') && <McpDetail path={tab.path} />}
        {tab && tab.loading && (
          <div className="edloading">
            <span className="skeleton" style={{ width: '42%' }} />
            <span className="skeleton" style={{ width: '64%' }} />
            <span className="skeleton" style={{ width: '30%' }} />
          </div>
        )}
        {tab && !tab.loading && tab.error && !tab.content && <div className="ederror">{tab.error}</div>}
        {showEditor && view === 'preview' && <FilePreview tab={tab} />}
        {showEditor && view !== 'preview' && (
          <div className={view === 'split' ? 'edsplit' : 'edsingle'}>
            <div className="edsplit__pane">
              <CodeEditor
                path={tab.path}
                content={tab.content}
                options={options}
                reveal={reveal}
                onChange={(text) => update(tab.path, text)}
                onSave={() => save(tab.path)}
                onCursor={setCursor}
                onInlineEdit={() => setInlinePath(tab.path)}
                baseline={baseline}
                diagnostics={diagnostics}
                onReview={(action, index) => onReview(tab.path, action, index)}
              />
            </div>
            {view === 'split' && <div className="edsplit__pane edsplit__pane--preview"><FilePreview tab={tab} /></div>}
          </div>
        )}
        {tab && inlinePath === tab.path && (
          <InlineEdit key={tab.path} path={tab.path} relPath={relPath(workspaceRoot, tab.path)} onClose={() => setInlinePath(null)} />
        )}
      </div>
    </div>
  );
}
