import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { TitleBar } from './TitleBar';
import { useWorkbenchStore } from '../store/workbenchStore';
import { useOrchStore } from '../store/orchStore';

vi.mock('./AppMenu', () => ({ AppMenu: () => null }));
vi.mock('./AccountMenu', () => ({ AccountMenu: () => null }));
vi.mock('./TeamButton', () => ({ TeamButton: () => null }));
vi.mock('./WindowControls', () => ({ WindowControls: () => null }));
vi.mock('../orch/spawn/pendingSpawnsStore', () => ({ usePendingSpawnsStore: { getState: () => ({ start: () => {} }) } }));
vi.mock('../orch/useAttention', () => ({ useAttentionTotals: () => ({ total: 0 }) }));
vi.mock('../lib/useAnchoredPopover', () => {
  const pos = { top: 10, left: 10 }; // estable: un objeto nuevo por render haría un bucle en Popover
  return { useAnchoredAbove: () => pos };
});

const gitButton = () => screen.getByRole('button', { name: 'Git' });

beforeEach(() => {
  useOrchStore.setState({ init: () => {} });
  useWorkbenchStore.setState({ mode: 'editor', gitTab: 'diff' });
});
afterEach(cleanup);

describe('TitleBar · menú del botón Git', () => {
  it('el botón anuncia un menú', () => {
    render(<TitleBar />);
    expect(gitButton().getAttribute('aria-haspopup')).toBe('menu');
    expect(screen.getByRole('button', { name: 'Editor' }).getAttribute('aria-haspopup')).toBeNull();
  });

  it('un clic fuera de Git cambia de modo sin abrir el menú', () => {
    render(<TitleBar />);
    fireEvent.click(gitButton());
    expect(useWorkbenchStore.getState().mode).toBe('git');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByText('Pull requests')).toBeNull();
  });

  it('el clic derecho abre el menú con Local y GitHub, y elegir una vista cambia de modo y de pestaña', () => {
    render(<TitleBar />);
    fireEvent.contextMenu(gitButton());
    const menu = document.querySelector('.pop.menu');
    expect(menu).toBeTruthy();
    const groups = within(menu).getAllByRole('group');
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Local', 'GitHub']);
    expect(within(groups[0]).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Cambios', 'Historial', 'Ramas']);
    expect(within(groups[1]).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Pull requests', 'Actions']);

    fireEvent.click(within(groups[1]).getByRole('menuitem', { name: 'Actions' }));
    expect(useWorkbenchStore.getState().mode).toBe('git');
    expect(useWorkbenchStore.getState().gitTab).toBe('actions');
    expect(document.querySelector('.pop.menu')).toBeNull();
  });

  it('un clic estando ya en Git abre el menú en vez de cambiar de modo', () => {
    useWorkbenchStore.setState({ mode: 'git' });
    render(<TitleBar />);
    fireEvent.click(gitButton());
    expect(document.querySelector('.pop.menu')).toBeTruthy();
    fireEvent.click(within(document.querySelector('.pop.menu')).getByRole('menuitem', { name: 'Ramas' }));
    expect(useWorkbenchStore.getState().gitTab).toBe('branches');
  });
});
