import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useMcpStore } from '../../../store/mcpStore';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import { McpServerPage } from './McpSubPages';

const server = {
  name: 'playwright',
  source: 'usuario',
  enabled: true,
  status: 'ready',
  error: null,
  spec: { command: 'npx', args: ['-y', '@playwright/mcp@latest'], env: { TOKEN: 'abcdefghijk' } },
  tools: [{ name: 'browser_click' }, { name: 'browser_navigate' }],
};

beforeEach(() => {
  useMcpStore.setState({ servers: { playwright: server } });
  useWorkbenchStore.setState({ page: 'settings', settingsSection: 'mcp', settingsSub: { kind: 'mcp-server', name: 'playwright' } });
});
afterEach(cleanup);

describe('Ajustes · servidor MCP', () => {
  it('muestra el servidor con sus herramientas y oculta las variables', () => {
    render(<McpServerPage name="playwright" />);
    expect(screen.getByText('playwright')).toBeTruthy();
    expect(screen.getByText('En marcha')).toBeTruthy();
    expect(screen.getByText('browser_click')).toBeTruthy();
    expect(screen.getByText('abcd••••jk')).toBeTruthy();
  });

  it('sus enlaces se quedan en Ajustes: Permisos y su configuración', () => {
    render(<McpServerPage name="playwright" />);
    fireEvent.click(screen.getByText('Editar su configuración'));
    expect(useWorkbenchStore.getState().settingsSub).toEqual({ kind: 'mcp-config', scope: 'usuario' });
    expect(useWorkbenchStore.getState().page).toBe('settings');
    fireEvent.click(screen.getByText('Ir a Permisos'));
    expect(useWorkbenchStore.getState()).toMatchObject({ page: 'settings', settingsSection: 'agent', settingsSub: null });
  });
});
