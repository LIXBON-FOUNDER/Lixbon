import { describe, expect, it } from 'vitest';
import { bounds, clampPan, MAP_GAP, separate } from './mapLayout';

const size = (h = 120) => ({ w: 330, h });
const apart = (a, b, sa, sb) =>
  a.x + sa.w + MAP_GAP <= b.x || b.x + sb.w + MAP_GAP <= a.x || a.y + sa.h + MAP_GAP <= b.y || b.y + sb.h + MAP_GAP <= a.y;

describe('separate', () => {
  it('no mueve lo que no se pisa', () => {
    const wanted = { a: { x: 40, y: 40 }, b: { x: 40, y: 200 } };
    expect(separate(wanted, { a: size(), b: size() })).toEqual(wanted);
  });

  it('cuando una tarjeta crece, baja la de debajo', () => {
    const wanted = { a: { x: 40, y: 40 }, b: { x: 40, y: 194 } };
    const sizes = { a: size(300), b: size() };
    const pos = separate(wanted, sizes);
    expect(pos.a).toEqual({ x: 40, y: 40 });
    expect(pos.b).toEqual({ x: 40, y: 40 + 300 + MAP_GAP });
  });

  it('la que se arrastra se queda y aparta a la que tapa', () => {
    const wanted = { a: { x: 40, y: 40 }, b: { x: 60, y: 60 } };
    const sizes = { a: size(), b: size() };
    const pos = separate(wanted, sizes, 'b');
    expect(pos.b).toEqual({ x: 60, y: 60 });
    expect(apart(pos.a, pos.b, sizes.a, sizes.b)).toBe(true);
  });

  it('empuja en cadena sin dejar ninguna encima de otra', () => {
    const wanted = { a: { x: 40, y: 40 }, b: { x: 40, y: 180 }, c: { x: 40, y: 320 }, d: { x: 470, y: 40 } };
    const sizes = { a: size(400), b: size(), c: size(), d: size() };
    const pos = separate(wanted, sizes);
    const ids = Object.keys(pos);
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) expect(apart(pos[ids[i]], pos[ids[j]], sizes[ids[i]], sizes[ids[j]])).toBe(true);
    }
  });
});

describe('bounds y clampPan', () => {
  it('mide el conjunto', () => {
    expect(bounds({ a: { x: 40, y: 40 }, b: { x: 470, y: 300 } }, { a: size(), b: size() })).toEqual({ x0: 40, y0: 40, x1: 800, y1: 420 });
  });

  it('deja ver la tarjeta más lejana pero no perder todas', () => {
    const area = { x0: 40, y0: 40, x1: 2000, y1: 400 };
    const view = { w: 1000, h: 600 };
    expect(clampPan({ x: -5000, y: 0 }, area, view)).toEqual({ x: -1040, y: 0 });
    expect(clampPan({ x: 5000, y: 0 }, area, view)).toEqual({ x: 0, y: 0 });
  });
});
