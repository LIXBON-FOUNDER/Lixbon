// TeamButton.jsx — Lixbon Team en la barra del IDE: caras del equipo del
// repositorio abierto (se empareja `proyecto.github_repo` con el remoto de
// git), lo pendiente, y los accesos al panel acoplado y a la ventana de Team.
import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen, emitTo } from '@tauri-apps/api/event';
import { useTeamStore } from '../team/store/teamStore';
import { useIssuesStore } from '../team/store/issuesStore';
import { Casilla, Rombos } from '../team/ui/Marcas';
import { EVENTO_COMPONER } from '../team/lib/ide';
import { esCerrado, vencimiento } from '../team/lib/issues';
import { useAppStore } from '../store/appStore';
import { useGitStore } from '../store/gitStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { Avatar } from '../components/Avatar';
import { TeamMark } from '../components/Logo';
import { IconTeamPeople } from '../components/IdeIcons';
import { githubSlug } from '../lib/githubSlug';
import { estadoDef } from '../team/lib/presencia';
import { useChatHeads } from '../team/dock/chatHeadsStore';
import { useAcopladosStore } from '../team/store/acopladosStore';

export function TeamButton() {
  const { sesion, conexion, proyectos, usuario, noLeidos, error, hidratar, salir, invitar, abrirDirecto } = useTeamStore();
  const { serverUrl, apiKey, user } = useAppStore();
  const remoteUrl = useGitStore((s) => s.remoteUrl);
  const [open, setOpen] = useState(false);
  const [inviteValue, setInviteValue] = useState('');
  const [inviteMsg, setInviteMsg] = useState('');
  const [manualId, setManualId] = useState(null);
  const rootRef = useRef(null);

  useEffect(() => {
    if (apiKey) hidratar({ servidor: serverUrl, llave: apiKey, usuario: user });
    else salir();
  }, [apiKey, serverUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  // La ventana de Team manda texto al chat del IDE («Delegar al orquestador»,
  // «Abrir en el IDE»): se pasa al modo agente y se deja en la caja del chat.
  useEffect(() => {
    let quitar = null;
    listen(EVENTO_COMPONER, (e) => {
      const texto = e.payload?.texto;
      if (!texto) return;
      useWorkbenchStore.getState().setMode('agent');
      setTimeout(() => window.dispatchEvent(new CustomEvent('lixbon:compose', { detail: { text: texto } })), 120);
    }).then((f) => { quitar = f; }).catch(() => {});
    return () => quitar?.();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);

  const repoSlug = githubSlug(remoteUrl);
  const matched = useMemo(() => (repoSlug ? proyectos.find((p) => githubSlug(p.github_repo) === repoSlug) : null), [proyectos, repoSlug]);
  const proyecto = proyectos.find((p) => p.id === manualId) || matched || (proyectos.length === 1 ? proyectos[0] : null);
  const miembros = proyecto?.miembros || [];
  const enLinea = miembros.filter((m) => m.estado === 'en_linea').length;
  const pendientes = Object.values(noLeidos).reduce((a, n) => a + n, 0);
  const lider = proyecto?.rol === 'lider';
  const issuesDel = useIssuesStore((s) => (proyecto ? s.porProyecto[proyecto.id] : null));
  const cargarIssues = useIssuesStore((s) => s.cargar);
  useEffect(() => { if (proyecto && open) cargarIssues(proyecto.id); }, [proyecto?.id, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const estados = Object.fromEntries((proyecto?.tablero?.estados || []).map((e) => [e.id, e]));
  const mias = (issuesDel?.issues || [])
    .filter((i) => i.asignado_id === usuario?.id && !esCerrado(estados[i.estado_id]))
    .sort((a, b) => b.prioridad - a.prioridad)
    .slice(0, 5);

  const abrirVentana = () => { setOpen(false); invoke('team_abrir').catch(() => {}); };
  // Abre Team y le pide algo (una issue, el formulario de nueva issue). Se
  // repite por si la ventana aún se está cargando: pedirlo dos veces no daña.
  const pedirATeam = async (evento, datos) => {
    setOpen(false);
    await invoke('team_abrir').catch(() => {});
    for (const ms of [350, 1200]) setTimeout(() => emitTo('team', evento, datos).catch(() => {}), ms);
  };
  const abrirPanel = () => { setOpen(false); useChatHeads.getState().elegir(true); };
  const escribirA = async (usuarioId) => {
    setOpen(false);
    await abrirDirecto(usuarioId);
    // El directo se fija en la barra inferior y se despliega ahí.
    const id = useTeamStore.getState().canalId;
    if (id) {
      const fijadas = useAcopladosStore.getState().ids || [];
      if (!fijadas.includes(id)) useAcopladosStore.getState().poner([...fijadas, id]);
      useChatHeads.getState().abrir(id);
    }
  };
  const handleInvite = async () => {
    setInviteMsg('');
    const fallo = await invitar(proyecto.id, inviteValue.trim());
    setInviteMsg(fallo || 'Ya está en el proyecto.');
    if (!fallo) setInviteValue('');
  };

  if (!apiKey) return null;

  return (
    <div className="team" ref={rootRef}>
      <button
        type="button"
        className={`x-ib ${open ? 'on' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title={[proyecto ? proyecto.nombre : 'Lixbon Team', enLinea > 0 && `${enLinea} en línea`, pendientes > 0 && `${pendientes} sin leer`].filter(Boolean).join(' · ')}
        aria-label="Equipo"
        aria-expanded={open}
      >
        <IconTeamPeople size={20} />
        {pendientes > 0 && <i className="x-ib-dot" aria-label={`${pendientes} sin leer`} />}
      </button>

      {open && (
        <div className="team__menu">
          <div className="team__menu-head">
            <span className="team__menu-title"><TeamMark size={15} />{proyecto ? proyecto.nombre : 'Lixbon Team'}</span>
            <span className={`team__conn ${conexion === 'conectado' ? 'is-on' : ''}`}>
              {sesion === 'error' ? 'Sin conexión' : conexion === 'conectado' ? `${enLinea} en línea` : 'Conectando…'}
            </span>
          </div>
          {error && <p className="account__error">{error}</p>}

          {!proyecto && proyectos.length > 1 && (
            <div className="team__projects">
              {proyectos.map((p) => (
                <button key={p.id} className="ctx-menu__item" onClick={() => setManualId(p.id)}>
                  <span className="menubar__item-label">{p.nombre}</span>
                </button>
              ))}
            </div>
          )}
          {!proyectos.length && sesion === 'ok' && (
            <p className="settings__hint" style={{ padding: '0 4px 8px' }}>Todavía no estás en ningún proyecto. Créalo desde Lixbon Team.</p>
          )}

          {proyecto && (
            <div className="team__members">
              {miembros.map((m) => {
                const soyYo = m.usuario.id === usuario?.id;
                return (
                  <button
                    type="button"
                    className="team__member"
                    key={m.usuario.id}
                    onClick={() => escribirA(m.usuario.id)}
                    disabled={soyYo}
                    title={soyYo ? 'Eres tú' : `Escribirle a ${m.usuario.first_name || m.usuario.username}`}
                  >
                    <span className="team__member-avatar">
                      <Avatar user={m.usuario} serverUrl={serverUrl} size={28} />
                      <span className="team__dot" style={{ background: estadoDef(m.estado).color }} />
                    </span>
                    <div className="team__member-id">
                      <span className="team__member-name">{[m.usuario.first_name, m.usuario.last_name].filter(Boolean).join(' ') || m.usuario.username}{soyYo ? ' (tú)' : ''}</span>
                      <span className="team__member-status">{estadoDef(m.estado).label}{m.rol === 'lider' ? ' · Líder' : ''}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {proyecto && lider && (
            <>
              <div className="ctx-menu__sep" />
              <div className="team__invite">
                <input
                  className="settings__input"
                  placeholder="Correo o usuario a invitar"
                  value={inviteValue}
                  onChange={(e) => { setInviteValue(e.target.value); setInviteMsg(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && inviteValue.trim()) handleInvite(); }}
                  spellCheck={false}
                />
                <button className="pill-btn pill-btn--primary" onClick={handleInvite} disabled={!inviteValue.trim()}>Invitar</button>
              </div>
              {inviteMsg && <p className="settings__status">{inviteMsg}</p>}
            </>
          )}

          {proyecto && (
            <>
              <div className="ctx-menu__sep" />
              <div className="team__issues">
                <div className="team__issues-head">
                  <span>Tus issues</span>
                  <button className="team__nueva" onClick={() => pedirATeam('team:nueva-issue', { proyectoId: proyecto.id })}>+ Nueva</button>
                </div>
                {mias.map((i) => {
                  const v = vencimiento(i.fecha_limite);
                  return (
                    <button key={i.id} className="team__issue" onClick={() => pedirATeam('team:abrir-issue', { id: i.id })} title={`${i.clave} · ${i.titulo}`}>
                      <Casilla estado={estados[i.estado_id]} size={14} />
                      <span className="mono team__issue-clave">{i.clave}</span>
                      <span className="team__issue-t">{i.titulo}</span>
                      {i.prioridad > 0 && <Rombos prioridad={i.prioridad} size={13} />}
                      {v && <span className={`team__issue-v is-${v.tono}`}>{v.texto}</span>}
                    </button>
                  );
                })}
                {issuesDel?.cargado && !mias.length && <p className="settings__hint" style={{ padding: '2px 8px 6px' }}>Nada asignado a ti en {proyecto.nombre}.</p>}
              </div>
            </>
          )}

          <div className="ctx-menu__sep" />
          <button className="ctx-menu__item" onClick={abrirPanel}>
            <span className="menubar__item-label">Chats en la barra inferior</span>
          </button>
          <button className="ctx-menu__item" onClick={abrirVentana}>
            <span className="menubar__item-label">Abrir Lixbon Team</span>
          </button>
        </div>
      )}
    </div>
  );
}
