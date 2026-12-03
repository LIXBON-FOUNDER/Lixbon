import { describe, expect, it } from 'vitest';
import { layoutGraph, parseGraphLog, parseRefs } from './gitGraph';

const line = (...f) => f.join('\x1f');

describe('parseGraphLog', () => {
  it('lee padres y referencias', () => {
    const [c] = parseGraphLog(line('a'.repeat(40), 'b'.repeat(40) + ' ' + 'c'.repeat(40), 'Ana', '2026-11-20', 'merge', 'HEAD -> main, origin/main, tag: v1.0'));
    expect(c.short).toBe('aaaaaaa');
    expect(c.parents).toHaveLength(2);
    expect(c.refs).toEqual([{ name: 'main', kind: 'head' }, { name: 'origin/main', kind: 'remote' }, { name: 'v1.0', kind: 'tag' }]);
  });
  it('ignora origin/HEAD y líneas rotas', () => {
    expect(parseRefs('origin/HEAD, feat/x')).toEqual([{ name: 'feat/x', kind: 'local' }]);
    expect(parseGraphLog('basura\n')).toEqual([]);
  });
});

describe('layoutGraph', () => {
  const c = (hash, parents) => ({ hash, parents });
  it('una historia lineal ocupa un carril', () => {
    const { rows, width } = layoutGraph([c('c3', ['c2']), c('c2', ['c1']), c('c1', [])]);
    expect(width).toBe(1);
    expect(rows.map((r) => r.col)).toEqual([0, 0, 0]);
    expect(new Set(rows.map((r) => r.color)).size).toBe(1);
  });

  it('una rama abre un carril y la fusión lo cierra', () => {
    // m fusiona f en main: m(p: a, f) · f(p: a) · a
    const { rows, width } = layoutGraph([c('m', ['a', 'f']), c('f', ['a']), c('a', [])]);
    expect(width).toBe(2);
    expect(rows[0].parentCols).toEqual([0, 1]);
    expect(rows[1].col).toBe(1);
    // f baja al carril 0, donde ya se espera a «a»: el carril 1 se cierra.
    expect(rows[1].parentCols).toEqual([0]);
    expect(rows[1].after).toEqual(['a']);
    expect(rows[2].col).toBe(0);
    expect(rows[1].color).not.toBe(rows[0].color);
  });

  it('dos puntas sin fusionar conviven y convergen en su base', () => {
    const { rows } = layoutGraph([c('x', ['b']), c('y', ['b']), c('b', [])]);
    expect(rows[0].col).toBe(0);
    expect(rows[1].col).toBe(1);
    expect(rows[1].parentCols).toEqual([0]);
    expect(rows[2].before).toEqual(['b']);
  });
});
