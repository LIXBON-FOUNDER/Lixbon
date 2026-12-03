// Tauri busca cada sidecar en src-tauri/binaries/<nombre>-<target>[.exe].
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.argv[2];
if (bin !== 'lxo' && bin !== 'lixbond') throw new Error('Indica lxo o lixbond');
const crate = join(root, bin === 'lxo' ? 'lxo' : 'src-tauri');
const features = bin === 'lixbond' ? ['--no-default-features', '--features', 'headless'] : [];
const targetDir = resolve(process.env.CARGO_TARGET_DIR || join(crate, 'target'));
const triple = process.env.TAURI_ENV_TARGET_TRIPLE
  || /host: (\S+)/.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))?.[1];
if (!triple) throw new Error('No se pudo averiguar el target de Rust (rustc -vV)');

const out = join(root, 'src-tauri', 'binaries');
mkdirSync(out, { recursive: true });

const extension = (target) => target.includes('windows') ? '.exe' : '';
const filename = (target) => `${bin}-${target}${extension(target)}`;
const build = (target) => {
  execFileSync('cargo', [
    'build', '--locked', '--release', '--manifest-path', join(crate, 'Cargo.toml'),
    '--target-dir', targetDir, '--target', target, '--bin', bin, ...features,
  ], { stdio: 'inherit' });
  return join(targetDir, target, 'release', `${bin}${extension(target)}`);
};

if (triple === 'universal-apple-darwin') {
  const binaries = ['aarch64-apple-darwin', 'x86_64-apple-darwin'].map((target) => {
    const path = build(target);
    copyFileSync(path, join(out, filename(target)));
    return path;
  });
  execFileSync('lipo', ['-create', '-output', join(out, filename(triple)), ...binaries], { stdio: 'inherit' });
} else {
  copyFileSync(build(triple), join(out, filename(triple)));
}
console.log(`${bin} → src-tauri/binaries/${filename(triple)}`);
