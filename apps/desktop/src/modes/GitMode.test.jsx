import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { GitMode } from './GitMode';
import { useAppStore } from '../store/appStore';
import { useGitStore } from '../store/gitStore';
import { useWorkbenchStore } from '../store/workbenchStore';
import { viewBranchPr } from '../lib/github';

const mounts = vi.hoisted(() => ({ history: 0, branches: 0, pr: 0, actions: 0, panel: 0 }));
vi.mock('../lib/github', () => ({ viewBranchPr: vi.fn() }));
vi.mock('../layout/SideViews', () => ({ SideViews: () => null }));
vi.mock('../sections/SourceControl/SourceControl', () => ({ SourceControl: () => <div data-testid="scm" /> }));
vi.mock('../sections/SourceControl/DiffView', () => ({ DiffView: () => <div data-testid="diffview" /> }));
vi.mock('../sections/SourceControl/GitHistory', async () => {
  const { useEffect } = await import('react');
  return { GitHistory: () => { useEffect(() => { mounts.history += 1; }, []); return <div data-testid="history" />; } };
});
vi.mock('../sections/SourceControl/GitBranches', async () => {
  const { useEffect } = await import('react');
  return { GitBranches: () => { useEffect(() => { mounts.branches += 1; }, []); return <div data-testid="branches" />; } };
});
vi.mock('../sections/SourceControl/GitHubView', async () => {
  const { useEffect } = await import('react');
  return { GitHubView: () => { useEffect(() => { mounts.pr += 1; }, []); return <div data-testid="ghview" />; } };
});
vi.mock('../sections/SourceControl/ActionsView', async () => {
  const { useEffect } = await import('react');
  return { ActionsView: () => { useEffect(() => { mounts.actions += 1; }, []); return <div data-testid="actions" />; } };
});
vi.mock('../sections/SourceControl/BranchPrPanel', () => ({
  BranchPrPanel: ({ open, seed }) => <div data-testid="prpanel" data-open={String(open)} data-done={String(!!seed?.done)} data-pr={seed?.pr ? 'yes' : 'no'} />,
}));
vi.mock('../layout/RightDock', () => ({ RightDock: ({ children }) => <div>{children}</div> }));
vi.mock('../layout/Collapse', () => ({ Collapse: ({ children }) => <div>{children}</div> }));
vi.mock('../layout/Gutter', () => ({ Gutter: () => null }));
vi.mock('../editor/FileIcon', () => ({ FileIcon: () => null }));

const pane = (id) => document.querySelector(`[data-git-pane="${id}"]`);
const tab = (name) => screen.getByRole('tab', { name });

function setup({ changes = [], hasRemote = true, branch = 'feat/x', diffData = null, right = true } = {}) {
  localStorage.clear();
  Object.keys(mounts).forEach((k) => { mounts[k] = 0; });
  useAppStore.setState({ diffData, workspaceRoot: 'C:/repo' });
  useGitStore.setState({ isRepo: true, branch, hasRemote, changes, fileDiff: vi.fn(async () => 'diff --git') });
  useWorkbenchStore.setState((s) => ({ gitTab: 'diff', modePanels: { ...s.modePanels, git: { left: true, right } } }));
}

beforeEach(() => viewBranchPr.mockReset());
afterEach(cleanup);

describe('GitMode · pestañas', () => {
  it('abre en «Cambios» y solo monta las pestañas que se abren, dejándolas montadas', async () => {
    viewBranchPr.mockResolvedValue(null);
    setup();
    await act(async () => { render(<GitMode />); });
    expect(tab('Cambios').getAttribute('aria-selected')).toBe('true');
    expect(pane('history')).toBeNull();
    expect(pane('pr')).toBeNull();
    expect(mounts).toMatchObject({ history: 0, branches: 0, pr: 0, actions: 0 });

    fireEvent.click(tab('Historial'));
    expect(mounts.history).toBe(1);
    expect(pane('history').hasAttribute('hidden')).toBe(false);
    expect(pane('diff').hasAttribute('hidden')).toBe(true);

    fireEvent.click(tab('Ramas'));
    fireEvent.click(tab('Historial'));
    expect(mounts.history).toBe(1); // no se vuelve a montar
    expect(mounts.branches).toBe(1);
    expect(pane('branches').hasAttribute('hidden')).toBe(true);
    expect(mounts.pr + mounts.actions).toBe(0); // GitHub no carga nada hasta abrirlo

    fireEvent.click(tab('Pull requests'));
    expect(mounts.pr).toBe(1);
    expect(mounts.actions).toBe(0);
  });

  it('separa las pestañas locales de las de GitHub y conserva el tablist', async () => {
    viewBranchPr.mockResolvedValue(null);
    setup();
    await act(async () => { render(<GitMode />); });
    const list = screen.getByRole('tablist', { name: 'Vista de Git' });
    const kids = [...list.children].map((el) => el.textContent || el.getAttribute('role'));
    expect(kids.slice(0, 6)).toEqual(['Cambios', 'Historial', 'Ramas', 'separator', 'GitHub', 'Pull requests']);
    expect(kids[6]).toBe('Actions');
  });

  it('usa la pestaña del store y vuelve a «diff» cuando llega un diff nuevo', async () => {
    viewBranchPr.mockResolvedValue(null);
    setup();
    useWorkbenchStore.setState({ gitTab: 'branches' });
    await act(async () => { render(<GitMode />); });
    expect(tab('Ramas').getAttribute('aria-selected')).toBe('true');
    await act(async () => { useAppStore.setState({ diffData: { title: 'a.js', patch: 'x', meta: { path: 'a.js', staged: false } } }); });
    expect(useWorkbenchStore.getState().gitTab).toBe('diff');
  });

  it('en la primera entrada abre el diff del primer archivo cambiado', async () => {
    viewBranchPr.mockResolvedValue(null);
    setup({ changes: [{ path: 'src/a.js', staged: false, untracked: false }] });
    const openDiff = vi.fn();
    useAppStore.setState({ openDiff });
    await act(async () => { render(<GitMode />); });
    expect(openDiff).toHaveBeenCalledTimes(1);
    expect(openDiff.mock.calls[0][2]).toMatchObject({ path: 'src/a.js', staged: false });
  });
});

describe('GitMode · pull request de la rama', () => {
  it('sin pull request pliega el dock y no lo despliega solo', async () => {
    viewBranchPr.mockResolvedValue(null);
    setup();
    await act(async () => { render(<GitMode />); });
    expect(viewBranchPr).toHaveBeenCalledTimes(1);
    expect(useWorkbenchStore.getState().modePanels.git.right).toBe(false);
    expect(screen.getByTestId('prpanel').getAttribute('data-done')).toBe('true');
  });

  it('con pull request abre el dock si estaba plegado, salvo que la persona lo cerrara a mano', async () => {
    viewBranchPr.mockResolvedValue({ number: 3 });
    setup({ right: false });
    await act(async () => { render(<GitMode />); });
    expect(useWorkbenchStore.getState().modePanels.git.right).toBe(true);
    cleanup();

    viewBranchPr.mockResolvedValue({ number: 3 });
    setup({ right: false });
    localStorage.setItem('lx_git_pr_closed', 'true');
    await act(async () => { render(<GitMode />); });
    expect(useWorkbenchStore.getState().modePanels.git.right).toBe(false);
  });

  it('sin remoto no consulta GitHub', async () => {
    setup({ hasRemote: false });
    await act(async () => { render(<GitMode />); });
    expect(viewBranchPr).not.toHaveBeenCalled();
    expect(useWorkbenchStore.getState().modePanels.git.right).toBe(false);
  });

  it('oculto no consulta; la consulta se hace una sola vez, al entrar', async () => {
    viewBranchPr.mockResolvedValue({ number: 1 });
    setup();
    let ui;
    await act(async () => { ui = render(<GitMode modeActive={false} />); });
    expect(viewBranchPr).not.toHaveBeenCalled();
    await act(async () => { ui.rerender(<GitMode modeActive />); });
    await act(async () => { ui.rerender(<GitMode modeActive={false} />); });
    await act(async () => { ui.rerender(<GitMode modeActive />); });
    expect(viewBranchPr).toHaveBeenCalledTimes(1);
  });
});
