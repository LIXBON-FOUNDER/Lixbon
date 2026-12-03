// AdeCompare.jsx — pestaña «Comparar» del ADE (tablero «ADE · Comparar»): los intentos de una
// tarea lado a lado con sus pruebas, cambios, coste y lo que dijo cada agente; y, en el lateral
// «Cambios», los archivos que toca cada uno. Lee `attempt_compare` (2–4 intentos de la tarea).
import { useCoreQuery } from './useCoreQuery';
import { StatusLabel } from '../components/StatusIcon';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { FileIcon } from '../editor/FileIcon';
import { LogoMark } from '../components/Logo';
import { agentName, attemptLetter, known, shortDuration, statusLook, usd } from './adeView';

/** Una sugerencia sacada solo de datos comprobados: el intento terminado que más pruebas pasa. */
export function suggestBase(rows) {
  const done = rows.filter((r) => known(r.status) === 'done' || known(r.status)?.status === 'done');
  const scored = done
    .map((r) => ({ row: r, tests: known(r.tests) }))
    .filter((x) => x.tests && Number.isFinite(x.tests.total) && x.tests.total > 0);
  if (!scored.length) return null;
  scored.sort((a, b) => (b.tests.passed / b.tests.total) - (a.tests.passed / a.tests.total));
  const { row, tests } = scored[0];
  const letter = attemptLetter(row.n);
  const passes = tests.passed === tests.total ? 'pasa todas sus pruebas' : `pasa ${tests.passed} de ${tests.total} pruebas`;
  const text = done.length === 1 ? `${letter} es el único terminado y ${passes}` : `${letter} es la mejor base: ${passes}`;
  return { attemptId: row.attempt_id, letter, text };
}

/** Los intentos que se comparan: los cuatro más recientes de la tarea. */
export function useCompare(taskId, active) {
  const task = useCoreQuery('task_detail_v2', { task_id: taskId }, { enabled: active && Boolean(taskId), pollMs: 15000 });
  const attempts = [...(task.data?.task?.attempts ?? [])].sort((a, b) => a.n - b.n).slice(-4);
  const ids = attempts.map((a) => a.id);
  const compare = useCoreQuery('attempt_compare', { attempt_ids: ids }, { enabled: active && ids.length >= 2, pollMs: 15000 });
  return { task: task.data?.task ?? null, attempts, compare: compare.data ?? null, error: compare.error, ready: ids.length >= 2 };
}

function Card({ row, brief, onChoose }) {
  const detail = useCoreQuery('attempt_detail', { attempt_id: row.attempt_id }, { pollMs: 15000 });
  const status = known(row.status) ?? brief?.status;
  const look = statusLook(status);
  const files = known(row.changes.files);
  const add = known(row.changes.additions);
  const del = known(row.changes.deletions);
  const tests = known(row.tests);
  const timing = known(row.timing);
  const cost = detail.data?.attempt?.usage?.cost_usd;
  const summary = known(row.summary);
  const letter = attemptLetter(row.n);
  return (
    <div className={`x-carda ade-card ${row.is_current ? 'ade-card--cur' : ''}`}>
      <div className="ade-card-h">
        <ProviderMark provider={brief?.provider} size={18} />
        <b className="ade-card-t">{agentName(brief?.provider)}</b>
        <span className="x-att-l">{letter}</span>
        <span className="x-vacio" />
        <StatusLabel status={status === 'done' ? 'review' : look.icon}>{status === 'done' ? 'Para revisar' : look.line.charAt(0).toUpperCase() + look.line.slice(1)}</StatusLabel>
      </div>
      {tests !== null && typeof tests === 'object' && (
        <div className="ade-card-tests">
          <span className="ade-card-tests-l"><span>Pruebas</span><span className="ds-num">{tests.passed} de {tests.total}</span></span>
          <div className="x-bar"><i style={{ width: `${Math.round((tests.passed / Math.max(1, tests.total)) * 100)}%`, background: tests.passed === tests.total ? 'var(--ok)' : 'var(--warn)' }} /></div>
        </div>
      )}
      <div className="x-kv ade-card-kv">
        <span>Cambios</span>
        <span>{files === null ? 'sin datos' : <>{files} {files === 1 ? 'archivo' : 'archivos'} {add !== null && <span className="x-add">+{add}</span>} {del !== null && <span className="x-del">−{del}</span>}</>}</span>
        {(Number.isFinite(cost) || timing?.duration_ms) && (
          <>
            <span>Coste</span>
            <span className="ds-num">{[usd(cost), timing?.duration_ms ? shortDuration(timing.duration_ms) : null].filter(Boolean).join(' · ')}</span>
          </>
        )}
        {known(row.host) && <><span>Host</span><span>{known(row.host)}</span></>}
      </div>
      {summary && <span className="ade-p">{summary}</span>}
      <button type="button" className={`x-btn ${row.is_current ? 'x-pri' : ''} ade-self-start`} onClick={() => onChoose(row.attempt_id)}>Elegir {letter}</button>
    </div>
  );
}

export function AdeCompare({ taskId, active, onChoose }) {
  const { task, attempts, compare, error, ready } = useCompare(taskId, active);
  if (!taskId) return <div className="ade-center-note"><p className="x-dock-note">Elige una tarea con dos o más intentos para compararlos.</p></div>;
  if (task && !ready) return <div className="ade-center-note"><p className="x-dock-note">«{task.title}» tiene un solo intento. Lanza otro para compararlos.</p></div>;
  const rows = compare?.attempts ?? [];
  const tip = suggestBase(rows);
  return (
    <div className="ade-cmp">
      <div className="ade-cmp-h">
        <b className="ade-h1">{task?.title ?? ''}</b>
        <span className="ds-cap">{rows.length === 2 ? 'Dos intentos sobre el mismo objetivo' : `${rows.length} intentos sobre el mismo objetivo`}</span>
      </div>
      {error && !compare && <p className="x-dock-note">No se pudo comparar: {String(error).replace(/^[a-z_]+:\s*/, '')}</p>}
      {!compare && !error && <p className="x-dock-note">Comparando…</p>}
      <div className="ade-cmp-grid" style={{ gridTemplateColumns: `repeat(${Math.min(rows.length, 2)}, minmax(0, 1fr))` }}>
        {rows.map((row) => <Card key={row.attempt_id} row={row} brief={attempts.find((a) => a.id === row.attempt_id)} onChoose={onChoose} />)}
      </div>
      {tip && (
        <div className="c-aviso c-aviso--info ade-cmp-tip">
          <span className="ic"><LogoMark size={14} /></span>
          <span>Sugerencia: {tip.text}</span>
          <span className="a"><button type="button" className="x-btn x-sm" onClick={() => onChoose(tip.attemptId)}>Revisar {tip.letter}</button></span>
        </div>
      )}
    </div>
  );
}

/** Lateral «Cambios»: los archivos que tocan los intentos comparados y quién los toca. */
export function AdeChangesPane({ taskId, active }) {
  const { task, attempts, compare } = useCompare(taskId, active);
  const letters = new Map(attempts.map((a) => [a.id, attemptLetter(a.n)]));
  const files = new Map();
  for (const row of compare?.attempts ?? []) {
    for (const f of row.changes.list) {
      const prev = files.get(f.path) ?? { path: f.path, who: [], add: 0, del: 0 };
      prev.who.push(letters.get(row.attempt_id));
      prev.add = Math.max(prev.add, f.additions ?? 0);
      prev.del = Math.max(prev.del, f.deletions ?? 0);
      files.set(f.path, prev);
    }
  }
  const list = [...files.values()].sort((a, b) => b.who.length - a.who.length || a.path.localeCompare(b.path));
  const who = (w) => (w.length === 1 ? `solo ${w[0]}` : w.length === 2 ? `${w[0]} y ${w[1]}` : w.join(', '));
  return (
    <>
      <div className="x-ph"><span className="t">Cambios</span>{task && <span className="ds-cap ade-ph-cap">{task.title}</span>}</div>
      <div className="x-pane-scroll">
        {!taskId && <p className="x-dock-note">Elige una tarea para ver qué archivos cambian sus intentos.</p>}
        {taskId && list.length === 0 && <p className="x-dock-note">{compare ? 'Sus intentos aún no cambian archivos.' : 'Hace falta más de un intento para cruzar sus cambios.'}</p>}
        {list.length > 0 && <div className="x-lbl">{list.length === 1 ? '1 archivo cambiado' : `${list.length} archivos cambiados`} entre {(compare?.attempts?.length ?? 0) === 2 ? 'los dos' : 'los intentos'}</div>}
        {list.map((f) => (
          <div key={f.path} className="x-row ade-cmp-row" title={`${f.path} · ${who(f.who)}`}>
            <FileIcon name={f.path.split('/').pop()} size={18} />
            <span className="x-tx">{f.path.split('/').pop()}</span>
            <span className="ade-cmp-who">{who(f.who)}</span>
            <span className="x-r ds-num"><span className="x-add">+{f.add}</span> <span className="x-del">−{f.del}</span></span>
          </div>
        ))}
      </div>
    </>
  );
}
