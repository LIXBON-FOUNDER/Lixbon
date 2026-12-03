// AdeFilesPane.jsx — lateral «Archivos» del ADE (tablero «Mapa»): el árbol del proyecto en su
// carpeta principal o en el worktree del intento elegido, con un punto en cada archivo que tocan
// las tareas en curso (azul: una tarea; ámbar: dos o más). Los archivos tocados salen del Proof
// Pack del intento actual de cada tarea: nada se deduce de nombres.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { readDir } from '../lib/tauri';
import { useCoreQuery } from './useCoreQuery';
import { FileIcon } from '../editor/FileIcon';
import { IconChevronDown, IconChevronRight, IconFolder, IconFolderOpen } from '../components/Icons';
import { Segmented } from '../components/Segmented';
import { attemptLetter } from './adeView';

const ROW_PAD = 12;
const LEVEL = 21;
const FINAL = new Set(['integrated', 'discarded']);

const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '');

/** Informa de los archivos que toca el intento actual de una tarea. */
function TaskTouches({ task, onFiles }) {
  const current = task.current_attempt;
  const pack = useCoreQuery('attempt_proof_pack', { attempt_id: current?.id ?? null }, { enabled: Boolean(current) && current.status !== 'pending_approval', pollMs: 30000 });
  const list = pack.data?.changes?.list;
  useEffect(() => { onFiles(task.id, (list ?? []).map((f) => norm(f.path))); }, [task.id, list, onFiles]);
  return null;
}

function Tree({ root, touched, depth = 0 }) {
  const [entries, setEntries] = useState(null);
  const [open, setOpen] = useState({});
  useEffect(() => {
    let live = true;
    setEntries(null);
    readDir(root).then((list) => { if (live) setEntries(list ?? []); }).catch(() => { if (live) setEntries([]); });
    return () => { live = false; };
  }, [root]);
  if (!entries) return null;
  return entries.map((entry) => {
    const indent = ROW_PAD + depth * LEVEL;
    if (entry.is_dir) {
      const isOpen = Boolean(open[entry.path]);
      return (
        <div key={entry.path} className="x-tree-group">
          <button type="button" className="x-row x-tree-row" style={{ paddingLeft: indent }} aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [entry.path]: !isOpen }))}>
            {isOpen ? <IconChevronDown size={13} className="x-tree-chev" /> : <IconChevronRight size={13} className="x-tree-chev" />}
            {isOpen ? <IconFolderOpen size={15} className="x-tree-dir" /> : <IconFolder size={15} className="x-tree-dir" />}
            <span className="x-tx">{entry.name}</span>
          </button>
          {isOpen && <Tree root={entry.path} touched={touched} depth={depth + 1} />}
        </div>
      );
    }
    const count = touched(entry.path);
    return (
      <div key={entry.path} className="x-row x-tree-row" style={{ paddingLeft: indent }} title={count ? `Lo ${count === 1 ? 'toca una tarea' : `tocan ${count} tareas`}` : undefined}>
        <span className="x-tree-gap" />
        <FileIcon name={entry.name} size={18} />
        <span className="x-tx">{entry.name}</span>
        {count > 0 && <span className="x-r"><span className={`ade-touch ade-touch--${count > 1 ? 'many' : 'one'}`} /></span>}
      </div>
    );
  });
}

export function AdeFilesPane({ project, selection, active }) {
  const [view, setView] = useState('base');
  const base = project?.locations?.find((l) => l.primary)?.path ?? project?.locations?.[0]?.path ?? null;
  const tasks = useCoreQuery('task_list_v2', { project_id: project?.id ?? null }, { enabled: active && Boolean(project?.id), pollMs: 30000 });
  const open = (tasks.data?.items ?? []).filter((t) => t.current_attempt && !FINAL.has(t.state));
  // Sin intento elegido, el de la tarea que enseña el centro: el más reciente.
  const taskQuery = useCoreQuery('task_detail_v2', { task_id: selection.taskId ?? null }, { enabled: active && Boolean(selection.taskId) && !selection.attemptId, pollMs: 30000 });
  const attemptId = selection.attemptId ?? [...(taskQuery.data?.task?.attempts ?? [])].sort((a, b) => a.n - b.n).at(-1)?.id ?? null;
  const detail = useCoreQuery('attempt_detail', { attempt_id: attemptId }, { enabled: active && Boolean(attemptId), pollMs: 30000 });
  const attempt = attemptId && detail.data?.attempt?.id === attemptId ? detail.data.attempt : null;
  const worktree = attempt?.worktree?.state === 'active' ? attempt.worktree.path : null;

  const [files, setFiles] = useState({});
  const onFiles = useCallback((id, paths) => setFiles((cur) => (cur[id]?.join('\n') === paths.join('\n') ? cur : { ...cur, [id]: paths })), []);
  const counts = useMemo(() => {
    const map = new Map();
    for (const t of open) for (const p of files[t.id] ?? []) map.set(p, (map.get(p) ?? 0) + 1);
    return map;
  }, [files, open]);

  useEffect(() => { if (!worktree) setView('base'); }, [worktree]);
  const root = view === 'attempt' && worktree ? worktree : base;
  const touched = useCallback((path) => (root ? counts.get(norm(path).slice(norm(root).length + 1)) ?? 0 : 0), [counts, root]);

  return (
    <>
      <div className="x-ph">
        <span className="t">Archivos</span>
        {worktree && base && (
          <Segmented
            size="sm"
            width={78}
            value={view}
            onChange={setView}
            options={[{ value: 'base', label: attempt.worktree.base_branch ?? 'Principal' }, { value: 'attempt', label: `Intento ${attemptLetter(attempt.n)}` }]}
          />
        )}
      </div>
      {open.map((t) => <TaskTouches key={t.id} task={t} onFiles={onFiles} />)}
      <div className="x-pane-scroll ade-files-tree" role="tree" aria-label="Archivos del proyecto">
        {!project && <p className="x-dock-note">Elige un proyecto para ver sus archivos.</p>}
        {project && !base && <p className="x-dock-note">Este proyecto no tiene una carpeta en este equipo.</p>}
        {root && <Tree key={root} root={root} touched={touched} />}
      </div>
      {counts.size > 0 && (
        <div className="x-lbl ade-touch-legend">
          <span><span className="ade-touch ade-touch--one" />lo toca una tarea</span>
          <span><span className="ade-touch ade-touch--many" />lo tocan dos o más</span>
        </div>
      )}
    </>
  );
}
