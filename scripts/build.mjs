import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { iconPng } from './icons.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist');
const pub = path.join(out, 'public');
const version = Date.now().toString(36);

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
  const data = text ? fs.readFileSync(src, 'utf8').replaceAll('__VERSION__', version) : fs.readFileSync(src);
  fs.writeFileSync(path.join(pub, f), data);
}
for (const size of [180, 192, 512]) fs.writeFileSync(path.join(pub, 'icons', `icon-${size}.png`), iconPng(size));

console.log(`Build ${version} listo en dist/`);
