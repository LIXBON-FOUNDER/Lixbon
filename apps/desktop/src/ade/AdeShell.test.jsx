import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdeShell } from './AdeShell';
import { queryAdeCore } from './coreQueries';
import { useWorkbenchStore } from '../store/workbenchStore';

vi.mock('./coreQueries', async (importOriginal) => ({ ...(await importOriginal()), queryAdeCore: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => ({ requests: [] })) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));
vi.mock('../orch/AgentTerminal', () => ({ AgentTerminal: () => <div data-testid="agent-terminal" /> }));
vi.mock('./AdeFilesPane', () => ({ AdeFilesPane: () => <div data-testid="ade-files" /> }));

// Fixtures con la forma del contrato (docs/core/QUERIES.md): un proyecto con una tarea de dos
// intentos (A Claude Code trabajando, B Codex terminado) y una Attention de revisión sobre B.
const NOW = Date.now();
const PROJECT = { id: 'p1', name: 'Lixbon', state: 'active', status: 'active', locations: [{ machine: 'Desktop-PC', path: 'C:/lx', primary: true }], counts: { tasks: 1, active: 1, failed: 0, attention: { total: 1, by_category: { review_ready: 1 } } } };
const brief = (n, provider, status) => ({ id: `t1-a${n}`, n, status, provider, model: null, role: null, external: false, created_at: NOW - 600000, started_at: NOW - 590000, ended_at: status === 'done' ? NOW - 60000 : null });
const A = brief(1, 'claude', 'running');
const B = brief(2, 'codex', 'done');
const TASK = { id: 't1', project_id: 'p1', run_id: null, parent_task_id: null, title: 'Runtime de agentes', intent: 'open', state: 'in_progress', origin: 'core', depth: 0, attempt_count: 2, created_at: NOW - 700000, updated_at: NOW, current_attempt: B };
const ATTENTION = [{ id: 'at1', category: 'review_ready', severity: 'medium', status: 'active', target_kind: 'attempt', target_id: 't1-a2', project_id: 'p1', run_id: null, occurrence: 1, created_at: NOW - 120000, resolved_at: null, resolution: null }];
const detail = (b) => ({ ...b, task_id: 't1', effort: null, profile: 'proponer', failure_reason: null, summary: b.status === 'done' ? 'Terminado' : '', integrated: false, provider_session: null, worktree: null, artifacts: [], review: null });

function core({ model = 'task_attempt_v1' } = {}) {
  queryAdeCore.mockImplementation(async (query, args) => {
    switch (query) {
      case 'core_model': return { core_model: model, compat: [], queries: model === 'legacy' ? [] : ['task_list_v2', 'task_detail_v2', 'attempts_by_task', 'attempt_detail'] };
      case 'projects_overview': return { v: 1, filters: { archived: args.archived, machine: null }, total: 1, projects: [PROJECT], unassigned: {} };
      case 'hosts_list': return {
        self: 'host-local',
        hosts: [
          { host_id: 'host-local', label: 'Desktop-PC', availability: 'online', verified: true, last_seen: NOW, locations: [{ project_id: 'p1', path: 'C:/lx', state: 'ok' }] },
          { host_id: 'host-pares', label: 'Desktop-PC', availability: 'stale', verified: true, last_seen: NOW - 1200000, locations: [{ project_id: 'p1', path: 'C:/lx', state: 'missing' }] },
        ],
      };
      case 'attention_list': return { v: 1, items: ATTENTION, next_cursor: null, has_more: false, limit: 100 };
      case 'task_list_v2': return { v: 2, core_model: 'task_attempt_v1', project_id: 'p1', next_cursor: null, items: [TASK] };
      case 'tasks_by_project': return { v: 1, project_id: 'p1', filters: { status: 'all' }, limit: 50, tasks: [{ id: 't1', title: 'Runtime de agentes', status: 'running', run_id: null, parent_id: null, root_id: 't1', provider: 'claude', model: null, branch: null, worktree: null, created_at: 1, updated_at: 2 }], has_more: false, next_cursor: null };
      case 'attempts_by_task': return { v: 1, core_model: 'task_attempt_v1', task_id: 't1', items: [A, B] };
      case 'task_detail_v2': return { v: 2, core_model: 'task_attempt_v1', task: { ...TASK, spec: 'Ejecutar agentes como intentos', attempts: [A, B], children: [] } };
      case 'attempt_detail': return { v: 1, core_model: 'task_attempt_v1', attempt: detail(args.attemptId === 't1-a1' ? A : B) };
      default: throw new Error(`query_unsupported: ${query}`);
    }
  });
}

const shell = () => render(<AdeShell modeActive leftOpen rightOpen drawerOpen={false} />);

beforeEach(() => {
  useWorkbenchStore.setState({ adeSelection: { projectId: null, taskId: null, attemptId: null }, adeHostId: null, adeSide: 'work', mode: 'orch', orchView: 'ade', jumpPaletteOpen: false });
});
afterEach(() => {
  cleanup();
  queryAdeCore.mockReset();
});

describe('AdeShell · Trabajo', () => {
  it('lista proyecto y tarea, y avisa de lo que espera tu decisión', async () => {
    core();
    shell();
    expect(await screen.findByText('Runtime de agentes')).toBeTruthy();
    expect(screen.getByText('Lixbon')).toBeTruthy();
    const row = await screen.findByTestId('work-attention');
    expect(row.textContent).toContain('Esperan tu decisión');
    expect(row.textContent).toContain('1');
    expect(row.getAttribute('title')).toMatch(/1.revisión/);
  });

  it('al elegir la tarea enseña sus intentos con la letra y abre el último', async () => {
    core();
    shell();
    fireEvent.click(await screen.findByText('Runtime de agentes'));
    await waitFor(() => expect(useWorkbenchStore.getState().adeSelection).toMatchObject({ projectId: 'p1', taskId: 't1' }));
    const tabs = await screen.findByRole('tablist', { name: 'Intentos de la tarea' });
    await waitFor(() => expect(within(tabs).getAllByRole('tab')).toHaveLength(2));
    expect(within(tabs).getByRole('tab', { selected: true }).textContent).toContain('B');
    expect(await screen.findByText('Para revisar')).toBeTruthy();
  });

  it('cambiar de intento cambia la selección durable', async () => {
    core();
    shell();
    fireEvent.click(await screen.findByText('Runtime de agentes'));
    const tabs = await screen.findByRole('tablist', { name: 'Intentos de la tarea' });
    fireEvent.click(await within(tabs).findByText('Claude Code'));
    expect(useWorkbenchStore.getState().adeSelection.attemptId).toBe('t1-a1');
  });
});

describe('AdeShell · pestañas', () => {
  it('Atención se abre desde la fila de Trabajo y vuelve al intento con ←', async () => {
    core();
    shell();
    fireEvent.click(await screen.findByTestId('work-attention'));
    expect(await screen.findByText('Para revisar · 1')).toBeTruthy();
    expect(screen.getByTestId('ade-viewbar').textContent).toContain('Atención');
    fireEvent.click(screen.getByRole('button', { name: 'Volver al intento' }));
    expect(screen.queryByTestId('ade-viewbar')).toBeNull();
  });

  it('con el modelo anterior lo dice y no ofrece Comparar ni Mapa', async () => {
    core({ model: 'legacy' });
    shell();
    expect(await screen.findByTestId('core-model-legacy')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Comparar intentos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mapa del proyecto' })).toBeNull();
  });
});

describe('AdeShell · lateral', () => {
  it('la barra de actividad cambia el lateral', async () => {
    core();
    shell();
    await screen.findByText('Runtime de agentes');
    act(() => useWorkbenchStore.getState().showAdeSide('hosts'));
    expect(await screen.findByRole('button', { name: /Desktop-PC.*este equipo/ })).toBeTruthy();
    act(() => useWorkbenchStore.getState().showAdeSide('files'));
    expect(screen.getByTestId('ade-files')).toBeTruthy();
  });

  it('distingue hosts con el mismo nombre y la misma ruta por su identidad', async () => {
    core();
    shell();
    act(() => useWorkbenchStore.getState().showAdeSide('hosts'));
    expect(await screen.findByText(/host-local.*Identidad verificada/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Desktop-PC.*sin señal reciente/ }));
    expect(await screen.findByText(/host-pares.*Identidad verificada/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('lx_ade_host'))).toBe('host-pares');
    expect(screen.getByText('C:/lx · Ausente')).toBeTruthy();
    expect(screen.queryByText(/host-local.*Identidad verificada/)).toBeNull();
  });
});
