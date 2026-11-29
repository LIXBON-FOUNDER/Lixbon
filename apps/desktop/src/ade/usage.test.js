import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERROR_KINDS, USAGE_QUERY_SPECS, USAGE_STATUSES, validateUsageReport, validateUsageResponse } from './usageContract';
import { ADE_QUERY_NAMES } from './coreQueries';
import { CANONICAL_REPORT, LOADING, NOW, PROVIDERS, live, report } from './testFixtures/usageFixtures';

// LXO-206 · contrato y modelo de la vista de Usage contra el informe canónico del Core y variantes que debe rechazar o distinguir.
const clone = (v) => JSON.parse(JSON.stringify(v));
const bad = (r) => expect(() => validateUsageResponse(r)).toThrow(/ade_query_invalid_response: usage_report/);

describe('usage_report · contrato cliente', () => {
  it('acepta el informe canónico del Core, su respuesta viva, el primer sondeo y cada variante', () => {
    expect(validateUsageReport(CANONICAL_REPORT)).toBe(CANONICAL_REPORT);
    const r = live();
    expect(validateUsageResponse(r)).toBe(r);
    expect(validateUsageResponse(LOADING)).toBe(LOADING);
    for (const make of Object.values(PROVIDERS)) expect(() => validateUsageReport(report([make()]))).not.toThrow();
    // La fixture cubre los cuatro tipos de proveedor que el contrato distingue.
    expect(CANONICAL_REPORT.providers.map((p) => p.status)).toEqual(['fresh', 'fresh', 'unknown', 'unsupported']);
  });

  it('el vocabulario del contrato es cerrado y completo', () => {
    expect(USAGE_STATUSES).toEqual(['fresh', 'stale', 'unknown', 'unsupported', 'environment_blocked']);
    expect(ERROR_KINDS).toEqual(['auth_required', 'rate_limited', 'provider_unavailable', 'unsupported', 'environment_blocked', 'internal']);
  });

  it('rechaza lo que no es del contrato, sin completarlo ni reinterpretarlo', () => {
    bad(null);
    bad({ ...live(), v: 2 });
    bad({ ...live(), status: 'casi' });
    bad({ ...live(), refreshing: 'si' });
    bad({ ...LOADING, report: CANONICAL_REPORT }); // «cargando» no trae informe
    bad({ ...live(), report: null });
    bad(live(report([PROVIDERS.alLimite()], { version: 2 })));
    bad(live(report([PROVIDERS.alLimite()], { generated_at_ms: -1 })));
    const mut = (fn) => { const r = clone(live()); fn(r.report); bad(r); };
    mut((r) => { r.providers[0].status = 'brillante'; });
    mut((r) => { delete r.providers[0].support.fields.cost; }); // lo que no se ofrece se declara `unsupported`, no se omite
    mut((r) => { r.providers[0].support.fields.cost = { state: 'quizas' }; });
    mut((r) => { r.providers[0].snapshot.windows[0].used_percent = 150; });
    mut((r) => { r.providers[0].snapshot.windows[0].used_percent = -1; });
    mut((r) => { r.providers[0].snapshot.provenance = 'adivinado'; });
    mut((r) => { r.providers[0].snapshot.provider = 'otro-distinto'; });
    mut((r) => { r.providers[0].snapshot.models[0].cost_usd = -3; });
    mut((r) => { r.providers[2].error.kind = 'explotó'; });
    mut((r) => { r.providers.push(clone(r.providers[0])); }); // un proveedor repetido
    mut((r) => { delete r.providers[0].snapshot; }); // fresh sin snapshot
    mut((r) => { r.providers[3].snapshot = clone(r.providers[0].snapshot); r.providers[3].snapshot.provider = 'minimo'; }); // unsupported con snapshot
    mut((r) => { r.providers[2].snapshot = clone(r.providers[0].snapshot); r.providers[2].snapshot.provider = 'otro'; }); // unknown con snapshot
  });

  it('la query está en la tabla del ADE y la petición solo lleva refresh cuando se pide', () => {
    expect(ADE_QUERY_NAMES).toContain('usage_report');
    const spec = USAGE_QUERY_SPECS.usage_report;
    expect(spec.request({})).toEqual({});
    expect(spec.request(undefined)).toEqual({});
    expect(spec.request({ refresh: 'si' })).toEqual({});
    expect(spec.request({ refresh: true })).toEqual({ refresh: true });
  });
});
