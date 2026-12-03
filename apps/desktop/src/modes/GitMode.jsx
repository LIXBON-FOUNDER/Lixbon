// GitMode.jsx — el modo Git del tablero «IDE · Git y pull request»: cambios y commit a la
// izquierda; el diff (unificado o lado a lado), el historial, las ramas, los pull requests o
// GitHub Actions en el centro, y el pull request de la rama a la derecha.
// Cada pestaña se monta la primera vez que se abre y se queda (oculta): volver no recarga.
import { SideViews } from '../layout/SideViews';
import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { useGitStore } from '../store/gitStore';
import { useWorkbenchStore, readGitPrClosedByUser } from '../store/workbenchStore';
import { useFileViewStore } from '../store/fileViewStore';
import { viewBranchPr } from '../lib/github';
import { Panel } from '../layout/Panel';
import { Gutter } from '../layout/Gutter';
import { Collapse } from '../layout/Collapse';
import { RightDock } from '../layout/RightDock';
import { ViewActiveContext } from '../layout/ViewActive';
import { FileIcon } from '../editor/FileIcon';
import { IconTrash, IconPlus, IconArrowDown, IconCode, IconGitCommit, IconGitBranch } from '../components/Icons';
import { SourceControl } from '../sections/SourceControl/SourceControl';
import { BranchPrPanel } from '../sections/SourceControl/BranchPrPanel';
import { DiffView } from '../sections/SourceControl/DiffView';
import { GitHubView } from '../sections/SourceControl/GitHubView';
import { ActionsView } from '../sections/SourceControl/ActionsView';
import { GitHistory } from '../sections/SourceControl/GitHistory';
import { GitBranches } from '../sections/SourceControl/GitBranches';

const readMode = () => { try { return localStorage.getItem('lx_diff_mode') || 'inline'; } catch { return 'inline'; } };

export function GitMode({ modeActive = true }) {
  const sizes = useWorkbenchStore((s) => s.sizes);
  const open = useWorkbenchStore((s) => s.modePanels.git.left);
  const side = useWorkbenchStore((s) => s.modeSide.git);
  const rightOpen = useWorkbenchStore((s) => s.modePanels.git.right);
  const tab = useWorkbenchStore((s) => s.gitTab);
  const setTab = useWorkbenchStore((s) => s.setGitTab);
  const diffData = useAppStore((s) => s.diffData);
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  const { stage, unstage, discard, fileDiff } = useGitStore();
  const isRepo = useGitStore((s) => s.isRepo);
  const branch = useGitStore((s) => s.branch);
  const hasRemote = useGitStore((s) => s.hasRemote);
  const changes = useGitStore((s) => s.changes);
  const [viewMode, setViewMode] = useState(readMode);
  const [runId, setRunId] = useState(null);
  const [mounted, setMounted] = useState(() => new Set([tab]));
  const [prLookup, setPrLookup] = useState({ done: false, branch: null, pr: undefined });
  const meta = diffData?.meta;

  // Una pestaña se monta la primera vez que se abre (con el modo a la vista) y ya no se desmonta.
  if (modeActive && !mounted.has(tab)) setMounted(new Set(mounted).add(tab));

  useEffect(() => { if (diffData) setTab('diff'); }, [diffData, setTab]);

  // Primera entrada sin nada elegido: se abre el diff del primer archivo cambiado.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!modeActive || autoOpened.current || isRepo === null) return;
    autoOpened.current = true;
    if (diffData || !changes.length) return;
    const c = changes[0];
    (async () => {
      const patch = await fileDiff(c.path, c.staged);
      useAppStore.getState().openDiff(`${c.path}${c.staged ? ' · preparado' : ''}`,
        patch || (c.untracked ? '# Archivo nuevo sin seguimiento: prepáralo para ver su contenido como diff.' : '# Sin diferencias'),
        { path: c.path, staged: c.staged, untracked: c.untracked });
    })();
  }, [modeActive, isRepo, changes, diffData, fileDiff]);

  // Una sola consulta del pull request de la rama al entrar por primera vez. Sin PR (o sin remoto) el
  // dock se pliega solo; con PR se despliega salvo que la persona lo cerrara a mano. Nada de esto se
  // guarda como preferencia. El panel reutiliza el resultado en vez de pedirlo otra vez.
  const prLooked = useRef(false);
  useEffect(() => {
    if (!modeActive || prLooked.current || isRepo === null) return;
    prLooked.current = true;
    const panels = useWorkbenchStore.getState();
    const settle = (found) => {
      if (found && !readGitPrClosedByUser()) panels.setModePanelAuto('git', 'right', true);
      if (!found) panels.setModePanelAuto('git', 'right', false);
    };
    if (!isRepo || !hasRemote || !branch) {
      setPrLookup({ done: true, branch, pr: null });
      settle(false);
      return;
    }
    viewBranchPr().then(
      (pr) => { setPrLookup({ done: true, branch, pr }); settle(!!pr); },
      () => { setPrLookup({ done: true, branch: null, pr: undefined }); settle(false); },
    );
  }, [modeActive, isRepo, hasRemote, branch]);

  const changeView = (m) => {
    setViewMode(m);
    try { localStorage.setItem('lx_diff_mode', m); } catch { /* sin almacenamiento */ }
  };

  const reopen = async (path, staged) => {
    const patch = await fileDiff(path, staged);
    useAppStore.getState().openDiff(`${path}${staged ? ' · preparado' : ''}`, patch || '# Sin diferencias', { path, staged });
  };
  const toggleStage = async () => {
    if (meta.staged) await unstage(meta.path); else await stage(meta.path);
    await reopen(meta.path, !meta.staged);
  };
  const openInEditor = () => {
    const sep = workspaceRoot.includes('\\') ? '\\' : '/';
    useWorkbenchStore.getState().setMode('editor');
    useFileViewStore.getState().open(workspaceRoot + sep + meta.path.replace(/\//g, sep));
  };

  const tabBtn = (id, children, extra = {}) => (
    <button type="button" role="tab" aria-selected={tab === id} className={`x-tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} {...extra}>{children}</button>
  );
  const pane = (id, children) => mounted.has(id) && (
    <div className="gitmain__pane" role="tabpanel" hidden={tab !== id} data-git-pane={id}>
      <ViewActiveContext.Provider value={modeActive && tab === id}>{children}</ViewActiveContext.Provider>
    </div>
  );

  return (
    <div className="wb wb--git">
      <Collapse open={open} size={sizes.gitSide + 8}>
        <Panel id="scm" className="sidepanel">
          {side === 'changes' ? <SourceControl selected={meta} onSelect={() => setTab('diff')} /> : <SideViews view={side} />}
        </Panel>
        <Gutter sizeKey="gitSide" />
      </Collapse>
      <Panel id="diff" className="wb__grow gitmain">
        <div className="x-tabs" role="tablist" aria-label="Vista de Git">
          {tabBtn('diff', (
            <>
              {meta?.path ? <FileIcon name={meta.path.split('/').pop()} size={18} /> : null}
              {meta?.path ? meta.path.split('/').pop() : diffData ? diffData.title : 'Cambios'}
            </>
          ), { title: diffData?.title })}
          {tabBtn('history', <><IconGitCommit size={16} relleno={tab === 'history'} />Historial</>)}
          {tabBtn('branches', <><IconGitBranch size={16} relleno={tab === 'branches'} />Ramas</>)}
          <span className="x-tabs__sep" role="separator" aria-orientation="vertical" />
          <span className="x-tabs__grp" aria-hidden="true">GitHub</span>
          {tabBtn('pr', 'Pull requests')}
          {tabBtn('actions', 'Actions')}
          <span className="x-vacio" />
          {tab === 'diff' && diffData && (
            <span className="x-dock-tools">
              {meta?.path && !meta.staged && !meta.untracked && (
                <button type="button" className="x-ib" title="Descartar los cambios" aria-label="Descartar los cambios" onClick={async () => { await discard(meta.path, false); await reopen(meta.path, false); }}><IconTrash size={15} /></button>
              )}
              {meta?.path && (
                <button type="button" className="x-ib" onClick={toggleStage} title={meta.staged ? 'Quitar de preparados' : 'Preparar'} aria-label={meta.staged ? 'Quitar de preparados' : 'Preparar'}>
                  {meta.staged ? <IconArrowDown size={15} /> : <IconPlus size={15} />}
                </button>
              )}
              {meta?.path && <button type="button" className="x-ib" onClick={openInEditor} title="Abrir en el Editor" aria-label="Abrir en el Editor"><IconCode size={15} /></button>}
              <span className="c-seg x-git-seg" role="radiogroup" aria-label="Vista del diff">
                <button type="button" role="radio" aria-checked={viewMode === 'inline'} className={viewMode === 'inline' ? 'on' : ''} onClick={() => changeView('inline')}>Unificado</button>
                <button type="button" role="radio" aria-checked={viewMode === 'split'} className={viewMode === 'split' ? 'on' : ''} onClick={() => changeView('split')}>Lado a lado</button>
              </span>
            </span>
          )}
        </div>
        <div className="gitmain__body">
          {pane('diff', diffData ? <DiffView mode={viewMode} /> : <p className="x-dock-note">Elige un archivo o un commit a la izquierda para ver su diff.</p>)}
          {pane('history', <GitHistory onOpenCommit={() => setTab('diff')} />)}
          {pane('branches', <GitBranches />)}
          {pane('pr', <GitHubView onOpenRun={(id) => { setRunId(id); setTab('actions'); }} />)}
          {pane('actions', <ActionsView runId={runId} onRunChange={setRunId} />)}
        </div>
      </Panel>
      <RightDock open={rightOpen} id="git-pr" sizeKey="gitRight">
        <BranchPrPanel open={rightOpen} seed={prLookup} />
      </RightDock>
    </div>
  );
}
