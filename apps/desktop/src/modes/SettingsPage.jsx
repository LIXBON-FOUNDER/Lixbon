// SettingsPage.jsx — Ajustes (tableros «IDE · Ajustes rediseñados»): una ventana grande sobre el
// modo activo. A la izquierda el título, la búsqueda y las secciones por grupo, con el icono
// relleno en la activa, y abajo tu cuenta. A la derecha la sección en una lámina propia, sin
// líneas divisorias. Todo se resuelve aquí dentro: una sección puede abrir una subpágina (un
// servidor MCP, un mcp.json) con migas y «volver», y nada se abre detrás de la ventana.
// Esc vuelve de la subpágina y, si no hay, cierra. Con la ventana estrecha la navegación pasa a
// un selector encima de la sección.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useAppStore } from '../store/appStore';
import { Select } from '../components/Select';
import { ProfilePage } from '../sections/Settings/pages/ProfilePage';
import { UsagePage } from '../sections/Settings/pages/UsagePage';
import { AgentPage } from '../sections/Settings/pages/AgentPage';
import { EditorPage } from '../sections/Settings/pages/EditorPage';
import { AppearancePage } from '../sections/Settings/pages/AppearancePage';
import { ServerPage } from '../sections/Settings/pages/ServerPage';
import { OrchestratorPage } from '../sections/Settings/pages/OrchestratorPage';
import { McpPage } from '../sections/Settings/pages/McpPage';
import { McpServerPage, McpConfigPage } from '../sections/Settings/pages/McpSubPages';
import { SkillsPage } from '../sections/Settings/pages/SkillsPage';
import { GitPage } from '../sections/Settings/pages/GitPage';
import { MascotaPage } from '../sections/Settings/pages/MascotaPage';
import { Keybindings } from '../sections/Settings/Keybindings';
import { getAppVersion } from '../lib/tauri';
import { Icono } from '@lixbon/icons';

const IconAppearance = (props) => <Icono nombre="paleta" {...props} />;
const IconMcp = (props) => <Icono nombre="nodos" {...props} />;

const GROUPS = [
  { label: 'Cuenta', items: [
    { id: 'profile', label: 'Perfil', icon: 'usuario', keywords: 'perfil nombre foto api key claves sesion cerrar eliminar cuenta', Page: ProfilePage },
    { id: 'usage', label: 'Uso y límites', icon: 'grafica', keywords: 'uso consumo cupo sesion semana tokens plan', Page: UsagePage },
  ] },
  { label: 'Agentes', items: [
    { id: 'agent', label: 'Permisos', icon: 'escudo', keywords: 'agente permisos aprobar comandos permitidos allowlist herramientas autonomia modo', Page: AgentPage },
    { id: 'orch', label: 'ADE', icon: 'carriles', keywords: 'orquestador agentes coordinador hijos roles explorador implementador revisor skill lxo worktree experimental', Page: OrchestratorPage },
    { id: 'mcp', label: 'Integraciones', icon: 'apps', keywords: 'integraciones mcp servidores extensiones herramientas github postgres playwright importar claude cursor vscode', Page: McpPage },
    { id: 'skills', label: 'Skills', icon: 'skills', keywords: 'skills comandos catalogo instalar adversary marketing calificar version', Page: SkillsPage },
  ] },
  { label: 'Espacio de trabajo', items: [
    { id: 'editor', label: 'Apariencia y editor', icon: 'editor', keywords: 'apariencia tema claro oscuro interfaz tamaño zoom letra tipografia editor fuente tabulacion ajuste linea terminal shell', Page: EditorPage },
    { id: 'git', label: 'Git', icon: 'git', keywords: 'git commit mensaje conventional commits idioma generar claude lixbon', Page: GitPage },
    { id: 'keys', label: 'Atajos', icon: 'teclado', keywords: 'atajos teclado keybindings combinacion', Page: Keybindings },
    { id: 'mascota', label: 'Mascota', icon: 'mascota', keywords: 'mascota gael leya pixel animacion kart latigo aviso flotante dormir', Page: MascotaPage },
  ] },
  { label: 'Sistema', items: [
    { id: 'server', label: 'Conexión y versión', icon: 'servidor', keywords: 'servidor gateway url tunel actualizaciones version', Page: ServerPage },
  ] },
];
const SECTIONS = GROUPS.flatMap((g) => g.items);

/** Subpáginas: qué se ve y cómo se llama en las migas. */
const SUBPAGES = {
  'mcp-server': { title: (sub) => sub.name, render: (sub) => <McpServerPage name={sub.name} /> },
  'mcp-config': { title: (sub) => (sub.scope === 'usuario' ? 'Configuración global' : 'Configuración del proyecto'), render: (sub) => <McpConfigPage scope={sub.scope} /> },
};

export function SettingsPage() {
  const { settingsSection, setSettingsSection, settingsSub, settingsBack, closePage } = useWorkbenchStore();
  const user = useAppStore((s) => s.user);
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState('');
  const searchRef = useRef(null);
  const bodyRef = useRef(null);

  useEffect(() => { getAppVersion().then(setVersion).catch(() => {}); }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || document.querySelector('.confirm__overlay, .modal__overlay:not(.sm__overlay), .pop, .select__list')) return;
      if (e.key === 'Escape') {
        const wb = useWorkbenchStore.getState();
        if (wb.settingsSub) wb.settingsBack(); else wb.closePage();
      } else if (e.key === 'f' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GROUPS;
    return GROUPS
      .map((g) => ({ ...g, items: g.items.filter((s) => s.label.toLowerCase().includes(q) || s.keywords.includes(q)) }))
      .filter((g) => g.items.length);
  }, [query]);
  const current = SECTIONS.find((s) => s.id === settingsSection) || SECTIONS[0];
  const sub = settingsSub && SUBPAGES[settingsSub.kind] ? settingsSub : null;
  const Page = current.Page;
  const subKey = sub ? `${sub.kind}/${sub.name ?? sub.scope}` : '';

  // Cada página (o subpágina) empieza arriba.
  useEffect(() => { bodyRef.current?.scrollTo?.(0, 0); }, [current.id, subKey]);

  const name = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || user?.email || '';
  const plan = user?.plan_name || '';

  return (
    <div className="modal__overlay sm__overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) closePage(); }}>
      <div className="sm" role="dialog" aria-modal="true" aria-label="Ajustes">
        <aside className="sm__nav" aria-label="Secciones de ajustes">
          <h2 className="sm__title">Ajustes</h2>
          <label className="x-search sm__search">
            <Icono nombre="buscar" size={16} />
            <input ref={searchRef} value={query} placeholder="Buscar" aria-label="Buscar ajustes" onChange={(e) => setQuery(e.target.value)} />
            <kbd className="sm__kbd">Ctrl F</kbd>
          </label>
          <div className="sm__list">
            {groups.length === 0 && <span className="sm__empty">Nada con «{query}»</span>}
            {groups.map((g) => (
              <div key={g.label} className="sm__grp" role="group" aria-label={g.label}>
                <span className="sm__group">{g.label}</span>
                {g.items.map((s) => {
                  const on = s.id === current.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={`x-row sm__item ${on ? 'on' : ''}`}
                      onClick={() => setSettingsSection(s.id)}
                      aria-current={on ? 'page' : undefined}
                    >
                      <Icono nombre={s.icon} size={18} relleno={on} />
                      <span className="x-tx">{s.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <button type="button" className="sm__me" onClick={() => setSettingsSection('profile')}>
            <span className="sm__avatar" aria-hidden="true">{(name || 'L').slice(0, 1).toUpperCase()}</span>
            <span className="sm__metext">
              <b>{name || 'Tu cuenta'}</b>
              <span>{[plan, version && `Lixbon Desktop ${version}`].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        </aside>
        <section className="sm__page">
          <button type="button" className="c-ib c-ib--sq sm__close" onClick={closePage} title="Cerrar (Esc)" aria-label="Cerrar ajustes"><Icono nombre="cerrar" size={17} /></button>
          <div className="sm__pick">
            <Select
              className="select--fill"
              value={current.id}
              onChange={setSettingsSection}
              options={SECTIONS.map((x) => ({ value: x.id, label: x.label }))}
            />
          </div>
          <div className="sm__body" ref={bodyRef}>
            {sub && (
              <nav className="sm__crumb" aria-label="Estás en">
                <button type="button" className="sm__back" onClick={settingsBack} aria-label={`Volver a ${current.label}`} title="Volver (Esc)"><Icono nombre="anterior" size={16} /></button>
                <button type="button" className="lk" onClick={settingsBack}>{current.label}</button>
                <span aria-hidden="true">›</span>
                <b>{SUBPAGES[sub.kind].title(sub)}</b>
              </nav>
            )}
            <div className="settingsbody__inner" key={sub ? `${current.id}/${subKey}` : current.id}>
              {sub ? SUBPAGES[sub.kind].render(sub) : <Page />}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
