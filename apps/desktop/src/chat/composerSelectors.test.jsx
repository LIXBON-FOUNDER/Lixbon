import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { ModelMenu } from './ModelMenu';
import { ChatInputBar } from './ChatInputBar';
import { useAppStore } from '../store/appStore';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const MODELS = [
  { id: 'lixbon-coder', capabilities: ['completion', 'thinking', 'tools'], reasoning: 'levels' },
  { id: 'lixbon-fast', capabilities: ['completion'] },
];

beforeEach(() => {
  useAppStore.setState({
    connectionStatus: 'disconnected', availableModels: MODELS, currentModel: 'lixbon-coder', reasoning: 'medium', modelRoles: null, workspaceRoot: 'C:/repo',
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('selector de modelo', () => {
  it('es solo texto: nombre y nivel, sin logo ni icono', () => {
    render(<ModelMenu />);
    const btn = screen.getByRole('button', { name: /lixbon-coder/ });
    expect(btn.textContent).toBe('lixbon-coderMedio');
    expect(btn.querySelector('svg, img')).toBeNull();
  });

  it('el esfuerzo es un submenú con check en el nivel actual y cambia el nivel', () => {
    render(<ModelMenu />);
    fireEvent.click(screen.getByRole('button', { name: /lixbon-coder/ }));
    expect(screen.queryByRole('radiogroup')).toBeNull();
    const row = screen.getByRole('menuitem', { name: /Esfuerzo/ });
    expect(row.textContent).toContain('Medio');
    fireEvent.click(row);
    const sub = screen.getByRole('menu', { name: 'Esfuerzo' });
    expect(within(sub).getByRole('menuitemradio', { name: 'Medio' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(sub).getByRole('menuitemradio', { name: 'Alto' }));
    expect(useAppStore.getState().reasoning).toBe('high');
    expect(screen.queryByRole('menu', { name: 'Esfuerzo' })).toBeNull();
  });

  it('las teclas numéricas eligen el modelo mientras el menú está abierto', () => {
    render(<ModelMenu />);
    fireEvent.click(screen.getByRole('button', { name: /lixbon-coder/ }));
    const items = screen.getAllByRole('menuitemradio');
    expect(items[0].textContent).toContain('lixbon-coder');
    expect(items[0].textContent.endsWith('1')).toBe(true);
    fireEvent.keyDown(window, { key: '2' });
    expect(useAppStore.getState().currentModel).toBe('lixbon-fast');
  });
});

describe('compositor', () => {
  it('los selectores van fuera de la caja y las herramientas dentro', () => {
    const { container } = render(<ChatInputBar />);
    const box = container.querySelector('.x-comp');
    const row = container.querySelector('.cs-row');
    expect(box).not.toBeNull();
    expect(row).not.toBeNull();
    expect(box.contains(row)).toBe(false);
    expect(box.querySelector('.x-send')).not.toBeNull();
    expect(box.querySelector('.cs-tools .x-comp-ib')).not.toBeNull();
    expect(box.querySelector('.cs-sel')).toBeNull();
    expect(row.querySelector('.cs-sel--model')).not.toBeNull();
    expect(row.querySelector('.cs-sel--mode')).not.toBeNull();
    // el selector de modelo no lleva logo
    expect(row.querySelector('.cs-sel--model svg, .cs-sel--model img')).toBeNull();
  });
});
