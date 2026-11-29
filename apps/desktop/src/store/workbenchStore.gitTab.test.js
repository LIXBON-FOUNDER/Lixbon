import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkbenchStore, readGitPrClosedByUser } from './workbenchStore';

describe('workbenchStore · pestaña de Git', () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkbenchStore.setState((s) => ({ gitTab: 'diff', mode: 'git', modePanels: { ...s.modePanels, git: { left: true, right: true } } }));
  });

  it('arranca en «diff» y cambia con setGitTab', () => {
    expect(useWorkbenchStore.getState().gitTab).toBe('diff');
    for (const tab of ['history', 'branches', 'pr', 'actions', 'diff']) {
      useWorkbenchStore.getState().setGitTab(tab);
      expect(useWorkbenchStore.getState().gitTab).toBe(tab);
    }
  });

  it('ignora valores que no son una pestaña', () => {
    useWorkbenchStore.getState().setGitTab('history');
    useWorkbenchStore.getState().setGitTab('nada');
    expect(useWorkbenchStore.getState().gitTab).toBe('history');
  });

  it('no se persiste', () => {
    useWorkbenchStore.getState().setGitTab('pr');
    expect(Object.keys(localStorage).some((k) => localStorage.getItem(k)?.includes('"pr"') && k !== 'lx_mode')).toBe(false);
  });

  it('plegar el panel del PR a mano se recuerda; el plegado automático no', () => {
    const wb = useWorkbenchStore.getState();
    wb.setModePanelAuto('git', 'right', false);
    expect(useWorkbenchStore.getState().modePanels.git.right).toBe(false);
    expect(readGitPrClosedByUser()).toBe(false);
    expect(localStorage.getItem('lx_mode_panels')).toBeNull();

    useWorkbenchStore.getState().setModePanelAuto('git', 'right', true);
    useWorkbenchStore.getState().toggleModePanel('right');
    expect(readGitPrClosedByUser()).toBe(true);
    useWorkbenchStore.getState().toggleModePanel('right');
    expect(readGitPrClosedByUser()).toBe(false);
  });
});
