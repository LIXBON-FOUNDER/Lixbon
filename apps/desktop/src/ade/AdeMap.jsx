// AdeMap.jsx — pestaña «Mapa» del ADE (tablero «ADE · Mapa»): las tareas de un proyecto como
// tarjetas que se arrastran, con las dependencias (tarea principal → hijas) en línea continua y
// los archivos que tocan dos tareas en línea ámbar discontinua. Las tarjetas nunca se pisan
// (`mapLayout.separate`): la que crece o se arrastra aparta a las demás. El tablero se desplaza
// arrastrando el fondo o con la rueda. El orden se guarda por proyecto; «Ordenar» vuelve al de las
// dependencias. Lee `task_list_v2`, `attention_list` y `attempt_proof_pack` del intento actual.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { useCoreQuery } from './useCoreQuery';
import { StatusLabel } from '../components/StatusIcon';
import { ActionButton } from '../components/ActionButton';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { answerProviderRequest, approveAttempt, rejectAttempt, pendingProviderRequests } from './attemptCommands';
import { agentName, isWorking, known, rowLook, shortDuration, taskIdOfAttempt, topAttention } from './adeView';
import { bounds, clampPan, MAP_EDGE, separate } from './mapLayout';
import { toast } from '../store/toastStore';

const COL = [40, 470];
const GAP = 34;
const key = (projectId) => `lx-mapa-${projectId}`;
const readSaved = (projectId) => { try { return JSON.parse(localStorage.getItem(key(projectId)) || 'null') ?? {}; } catch { return {}; } };
const save = (projectId, positions) => { try { localStorage.setItem(key(projectId), JSON.stringify(positions)); } catch { /* sin almacenamiento */ } };

/**
 * De quién depende cada tarea en el mapa: su principal si está en el mapa; si la principal solo agrupa
 * (no tiene intentos), la primera de sus hermanas, que hace de cabeza del grupo.
 */
function anchors(tasks) {
  const shown = new Set(tasks.map((t) => t.id));
  const byParent = new Map();
  for (const t of tasks) if (t.parent_task_id && !shown.has(t.parent_task_id)) byParent.set(t.parent_task_id, [...(byParent.get(t.parent_task_id) ?? []), t]);
  const head = new Map([...byParent].map(([parent, list]) => [parent, [...list].sort((a, b) => b.attempt_count - a.attempt_count || a.created_at - b.created_at)[0]]));
  const map = new Map();
  for (const t of tasks) {
    if (!t.parent_task_id) continue;
    if (shown.has(t.parent_task_id)) map.set(t.id, t.parent_task_id);
    else if (head.get(t.parent_task_id).id !== t.id) map.set(t.id, head.get(t.parent_task_id).id);
  }
  return map;
}

/** Posición por dependencias: las cabezas en la primera columna, lo que depende de ellas a su derecha. */
function autoLayout(tasks, heights, deps) {
  const pos = {};
  const roots = tasks.filter((t) => !deps.has(t.id));
  let y0 = 40;
  for (const root of roots) {
    pos[root.id] = { x: COL[0], y: y0 };
    let y1 = y0;
    for (const child of tasks.filter((t) => deps.get(t.id) === root.id)) {
      pos[child.id] = { x: COL[1], y: y1 };
      y1 += (heights[child.id] ?? 120) + GAP;
    }
    y0 = Math.max(y0 + (heights[root.id] ?? 120) + GAP, y1);
  }
  return pos;
}

function route(a, b) {
  const h1 = Math.min(a.h, 118);
  const h2 = Math.min(b.h, 118);
  if (b.x >= a.x + a.w) { const x1 = a.x + a.w; const y1 = a.y + h1 / 2; const x2 = b.x; const y2 = b.y + h2 / 2; const c = (x2 - x1) / 2; return [`M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`, x2, y2]; }
  if (a.x >= b.x + b.w) { const x1 = a.x; const y1 = a.y + h1 / 2; const x2 = b.x + b.w; const y2 = b.y + h2 / 2; const c = (x1 - x2) / 2; return [`M${x1} ${y1} C${x1 - c} ${y1} ${x2 + c} ${y2} ${x2} ${y2}`, x2, y2]; }
  if (b.y >= a.y + a.h) { const x1 = a.x + a.w / 2; const y1 = a.y + a.h; const x2 = b.x + b.w / 2; const y2 = b.y; const c = (y2 - y1) / 2; return [`M${x1} ${y1} C${x1} ${y1 + c} ${x2} ${y2 - c} ${x2} ${y2}`, x2, y2]; }
  const x1 = a.x + a.w / 2; const y1 = a.y; const x2 = b.x + b.w / 2; const y2 = b.y + b.h; const c = (y1 - y2) / 2;
  return [`M${x1} ${y1} C${x1} ${y1 - c} ${x2} ${y2 + c} ${x2} ${y2}`, x2, y2];
}

function Node({ task, attention, pos, on, dragging, registerNode, onFiles, onOpen, onPointerDown }) {
  const [open, setOpen] = useState(false);
  const current = task.current_attempt;
  const attempts = useCoreQuery('attempts_by_task', { task_id: task.id }, { enabled: task.attempt_count > 1, pollMs: 15000 });
  const pack = useCoreQuery('attempt_proof_pack', { attempt_id: current?.id ?? null }, { enabled: Boolean(current) && current.status !== 'pending_approval', pollMs: 30000 });
  const [request, setRequest] = useState(null);
  const [deciding, setDeciding] = useState(false);
  const signal = topAttention(attention);
  const asks = signal?.category === 'approval' || current?.status === 'pending_approval';
  const files = pack.data?.changes?.list ?? [];

  useEffect(() => { onFiles(task.id, files.map((f) => f.path)); }, [task.id, files, onFiles]);
  useEffect(() => {
    if (!asks || !current || current.status === 'pending_approval') { setRequest(null); return; }
    let alive = true;
    pendingProviderRequests(current.id).then((r) => { if (alive) setRequest(r?.requests?.[0] ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [asks, current]);

  const look = rowLook(task, attention, true);
  const label = task.attempt_count > 1 && isWorking(current?.status) ? `${task.attempt_count} intentos` : current?.status === 'pending_approval' ? 'Espera tu aprobación' : look.line;
  const list = task.attempt_count > 1 ? (attempts.data?.items ?? []) : current ? [current] : [];
  const providers = [...new Set(list.map((a) => a.provider))];
  const add = known(pack.data?.changes?.additions);
  const del = known(pack.data?.changes?.deletions);
  const started = current?.started_at ?? current?.created_at;
  const elapsed = Number.isFinite(started) ? shortDuration((current?.ended_at ?? Date.now()) - started) : null;
  const toStart = current?.status === 'pending_approval';

  const decide = (yes) => async () => {
    setDeciding(true);
    try {
      if (toStart) await (yes ? approveAttempt(current.id) : rejectAttempt(current.id));
      else if (request) await answerProviderRequest(current.id, request.request_id, yes ? 'allow' : 'deny', yes ? { confirm: true } : undefined);
      toast(toStart
        ? (yes ? 'Aprobado. El intento empieza ahora.' : 'Rechazado. El intento no empezará.')
        : (yes ? 'Permiso concedido. El agente sigue trabajando.' : 'Permiso rechazado. El intento queda en pausa.'), { tone: yes ? 'ok' : 'error', ms: 3600 });
      setOpen(false);
    } catch (e) {
      toast(String(e?.message || e).replace(/^[a-z_]+:\s*/, ''), { tone: 'error' });
    } finally {
      setDeciding(false);
    }
  };

  return (
    <div
      ref={(el) => registerNode(task.id, el)}
      className={`x-mnode ${on ? 'on' : ''}`}
      data-arrastrando={dragging ? '' : undefined}
      style={{ left: pos.x, top: pos.y }}
      onPointerDown={(e) => onPointerDown(e, task.id)}
    >
      <div className="x-mnb">
        <div className="x-mnh">
          <StatusLabel status={look.icon}>{label}</StatusLabel>
          <span className="x-vacio" />
          <button type="button" className="x-ib x-mib" aria-label="Abrir el intento" title="Abrir el intento" onClick={() => onOpen(task)}><Icono nombre="externo" size={15} /></button>
        </div>
        <b className="x-mnt">{task.title}</b>
        {asks && (
          <>
            <div className="x-mexp" data-open={open ? '' : undefined}>
              <div>
                <div className="x-msum">
                  <span className="x-mst">{toStart ? 'Aprobación para empezar' : signal?.severity === 'high' || signal?.severity === 'critical' ? 'Permiso · riesgo alto' : 'Permiso · riesgo bajo'}</span>
                  <span>{request ? request.summary || request.subject : 'Necesita tu visto bueno para empezar.'}</span>
                  <span className="ade-actions">
                    <ActionButton className="x-btn x-pri x-sm" disabled={deciding} onClick={decide(true)}>{toStart ? 'Aprobar' : 'Permitir'}</ActionButton>
                    <ActionButton className="x-btn x-gho x-sm" disabled={deciding} onClick={decide(false)}>Rechazar</ActionButton>
                  </span>
                </div>
              </div>
            </div>
            <button type="button" className="x-mver" data-abierto={open ? '' : undefined} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              <Icono nombre="abajo" size={14} />{open ? 'Ocultar' : 'Ver qué necesita'}
            </button>
          </>
        )}
      </div>
      {list.length > 0 && (
        <div className="x-mnf">
          <span className="x-mlgs">{providers.map((p) => <span key={p} className="x-mlg"><ProviderMark provider={p} size={13} /></span>)}</span>
          <span className="x-mnm">{providers.map((p, i) => <span key={p}>{i > 0 ? ' · ' : ''}{agentName(p)}</span>)}</span>
          <span className="x-vacio" />
          {elapsed && <span>{elapsed}</span>}
          {add !== null && <span className="x-add">+{add}</span>}
          {del !== null && <span className="x-del">−{del}</span>}
        </div>
      )}
    </div>
  );
}

export function AdeMap({ projectId, selectedTaskId, active, onOpenTask }) {
  const list = useCoreQuery('task_list_v2', { project_id: projectId }, { enabled: active && Boolean(projectId), pollMs: 10000 });
  const att = useCoreQuery('attention_list', { project_id: projectId }, { enabled: active && Boolean(projectId), pollMs: 10000 });
  const tasks = useMemo(() => (list.data?.items ?? []).filter((t) => t.attempt_count > 0), [list.data]);
  const attentionByTask = useMemo(() => {
    const map = new Map();
    for (const item of att.data?.items ?? []) {
      const id = item.target_kind === 'attempt' ? taskIdOfAttempt(item.target_id) : item.target_id;
      map.set(id, [...(map.get(id) ?? []), item]);
    }
    return map;
  }, [att.data]);
  const viewRef = useRef(null);
  const nodes = useRef(new Map());
  const [sizes, setSizes] = useState({});
  const [view, setView] = useState({ w: 0, h: 0 });
  const [saved, setSaved] = useState(() => readSaved(projectId));
  const [files, setFiles] = useState({});
  const [edges, setEdges] = useState('');
  const [drag, setDrag] = useState(null); // { id, x, y } mientras se arrastra una tarjeta
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const gesture = useRef(null);

  useEffect(() => { setSaved(readSaved(projectId)); setPan({ x: 0, y: 0 }); }, [projectId]);

  const deps = useMemo(() => anchors(tasks), [tasks]);
  const heights = useMemo(() => Object.fromEntries(Object.entries(sizes).map(([id, s]) => [id, s.h])), [sizes]);
  const auto = useMemo(() => autoLayout(tasks, heights, deps), [tasks, heights, deps]);

  // Dónde se dibuja cada tarjeta: donde la dejó el usuario (o la de dependencias), apartada de las demás.
  const placed = useMemo(() => {
    const wanted = {};
    for (const t of tasks) wanted[t.id] = saved[t.id] ?? auto[t.id] ?? { x: COL[0], y: 40 };
    if (drag) wanted[drag.id] = { x: drag.x, y: drag.y };
    return separate(wanted, sizes, drag?.id ?? null);
  }, [tasks, saved, auto, sizes, drag]);
  const area = useMemo(() => bounds(placed, sizes), [placed, sizes]);
  const shownPan = useMemo(() => clampPan(pan, area, view), [pan, area, view]);

  const registerNode = useCallback((id, el) => { if (el) nodes.current.set(id, el); else nodes.current.delete(id); }, []);
  const onFiles = useCallback((id, paths) => setFiles((cur) => (cur[id]?.join('\n') === paths.join('\n') ? cur : { ...cur, [id]: paths })), []);

  // Tamaños de verdad, también mientras «Ver qué necesita» se despliega, para apartar a tiempo.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const next = {};
      nodes.current.forEach((el, id) => { next[id] = { w: el.offsetWidth, h: el.offsetHeight }; });
      setSizes((cur) => (Object.keys(next).length === Object.keys(cur).length && Object.keys(next).every((id) => cur[id]?.w === next[id].w && cur[id]?.h === next[id].h) ? cur : next));
      const v = viewRef.current;
      if (v) setView((cur) => (cur.w === v.clientWidth && cur.h === v.clientHeight ? cur : { w: v.clientWidth, h: v.clientHeight }));
    };
    const ro = new ResizeObserver(measure);
    nodes.current.forEach((el) => ro.observe(el));
    if (viewRef.current) ro.observe(viewRef.current);
    measure();
    return () => ro.disconnect();
  }, [tasks]);

  // Las aristas: dependencias (principal → hija) y archivos compartidos entre dos tareas.
  const pairs = useMemo(() => {
    const out = [];
    for (const [child, parent] of deps) out.push([parent, child, 'dep']);
    const ids = Object.keys(files);
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        if (files[ids[i]].some((p) => files[ids[j]].includes(p))) out.push([ids[i], ids[j], 'conf']);
      }
    }
    return out;
  }, [deps, files]);
  const shared = useMemo(() => {
    const conf = pairs.find((p) => p[2] === 'conf');
    if (!conf) return null;
    const path = files[conf[0]].find((p) => files[conf[1]].includes(p));
    const title = (id) => tasks.find((t) => t.id === id)?.title;
    return { a: title(conf[0]), b: title(conf[1]), file: path.split('/').pop() };
  }, [pairs, files, tasks]);

  const draw = useCallback(() => {
    const box = (id) => { const el = nodes.current.get(id); return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null; };
    let svg = '';
    for (const [from, to, kind] of pairs) {
      const a = box(from); const b = box(to);
      if (!a || !b) continue;
      const [d, x2, y2] = route(a, b);
      svg += kind === 'dep'
        ? `<path d="${d}" fill="none" stroke="var(--ink-faint)" stroke-width="1.5"></path><circle cx="${x2}" cy="${y2}" r="3.5" fill="var(--ink-faint)"></circle>`
        : `<path d="${d}" fill="none" stroke="var(--warn)" stroke-width="2" stroke-dasharray="6 5"></path>`;
    }
    setEdges((cur) => (cur === svg ? cur : svg));
  }, [pairs]);

  // Las tarjetas apartadas se deslizan (.3 s): las líneas las siguen cuadro a cuadro mientras tanto.
  useLayoutEffect(() => {
    draw();
    let frame = 0;
    const until = performance.now() + 360;
    const step = () => { draw(); if (performance.now() < until) frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [draw, placed]);

  const onCardDown = (e, id) => {
    if (e.button > 0 || e.target.closest('button')) return;
    const p = placed[id];
    if (!p) return;
    gesture.current = { kind: 'card', id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y };
    try { viewRef.current.setPointerCapture(e.pointerId); } catch { /* el navegador no lo admite */ }
    e.preventDefault();
    e.stopPropagation();
  };
  const onBoardDown = (e) => {
    if (e.button > 0 || e.target.closest('.x-mnode, button, .ade-map-warn')) return;
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: shownPan.x, oy: shownPan.y };
    viewRef.current.setAttribute('data-moviendo', '');
    try { viewRef.current.setPointerCapture(e.pointerId); } catch { /* el navegador no lo admite */ }
    e.preventDefault();
  };
  const onPointerMove = (e) => {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (g.kind === 'pan') setPan({ x: g.ox + dx, y: g.oy + dy });
    else setDrag({ id: g.id, x: Math.round(Math.max(MAP_EDGE, g.ox + dx)), y: Math.round(Math.max(MAP_EDGE, g.oy + dy)) });
  };
  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    viewRef.current?.removeAttribute('data-moviendo');
    if (!g) return;
    if (g.kind === 'pan') { setPan(shownPan); return; }
    if (!drag) return;
    // Se guarda lo que se ve: la tarjeta soltada y las que apartó.
    const next = { ...saved };
    for (const t of tasks) next[t.id] = placed[t.id];
    setDrag(null);
    setSaved(next);
    save(projectId, next);
  };
  const onWheel = (e) => {
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
    setPan(clampPan({ x: shownPan.x - dx, y: shownPan.y - dy }, area, view));
  };
  const reorder = () => {
    setSaved({});
    setPan({ x: 0, y: 0 });
    try { localStorage.removeItem(key(projectId)); } catch { /* sin almacenamiento */ }
    toast('Listo. Tarjetas ordenadas por dependencias.');
  };
  const fit = () => setPan(clampPan({ x: 40 - area.x0, y: 40 - area.y0 }, area, view));
  const outside = area.x1 + shownPan.x > view.w || area.y1 + shownPan.y > view.h || area.x0 + shownPan.x < 0 || area.y0 + shownPan.y < 0;

  return (
    <div className="ade-map">
      <div
        ref={viewRef}
        className="ade-map-canvas"
        style={{ backgroundPosition: `${shownPan.x}px ${shownPan.y}px` }}
        onPointerDown={onBoardDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <div className="ade-map-world" style={{ transform: `translate(${shownPan.x}px, ${shownPan.y}px)` }}>
          <svg className="ade-map-edges" aria-hidden="true" width={area.x1 + 80} height={area.y1 + 80} dangerouslySetInnerHTML={{ __html: edges }} />
          {tasks.map((task) => (
            <Node
              key={task.id}
              task={task}
              attention={attentionByTask.get(task.id)}
              pos={placed[task.id]}
              on={task.id === selectedTaskId}
              dragging={drag?.id === task.id}
              registerNode={registerNode}
              onFiles={onFiles}
              onOpen={onOpenTask}
              onPointerDown={onCardDown}
            />
          ))}
        </div>
        {list.status === 'loading' && <p className="x-dock-note">Dibujando el mapa…</p>}
        {list.data && tasks.length === 0 && <p className="x-dock-note">Aún no hay tareas con intentos en este proyecto. Cuando lances una, aparecerá aquí.</p>}
        {shared && (
          <div className="c-aviso c-aviso--warn ade-map-warn">
            <span className="ic"><Icono nombre="alerta" size={18} /></span>
            <span>{shared.a} y {shared.b} cambian <span className="x-icode">{shared.file}</span></span>
          </div>
        )}
      </div>
      <div className="ade-map-legend">
        <span><i className="ade-map-dep" />Depende de</span>
        <span><i className="ade-map-conf" />Tocan los mismos archivos</span>
        <span className="x-vacio" />
        <span className="ade-map-hint">Arrastra las tarjetas o el fondo</span>
        {outside && <button type="button" className="x-btn x-gho x-sm" onClick={fit}><Icono nombre="expandir" size={14} />Ver todo</button>}
        <button type="button" className="x-btn x-gho x-sm" onClick={reorder}><Icono nombre="cuadricula" size={14} />Ordenar</button>
      </div>
    </div>
  );
}
