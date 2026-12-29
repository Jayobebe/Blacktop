/**
 * npm run check: types, then every `*:check` in package.json, a few at a time.
 * Lint, the build and the smoke tests (`npm run e2e`) are run apart.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

// Not here: ones that write files or make a whole build of their own.
const APART = new Set(['i18n:check', 'store:check']);
const jobs = ['npx tsc -p tsconfig.app.json --noEmit', ...Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).scripts).filter((s) => s.endsWith(':check') && !APART.has(s)).map((s) => `npm run -s ${s}`)];
const run = (cmd) =>
  new Promise((resolve) => {
    const t = Date.now();
    let out = '';
    const p = spawn(cmd, { shell: true });
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => {
      console.log(`${code ? 'FAIL' : ' ok '}  ${cmd.replace('npm run -s ', '')}  (${((Date.now() - t) / 1000).toFixed(0)} s)`);
      if (code) console.log(out);
      resolve(code === 0);
    });
  });
const results = [];
const next = async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) results.push(await run(j));
};
await Promise.all(Array.from({ length: Math.max(2, Math.min(4, availableParallelism() - 2)) }, next));
const bad = results.filter((r) => !r).length;
console.log(bad ? `\n${bad} failed` : '\nEverything passes');
process.exit(bad ? 1 : 0);
