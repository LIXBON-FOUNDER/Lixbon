import { describe, expect, it } from 'vitest';
import { shareCandidates } from './shareLink';

const ports = (list) => list.map((c) => c.port);

describe('shareCandidates', () => {
  it('saca el frontend de la herramienta y el backend de las URLs locales que usa', () => {
    const { front, back } = shareCandidates({
      'package.json': JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '^5' } }),
      '.env.local': 'VITE_API_URL=http://localhost:8000/api\nOTRA=1',
    });
    expect(ports(front)).toEqual([5173]);
    expect(ports(back)).toEqual([8000]);
  });

  it('respeta el puerto explícito del script y el proxy de Vite', () => {
    const { front, back } = shareCandidates({
      'package.json': JSON.stringify({ scripts: { dev: 'vite --port 5180' }, devDependencies: { vite: '^5' } }),
      'vite.config.ts': "export default { server: { port: 5180, proxy: { '/api': 'http://127.0.0.1:4000' } } }",
    });
    expect(ports(front)).toEqual([5180]);
    expect(ports(back)).toEqual([4000]);
  });

  it('en un monorepo, la carpeta del servidor da el backend', () => {
    const { front, back } = shareCandidates({
      'frontend/package.json': JSON.stringify({ dependencies: { next: '14' } }),
      'backend/package.json': JSON.stringify({ scripts: { dev: 'nodemon index.js --port 3001' }, dependencies: { express: '4' } }),
      'backend/.env': 'PORT=3001',
    });
    expect(ports(front)).toEqual([3000]);
    expect(ports(back)).toEqual([3001]);
  });

  it('un puerto de frontend nunca sale como backend', () => {
    const { back } = shareCandidates({
      'package.json': JSON.stringify({ devDependencies: { vite: '5' } }),
      '.env': 'PUBLIC_URL=http://localhost:5173',
    });
    expect(ports(back)).toEqual([]);
  });

  it('un package.json roto no rompe la detección', () => {
    expect(shareCandidates({ 'package.json': '{', '.env': 'API=http://localhost:9000' }).back[0].port).toBe(9000);
  });
});
