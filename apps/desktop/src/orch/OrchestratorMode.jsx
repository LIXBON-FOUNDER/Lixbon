// OrchestratorMode.jsx — el modo ADE: monta el ADE (AdeShell) cuando el orquestador está activo.
// Mientras no hay foto del orquestador lo dice; si está desactivado, invita a activarlo en Ajustes.
// Oculto (AppShell lo retiene montado) no consulta ni sondea nada propio.
import { useEffect } from 'react';
import { Icono } from '@lixbon/icons';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useOrchStore } from '../store/orchStore';
import { AdeShell } from '../ade/AdeShell';

function Disabled() {
  const openSettings = useWorkbenchStore((s) => s.openSettings);
  return (
    <div className="x-pane wb__grow ade-off">
      <div className="x-empty">
        <Icono nombre="carriles" size={28} className="x-empty-mark" />
        <span className="x-empty-t">Varios agentes, una sola decisión</span>
        <span className="ds-cap ade-off-p">
          El ADE reparte un objetivo entre agentes (Claude Code, Codex, OpenCode, Lixbon…), cada uno en su worktree, y te deja
          decidir qué se integra. Todavía es experimental.
        </span>
        <button type="button" className="x-btn x-pri" onClick={() => openSettings('orch')}>Activar en Ajustes</button>
      </div>
    </div>
  );
}

export function OrchestratorMode({ modeActive = true }) {
  const leftOpen = useWorkbenchStore((s) => s.modePanels.orch?.left ?? true);
  const rightOpen = useWorkbenchStore((s) => s.modePanels.orch?.adeRight ?? true);
  const adeDrawer = useWorkbenchStore((s) => s.adeDrawer);
  const closeAdeDrawer = useWorkbenchStore((s) => s.closeAdeDrawer);
  const orchView = useWorkbenchStore((s) => s.orchView);
  const { snap, snapshotError, refresh, init } = useOrchStore();

  useEffect(() => { init(); }, [init]);
  // El ADE es la única vista del modo: lo que quedara guardado de «Ejecuciones» vuelve aquí.
  useEffect(() => { if (orchView !== 'ade') useWorkbenchStore.getState().setOrchView('ade'); }, [orchView]);

  if (!snap) {
    return (
      <div className="wb wb--orch">
        <div className="x-pane wb__grow ade-off">
          <div className="x-empty">
            <span className="x-empty-t">{snapshotError ? 'No se pudo cargar el orquestador' : 'Cargando el ADE…'}</span>
            {snapshotError && <span className="ds-cap">{String(snapshotError)}</span>}
            {snapshotError && <button type="button" className="x-btn" onClick={refresh}>Reintentar</button>}
          </div>
        </div>
      </div>
    );
  }
  if (!snap.settings?.enabled) return <div className="wb wb--orch"><Disabled /></div>;

  return (
    <AdeShell
      modeActive={modeActive}
      leftOpen={leftOpen}
      rightOpen={rightOpen}
      drawerOpen={adeDrawer}
      onCloseDrawer={closeAdeDrawer}
    />
  );
}
