// AgentPage.jsx — Ajustes → Agente y permisos: modo con el que empieza cada
// conversación, un preajuste de autonomía, el permiso por tipo de herramienta
// y los comandos que se ejecutan sin preguntar.
import { useChatStore } from '../../../store/chatStore';
import { LIXBON_MODES, applyLixbonMode, lixbonModeOf } from '../../../chat/composerModes';
import { useMcpStore } from '../../../store/mcpStore';
import { Segmented } from '../../../components/Segmented';

import { PageHead, SectionHead } from '../SettingsParts';
import { CommandAllowlist } from '../CommandAllowlist';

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
  const {
    chatMode, autoApprove, autoRunCommands,
    toolPolicy, setToolPolicy, commandAllowlist, setCommandAllowlist,
  } = useChatStore();
  const mode = lixbonModeOf({ chatMode, autoApprove, autoRunCommands });
  const mainModes = LIXBON_MODES.filter((m) => ['preguntar', 'editar', 'autonomo'].includes(m.id));
  const mcpTools = useMcpStore((s) => s.agentTools().length);
  const preset = Object.entries(PRESETS).find(([, p]) => Object.keys(p).every((k) => p[k] === toolPolicy[k]))?.[0] || 'custom';
  const applyPreset = (id) => Object.entries(PRESETS[id]).forEach(([k, v]) => setToolPolicy(k, v));

  return (
    <div className="spage">
      <PageHead title="Permisos" sub="Qué puede hacer el agente sin preguntarte. Vale para el modo Agente, el editor y el ADE." />

      <section className="ssec rise rise--1">
        <SectionHead label="Comportamiento" />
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
          <div className="srow">
            <div className="srow__text">
              <span className="srow__label">Autonomía</span>
              <span className="srow__hint">{PRESET_HINT[preset]}</span>
            </div>
            <Segmented
              width={96}
              value={preset}
              onChange={applyPreset}
              options={[{ value: 'careful', label: 'Cauteloso' }, { value: 'balanced', label: 'Equilibrado' }, { value: 'auto', label: 'Autónomo' }]}
            />
          </div>
        </div>
      </section>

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

      <CommandAllowlist list={commandAllowlist} onChange={setCommandAllowlist} commandPolicy={toolPolicy.command || 'ask'} />
    </div>
  );
}
