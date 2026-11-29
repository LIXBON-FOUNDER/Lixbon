// OrchestratorPage.jsx — Ajustes → Orquestador (experimental). Aquí se activa,
// se asigna proveedor, modelo y esfuerzo a cada rol del equipo (el coordinador lanza hijas
// por rol y no puede cambiarlos) y se elige qué se notifica.
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useOrchStore } from '../../../store/orchStore';
import { Switch } from '../../../components/Switch';

import { PageHead, SectionHead } from '../SettingsParts';
import { RolesSettings, useProviders } from '../../../orch/providers/RolesSettings';
import { listProviders } from '../../../orch/providers/providersContract';

function SkillRow({ a, onInstall, onRemove }) {
  const state = a.installed ? (a.outdated ? 'Desactualizada' : 'Instalada') : 'Sin instalar';
  return (
    <div className="srow">
      <div className="srow__text">
        <span className="srow__label">{a.label} <span className={`orch__pill ${a.installed && !a.outdated ? 'is-ok' : 'is-warn'}`}>{state}</span></span>
        <span className="mono srow__tools" title={a.path}>{a.installed ? a.path : a.bin || 'Listo para instalar'}</span>
      </div>
      <div className="ssec__actions">
        {a.installed && !a.outdated && <button className="lk" onClick={onRemove}>Quitar</button>}
        {(!a.installed || a.outdated) && <button className="lk is-accent" onClick={onInstall}>{a.outdated ? 'Actualizar' : 'Instalar'}</button>}
      </div>
    </div>
  );
}

/** Agentes instalados y sus modelos (la consulta a cada CLI tarda; Rust la cachea). */
function useTeam(enabled) {
  const [agents, setAgents] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = async (refresh = false) => {
    setLoading(true);
    try {
      const res = await invoke('orch_call', { cmd: 'agents', args: { refresh } });
      setAgents(res.agents || []);
    } catch { setAgents([]); }
    setLoading(false);
  };
  useEffect(() => { if (enabled) load(); }, [enabled]);
  return { agents, loading, load };
}

function Team({ enabled, team }) {
  const { agents, loading, load } = team;

  return (
    <section className="ssec rise rise--2">
      <SectionHead
        label="Agentes instalados"
        hint="Los CLI que Lixbon puede lanzar y sus modelos."
      >
        {enabled && <button className="lk" disabled={loading} onClick={() => load(true)}>Actualizar</button>}
      </SectionHead>
      <div className="ssec ssec--card ssec--rows">
        {!enabled && <span className="srow__hint">Activa el ADE para verlos.</span>}
        {enabled && agents === null && <span className="srow__hint">Consultando a cada agente…</span>}
        {enabled && agents?.length === 0 && <span className="srow__hint">No encontramos ningún agente compatible (Claude Code, Codex, Gemini).</span>}
        {enabled && <span className="srow__hint">En Windows, Cursor y OpenCode pueden coordinar, pero aún no trabajar como agentes hijos.</span>}
        {agents?.map((a) => (
          <div key={a.id} className="srow">
            <div className="srow__text">
              <span className="srow__label">{a.label}</span>
              <span className="srow__hint">{a.strengths}</span>
              <span className="mono srow__tools" title={a.models.map((m) => m.id).join(', ')}>
                {a.models.length ? `${a.models.length} modelo${a.models.length === 1 ? '' : 's'}: ${a.models.slice(0, 6).map((m) => m.id).join(', ')}${a.models.length > 6 ? '…' : ''}` : 'No publica su lista de modelos'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function OrchestratorPage() {
  const { snap, saveWarnings, agents, init, loadAgents, saveSettings, installSkill, uninstallSkill } = useOrchStore();
  const settings = snap?.settings;
  const team = useTeam(!!settings?.enabled);
  const { providers } = useProviders(listProviders);

  useEffect(() => { init(); loadAgents(); }, [init, loadAgents]);
  useEffect(() => { if (settings?.enabled) loadAgents(); }, [settings?.enabled, loadAgents]);

  if (!settings) return <div className="spage"><span className="srow__hint">Cargando…</span></div>;

  const detected = (agents ?? []).filter((a) => a.detected);
  const pending = detected.filter((a) => !a.installed || a.outdated);

  return (
    <div className="spage">
      <PageHead title={<>ADE <span className="orch__pill is-warn spage__tag">Experimental</span></>} sub="Varios agentes trabajan a la vez y tú decides qué se integra" />

      <section className="ssec rise rise--1">
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Activar el ADE</span>
              <span className={`srow__hint ${settings.enabled && !snap.lxo_exists ? 'is-warn' : ''}`}>
                {settings.enabled
                  ? (snap.lxo_exists ? 'Activo. /orquestar y /adversary ya están en tus agentes.' : 'Activo, pero falta lxo junto a Lixbon. Reinstala la app.')
                  : 'Instala /orquestar y /adversary en tus agentes.'}
              </span>
            </div>
            <Switch checked={!!settings.enabled} onChange={async (v) => { await saveSettings({ enabled: v }); loadAgents(); }} label="Activar el ADE" />
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label mono">/orquestar &lt;objetivo&gt;</span>
              <span className="srow__hint">En el chat: reparte el trabajo entre agentes y te cuenta el resultado.</span>
            </div>
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label mono">/adversary &lt;qué revisar&gt;</span>
              <span className="srow__hint">Un agente busca cómo romper lo hecho. Quien lo hizo corrige o lo justifica.</span>
            </div>
          </div>
        </div>
      </section>

      <RolesSettings roles={snap.roles || []} settings={settings} providers={providers} onSave={saveSettings} saveWarnings={saveWarnings} />

      <Team enabled={!!settings.enabled} team={team} />

      <section className="ssec rise rise--3">
        <SectionHead
          label="Skills /orquestar y /adversary"
          hint="Se instalan juntas en cada agente."
        >
          {pending.length > 0 && <button className="lk is-accent" onClick={() => installSkill(pending.map((a) => a.id))}>Instalar en todos ({pending.length})</button>}
        </SectionHead>
        <div className="ssec ssec--card ssec--rows">
          {detected.length === 0 && <span className="srow__hint">No encontramos agentes en este equipo.</span>}
          {detected.map((a) => (
            <SkillRow key={a.id} a={a} onInstall={() => installSkill([a.id])} onRemove={() => uninstallSkill([a.id])} />
          ))}
        </div>
      </section>

      <section className="ssec rise rise--3">
        <SectionHead label="Notificaciones" hint="Avisos mientras trabajan los agentes." />
        <div className="ssec ssec--card ssec--rows">
          {[
            ['notify_phases', 'Fase terminada', 'Cuando un agente cierra una fase.'],
            ['notify_done', 'Tarea entregada o cerrada', 'Cuando un agente entrega o se cierra su terminal.'],
            ['notify_questions', 'Preguntas', 'Cuando un agente espera una decisión.'],
          ].map(([key, label, hint]) => (
            <div key={key} className="srow">
              <div className="srow__text">
                <span className="srow__label">{label}</span>
                <span className="srow__hint">{hint}</span>
              </div>
              <Switch checked={!!settings[key]} onChange={(v) => saveSettings({ [key]: v })} label={label} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
