import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionButton } from './ActionButton';

afterEach(cleanup);

describe('ActionButton', () => {
  it('se marca ocupado mientras su acción corre y no la repite', async () => {
    let finish;
    const onClick = vi.fn(() => new Promise((r) => { finish = r; }));
    render(<ActionButton onClick={onClick}>Permitir</ActionButton>);
    const button = screen.getByRole('button', { name: 'Permitir' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.disabled).toBe(false);
    await act(async () => { finish(); });
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('el que corre no se ve deshabilitado aunque comparta `busy` con sus hermanos', () => {
    render(<ActionButton busy disabled>Rechazar</ActionButton>);
    const button = screen.getByRole('button', { name: 'Rechazar' });
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });
});
