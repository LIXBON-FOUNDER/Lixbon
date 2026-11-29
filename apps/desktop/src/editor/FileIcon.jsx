// FileIcon.jsx — icono del lenguaje o la herramienta de cada archivo (tablero «IDE · Iconos
// de archivo»): primero por nombre (Dockerfile, package.json, LIXBON.md, .gitignore,
// vite.config.*), después las pruebas (.test.*, .spec.*) y por último la extensión.
// Sin icono conocido, el documento de línea en gris. Se usa en el árbol, las pestañas,
// Git, la paleta, los cambios del agente y el ADE.
import { Icono } from '@lixbon/icons';
import { FILE_ICON_SVG } from './fileIconData';

const BY_NAME = {
  dockerfile: 'docker',
  'docker-compose.yml': 'docker',
  'docker-compose.yaml': 'docker',
  'compose.yml': 'docker',
  'compose.yaml': 'docker',
  'package.json': 'npm',
  'package-lock.json': 'lock',
  'lixbon.md': 'lixbon',
  '.gitignore': 'git',
  '.gitattributes': 'git',
  '.gitmodules': 'git',
};

const BY_EXT = {
  ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx',
  json: 'json', jsonc: 'json', lock: 'lock', md: 'md', mdx: 'md', py: 'py', java: 'java', go: 'go', rs: 'rs',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', cs: 'cs', php: 'php', rb: 'rb', kt: 'kt', kts: 'kt',
  swift: 'swift', vue: 'vue', html: 'html', htm: 'html', css: 'css', scss: 'css', sass: 'css', less: 'css',
  sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'sh', yml: 'yml', yaml: 'yml', sql: 'sql', csv: 'csv',
  png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', avif: 'img', ico: 'img', svg: 'svg',
  pdf: 'pdf', txt: 'txt', log: 'txt', toml: 'conf', ini: 'conf', cfg: 'conf', conf: 'conf',
};

/** Clave del icono de un archivo, o null si no tiene uno propio. */
export function fileIconKey(name = '') {
  const lower = name.toLowerCase();
  if (BY_NAME[lower]) return BY_NAME[lower];
  if (lower.startsWith('.env')) return 'env';
  if (/^vite\.config\./.test(lower)) return 'vite';
  if (/\.(test|spec)\.[a-z0-9]+$/.test(lower)) return 'test';
  if (lower.endsWith('-lock.json') || lower.endsWith('.lockb')) return 'lock';
  const ext = lower.includes('.') ? lower.split('.').pop() : '';
  return BY_EXT[ext] || null;
}

export function FileIcon({ name, size = 15, className = '' }) {
  const key = fileIconKey(name);
  if (!key) return <Icono nombre="archivo" size={size} className={`fileicon fileicon--plain ${className}`.trim()} />;
  return (
    <svg
      className={`ico fileicon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: FILE_ICON_SVG[key] }}
    />
  );
}
