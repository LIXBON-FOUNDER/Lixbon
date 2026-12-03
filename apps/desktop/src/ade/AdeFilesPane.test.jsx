import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AdeFilesPane } from './AdeFilesPane';
import { useCoreQuery } from './useCoreQuery';
import { readDir } from '../lib/tauri';

vi.mock('./useCoreQuery', () => ({ useCoreQuery: vi.fn() }));
vi.mock('../lib/tauri', () => ({ readDir: vi.fn() }));

const project = { id: 'p1', locations: [{ primary: true, path: '/remote/shared' }] };
const selection = {};
const remote = { id: 'peer', name: 'Servidor', local: false, projects: [{ id: 'p1', locations: [{ path: '/same/repo', state: 'ok' }] }] };
const directory = { hosts: [remote] };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('Archivos del ADE · host', () => {
  it('solo abre la ubicación local resuelta por el Core y desconecta la lectura al cambiar de host', async () => {
    useCoreQuery.mockImplementation((query, _args, options) => ({
      data: query === 'project_workspace' && options.enabled ? { project_id: 'p1', root: '/same/repo' } : null,
    }));
    readDir.mockResolvedValue([{ path: '/same/repo/local.txt', name: 'local.txt', is_dir: false }]);
    const onSelectHost = vi.fn();
    const props = { project, selection, active: true, directory, onSelectHost };
    const { rerender } = render(<AdeFilesPane {...props} hostId={null} />);
    expect(await screen.findByText('local.txt')).toBeTruthy();
    expect(readDir).toHaveBeenCalledExactlyOnceWith('/same/repo');
    fireEvent.change(screen.getByRole('combobox', { name: 'Host de los archivos' }), { target: { value: 'peer' } });
    expect(onSelectHost).toHaveBeenCalledWith('peer');
    rerender(<AdeFilesPane {...props} hostId="peer" />);
    expect(screen.getByText('/same/repo')).toBeTruthy();
    expect(screen.queryByText('local.txt')).toBeNull();
    expect(useCoreQuery).toHaveBeenLastCalledWith('attempt_workspace', { attempt_id: null }, { enabled: false });
    expect(readDir).toHaveBeenCalledTimes(1);
  });

  it('mantiene aislados un host desconocido y un proyecto que el Core no puede abrir localmente', () => {
    useCoreQuery.mockReturnValue({ data: null, status: 'error' });
    const props = { project, selection, active: true, directory, onSelectHost: vi.fn() };
    const { rerender } = render(<AdeFilesPane {...props} hostId="gone" />);
    expect(screen.getByText('El host seleccionado no está disponible.')).toBeTruthy();
    rerender(<AdeFilesPane {...props} hostId={null} />);
    expect(screen.getByText('La carpeta local de este proyecto no está disponible.')).toBeTruthy();
    expect(readDir).not.toHaveBeenCalled();
  });
});
