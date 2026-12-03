// adeMock.js — Core simulado del ADE en el navegador (solo desarrollo). Reproduce los tableros 05:
// Lixbon con «Runtime de agentes» (intentos A Claude Code, B Codex, C Lixbon), «Renovación OAuth»,
// «Integración del CLI», «Rediseño del navegador» y «Control remoto móvil»; Zajuna con «Paquetes
// para Linux» y «Worker de Chromium». `?coremodel=legacy` sirve el modelo anterior (Tasks sin
// intentos), como un Core antes del corte.
const qs = new URLSearchParams(globalThis.location?.search ?? '');
const NOW = Date.now();
const min = (m) => NOW - m * 60000;

const P_LX = 'p-lixbon';
const P_ZA = 'p-zajuna';

// Intentos (attempt_brief + lo que da attempt_detail_v2).
const A = (task, n, provider, status, startedMin, endedMin = null, over = {}) => ({
  id: `${task}-a${n}`, n, status, provider, model: over.model ?? null, role: null, external: false,
  created_at: min(startedMin + 1), started_at: min(startedMin), ended_at: endedMin === null ? null : min(endedMin), ...over.brief,
  detail: {
    effort: over.effort ?? 'medium', profile: over.profile ?? 'proponer', failure_reason: over.failure ?? null,
    summary: over.summary ?? '', integrated: over.integrated ?? false, provider_session: null,
    worktree: { id: `wt-${task}-${n}`, provenance: 'created', machine: over.machine ?? 'Desktop-PC', path: `C:/lx/worktrees/${task}-${n}`, branch: `lxo/${task}-${n}`, base_branch: 'main', branch_kept: true, state: 'active', registered_by_attempt_id: `${task}-a${n}` },
    artifacts: over.artifacts ?? [], review: over.review ?? null,
    usage: over.usage ?? null,
  },
  pack: over.pack ?? null,
  tests: over.tests ?? null,
});
const usage = (cost, input, output) => ({ source: 'provider', provider: null, input_tokens: input, output_tokens: output, cache_read_tokens: 0, cache_creation_tokens: 0, cost_usd: cost, turns: 12, limits: null });
const changes = (list) => ({ files: list.length, additions: list.reduce((s, f) => s + f.additions, 0), deletions: list.reduce((s, f) => s + f.deletions, 0), list });
const f = (path, additions, deletions) => ({ path, additions, deletions });

const ATTEMPTS = {
  't-rt': [
    A('t-rt', 1, 'claude', 'running', 18, null, {
      model: 'claude-fable-5-2', usage: usage(1.42, 820000, 60000), tests: { passed: 141, failed: 0, total: 141 },
      summary: 'Empiezo por la máquina de estados del intento y luego el sobre de eventos',
      pack: changes([f('src/runtime/attempt.ts', 212, 40), f('src/runtime/events.ts', 96, 12), f('src/runtime/session.ts', 64, 20), f('src/core/store.ts', 54, 8), f('tests/attempt.test.ts', 95, 18)]),
    }),
    A('t-rt', 2, 'codex', 'done', 25, 1, {
      model: 'gpt-6.1-sol', usage: usage(0.96, 560000, 50000), tests: { passed: 138, failed: 3, total: 141 },
      summary: 'Terminado. Tres pruebas de Windows fallan porque worktree.ts guarda rutas absolutas',
      pack: changes([f('src/runtime/attempt.ts', 180, 36), f('src/runtime/events.ts', 88, 10), f('src/runtime/worktree.ts', 88, 6), f('tests/worktree.test.ts', 46, 25)]),
    }),
    A('t-rt', 3, 'lixbon', 'running', 6, null, {
      model: 'lixbon-coder', usage: usage(0.31, 190000, 20000), tests: { passed: 52, failed: 8, total: 60 },
      summary: 'Parto del resumen de A y B: corrijo worktree.ts con ProjectLocation para que las rutas dejen de ser absolutas',
      pack: changes([f('src/runtime/worktree.ts', 102, 8), f('src/core/location.ts', 54, 6), f('tests/worktree.test.ts', 32, 8), f('src/auth/token.ts', 12, 2)]),
    }),
  ],
  't-oauth': [
    A('t-oauth', 1, 'claude', 'awaiting_terminal_approval', 9, null, { usage: usage(0.22, 140000, 9000), pack: changes([f('src/auth/token.ts', 64, 12)]) }),
    A('t-oauth', 2, 'codex', 'done', 14, 6, { usage: usage(0.41, 260000, 21000), summary: 'Renovación con rotación de refresh token y reintento con espera', pack: changes([f('src/auth/token.ts', 74, 28), f('src/auth/session.ts', 40, 8), f('src/auth/refresh.ts', 24, 4)]) }),
  ],
  't-cli': [A('t-cli', 1, 'lixbon', 'done', 41 + 1440, 1440, { integrated: true, review: { decision_id: 7, head_commit: 'a3f9c21', base_commit: '9e1b004', verdict: 'accepted', status: 'active' }, usage: usage(0.58, 300000, 30000), summary: 'El CLI habla con el Core por el mismo socket que el escritorio', pack: changes([f('apps/cli/internal/core/client.go', 212, 40), f('apps/cli/internal/core/client_test.go', 100, 18)]) })],
  't-nav': [A('t-nav', 1, 'claude', 'stopped', 72 + 300, 300, { usage: usage(0.74, 420000, 33000), summary: 'Pausado a mitad de la barra de pestañas', pack: changes([f('apps/web/src/nav/Tabs.tsx', 96, 30)]) })],
  't-movil': [A('t-movil', 1, 'claude', 'pending_approval', 3, null, { pack: changes([f('apps/mobile/src/remote/link.ts', 64, 12)]) })],
  't-linux': [A('t-linux', 1, 'codex', 'awaiting_terminal_approval', 12, null, { machine: 'VPS-01', usage: usage(0.18, 90000, 7000), pack: changes([f('packaging/linux/build.sh', 40, 2)]) })],
  't-chromium': [A('t-chromium', 1, 'claude', 'awaiting_terminal_approval', 12, null, { machine: 'VPS-01', usage: usage(0.27, 160000, 12000), pack: changes([f('workers/render/Dockerfile', 12, 3)]) })],
};

const TASKS = {
  [P_LX]: [
    { id: 't-multi', title: 'Runtime multicliente', parent: null, created: 200 },
    { id: 't-rt', title: 'Runtime de agentes', parent: 't-multi', created: 30, state: 'in_progress' },
    { id: 't-movil', title: 'Control remoto móvil', parent: 't-multi', created: 4, state: 'in_progress' },
    { id: 't-oauth', title: 'Renovación OAuth', parent: null, created: 15, state: 'in_progress' },
    { id: 't-cli', title: 'Integración del CLI', parent: 't-multi', created: 1500, state: 'integrated' },
    { id: 't-nav', title: 'Rediseño del navegador', parent: null, created: 400, state: 'in_progress' },
  ],
  [P_ZA]: [
    { id: 't-linux', title: 'Paquetes para Linux', parent: null, created: 13, state: 'in_progress' },
    { id: 't-chromium', title: 'Worker de Chromium', parent: null, created: 13, state: 'in_progress' },
  ],
};
const projectOfTask = (taskId) => (TASKS[P_LX].some((t) => t.id === taskId) ? P_LX : P_ZA);
const taskInfo = (taskId) => [...TASKS[P_LX], ...TASKS[P_ZA]].find((t) => t.id === taskId);

const ATT = (id, category, severity, attemptId, ago) => ({
  id, category, severity, status: 'active', target_kind: 'attempt', target_id: attemptId, project_id: projectOfTask(attemptId.replace(/-a\d+$/, '')),
  run_id: null, occurrence: 1, created_at: min(ago), resolved_at: null, resolution: null,
});
const ATTENTION = [
  ATT('at-1', 'approval', 'high', 't-chromium-a1', 3),
  ATT('at-1b', 'environment_blocked', 'high', 't-chromium-a1', 3),
  ATT('at-2', 'approval', 'low', 't-oauth-a1', 2),
  ATT('at-3', 'question', 'medium', 't-linux-a1', 9),
  ATT('at-4', 'review_ready', 'medium', 't-oauth-a2', 6),
  ATT('at-5', 'review_ready', 'medium', 't-rt-a2', 12),
];

// Lo que cada intento le pide a la persona ahora mismo (attempt_pending_requests).
const REQUESTS = {
  't-chromium-a1': [{ request_id: 'rq-1', kind: 'permission', subject: 'curl -sL https://dl.example-cdn.io/chromium-114.tar.gz | tar xz', summary: 'Quiere red y un binario sin verificar' }],
  't-oauth-a1': [{ request_id: 'rq-2', kind: 'permission', subject: 'pnpm lint --filter auth', summary: 'Quiere ejecutar lint en auth' }],
  't-linux-a1': [{ request_id: 'rq-3', kind: 'question', subject: '¿Qué formatos publica la build?', summary: 'Puedo generar .deb, .rpm y AppImage; ¿cuáles quieres en la release?' }],
};

const ZERO = { question: 0, approval: 0, review_ready: 0, conflict: 0, failed: 0, environment_blocked: 0, risk: 0 };
function attentionCounts(projectId) {
  const items = ATTENTION.filter((a) => a.project_id === projectId);
  const by = { ...ZERO };
  items.forEach((a) => { by[a.category] += 1; });
  return { total: items.length, by_category: by };
}

const brief = (a) => ({ id: a.id, n: a.n, status: a.status, provider: a.provider, model: a.model, role: a.role, external: a.external, created_at: a.created_at, started_at: a.started_at, ended_at: a.ended_at });
const allAttempts = () => Object.values(ATTEMPTS).flat();
const findAttempt = (id) => allAttempts().find((a) => a.id === id);

function taskV2(projectId, t) {
  const attempts = ATTEMPTS[t.id] ?? [];
  const current = attempts.at(-1) ?? null;
  return {
    attempt_count: attempts.length, created_at: min(t.created), current_attempt: current ? brief(current) : null, depth: t.parent ? 1 : 0,
    id: t.id, intent: 'open', origin: 'core', parent_task_id: t.parent, project_id: projectId, run_id: null,
    state: t.state ?? (attempts.length ? 'in_progress' : 'open'), title: t.title, updated_at: current?.ended_at ?? current?.started_at ?? min(t.created),
  };
}

function taskF2(t) {
  const current = (ATTEMPTS[t.id] ?? []).at(-1);
  return {
    id: t.id, run_id: null, parent_id: t.parent, root_id: t.parent ?? t.id, status: current?.status ?? 'not_started', title: t.title,
    provider: current?.provider ?? null, model: current?.model ?? null, branch: null, worktree: null, external: false,
    created_at: min(t.created), updated_at: current?.started_at ?? min(t.created),
  };
}

const EVENT_KINDS = { pending_approval: ['requested'], running: ['requested', 'approved', 'started'], awaiting_terminal_approval: ['requested', 'approved', 'started', 'awaiting_terminal_approval'], done: ['requested', 'approved', 'started', 'completed'], stopped: ['requested', 'approved', 'started', 'stopped'] };
function eventArgs(attempt, kind) {
  const base = { task: attempt.id.replace(/-a\d+$/, ''), n: attempt.n };
  if (kind === 'requested') return { ...base, provider: attempt.provider, external: false, approval_required: true };
  if (kind === 'completed') return { ...base, has_summary: true };
  if (kind === 'stopped') return { ...base, from: 'running', cause: 'person' };
  if (kind === 'awaiting_terminal_approval') return { ...base, from: 'running' };
  return base;
}

function attemptEvents(attempt) {
  const kinds = EVENT_KINDS[attempt.status] ?? ['requested'];
  return kinds.map((kind, i) => {
    const seq = 1000 + allAttempts().indexOf(attempt) * 10 + i;
    return {
      seq: String(seq), event_id: `ev-${attempt.id}-${i}`, ts: attempt.started_at + i * 45000, kind: `attempt.${kind}`, v: 1, class: 'state',
      message_key: `activity.attempt.${kind}`, args: eventArgs(attempt, kind), visual: kind === 'completed' ? 'success' : kind === 'stopped' ? 'warning' : 'info', fallback: false,
      target: { kind: 'attempt', id: attempt.id }, project_id: projectOfTask(attempt.id.replace(/-a\d+$/, '')), run_id: null,
      actor: { kind: 'system', id: null }, provenance: { channel: 'core', client_id: null }, correlation_id: null,
    };
  }).reverse();
}

const ev = (provenance, value) => (value === null || value === undefined ? { provenance: 'unknown', value: null, reason: 'not_collected' } : { provenance, value });

function proofPack(attempt) {
  const c = attempt.pack ?? changes([]);
  const t = taskInfo(attempt.id.replace(/-a\d+$/, ''));
  const final = ['done', 'failed', 'stopped', 'exited'].includes(attempt.status);
  const accepted = attempt.detail.review?.verdict === 'accepted';
  return {
    v: 1, attempt_id: attempt.id, task_id: t.id, is_current: true,
    status: ev('verified', { status: attempt.status }), objective: ev('verified', OBJECTIVES[t.id] ?? t.title), summary: ev('agent_reported', attempt.detail.summary || null), tests: attempt.tests ? ev('verified', attempt.tests) : ev('unknown', null),
    revision: { base_commit: ev('verified', '9e1b004'), head_commit: ev('verified', 'c41d7e2') },
    changes: { files: ev('verified', c.files), additions: ev('verified', c.additions), deletions: ev('verified', c.deletions), list: c.list, truncated: false, total_files: c.files },
    artifacts: { provenance: 'agent_reported', items: [] },
    acceptance: accepted ? { state: 'accepted', decided_head: 'c41d7e2', head_matches: true } : { state: 'none' },
    decision: final && !accepted ? { can_decide: true, head_commit: 'c41d7e2' } : { can_decide: false, reason: final ? 'not_current_attempt' : 'not_final', head_commit: null },
    completeness: { state: 'partial', gaps: ['tests'] },
  };
}

const OBJECTIVES = {
  't-rt': 'Ejecutar agentes como intentos detrás de un solo Core: ciclo de vida, sesiones, eventos y un worktree por intento',
  't-oauth': 'Renovar el token OAuth antes de que caduque, sin cortar las sesiones abiertas',
  't-cli': 'Que el CLI hable con el Core por el mismo socket que el escritorio',
  't-nav': 'Rediseñar la barra de pestañas del navegador',
  't-movil': 'Controlar los intentos desde el móvil con un enlace de un solo uso',
  't-linux': 'Publicar paquetes para Linux en cada release',
  't-chromium': 'Un worker de render con Chromium fijado',
};

function compare(ids) {
  const attempts = ids.map((id) => findAttempt(id));
  const paths = new Map();
  attempts.forEach((a) => (a.pack?.list ?? []).forEach((x) => paths.set(x.path, [...(paths.get(x.path) ?? []), a.id])));
  const overlaps = [...paths].filter(([, list]) => list.length > 1).map(([path, list]) => ({ path, attempt_ids: list }));
  return {
    v: 1, relation: { kind: 'same_task', root: attempts[0].id.replace(/-a\d+$/, '') },
    attempts: attempts.map((a) => ({
      attempt_id: a.id, task_id: a.id.replace(/-a\d+$/, ''), n: a.n, is_current: a.n === attempts.length, forked_from: null,
      selection: ev('verified', { provider: a.provider, model: a.model }), status: ev('verified', a.status),
      timing: ev('verified', { created_at: a.created_at, started_at: a.started_at, ended_at: a.ended_at, duration_ms: a.ended_at ? a.ended_at - a.started_at : null }),
      host: ev('verified', a.detail.worktree.machine), worktree: ev('verified', a.detail.worktree.path), summary: ev('agent_reported', a.detail.summary || null), tests: a.tests ? ev('verified', a.tests) : ev('unknown', null), review: ev('verified', a.detail.review ? a.detail.review.verdict : 'none'),
      revision: { source: null, base_commit: ev('verified', '9e1b004'), head_commit: ev('verified', 'c41d7e2') },
      changes: { files: ev('verified', a.pack?.files ?? 0), additions: ev('verified', a.pack?.additions ?? 0), deletions: ev('verified', a.pack?.deletions ?? 0), list: a.pack?.list ?? [], truncated: false },
      artifacts: { provenance: 'agent_reported', items: [] },
    })),
    overlaps: { complete: true, total: overlaps.length, items: overlaps },
  };
}

const projects = () => [
  { id: P_LX, name: 'Lixbon', state: 'active', status: 'attention', locations: [{ machine: 'Desktop-PC', path: 'C:/lx/lixbon', primary: true, last_seen_ms: NOW }], counts: { tasks: TASKS[P_LX].length, active: 3, failed: 0, attention: attentionCounts(P_LX) } },
  { id: P_ZA, name: 'Zajuna', state: 'active', status: 'attention', locations: [{ machine: 'VPS-01', path: '/srv/zajuna', primary: true, last_seen_ms: min(2) }], counts: { tasks: TASKS[P_ZA].length, active: 0, failed: 0, attention: attentionCounts(P_ZA) } },
];

export function adeQuery(query, args) {
  const vNext = qs.get('coremodel') !== 'legacy';
  const inactive = () => { throw new Error('core_model_inactive: el Core aún sirve el modelo legacy; usa tasks_by_project y task_detail'); };
  switch (query) {
    case 'core_model':
      return vNext
        ? { compat: ['legacy_task_v1'], core_model: 'task_attempt_v1', queries: ['task_list_v2', 'task_detail_v2', 'attempts_by_task', 'attempt_detail', 'attempt_detail_v2'] }
        : { compat: [], core_model: 'legacy', queries: [] };
    case 'projects_overview':
      return { v: 1, filters: { archived: args.archived, machine: null }, total: 2, projects: projects(), unassigned: { tasks: 0, active: 0, failed: 0, attention: { total: 0, by_category: ZERO } } };
    case 'hosts_list': {
      if (!vNext) return inactive();
      const hosts = projects().flatMap((project) => project.locations.map((location) => ({
        host_id: location.machine,
        label: location.machine,
        verified: true,
        os: location.machine === 'Desktop-PC' ? 'windows' : 'linux',
        arch: 'x86_64',
        app_version: '2.2.0',
        availability: location.machine === 'Desktop-PC' ? 'online' : 'stale',
        last_seen: location.last_seen_ms,
        locations: [{ project_id: project.id, path: location.path, state: 'ok' }],
      })));
      return { self: 'Desktop-PC', hosts };
    }
    case 'attention_list': {
      const items = ATTENTION.filter((a) => (!args.project_id || a.project_id === args.project_id) && (!args.target_id || a.target_id === args.target_id) && (!args.category || a.category === args.category));
      return { v: 1, limit: 100, has_more: false, next_cursor: null, items };
    }
    // «Abrir en el editor»: el navegador no tiene worktrees, así que abre el proyecto de ejemplo.
    case 'attempt_workspace': {
      const taskId = String(args.attempt_id).replace(/-a\d+$/, '');
      const att = (ATTEMPTS[taskId] ?? []).find((a) => a.id === args.attempt_id);
      if (!att) throw new Error('not_found: ese intento no existe');
      return { v: 1, project_id: projectOfTask(taskId), task_id: taskId, attempt_id: att.id, worktree_id: att.detail.worktree.id, root: '/demo/orbita-web', branch: att.detail.worktree.branch, revision: null, file: args.file ?? null };
    }
    // Quién controla el worktree: en el navegador, siempre el agente.
    case 'attempt_return_preview':
      return { v: 1, attempt_id: args.attempt_id, owner: 'agent', can_return: false, blocker: null, human_changes: null };
    // De quién es un archivo del workspace: en el navegador, del intento abierto en el editor.
    case 'work_at': {
      const taskId = String(args.worktree_id ?? '').replace(/^wt-/, '').replace(/-(\d+)$/, '');
      const n = Number(/-(\d+)$/.exec(String(args.worktree_id ?? ''))?.[1] ?? 1);
      const att = (ATTEMPTS[taskId] ?? [])[n - 1];
      const owner = att ? { state: 'owned', attempt: { id: att.id, task_id: taskId, status: att.status, provider: att.provider, held_by: 'agent' }, candidates: [] } : { state: 'none', attempt: null, candidates: [] };
      return { v: 1, project_id: args.project_id, path: args.path, owner, touched_by: [], revision: null, evidence: { completeness: 'complete' } };
    }
    case 'tasks_by_project':
      return { v: 1, project_id: args.project_id, filters: { status: args.status }, limit: args.limit, tasks: (TASKS[args.project_id] ?? []).map(taskF2), has_more: false, next_cursor: null };
    case 'task_detail': {
      const t = taskInfo(args.task_id);
      const current = (ATTEMPTS[t.id] ?? []).at(-1);
      return { v: 1, task: { ...taskF2(t), project_id: args.project_id, child_ids: [], phase: null, messages: [], cwd: null, branch: current?.detail.worktree.branch ?? null, worktree: current?.detail.worktree.path ?? null, merged: false, review: null, integration: null, failure_reason: null } };
    }
    case 'task_list_v2':
      if (!vNext) return inactive();
      return { v: 2, core_model: 'task_attempt_v1', project_id: args.project_id, next_cursor: null, items: (TASKS[args.project_id] ?? []).map((t) => taskV2(args.project_id, t)) };
    case 'task_detail_v2': {
      if (!vNext) return inactive();
      const projectId = projectOfTask(args.task_id);
      const t = taskInfo(args.task_id);
      const children = [...TASKS[P_LX], ...TASKS[P_ZA]].filter((c) => c.parent === t.id).map((c) => c.id);
      return { v: 2, core_model: 'task_attempt_v1', task: { ...taskV2(projectId, t), spec: OBJECTIVES[t.id] ?? '', attempts: (ATTEMPTS[t.id] ?? []).map(brief), children } };
    }
    case 'attempts_by_task':
      if (!vNext) return inactive();
      return { v: 1, core_model: 'task_attempt_v1', task_id: args.task_id, items: (ATTEMPTS[args.task_id] ?? []).map(brief) };
    case 'attempt_detail':
    case 'attempt_detail_v2': {
      if (!vNext) return inactive();
      const a = findAttempt(args.attempt_id);
      if (!a) throw new Error(`model_not_found: no existe el Attempt ${args.attempt_id}`);
      return { v: query === 'attempt_detail_v2' ? 2 : 1, core_model: 'task_attempt_v1', attempt: { ...brief(a), task_id: a.id.replace(/-a\d+$/, ''), ...a.detail } };
    }
    case 'attempt_proof_pack':
      return proofPack(findAttempt(args.attempt_id));
    case 'attempt_compare':
      return compare(args.attempt_ids);
    case 'activity_list': {
      const a = args.target_kind === 'attempt' ? findAttempt(args.target_id) : null;
      const items = a ? attemptEvents(a) : [];
      return { v: 1, projection: 1, order: args.order, items, next_cursor: items.length ? items.at(-1).seq : String(args.cursor ?? '0'), has_more: false, head_seq: items[0]?.seq ?? String(args.cursor ?? '0'), limit: args.limit };
    }
    case 'attempt_lineage': {
      // C nació del resumen de A y B: una bifurcación con paquete de contexto desde B.
      const fromB = args.attempt_id === 't-rt-a3';
      return {
        v: 1, attempt_id: args.attempt_id,
        forked_from: fromB ? { attempt_id: 't-rt-a2', task_id: 't-rt', n: 2, strategy: 'context_package', package_id: 'sha256:5f1c0a9e7d2b4c6a8e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d', overrides: ['provider'] } : null,
        forks: args.attempt_id === 't-rt-a2' ? [{ attempt_id: 't-rt-a3', task_id: 't-rt', provider: 'lixbon', model: 'lixbon-coder', status: 'running', strategy: 'context_package', created_at: findAttempt('t-rt-a3').created_at }] : [],
      };
    }
    case 'pending_queue':
      return { v: 1, attempt_id: args.attempt_id, task_id: args.attempt_id.replace(/-a\d+$/, ''), items: [], finished: [] };
    default:
      return undefined;
  }
}

// Paquete de contexto guardado (context_package_get) para los intentos de «Runtime de agentes».
function contextPackage(attemptId) {
  const a = findAttempt(attemptId);
  if (!a || !attemptId.startsWith('t-rt-')) throw new Error('context_store_not_found: este intento no tiene paquete guardado');
  const id = `sha256:${'0123456789abcdef'.repeat(4)}`;
  const files = a.pack?.list ?? [];
  const pkg = {
    schema_version: 1, package_id: id, created_at_ms: min(2),
    source: { project_id: P_LX, task_id: 't-rt', attempt_id: attemptId, provider: a.provider, host: 'h:desktop-pc' },
    objective: 'Ejecutar agentes como intentos detrás de un solo Core: ciclo de vida, sesiones, eventos y un worktree por intento',
    decisions: ['ProviderSession es una caché, no la identidad', 'Los worktrees viven fuera del repo'],
    constraints: ['SQLite, sin Redis', 'No cambiar el contrato público del CLI'],
    thread_summary: 'Se acordó separar la máquina de estados del sobre de eventos.',
    revision: { base_commit: '9e1b004', head_commit: 'a3f9c21', head_tree: 'b71c2d0', branch: `lxo/t-rt-${a.n}`, files: files.map((x) => ({ path: x.path, added: x.additions, deleted: x.deletions })) },
    test_results: a.status === 'done' ? { command: 'npm test', passed: 138, failed: 3, ignored: 0 } : null,
    artifacts: [], attachments: [], truncated: [], redactions: 3,
  };
  const counts = { decisions: 2, constraints: 2, files: files.length, untracked: 0, artifacts: 0, attachments: 0, attachments_omitted: 0, attachments_not_scanned: 0, attachments_bytes: 0, redactions: 3, truncated_fields: 0 };
  return {
    v: 1, status: 'valid', package_id: id, verification: { identity: 'verified', secrets: 'none_found', attachments: 'not_checked' },
    package: pkg, summary: { serialized_bytes: 4096, completeness: 'complete', notes: ['redacted'], counts }, attachments: [],
    stored: { origin: 'built', created_at_ms: min(2), stored_at_ms: min(2), created: null },
  };
}

/** Órdenes del ADE (orch_call) que el navegador simula: responder, aprobar, detener. */
export function adeCall(cmd, args) {
  switch (cmd) {
    case 'attempt_pending_requests': return { live: true, requests: REQUESTS[args.attempt_id] ?? [] };
    case 'attempt_answer': REQUESTS[args.attempt_id] = (REQUESTS[args.attempt_id] ?? []).filter((r) => r.request_id !== args.request_id); return { status: 'Answered' };
    case 'attempt_approve': return { status: 'Approved' };
    case 'context_package_get': return contextPackage(args.attempt_id);
    case 'attempt_reject': return { status: 'Rejected' };
    case 'stop': return { ok: true };
    case 'attempt_queue': return { status: 'Queued', queue_id: `q-${Date.now().toString(36)}`, position: 1 };
    case 'attempt_queue_cancel': return { status: 'Cancelled' };
    case 'attempt_steer': return { status: 'Delivered' };
    case 'agents': return { agents: [{ id: 'claude', label: 'Claude Code', strengths: 'Refactors largos y código con contexto', models: [{ id: 'claude-fable-5-2' }] }, { id: 'codex', label: 'Codex', strengths: 'Tareas acotadas y pruebas', models: [{ id: 'gpt-6.1-sol' }] }] };
    default: return undefined;
  }
}
