import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { iconPng } from './icons.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist');
const pub = path.join(out, 'public');
const version = Date.now().toString(36);
// Commit para mostrar en el menú: Render lo da en RENDER_GIT_COMMIT; en local se lee de git.
let commit = (process.env.RENDER_GIT_COMMIT ?? '').slice(0, 7);
if (!commit) {
  try {
    commit = execSync('git rev-parse --short=7 HEAD', { cwd: path.resolve(import.meta.dirname, '..') }).toString().trim();
  } catch {
    commit = 'local';
  }
}
const built = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'medium', timeStyle: 'short' });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(root, 'src/client/main.ts')],
  bundle: true,
  minify: true,
  sourcemap: true,
  format: 'iife',
  target: ['safari15', 'chrome100'],
  outfile: path.join(pub, 'game.js'),
});

// Modo 3D (Three.js) en un archivo aparte: solo lo descarga quien lo activa.
await esbuild.build({
  entryPoints: [path.join(root, 'src/client/r3d-entry.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['safari15', 'chrome100'],
  outfile: path.join(pub, 'r3d.js'),
});

await esbuild.build({
  entryPoints: [path.join(root, 'src/server/server.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: path.join(out, 'server.cjs'),
  external: ['bufferutil', 'utf-8-validate'],
});

for (const f of fs.readdirSync(path.join(root, 'public'))) {
  const src = path.join(root, 'public', f);
  const text = /\.(html|js|css|webmanifest)$/.test(f);
  const data = text ? fs.readFileSync(src, 'utf8').replaceAll('__VERSION__', version).replaceAll('__COMMIT__', commit).replaceAll('__BUILT__', built) : fs.readFileSync(src);
  fs.writeFileSync(path.join(pub, f), data);
}
// Copias comprimidas (el servidor las manda a quien acepte gzip).
for (const f of fs.readdirSync(pub)) {
  if (/\.(js|css|html|webmanifest)$/.test(f)) fs.writeFileSync(path.join(pub, f + '.gz'), zlib.gzipSync(fs.readFileSync(path.join(pub, f)), { level: 9 }));
}
for (const size of [180, 192, 512]) fs.writeFileSync(path.join(pub, 'icons', `icon-${size}.png`), iconPng(size));

console.log(`Build ${version} (${commit}) listo en dist/`);
