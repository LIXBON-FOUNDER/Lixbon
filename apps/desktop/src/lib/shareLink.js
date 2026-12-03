// shareLink.js — qué puertos son el frontend y el backend del proyecto, para compartir la app en
// desarrollo con un enlace (share.rs). Lo puro (candidatos a partir de los archivos del proyecto)
// está separado de lo que lee el disco y pregunta al sistema, para poder probarlo.
import { invoke } from '@tauri-apps/api/core';
import { readFileContent } from './tauri';

// Puertos por defecto de cada herramienta de frontend, por su dependencia en package.json.
const FRONT_DEFAULTS = [
  ['vite', 5173], ['next', 3000], ['react-scripts', 3000], ['@angular/cli', 4200], ['astro', 4321],
  ['nuxt', 3000], ['@sveltejs/kit', 5173], ['@remix-run/dev', 3000], ['gatsby', 8000], ['parcel', 1234],
];
/** Puertos que se prueban siempre, aunque el proyecto no los nombre. */
export const COMMON_FRONT = [5173, 5174, 3000, 4200, 4321, 8080];
export const COMMON_BACK = [8000, 8080, 3001, 4000, 5000, 8787, 9000];

// Carpetas típicas de un monorepo: se leen también sus package.json y .env.
export const SHARE_DIRS = ['', 'frontend', 'client', 'web', 'app', 'backend', 'server', 'api'];
export const SHARE_FILES = ['package.json', '.env', '.env.local', '.env.development', '.env.development.local', 'vite.config.js', 'vite.config.ts', 'vite.config.mjs', 'next.config.js', 'next.config.mjs'];
const BACK_DIR = /^(backend|server|api)\//;

const LOCAL_URL = /\b(?:https?|wss?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})/g;
const portOk = (n) => Number.isInteger(n) && n > 0 && n < 65536;

function add(map, port, why) {
  if (!portOk(port)) return;
  const cur = map.get(port);
  if (cur) { if (!cur.why.includes(why)) cur.why.push(why); } else map.set(port, { port, why: [why] });
}

/**
 * Candidatos a frontend y backend a partir de los archivos leídos (`{ 'ruta/relativa': texto }`).
 * El frontend sale de las herramientas y scripts de desarrollo; el backend, de las URLs locales
 * que el frontend usa (variables de entorno, proxy de Vite) y de los scripts de las carpetas de
 * servidor. Sin probar puertos: eso lo hace `detectSharePorts`.
 */
export function shareCandidates(files) {
  const front = new Map();
  const back = new Map();
  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== 'string') continue;
    const name = path.split('/').pop();
    const inBack = BACK_DIR.test(path);
    if (name === 'package.json') {
      let pkg;
      try { pkg = JSON.parse(text); } catch { continue; }
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const scripts = Object.values(pkg.scripts ?? {}).join(' \n ');
      const explicit = [...scripts.matchAll(/(?:--port[ =]|-p\s+|PORT=)(\d{2,5})/g)].map((m) => Number(m[1]));
      if (inBack || deps.express || deps.fastify || deps['@nestjs/core'] || deps.koa || deps.hono) {
        explicit.forEach((p) => add(back, p, `script de ${path}`));
      } else {
        explicit.forEach((p) => add(front, p, `script de ${path}`));
        for (const [dep, port] of FRONT_DEFAULTS) if (deps[dep] && !explicit.length) add(front, port, `${dep} en ${path}`);
      }
      // uvicorn / flask / django en los scripts
      for (const m of scripts.matchAll(/(?:uvicorn|flask|manage\.py runserver|gunicorn)[^\n]*?(?:--port[ =]|:)(\d{2,5})/g)) add(back, Number(m[1]), `script de ${path}`);
      continue;
    }
    if (/^vite\.config\./.test(name)) {
      const server = /server\s*:\s*\{[^}]*?port\s*:\s*(\d{2,5})/s.exec(text);
      if (server) add(front, Number(server[1]), path);
      for (const m of text.matchAll(LOCAL_URL)) add(back, Number(m[1]), `proxy en ${path}`);
      continue;
    }
    for (const m of text.matchAll(LOCAL_URL)) add(inBack ? front : back, Number(m[1]), path);
    if (inBack) for (const m of text.matchAll(/^\s*PORT\s*=\s*(\d{2,5})/gm)) add(back, Number(m[1]), path);
  }
  // Un puerto que es claramente el frontend no se ofrece como backend.
  for (const p of front.keys()) back.delete(p);
  return { front: [...front.values()], back: [...back.values()] };
}

/** Lee los archivos del proyecto que dicen qué puertos usa. */
export async function readShareFiles(root) {
  if (!root) return {};
  const sep = root.includes('\\') ? '\\' : '/';
  const out = {};
  await Promise.all(SHARE_DIRS.flatMap((dir) => SHARE_FILES.map(async (file) => {
    const rel = dir ? `${dir}/${file}` : file;
    try { out[rel] = await readFileContent(`${root}${sep}${rel.split('/').join(sep)}`); } catch { /* no existe */ }
  })));
  return out;
}

/**
 * Frontend y backend para compartir: los candidatos del proyecto más los puertos habituales, cada
 * uno con si hay algo escuchando. Primero los activos y los que nombra el proyecto.
 */
export async function detectSharePorts(root, { exclude = [] } = {}) {
  const { front, back } = shareCandidates(await readShareFiles(root));
  const all = [...new Set([...front.map((c) => c.port), ...back.map((c) => c.port), ...COMMON_FRONT, ...COMMON_BACK])].filter((p) => !exclude.includes(p));
  const probed = new Map(await invoke('share_probe', { ports: all }).catch(() => []));
  const list = (named, common) => {
    const map = new Map(named.map((c) => [c.port, { ...c, active: probed.get(c.port) === true }]));
    for (const p of common) if (!map.has(p) && probed.get(p) === true) map.set(p, { port: p, why: [], active: true });
    return [...map.values()].filter((c) => !exclude.includes(c.port)).sort((a, b) => Number(b.active) - Number(a.active) || b.why.length - a.why.length);
  };
  const fronts = list(front, COMMON_FRONT);
  const backs = list(back, COMMON_BACK).filter((c) => c.port !== fronts.find((f) => f.active)?.port);
  return { front: fronts, back: backs };
}
