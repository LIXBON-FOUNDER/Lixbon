import { describe, expect, it } from 'vitest';
import { suggestBase } from './AdeCompare';

const ev = (value) => (value === null ? { provenance: 'unknown', value: null, reason: 'not_collected' } : { provenance: 'verified', value });
const row = (n, status, tests) => ({ attempt_id: `t-a${n}`, n, status: ev(status), tests: ev(tests) });

describe('suggestBase', () => {
  it('no sugiere nada si ningún intento terminado tiene pruebas', () => {
    expect(suggestBase([row(1, 'running', { passed: 10, total: 10 }), row(2, 'done', null)])).toBeNull();
  });

  it('con un solo terminado lo dice así', () => {
    const tip = suggestBase([row(1, 'running', { passed: 141, total: 141 }), row(2, 'done', { passed: 138, total: 141 })]);
    expect(tip).toEqual({ attemptId: 't-a2', letter: 'B', text: 'B es el único terminado y pasa 138 de 141 pruebas' });
  });

  it('entre varios terminados elige el que más pruebas pasa', () => {
    const tip = suggestBase([row(1, 'done', { passed: 50, total: 60 }), row(2, 'done', { passed: 20, total: 20 })]);
    expect(tip.letter).toBe('B');
    expect(tip.text).toBe('B es la mejor base: pasa todas sus pruebas');
  });
});
