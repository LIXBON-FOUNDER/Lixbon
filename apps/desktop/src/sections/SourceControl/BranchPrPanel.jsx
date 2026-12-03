// BranchPrPanel.jsx — panel derecho del modo Git (tablero «IDE · Git y pull request»): el
// pull request de la rama actual con su estado, «Comprobaciones · pasan 2 de 3», la
// revisión y dos acciones: Abrir en GitHub y Fusionar cuando pasen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useViewActive } from '../../layout/ViewActive';
import { useGitStore } from '../../store/gitStore';
import { useChatStore } from '../../store/chatStore';
import { useWorkbenchStore } from '../../store/workbenchStore';
import { viewBranchPr, mergePrWhenReady, checkState } from '../../lib/github';
import { openExternal } from '../../lib/tauri';
import { StatusIcon, StatusLabel } from '../../components/StatusIcon';
import { LogoMark } from '../../components/Logo';
import { IconRefresh } from '../../components/Icons';
import { Icono } from '@lixbon/icons';

const CHECK_STATUS = { ok: 'done', skip: 'paused', running: 'active', queued: 'active', fail: 'failed', cancel: 'paused' };

/** Lo que dice la cabecera según el PR y sus comprobaciones. */
function prStatus(pr, checks) {
  if (pr.state === 'MERGED' || pr.mergedAt) return ['done', 'Fusionado'];
  if (pr.state === 'CLOSED') return ['paused', 'Cerrado'];
  if (pr.isDraft) return ['paused', 'Borrador'];
  if (checks.some((c) => c.state === 'fail')) return ['failed', 'Fallan comprobaciones'];
  if (checks.some((c) => c.state === 'running' || c.state === 'queued')) return ['active', 'Comprobando'];
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return ['need', 'Piden cambios'];
  return ['done', 'Listo para fusionar'];
}

/**
 * `open`: el dock está desplegado; plegado no consulta nada. `seed`: la consulta única que hace el
 * modo Git al entrar ({ done, branch, pr }); mientras no termine (`done` falso) el panel espera, y
 * si trae el PR de esta rama lo usa en vez de pedirlo otra vez.
 */
export function BranchPrPanel({ open = true, seed = null }) {
  const branch = useGitStore((s) => s.branch);
  const hasRemote = useGitStore((s) => s.hasRemote);
  const viewActive = useViewActive();
  const [pr, setPr] = useState(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const loadedFor = useRef(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setPr(await viewBranchPr());
    } catch (e) {
      setPr(null);
      setError(String(e.message || e));
    }
  }, []);

  const waiting = !!seed && !seed.done;
  useEffect(() => {
    if (!open || !viewActive || waiting) return;
    const key = `${branch}|${hasRemote}`;
    if (loadedFor.current === key) return;
    const first = loadedFor.current === null;
    loadedFor.current = key;
    setError('');
    if (!hasRemote) { setPr(null); return; }
    if (first && seed?.branch === branch && seed.pr !== undefined) { setPr(seed.pr); return; }
    setPr(undefined);
    load();
  }, [open, viewActive, waiting, branch, hasRemote, seed, load]);

  const header = (title, status) => (
    <div className="x-ph">
      <span className="t">{title}</span>
      {status}
      <button type="button" className="x-ib" onClick={load} title="Actualizar" aria-label="Actualizar el pull request"><IconRefresh size={15} /></button>
    </div>
  );

  if (pr === undefined) return <div className="x-prpanel">{header('Pull request')}<p className="x-dock-note">Buscando el pull request de {branch}…</p></div>;
  if (!pr) {
    return (
      <div className="x-prpanel">
        {header('Pull request')}
        <p className="x-dock-note">{error || (hasRemote ? `La rama ${branch} no tiene pull request.` : 'Publica la rama en GitHub para abrir un pull request.')}</p>
        {hasRemote && !error && (
          <div className="x-prpanel-actions">
            <button type="button" className="x-btn" onClick={() => { useWorkbenchStore.getState().setRightView('agent'); useChatStore.getState().send(`Abre un pull request de la rama ${branch} con un título y una descripción que resuman sus cambios.`); }}>
              <LogoMark size={14} />Abrirlo con el agente
            </button>
          </div>
        )}
      </div>
    );
  }

  const checks = (pr.statusCheckRollup || []).map(checkState);
  const passing = checks.filter((c) => c.state === 'ok' || c.state === 'skip').length;
  const [tone, label] = prStatus(pr, checks);
  const commits = pr.commits?.length || 0;
  const reviews = pr.reviews || [];
  const comments = reviews.filter((r) => r.body || r.state === 'COMMENTED').length;
  const isOpenPr = pr.state === 'OPEN';

  const mergeWhenReady = async () => {
    setBusy(true);
    setNote('');
    try {
      await mergePrWhenReady(pr.number);
      setNote('Se fusionará solo cuando pasen las comprobaciones.');
    } catch (e) {
      setNote(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="x-prpanel">
      {header(`Pull request #${pr.number}`, <StatusLabel status={tone}>{label}</StatusLabel>)}
      <div className="x-sec x-prpanel-head">
        <b className="x-prpanel-title">{pr.title}</b>
        <span className="ds-cap">{pr.headRefName} → {pr.baseRefName} · {commits} {commits === 1 ? 'commit' : 'commits'}</span>
      </div>
      {checks.length > 0 && (
        <div className="x-sec">
          <h4>Comprobaciones · pasan {passing} de {checks.length}</h4>
          {checks.map((c) => (
            <button key={`${c.name}:${c.url}`} type="button" className="x-prpanel-check" onClick={() => c.url && openExternal(c.url)} title={c.detail || c.workflow || c.name}>
              <StatusIcon status={CHECK_STATUS[c.state] || 'idle'} size={16} />
              <span>{c.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="x-sec">
        <h4>Revisión</h4>
        <span className="x-prpanel-review">
          {reviews.length === 0 ? 'Aún no hay revisiones.'
            : `${reviews.filter((r) => r.state === 'APPROVED').length} aprobaciones · ${comments} ${comments === 1 ? 'comentario' : 'comentarios'}`}
        </span>
      </div>
      {note && <p className="x-dock-note" role="status">{note}</p>}
      <div className="x-prpanel-actions">
        <button type="button" className="x-btn x-prpanel-gh" onClick={() => openExternal(pr.url)} aria-label="Abrir en GitHub" title="Abrir en GitHub"><Icono nombre="github" size={18} /></button>
        {isOpenPr && <button type="button" className="x-btn x-pri x-prpanel-go" onClick={mergeWhenReady} disabled={busy || pr.isDraft || pr.mergeable === 'CONFLICTING'}>Fusionar cuando pasen</button>}
      </div>
    </div>
  );
}
