// Production build: bundles src/ into assets/ and writes index.html, sw.js and the manifest
// at the repository root so GitHub Pages can serve the repository as-is (no build step on Pages).
import { build, context } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const options = {
  entryPoints: { app: 'src/main.tsx' },
  outdir: 'assets',
  bundle: true,
  format: 'esm',
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  minify: !watch,
  sourcemap: false,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
  logLevel: 'info',
};

function writeShell() {
  const js = readFileSync('assets/app.js');
  const css = readFileSync('assets/app.css');
  const hash = createHash('sha256').update(js).update(css).digest('hex').slice(0, 10);
  const html = readFileSync('src/static/index.html', 'utf8').replaceAll('__BUILD__', hash);
  writeFileSync('index.html', html);
  const assets = ['./', 'index.html', `assets/app.js?v=${hash}`, `assets/app.css?v=${hash}`, 'manifest.webmanifest', 'icons/icon.png'];
  const sw = readFileSync('src/static/sw.js', 'utf8').replaceAll('__BUILD__', hash).replace('__ASSETS__', JSON.stringify(assets));
  writeFileSync('sw.js', sw);
  writeFileSync('manifest.webmanifest', readFileSync('src/static/manifest.webmanifest'));
  console.log(`Build ${hash}`);
}

if (watch) {
  const ctx = await context({ ...options, plugins: [{ name: 'shell', setup: (b) => b.onEnd(() => writeShell()) }] });
  await ctx.watch();
} else {
  rmSync('assets', { recursive: true, force: true });
  mkdirSync('assets', { recursive: true });
  await build(options);
  writeShell();
}
