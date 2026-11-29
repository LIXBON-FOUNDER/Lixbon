// AdeNewWork.jsx — «Nueva tarea» y «Nuevo intento» del ADE (tablero «ADE · Nuevo intento»):
// qué tiene que conseguir, el agente y su modelo, la autonomía (Preguntar · Editar · Autónomo) y
// el contexto que recibe. Crear no lanza nada: el intento nace esperando tu aprobación. Solo se
// ofrecen los agentes que el Core dice que pueden arrancar (`provider_capabilities`).
import { useRef, useState } from 'react';
import { Icono } from '@lixbon/icons';
import { createTaskWithAttempt, createTaskOnly, describeCommandError, forkAttempt, newRequestId } from './attemptCommands';
import { useProviderCapabilities } from './useProviderCapabilities';
import { ProviderMark } from '../orch/agent/ProviderMark';
import { agentName, attemptLetter } from './adeView';

const startable = (provider) => provider?.matrix?.capabilities?.start?.state === 'available';
const AUTONOMY = [
  { id: 'explorar', label: 'Preguntar' },
  { id: 'proponer', label: 'Editar' },
  { id: 'delegar_con_revision', label: 'Autónomo' },
];

/**
 * `task` y `fromAttempt` presentes: nuevo intento sobre esa tarea (bifurca desde el intento actual con su contexto).
 * Sin ellos: tarea nueva en `projectId`, con su primer intento (o sola, si no hay agente que pueda arrancar).
 */
export function AdeNewWork({ projectId, projectName, task = null, fromAttempt = null, active, onCancel, onCreated }) {
  const isAttempt = Boolean(task && fromAttempt);
  const { snapshot, unsupported } = useProviderCapabilities({ enabled: active });
  const providers = (snapshot?.providers ?? []).filter(startable);
  const [goal, setGoal] = useState('');
  const [title, setTitle] = useState('');
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [profile, setProfile] = useState('proponer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const requestId = useRef(null);
  const chosen = providers.some((p) => p.id === provider) ? provider : providers[0]?.id ?? '';
  const ready = !busy && goal.trim() !== '' && (isAttempt || title.trim() !== '');

  const submit = async (event) => {
    event.preventDefault();
    if (!ready) return;
    const signature = JSON.stringify([isAttempt, title.trim(), goal.trim(), chosen, model.trim(), profile]);
    if (!requestId.current || requestId.current.signature !== signature) requestId.current = { id: newRequestId(), signature };
    setBusy(true);
    setError(null);
    try {
      let created;
      if (isAttempt) {
        created = await forkAttempt({ requestId: requestId.current.id, sourceAttemptId: fromAttempt.id, provider: chosen, model, title: goal.trim() });
      } else if (chosen) {
        created = await createTaskWithAttempt({ requestId: requestId.current.id, projectId, title: title.trim(), objective: title.trim(), spec: goal.trim(), attempt: { provider: chosen, profile, model, effort: '' } });
      } else {
        created = await createTaskOnly({ requestId: requestId.current.id, projectId, title: title.trim(), objective: title.trim(), spec: goal.trim() });
      }
      requestId.current = null;
      onCreated({ projectId, taskId: created.task_id, attemptId: created.attempt_id ?? null });
    } catch (failure) {
      setError(describeCommandError(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ade-new" onSubmit={submit}>
      <div className="ade-new-in">
        <div className="ade-new-h">
          <span className="ds-cap">{isAttempt ? task.title : projectName}</span>
          <b className="ade-h1 ade-h1--lg">{isAttempt ? 'Nuevo intento' : 'Nueva tarea'}</b>
        </div>
        {!isAttempt && (
          <div className="c-field">
            <label htmlFor="ade-new-title">Título</label>
            <input id="ade-new-title" className="c-in" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Runtime de agentes" autoFocus />
          </div>
        )}
        <div className="c-field">
          <label htmlFor="ade-new-goal">Qué tiene que conseguir</label>
          <textarea id="ade-new-goal" className="c-ta ade-new-ta" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Termina el gestor de worktrees con ProjectLocation; nada de rutas absolutas" autoFocus={isAttempt} />
        </div>
        <div className="ade-new-grid">
          <div className="c-field">
            <label htmlFor="ade-new-agent">Agente</label>
            <span className="c-in c-sel ade-new-sel">
              {chosen && <ProviderMark provider={chosen} size={16} />}
              <select id="ade-new-agent" value={chosen} onChange={(e) => setProvider(e.target.value)} disabled={!providers.length}>
                {providers.map((p) => <option key={p.id} value={p.id}>{agentName(p.id)}</option>)}
                {!providers.length && <option value="">{unsupported ? 'Este Core no informa de los agentes' : snapshot ? 'Ningún agente puede arrancar ahora' : 'Comprobando los agentes…'}</option>}
              </select>
              <Icono nombre="abajo" size={15} />
            </span>
          </div>
          <div className="c-field">
            <label htmlFor="ade-new-model">Modelo</label>
            <input id="ade-new-model" className="c-in" value={model} onChange={(e) => setModel(e.target.value)} placeholder="El de siempre" />
          </div>
        </div>
        {!isAttempt && (
          <div className="c-field">
            <label id="ade-new-aut">Autonomía</label>
            <span className="c-seg ade-seg ade-self-start" role="radiogroup" aria-labelledby="ade-new-aut">
              {AUTONOMY.map((a) => <button key={a.id} type="button" role="radio" aria-checked={profile === a.id} className={profile === a.id ? 'on' : ''} onClick={() => setProfile(a.id)}>{a.label}</button>)}
            </span>
          </div>
        )}
        <div className="c-field">
          <label>Contexto</label>
          <div className="ade-chips">
            <span className="c-chipf"><Icono nombre="archivo" size={14} />{isAttempt ? 'Objetivo de la tarea' : 'Lo que escribas arriba'}</span>
            {isAttempt && <span className="c-chipf"><ProviderMark provider={fromAttempt.provider} size={14} />Resumen del intento {attemptLetter(fromAttempt.n)}</span>}
            {isAttempt && <span className="c-chipf"><Icono nombre="dividir" size={14} />Cambios del intento {attemptLetter(fromAttempt.n)}</span>}
          </div>
        </div>
        <span className="ds-cap">Crear no lanza nada: el intento empieza cuando lo apruebes, en su propio worktree.</span>
        {error && <div className="c-aviso c-aviso--err" role="alert"><span className="ic"><Icono nombre="alerta" size={18} /></span><span>{error.message}</span></div>}
        <div className="ade-new-f">
          <button type="button" className="x-btn x-gho" onClick={onCancel}>Cancelar</button>
          <button type="submit" className="x-btn x-pri" disabled={!ready && !busy} aria-busy={busy || undefined}>{isAttempt ? 'Lanzar intento' : chosen ? 'Crear la tarea' : 'Crear solo la tarea'}</button>
        </div>
      </div>
    </form>
  );
}
