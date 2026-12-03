import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { AttemptHost as AttemptDetail } from './testFixtures/AttemptHost';
import { ATTENTION_LIMIT } from './coreQueries';
import { resetOutstandingQueries } from './coreQueryPolicy';
import { coreModelFromState } from './useCoreModel';
import { CANONICAL, attemptDetail, attemptDetailFor } from './testFixtures/coreModelFixtures';
import { attemptActivityPage } from './testFixtures/attemptActivityFixtures';
import { live } from './testFixtures/providerCapabilitiesFixtures';

// A1 · aprobar desde la bandeja · A2 · detener el intento en marcha · A3 · línea de contexto del intento.
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
const V1 = coreModelFromState({ data: CANONICAL['core_model.v1.json'], error: null });
const flush = async () => { await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); }); };
afterEach(() => { cleanup(); invoke.mockReset(); resetOutstandingQueries(); });

/** Un Core de pruebas: `attempt_detail` sirve el estado que se diga; `orch_call` queda registrado y responde `decide`. */
function mountCore({ status = 'running', attention = [], decide = () => ({ status: 'Approved', attempt_id: 't3-a1' }), over = {} } = {}) {
  const calls = [];
  invoke.mockImplementation(async (command, payload) => {
    calls.push({ command, payload });
    if (command === 'orch_call') return decide(payload);
    if (payload.query === 'provider_capabilities') return live();
    if (payload.query === 'activity_list') return attemptActivityPage([]);
    if (payload.query === 'attention_list') {
      return { v: 1, items: attention, next_cursor: null, has_more: false, limit: ATTENTION_LIMIT };
    }
    if (payload.query === 'projects_overview') return { v: 1, filters: { archived: 'include', machine: null }, total: 0, projects: [], unassigned: { tasks: 0, active: 0, failed: 0, attention: { total: 0, by_category: {} } } };
    return attemptDetailFor(payload, { id: 't3-a1', task_id: 't3', status, ...over });
  });
  return calls;
}
const decisions = (calls) => calls.filter((c) => c.command === 'orch_call').map((c) => c.payload);

const row = (over = {}) => ({
  id: 'att_00000000000000000000000000000001', category: 'approval', severity: 'medium', status: 'active',
  target_kind: 'attempt', target_id: 't3-a1', project_id: 'project-a', run_id: 'run-1', occurrence: 1,
  created_at: 1_000, resolved_at: null, resolution: null, ...over,
});

describe('A2 · detener el intento en marcha', () => {
  it('en ejecución pide confirmación y detiene la Task del intento', async () => {
    const calls = mountCore({ status: 'running', decide: () => ({ task: 't3', status: 'stopped' }) });
    render(<AttemptDetail attemptId="t3-a1" taskId="t3" coreModel={V1} />);
    await flush();
    fireEvent.click(screen.getByTestId('attempt-stop-open'));
    // Sin confirmar no se manda nada.
    expect(decisions(calls)).toEqual([]);
    expect(screen.getByText(/se queda en su worktree/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('attempt-stop-confirm'));
    await flush();
    expect(decisions(calls)).toEqual([{ cmd: 'stop', args: { task: 't3' } }]);
  });

  it('cancelar la confirmación no detiene nada', async () => {
    const calls = mountCore({ status: 'running' });
    render(<AttemptDetail attemptId="t3-a1" taskId="t3" coreModel={V1} />);
    await flush();
    fireEvent.click(screen.getByTestId('attempt-stop-open'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByTestId('attempt-stop-open')).toBeTruthy();
    expect(decisions(calls)).toEqual([]);
  });

  it('solo aparece mientras hay ejecución: no en pending_approval ni en un estado final', async () => {
    for (const status of ['pending_approval', 'done', 'failed', 'stopped', 'exited']) {
      mountCore({ status });
      const { unmount } = render(<AttemptDetail attemptId="t3-a1" taskId="t3" coreModel={V1} />);
      await flush();
      expect(screen.queryByTestId('attempt-stop'), status).toBeNull();
      unmount();
    }
    for (const status of ['starting', 'waiting', 'awaiting_terminal_approval']) {
      mountCore({ status });
      const { unmount } = render(<AttemptDetail attemptId="t3-a1" taskId="t3" coreModel={V1} />);
      await flush();
      expect(screen.getByTestId('attempt-stop'), status).toBeTruthy();
      unmount();
    }
  });

  it('si el Core no pudo matar el proceso lo dice y sigue ofreciendo detener', async () => {
    mountCore({ status: 'running', decide: () => { throw new Error('No se pudo detener t3: el proceso sigue vivo. Sigue en marcha; reinténtalo'); } });
    render(<AttemptDetail attemptId="t3-a1" taskId="t3" coreModel={V1} />);
    await flush();
    fireEvent.click(screen.getByTestId('attempt-stop-open'));
    fireEvent.click(screen.getByTestId('attempt-stop-confirm'));
    await flush();
    expect(screen.getByTestId('attempt-stop-error').textContent).toMatch(/Sigue en marcha/);
    expect(screen.getByTestId('attempt-stop-confirm').disabled).toBe(false);
  });
});

