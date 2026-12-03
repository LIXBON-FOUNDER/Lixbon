// SourceControl.jsx — panel izquierdo del modo Git (tablero «IDE · Git y pull request»):
// el mensaje de commit (o que lo escriba el agente), «Hacer commit en <rama>», los
// cambios preparados y sin preparar con sus líneas, y el historial. La rama se cambia
// desde su botón; el pull request de la rama vive en el panel derecho.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useGitStore } from '../../store/gitStore';
import { useAppStore } from '../../store/appStore';
import { pickDirectory } from '../../lib/tauri';
import { showConfirm } from '../../lib/confirm';
import { Popover } from '../../components/Popover';
import { SpinRing } from '../../components/Ring';
import { LogoMark } from '../../components/Logo';
import { FileIcon } from '../../editor/FileIcon';
import {
  IconGitBranch, IconRefresh, IconPlus, IconX, IconArrowDown, IconArrowUp,
} from '../../components/Icons';

const fileName = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const GIT_TONE = { M: 'var(--warn)', A: 'var(--ok)', U: 'var(--ok)', D: 'var(--danger)', R: 'var(--info)' };

/** Una fila de cambio: icono del lenguaje, nombre, +/− y, al pasar, preparar o descartar. */
function FileRow({ c, active, stat, onOpen, onStage, onDiscard }) {
  const code = c.untracked ? 'U' : c.staged ? c.index : c.wt;
  const counted = stat && (stat.added || stat.removed);
  return (
    <div className={`x-row x-scm-row ${active ? 'on' : ''}`}>
      <button type="button" className="x-scm-open" onClick={onOpen} title={c.path}>
        <FileIcon name={fileName(c.path)} size={18} />
        <span className="x-tx">{fileName(c.path)}</span>
      </button>
      <span className="x-r">
        {counted ? (
          <>
            {stat.added > 0 && <span className="x-add">+{stat.added}</span>}
            {stat.removed > 0 && <span className="x-del">−{stat.removed}</span>}
          </>
        ) : <span style={{ color: GIT_TONE[code] || 'var(--ink-muted)' }} title={c.untracked ? 'Sin seguimiento' : undefined}>{code}</span>}
      </span>
      <span className="x-scm-acts">
        {onDiscard && <button type="button" className="x-ib" onClick={onDiscard} title="Descartar cambios" aria-label={`Descartar los cambios de ${fileName(c.path)}`}><IconX size={14} /></button>}
        <button type="button" className="x-ib" onClick={onStage} title={c.staged ? 'Quitar de preparados' : 'Preparar'} aria-label={c.staged ? `Quitar ${fileName(c.path)} de preparados` : `Preparar ${fileName(c.path)}`}>
          {c.staged ? <IconArrowDown size={14} /> : <IconPlus size={14} />}
        </button>
      </span>
    </div>
  );
}

function BranchMenu({ anchorRef, open, onClose, onError }) {
  const { branches, checkout, stash } = useGitStore();
  const [list, setList] = useState([]);
  const [name, setName] = useState('');
  useEffect(() => { if (open) branches().then(setList); }, [open, branches]);
  const go = async (n, create = false) => {
    const res = await checkout(n, create);
    onClose();
    setName('');
    if (!res.ok) onError(res.error);
  };
  return (
    <Popover anchorRef={anchorRef} open={open} onClose={onClose} className="menu scm2__branchmenu">
      <div className="field field--strong">
        <input autoFocus value={name} placeholder="Crear rama…" spellCheck={false} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) go(name.trim(), true); }} />
      </div>
      <div className="scm2__branchlist">
        {list.map((b) => (
          <button key={b.name} className={`menu__item ${b.current ? 'is-active' : ''}`} onClick={() => !b.current && go(b.name)}>
            <IconGitBranch size={13} /> <span className="mono">{b.name}</span>
          </button>
        ))}
      </div>
      <div className="menu__sep" />
      <button className="menu__item" onClick={async () => { onClose(); const r = await stash('push'); if (!r.ok) onError(r.error); }}>Guardar cambios en stash</button>
      <button className="menu__item" onClick={async () => { onClose(); const r = await stash('pop'); if (!r.ok) onError(r.error); }}>Recuperar último stash</button>
    </Popover>
  );
}

function NoRepo() {
  const { init, cloneRepo, cloning, cloneProgress } = useGitStore();
  const openWorkspace = useAppStore((s) => s.openWorkspace);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState(null);
  const clone = async () => {
    if (!url.trim()) return;
    const dest = await pickDirectory({ title: 'Carpeta donde crear el clon' });
    if (dest === null) return;
    setStatus(null);
    const res = await cloneRepo(url.trim(), dest);
    if (!res.ok) { setStatus(res.error || 'No se pudo clonar el repositorio.'); return; }
    try { await openWorkspace(res.target); } catch (e) { setStatus(`Clonado, pero no se pudo abrir: ${e}`); }
  };
  return (
    <div className="scm2__empty">
      <span>Esta carpeta no es un repositorio Git.</span>
      <button className="btn btn--primary" onClick={init}>Inicializar repositorio</button>
      <span className="fieldlabel">O clona uno</span>
      <div className="field field--strong">
        <input className="mono" value={url} placeholder="https://github.com/usuario/repo.git" spellCheck={false} disabled={cloning} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') clone(); }} />
        <button className="lk" onClick={clone} disabled={cloning || !url.trim()}>{cloning ? <SpinRing size={12} /> : 'Clonar'}</button>
      </div>
      {cloning && cloneProgress && <span className="mono scm2__muted">{cloneProgress}</span>}
      {status && <span className="scm2__error">{status}</span>}
    </div>
  );
}

export function SourceControl({ selected, onSelect }) {
  const {
    isRepo, branch, changes, stats, hasRemote, ahead, behind, netBusy, netError, loading, error, message, generating,
    setMessage, refresh, stage, unstage, stageAll, unstageAll, commit, commitAndPush, discard, generateMessage,
    pull, push, fetch, publish, fileDiff,
  } = useGitStore();
  const workspaceRoot = useAppStore((s) => s.workspaceRoot);
  const openDiff = useAppStore((s) => s.openDiff);
  const [status, setStatus] = useState('');
  const [branchOpen, setBranchOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishUrl, setPublishUrl] = useState('');
  const branchRef = useRef(null);
  const msgRef = useRef(null);

  useLayoutEffect(() => {
    const el = msgRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [message, isRepo]);

  useEffect(() => { refresh(); }, [refresh, workspaceRoot]);

  if (isRepo === false) return <div className="scm2"><NoRepo /></div>;

  const staged = changes.filter((c) => c.staged);
  const unstaged = changes.filter((c) => !c.staged);

  const open = async (c) => {
    const patch = await fileDiff(c.path, c.staged);
    openDiff(`${c.path}${c.staged ? ' · preparado' : ''}`,
      patch || (c.untracked ? '# Archivo nuevo sin seguimiento: prepáralo para ver su contenido como diff.' : '# Sin diferencias'),
      { path: c.path, staged: c.staged, untracked: c.untracked });
    onSelect?.();
  };

  const run = async (fn) => {
    setStatus('');
    const res = await fn();
    if (res && !res.ok && res.error) setStatus(res.error);
  };

  const askDiscard = async (c) => {
    const { choice } = await showConfirm({
      title: 'Descartar cambios',
      message: c.untracked ? `${c.path} se borrará: todavía no está en Git.` : `Se perderán los cambios sin preparar de ${c.path}.`,
      options: [{ id: 'yes', label: 'Descartar', kind: 'danger' }, { id: 'cancel', label: 'Cancelar' }],
    });
    if (choice === 'yes') run(() => discard(c.path, c.untracked));
  };

  const canCommit = staged.length > 0 && message.trim() && !netBusy;
  const netLabel = { fetch: 'Buscando', pull: 'Trayendo', push: 'Subiendo', sync: 'Sincronizando' }[netBusy];

  return (
    <div className="scm2">
      <div className="x-ph">
        <span className="t">Cambios</span>
        <button ref={branchRef} type="button" className={`x-ib ${branchOpen ? 'on' : ''}`} onClick={() => setBranchOpen((v) => !v)} title={`Rama ${branch || '—'} · cambiar o crear rama`} aria-label="Cambiar o crear rama" aria-expanded={branchOpen}>
          <IconGitBranch size={15} />
        </button>
        <BranchMenu anchorRef={branchRef} open={branchOpen} onClose={() => setBranchOpen(false)} onError={setStatus} />
        {netBusy ? <span className="x-ib" aria-label={`${netLabel}…`}><SpinRing size={14} /></span> : (
          <>
            {hasRemote && <button type="button" className="x-ib" onClick={() => run(pull)} title={behind > 0 ? `Traer ${behind} commits (pull)` : 'Traer (pull)'} aria-label="Traer"><IconArrowDown size={15} />{behind > 0 && <i className="x-ib-dot" />}</button>}
            {hasRemote && <button type="button" className="x-ib" onClick={() => run(push)} title={ahead > 0 ? `Subir ${ahead} commits (push)` : 'Subir (push)'} aria-label="Subir"><IconArrowUp size={15} />{ahead > 0 && <i className="x-ib-dot x-ib-dot--ok" />}</button>}
            <button type="button" className="x-ib" onClick={() => (hasRemote ? run(fetch) : refresh())} disabled={loading} title={hasRemote ? 'Buscar cambios en el remoto (fetch)' : 'Refrescar'} aria-label="Refrescar"><IconRefresh size={15} /></button>
          </>
        )}
      </div>

      <div className="x-scm-commit">
        <textarea
          ref={msgRef}
          className="c-ta x-scm-msg"
          value={message}
          aria-label="Mensaje de commit"
          placeholder={staged.length ? 'Mensaje de commit' : 'Prepara cambios para hacer commit'}
          rows={2}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && canCommit) run(commit); }}
        />
        <span className="x-scm-commitrow">
          <button type="button" className="x-btn x-pri x-scm-go" onClick={() => run(commit)} disabled={!canCommit} title="Ctrl Enter">
            Hacer commit en {branch || 'la rama'}
          </button>
          {hasRemote && (
            <button type="button" className="x-btn x-scm-push" onClick={() => run(commitAndPush)} disabled={!canCommit} title="Hacer commit y subir (push)" aria-label="Hacer commit y subir">
              <IconArrowUp size={15} />
            </button>
          )}
        </span>
        <button type="button" className="x-btn x-gho x-sm x-scm-gen" onClick={() => run(generateMessage)} disabled={generating || changes.length === 0}>
          {generating ? <LogoMark size={16} working mode="escribir" /> : <LogoMark size={14} />}Escribir el mensaje con el agente
        </button>
        {!hasRemote && (
          publishOpen ? (
            <label className="x-search x-scm-publish">
              <input autoFocus value={publishUrl} placeholder="URL del repositorio vacío en GitHub" aria-label="URL del repositorio" spellCheck={false} onChange={(e) => setPublishUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') run(() => publish(publishUrl)).then(() => setPublishOpen(false)); }} />
              <button type="button" className="x-btn x-sm" onClick={() => run(() => publish(publishUrl))}>Publicar</button>
            </label>
          ) : <button type="button" className="x-btn x-gho x-sm x-scm-gen" onClick={() => setPublishOpen(true)}><IconArrowUp size={14} />Publicar la rama en GitHub</button>
        )}
        {(status || netError || error) && <span className="x-scm-error" role="alert">{status || netError || error}</span>}
      </div>

      <div className="x-scm-groups">
        {staged.length > 0 && (
          <section className="x-scm-group" aria-label="Preparados">
            <div className="x-lbl">Preparados · {staged.length}<button type="button" className="x-lbl-act" onClick={unstageAll}>Quitar todos</button></div>
            {staged.map((c) => (
              <FileRow key={`s:${c.path}`} c={c} stat={stats.idx[c.path]} active={selected?.path === c.path && selected?.staged}
                onOpen={() => open(c)} onStage={() => run(() => unstage(c.path))} />
            ))}
          </section>
        )}
        <section className="x-scm-group" aria-label="Sin preparar">
          <div className="x-lbl">Sin preparar · {unstaged.length}{unstaged.length > 0 && <button type="button" className="x-lbl-act" onClick={stageAll}>Preparar todos</button>}</div>
          {unstaged.length === 0 && staged.length === 0 && <p className="x-dock-note">El árbol de trabajo está limpio.</p>}
          {unstaged.map((c) => (
            <FileRow key={`u:${c.path}`} c={c} stat={stats.wt[c.path]} active={selected?.path === c.path && !selected?.staged}
              onOpen={() => open(c)} onStage={() => run(() => stage(c.path))} onDiscard={() => askDiscard(c)} />
          ))}
        </section>

      </div>
    </div>
  );
}
