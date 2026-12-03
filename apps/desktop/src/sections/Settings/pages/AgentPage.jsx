// AgentPage.jsx — Ajustes → Agente y permisos: modo con el que empieza cada
// conversación, un preajuste de autonomía, el permiso por tipo de herramienta
// y los comandos que se ejecutan sin preguntar.
import { useChatStore } from '../../../store/chatStore';
import { LIXBON_MODES, applyLixbonMode, lixbonModeOf } from '../../../chat/composerModes';
import { useMcpStore } from '../../../store/mcpStore';
import { Segmented } from '../../../components/Segmented';

import { PageHead, SectionHead } from '../SettingsParts';
import { CommandAllowlist } from '../CommandAllowlist';
import { useAppStore } from '../../../store/appStore';
import { projectCommands, useProjectCommands } from '../../../store/projectCommands';
import { useEffect, useRef, useState } from 'react';
import { isNeverAutoCommand } from '../../../lib/agentProtocol';

const ALWAYS_ASK_EXAMPLES = ['rm -rf', 'curl'].filter(isNeverAutoCommand);

const CATEGORIES = [
  { id: 'read', label: 'Leer y buscar', hint: 'Archivos, búsquedas y estructura del código.', tools: 'read_file · list_files · find_files · search · outline' },
  { id: 'edit', label: 'Editar archivos', hint: 'Crear y modificar. Todo se puede deshacer.', tools: 'edit_file · write_file · multi_edit · rename_file' },
  { id: 'delete', label: 'Borrar archivos', hint: 'Se puede deshacer desde el chat, pero conviene verlo.', tools: 'delete_file' },
  { id: 'command', label: 'Ejecutar comandos', hint: 'En Preguntar, los de la lista de abajo no preguntan.', tools: 'run_command' },
  { id: 'web', label: 'Web', hint: 'Descargar páginas y buscar en internet.', tools: 'fetch_url · web_search' },
  { id: 'mcp', label: 'Servidores MCP', hint: 'Herramientas de tus servidores MCP.', tools: null },
];

const PRESETS = {
  careful: { read: 'allow', edit: 'ask', delete: 'ask', command: 'ask', web: 'ask', mcp: 'ask' },
  balanced: { read: 'allow', edit: 'allow', delete: 'ask', command: 'ask', web: 'allow', mcp: 'ask' },
  auto: { read: 'allow', edit: 'allow', delete: 'allow', command: 'allow', web: 'allow', mcp: 'allow' },
};

const PRESET_HINT = {
  careful: 'Solo lee sin preguntar.',
  balanced: 'Pregunta antes de borrar, ejecutar o usar MCP.',
  auto: 'No pregunta, salvo los comandos peligrosos.',
  custom: 'Personalizado herramienta a herramienta.',
};

// Lo que pide permiso siempre, en cualquier modo (CMD_NEVER_AUTO_RE en lib/agentProtocol.js).
const ALWAYS_ASK = ['rm', 'curl', 'npx', 'instalar paquetes'];

const POLICY_OPTIONS = [
  { value: 'allow', label: 'Permitir' },
  { value: 'ask', label: 'Preguntar' },
  { value: 'never', label: 'Nunca', tone: 'danger' },
];

export function AgentPage() {
  const [commandsOpen, setCommandsOpen] = useState(false);
  const commandsRef = useRef(null);
  useEffect(() => { if (commandsOpen) commandsRef.current?.querySelector('.allow__add input')?.focus(); }, [commandsOpen]);
  const root = useAppStore((state) => state.workspaceRoot);
  const projects = useProjectCommands((state) => state.projects);
  const removeCommand = useProjectCommands((state) => state.remove);
  const savedCommands = projectCommands(root, projects);
  const {
    chatMode, autoApprove, autoRunCommands,
    toolPolicy, setToolPolicy, commandAllowlist, setCommandAllowlist,
  } = useChatStore();
  const mode = lixbonModeOf({ chatMode, autoApprove, autoRunCommands });
  const mainModes = LIXBON_MODES.filter((m) => ['preguntar', 'editar', 'autonomo'].includes(m.id));
  const mcpTools = useMcpStore((s) => s.agentTools().length);
  const preset = Object.entries(PRESETS).find(([, p]) => Object.keys(p).every((k) => p[k] === toolPolicy[k]))?.[0] || 'custom';
  const applyPreset = (id) => Object.entries(PRESETS[id]).forEach(([k, v]) => setToolPolicy(k, v));
  const visibleCommands = [...new Set([...savedCommands, ...commandAllowlist])];

  return (
    <div className="spage">
      <PageHead title="Permisos" sub="Qué puede hacer el agente sin preguntarte. Vale para el modo Agente, el editor y el ADE." />

      <section className="ssec rise rise--1">
        <div className="ssec ssec--card ssec--rows">
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Modo por defecto</span>
              <span className="srow__hint">{mainModes.find((m) => m.id === mode)?.desc ?? 'Con qué empieza cada conversación'}</span>
            </div>
            <Segmented width={96} value={mode} onChange={applyLixbonMode} options={mainModes.map((m) => ({ value: m.id, label: m.label }))} />
          </div>
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Siempre con permiso</span>
              <span className="srow__hint">En cualquier modo</span>
            </div>
            <div className="srow__chips">{ALWAYS_ASK.map((c) => <span key={c} className="c-chipf mono">{c}</span>)}</div>
          </div>
          <div className="srow agent-settings-row"><div className="srow__text"><span className="srow__label">Comandos permitidos</span><span className="srow__hint">{toolPolicy.command === 'ask' ? 'Se ejecutan sin pedir permiso' : toolPolicy.command === 'never' ? 'La ejecución de comandos está bloqueada' : 'La ejecución de comandos está permitida'}</span></div><div className="allow__chips">{visibleCommands.slice(0,2).map(command=><span className="allow__chip mono" key={command} title={savedCommands.includes(command) ? 'Comando exacto de este proyecto' : 'Prefijo de la lista del agente'}>{command}</span>)}{visibleCommands.length>2 && <button type="button" className="lk" onClick={()=>setCommandsOpen(true)}>+{visibleCommands.length-2}</button>}<button type="button" className="btn btn--ghost" onClick={()=>setCommandsOpen(true)}>Añadir comando</button></div></div>
          <div className="srow agent-settings-row"><div className="srow__text"><span className="srow__label">Siempre con permiso</span><span className="srow__hint">Te pregunta antes, en cualquier modo</span></div><div className="allow__chips">{ALWAYS_ASK_EXAMPLES.map(command=><span className="allow__chip mono" key={command}>{command}</span>)}</div></div>
          <div className="srow"><div className="srow__text"><span className="srow__label">Red</span><span className="srow__hint">Descargas y peticiones del agente</span></div><span className="srow__value">{{allow:'Permitida',ask:'Te pregunta antes',never:'Bloqueada'}[toolPolicy.web] || 'No informado'}</span></div>
          <div className="srow"><div className="srow__text"><span className="srow__label">Tope de gasto por tarea</span></div><span className="srow__value">No informado</span></div>
        </div>
      </section>

      <details className="agent-settings-details" ref={commandsRef} open={commandsOpen} onToggle={event=>setCommandsOpen(event.currentTarget.open)}><summary>Listas de comandos</summary><div className="agent-settings-details__body">
      <section className="ssec project-permissions">
        <SectionHead label="Siempre en este proyecto" hint={root ? 'Comandos exactos guardados desde las tarjetas de permiso. Puedes quitarlos aquí.' : 'Abre una carpeta para ver sus permisos.'} />
        <div className="allow__chips">
          {savedCommands.map((command) => <span className="allow__chip mono" key={command}>{command}<button className="allow__x" aria-label={`Quitar ${command} de este proyecto`} onClick={() => removeCommand(root, command)}>×</button></span>)}
          {root && !savedCommands.length && <span className="srow__hint">No hay permisos guardados para este proyecto.</span>}
        </div>
      </section>
      <CommandAllowlist list={commandAllowlist} onChange={setCommandAllowlist} commandPolicy={toolPolicy.command || 'ask'} />
      </div></details>
      <details className="agent-settings-details"><summary>Autonomía y permisos por herramienta</summary><div className="agent-settings-details__body">
      <div className="srow"><div className="srow__text"><span className="srow__label">Autonomía</span><span className="srow__hint">{PRESET_HINT[preset]}</span></div><Segmented width={96} value={preset} onChange={applyPreset} options={[{value:'careful',label:'Cauteloso'},{value:'balanced',label:'Equilibrado'},{value:'auto',label:'Autónomo'}]} /></div>
      <section className="ssec rise rise--2">
        <SectionHead label="Permisos por herramienta" hint="Cambiar uno vuelve personalizado el preajuste." />
        <div className="ssec ssec--card ssec--rows">
          {CATEGORIES.map((c) => (
            <div key={c.id} className="srow">
              <div className="srow__text">
                <span className="srow__label">{c.label}</span>
                <span className="srow__hint">{c.hint}</span>
                <span className="mono srow__tools">{c.tools ?? (mcpTools ? `${mcpTools} herramientas activas` : 'ninguna activa')}</span>
              </div>
              <Segmented size="sm" width={78} value={toolPolicy[c.id] || 'ask'} onChange={(v) => setToolPolicy(c.id, v)} options={POLICY_OPTIONS} />
            </div>
          ))}
        </div>
      </section>
      </div></details>

    </div>
  );
}
