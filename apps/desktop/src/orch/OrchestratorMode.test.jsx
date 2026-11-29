import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OrchestratorMode } from './OrchestratorMode';
import { useOrchStore } from '../store/orchStore';
import { useWorkbenchStore } from '../store/workbenchStore';

vi.mock('../ade/AdeShell', () => ({ AdeShell: () => <div data-testid="ade-shell" /> }));

const mount = (state) => {
  useOrchStore.setState({ init: () => {}, refresh: vi.fn(), snapshotError: null, ...state });
  return render(<OrchestratorMode modeActive />);
};

afterEach(cleanup);

describe('OrchestratorMode', () => {
  it('mientras no hay foto del orquestador, lo dice', () => {
    mount({ snap: null });
    expect(screen.getByText('Cargando el ADE…')).toBeTruthy();
  });

  it('si la foto falla, ofrece reintentar', () => {
    const refresh = vi.fn();
    mount({ snap: null, snapshotError: 'sin Core', refresh });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(refresh).toHaveBeenCalled();
  });

  it('desactivado, invita a activarlo en Ajustes', () => {
    mount({ snap: { settings: { enabled: false } } });
    fireEvent.click(screen.getByRole('button', { name: 'Activar en Ajustes' }));
    expect(useWorkbenchStore.getState().page).toBe('settings');
    expect(useWorkbenchStore.getState().settingsSection).toBe('orch');
  });

  it('activado, monta el ADE y deja la vista en ADE', () => {
    useWorkbenchStore.setState({ orchView: 'executions' });
    mount({ snap: { settings: { enabled: true } } });
    expect(screen.getByTestId('ade-shell')).toBeTruthy();
    expect(useWorkbenchStore.getState().orchView).toBe('ade');
  });
});
