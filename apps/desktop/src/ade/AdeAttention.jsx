// AdeAttention.jsx — pestaña «Atención» del ADE (tablero «ADE · Atención»): a la izquierda lo
// que espera tu decisión y lo que está para revisar; a la derecha, el elegido con lo que pide,
// por qué y los botones para decidir. Lee `attention_list`; lo que el agente pide en concreto
// sale de `attempt_pending_requests`, y lo que hizo antes, de `activity_list`.
import { useEffect, useMemo, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { StatusIcon, StatusLabel } from '../components/StatusIcon';
import { attemptActivityLabel } from './adeLabels';
import { pendingProviderRequests, answerProviderRequest, describeCommandError } from './attemptCommands';
import { AttemptApproval } from './AttemptApproval';
import { usePendingSpawns, PendingSpawnDetail, SpawnNotice, countdown } from '../orch/spawn/PendingSpawns';
import { spawnField } from '../orch/spawn/spawnContract';
import { useOrchStore, AGENT_LABELS } from '../store/orchStore';
import { agentName, ago, attemptLetter, attentionLook, known, since, taskIdOfAttempt } from './adeView';
import { ActionButton } from '../components/ActionButton';
import { toast } from '../store/toastStore';

const FILTERS = [['all', 'Todo'], ['approval', 'Permisos'], ['question', 'Preguntas'], ['review_ready', 'Revisiones']];
const SEVERITY = { critical: 'Riesgo crítico', high: 'Riesgo alto', medium: 'Riesgo medio', low: 'Riesgo bajo' };
const HEADLINE = {
  approval: 'Te pide permiso', question: 'Te hizo una pregunta', review_ready: 'Listo para revisar', environment_blocked: 'El entorno lo bloquea',
  conflict: 'Conflicto al integrar', failed: 'Falló', risk: 'Aviso de riesgo',
};
const KIND = { approval: 'Permiso', question: 'Pregunta', review_ready: 'Revisión', environment_blocked: 'Entorno', conflict: 'Conflicto', failed: 'Fallo', risk: 'Riesgo' };

/** Lo que el agente pide ahora mismo (permiso o pregunta), releído cada pocos segundos. */
function usePendingRequests(attemptId, enabled) {
  const [requests, setRequests] = useState(null);
  useEffect(() => {
    if (!enabled || !attemptId) { setRequests(null); return undefined; }
    let alive = true;
    const load = () => pendingProviderRequests(attemptId).then((r) => { if (alive) setRequests(Array.isArray(r?.requests) ? r.requests : []); }).catch(() => { if (alive) setRequests([]); });
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [attemptId, enabled]);
  return requests;
}

/** Título, Task e intento de un item: lo que el Core sabe de su destino. */
function useTarget(item, active) {
  const attemptId = item.target_kind === 'attempt' ? item.target_id : null;
  const taskId = attemptId ? taskIdOfAttempt(attemptId) : item.target_kind === 'task' ? item.target_id : null;
  const task = useCoreQuery('task_detail_v2', { task_id: taskId }, { enabled: active && Boolean(taskId), pollMs: 30000 });
  const asks = item.category === 'approval' || item.category === 'question';
  const requests = usePendingRequests(attemptId, active && asks);
  const brief = task.data?.task?.attempts?.find((a) => a.id === attemptId) ?? null;
  const request = requests?.[0] ?? null;
  return {
    attemptId,
    taskId,
    taskTitle: task.data?.task?.title ?? null,
    brief,
    request,
    title: request ? (request.kind === 'permission' ? request.summary || request.subject : request.subject) : HEADLINE[item.category] ?? item.category,
  };
}

/** Lo que trae una revisión: sus pruebas si se conocen, si no cuántos archivos cambió. */
function useReviewLine(attemptId, enabled) {
  const pack = useCoreQuery('attempt_proof_pack', { attempt_id: attemptId }, { enabled: enabled && Boolean(attemptId), pollMs: 60000 });
  const tests = known(pack.data?.tests);
  if (tests && typeof tests === 'object' && Number.isFinite(tests.total)) return `Pasan ${tests.passed} de ${tests.total} pruebas`;
  const files = known(pack.data?.changes?.files);
  if (files) return files === 1 ? '1 archivo cambiado' : `${files} archivos cambiados`;
  return 'Para revisar';
}

function Row({ item, on, onPick, active, now }) {
  const target = useTarget(item, active);
  const review = item.category === 'review_ready';
  const reviewLine = useReviewLine(target.attemptId, active && review);
  const look = attentionLook(item);
  const who = [target.taskTitle, target.brief ? attemptLetter(target.brief.n) : null].filter(Boolean).join(' ');
  const meta = item.category === 'review_ready' ? who : [item.category === 'approval' ? SEVERITY[item.severity] : KIND[item.category], who].filter(Boolean).join(' · ');
  return (
    <button type="button" className={`x-row2 x-row2-btn ${on ? 'on' : ''}`} aria-current={on ? 'true' : undefined} onClick={() => onPick(item.id)}>
      <StatusIcon status={review ? 'review-ready' : look?.icon ?? 'need'} size={18} />
      <span className="x-row2-t">
        <span className="x-tt">{item.category === 'review_ready' ? `${target.taskTitle ?? 'Intento'}${target.brief ? ` · ${attemptLetter(target.brief.n)}` : ''}` : target.title}</span>
        <span className="x-mt">{review ? reviewLine : meta}</span>
      </span>
      <span className="x-mt ade-ago">{ago(item.created_at, now)}</span>
    </button>
  );
}

function PermissionActions({ attemptId, request, highRisk, onDone, onOpenAttempt }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const answer = async (value) => {
    setBusy(true);
    setNote(null);
    try {
      await answerProviderRequest(attemptId, request.request_id, value, value === 'allow' ? { confirm: true } : undefined);
      onDone?.(value === 'allow' ? 'Permiso concedido. El agente sigue trabajando.' : 'Permiso rechazado. El intento queda en pausa.', value === 'allow' ? 'ok' : 'error');
    } catch (e) {
      setNote(describeCommandError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {highRisk && (
        <div className="c-aviso c-aviso--err ade-aviso"><span className="ic"><StatusIcon status="permission-high" size={18} /></span><span>Riesgo alto: solo se puede permitir una vez</span></div>
      )}
      <div className="ade-actions">
        <ActionButton className="x-btn x-dan" disabled={busy} onClick={() => answer('deny')}>Rechazar</ActionButton>
        <ActionButton className="x-btn" disabled={busy} onClick={() => answer('allow')}>Permitir una vez</ActionButton>
        <button type="button" className="x-btn x-gho" onClick={onOpenAttempt}>Responder al agente</button>
      </div>
      {note && <span className="ds-cap" role="status">{note}</span>}
    </>
  );
}

function QuestionActions({ attemptId, request, onDone, onOpenAttempt }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      await answerProviderRequest(attemptId, request.request_id, text.trim());
      setText('');
      onDone?.('Respuesta enviada al agente.', 'ok');
    } catch (e) {
      setNote(describeCommandError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <textarea className="c-in ade-answer" rows={3} placeholder="Tu respuesta…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Tu respuesta" />
      <div className="ade-actions">
        <ActionButton className="x-btn x-pri" disabled={busy || !text.trim()} onClick={send}>Responder</ActionButton>
        <button type="button" className="x-btn x-gho" onClick={onOpenAttempt}>Abrir el intento</button>
      </div>
      {note && <span className="ds-cap" role="status">{note}</span>}
    </>
  );
}

function Detail({ item, active, now, onOpenAttempt, onResolved }) {
  const target = useTarget(item, active);
  const detail = useCoreQuery('attempt_detail', { attempt_id: target.attemptId }, { enabled: active && Boolean(target.attemptId), pollMs: 10000 });
  const events = useCoreQuery('activity_list', { cursor: '0', limit: 20, order: 'desc', target_kind: 'attempt', target_id: target.attemptId }, { enabled: active && Boolean(target.attemptId), pollMs: 15000 });
  const attempt = detail.data?.attempt ?? null;
  const look = attentionLook(item);
  const kind = item.category === 'approval' ? `${KIND.approval} · ${(SEVERITY[item.severity] ?? '').toLowerCase()}` : KIND[item.category];
  const open = () => target.taskId && onOpenAttempt({ taskId: target.taskId, attemptId: target.attemptId, tab: item.category === 'review_ready' ? 'changes' : 'activity' });
  const where = [
    target.taskTitle && target.brief ? `${target.taskTitle}, intento ${attemptLetter(target.brief.n)}` : target.taskTitle,
    attempt ? `${agentName(attempt.provider)}${attempt.worktree?.machine ? ` en ${attempt.worktree.machine}` : ''}` : null,
    since(item.created_at, now),
  ].filter(Boolean).join(' · ');
  const before = (events.data?.items ?? []).slice().reverse().filter((e) => !/awaiting|waiting/.test(e.message_key)).slice(-4);

  return (
    <div className="ade-att-detail">
      <div className="x-sec ade-att-main">
        <StatusLabel status={look?.icon ?? 'need'}>{kind}</StatusLabel>
        <b className="ade-h1">{target.title}</b>
        <span className="ds-cap">{where}</span>
        {item.category === 'approval' && target.request && (
          <>
            <span className="x-cmd ade-cmd">{target.request.subject}</span>
            <div className="x-kv">
              {target.request.summary && target.request.summary !== target.title && <><span>Qué hace</span><span>{target.request.summary}</span></>}
              <span>Alcance</span><span>Solo este comando, una vez, en el worktree del intento</span>
            </div>
            <PermissionActions attemptId={target.attemptId} request={target.request} highRisk={item.severity === 'high' || item.severity === 'critical'} onDone={onResolved} onOpenAttempt={open} />
          </>
        )}
        {item.category === 'approval' && !target.request && attempt?.status === 'pending_approval' && <AttemptApproval attemptId={target.attemptId} onDecided={(r) => onResolved(r?.decision === 'rejected' ? 'Rechazado. El intento no empezará.' : 'Aprobado. El intento empieza en su worktree.', r?.decision === 'rejected' ? 'error' : 'ok')} />}
        {item.category === 'approval' && !target.request && attempt?.status !== 'pending_approval' && (
          <div className="ade-actions"><button type="button" className="x-btn" onClick={open}>Abrir el intento</button></div>
        )}
        {item.category === 'question' && target.request && <QuestionActions attemptId={target.attemptId} request={target.request} onDone={onResolved} onOpenAttempt={open} />}
        {item.category === 'review_ready' && (
          <>
            {attempt?.summary && <span className="ade-p">{attempt.summary}</span>}
            <div className="ade-actions">
              <button type="button" className="x-btn x-pri" onClick={open}>Revisar los cambios</button>
            </div>
          </>
        )}
        {['environment_blocked', 'conflict', 'failed', 'risk'].includes(item.category) && (
          <>
            <span className="ade-p">
              {item.category === 'environment_blocked' && 'El entorno impide seguir: falta una herramienta, una credencial o acceso a la red. Arréglalo y el intento podrá continuar.'}
              {item.category === 'conflict' && 'La integración choca con cambios de la rama de destino. Resuelve el conflicto o integra otro intento.'}
              {item.category === 'failed' && (attempt?.failure_reason ? `Terminó con error: ${attempt.failure_reason}.` : 'Terminó con error.')}
              {item.category === 'risk' && 'Una política avisa de un riesgo en este intento.'}
            </span>
            <div className="ade-actions"><button type="button" className="x-btn" onClick={open}>Abrir el intento</button></div>
          </>
        )}
      </div>
      {before.length > 0 && (
        <div className="x-sec ade-att-before">
          <h4>Lo que hizo antes de pedirlo</h4>
          {before.map((e) => (
            <span key={e.event_id} className="x-chk"><span className="x-bola x-ok"><Icono nombre="completado" size={18} /></span>{attemptActivityLabel(e.message_key)}</span>
          ))}
        </div>
      )}
    </div>
  );
}

const NO_TASKS = {};

/** Un lanzamiento que el coordinador pide y espera tu aprobación (orquestador). */
function SpawnRow({ item, on, onPick, now }) {
  const tasks = useOrchStore((st) => st.snap?.tasks ?? NO_TASKS);
  const agent = spawnField(item, 'agent') || spawnField(item, 'provider');
  const parent = spawnField(item, 'parentTask');
  return (
    <button type="button" className={`x-row2 x-row2-btn ${on ? 'on' : ''}`} onClick={() => onPick(`spawn:${spawnField(item, 'pendingId')}`)}>
      <StatusIcon status="permission" size={16} />
      <span className="x-row2-t">
        <span className="x-tt">Quiere lanzar {AGENT_LABELS[agent] || agent}</span>
        <span className="x-mt">Lanzamiento · pedido por {tasks[parent]?.title || parent}</span>
      </span>
      <span className="x-mt ade-ago">{countdown(spawnField(item, 'expiresAt'), now)}</span>
    </button>
  );
}

export function AdeAttention({ active, focus, onOpenAttempt }) {
  const [filter, setFilter] = useState('all');
  const [picked, setPicked] = useState(null);
  const [now, setNow] = useState(Date.now());
  const query = useCoreQuery('attention_list', {}, { enabled: active, pollMs: 5000 });
  const [resolved, setResolved] = useState(() => new Set());
  const items = useMemo(() => (query.data?.items ?? []).filter((i) => !resolved.has(i.id)), [query.data, resolved]);
  const spawns = usePendingSpawns();
  const resolve = (id) => (text, tone = 'ok') => {
    setResolved((cur) => new Set(cur).add(id));
    toast(text, { tone, ms: 3600 });
    setPicked(null);
    query.retry();
  };

  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [active]);

  const visible = useMemo(() => items.filter((i) => filter === 'all' || i.category === filter), [items, filter]);
  const waiting = visible.filter((i) => i.category !== 'review_ready');
  const review = visible.filter((i) => i.category === 'review_ready');
  const focused = focus ? items.find((i) => i.target_id === focus) : null;
  const showSpawns = filter === 'all' || filter === 'approval';
  const spawnItems = showSpawns ? spawns.items : [];
  const pickedSpawn = typeof picked === 'string' && picked.startsWith('spawn:') ? spawnItems.find((x) => `spawn:${spawnField(x, 'pendingId')}` === picked) : null;
  const current = pickedSpawn ? null : items.find((i) => i.id === picked) ?? focused ?? (spawnItems.length ? null : waiting[0] ?? review[0] ?? null);
  const spawn = pickedSpawn ?? (!current && spawnItems[0]) ?? null;

  return (
    <div className="ade-att">
      <div className="ade-att-list">
        <div className="ade-att-filter">
          <span className="c-seg ade-seg" role="radiogroup" aria-label="Filtrar Atención">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </span>
        </div>
        {query.status === 'loading' && <p className="x-dock-note">Leyendo lo que te espera…</p>}
        {query.error && !query.data && <p className="x-dock-note">No se pudo leer Atención. <button type="button" className="lk" onClick={query.retry}>Reintentar</button></p>}
        {query.data && items.length === 0 && spawnItems.length === 0 && <p className="x-dock-note">Nada espera tu decisión. Cuando un agente te pida algo, aparecerá aquí.</p>}
        <SpawnNotice notice={spawns.notice} onClose={spawns.clearNotice} />
        {waiting.length + spawnItems.length > 0 && <div className="x-lbl">Esperan tu decisión · {waiting.length + spawnItems.length}</div>}
        {spawnItems.map((item) => <SpawnRow key={spawnField(item, 'pendingId')} item={item} on={spawn === item} onPick={setPicked} now={now} />)}
        {waiting.map((item) => <Row key={item.id} item={item} on={current?.id === item.id} onPick={setPicked} active={active} now={now} />)}
        {review.length > 0 && <div className="x-lbl">Para revisar · {review.length}</div>}
        {review.map((item) => <Row key={item.id} item={item} on={current?.id === item.id} onPick={setPicked} active={active} now={now} />)}
      </div>
      <div className="ade-att-side">
        {spawn && (
          <div className="x-sec ade-att-main">
            <StatusLabel status="permission">Lanzamiento</StatusLabel>
            <b className="ade-h1">{spawnField(spawn, 'title') || 'Lanzar un agente'}</b>
            <PendingSpawnDetail item={spawn} busy={spawns.busy.has(spawnField(spawn, 'pendingId'))} error={spawns.errors[spawnField(spawn, 'pendingId')]} onApprove={spawns.approve} onReject={spawns.reject} />
          </div>
        )}
        {!spawn && (current ? <Detail key={current.id} item={current} active={active} now={now} onOpenAttempt={onOpenAttempt} onResolved={resolve(current.id)} /> : <div className="x-empty ade-empty"><span className="x-empty-t">Nada pendiente</span></div>)}
      </div>
    </div>
  );
}
