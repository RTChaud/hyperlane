// Bundles each TypeScript test with esbuild and runs it with node:test.
import { build } from 'esbuild';
import { readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const only = process.argv.slice(2);
const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts') && (!only.length || only.some((o) => f.includes(o))));
rmSync('.test-build', { recursive: true, force: true });
await build({
  entryPoints: files.map((f) => `tests/${f}`),
  outdir: '.test-build',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outExtension: { '.js': '.mjs' },
  external: ['node:*'],
  logLevel: 'warning',
});
const run = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files.map((f) => `.test-build/${f.replace(/\.ts$/, '.mjs')}`)], { stdio: 'inherit' });
process.exit(run.status ?? 1);
