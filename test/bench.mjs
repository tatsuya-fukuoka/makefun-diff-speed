// Whole-process CPU time (user+sys, children included) of the baseline's driver vs ours on a cases.json dir.
// Usage: node test/bench.mjs <kit dir> <input dir> [rounds] [extra entry dirs holding a main.ts...]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const kit = resolve(process.argv[2]);
const inputDir = resolve(process.argv[3]);
const rounds = Number(process.argv[4] ?? 7);
const entries = { baseline: join(kit, 'baselines/makefun-diff/main.ts'), mine: resolve('main.ts'), null: null };
for (const dir of process.argv.slice(5)) entries[dir] = resolve(dir, 'main.ts');
const outs = {};
const times = Object.fromEntries(Object.keys(entries).map((k) => [k, []]));
function cpuOf(script, out) {
  // run under bash's `times`-less approach: measure child rusage via /proc-free trick — wrap in a node parent per run
  const code = script
    ? `const {spawnSync}=require('child_process');spawnSync(process.execPath,[${JSON.stringify(script)}],{stdio:'inherit',env:{...process.env,MAKEFUN_INPUT_DIR:${JSON.stringify(inputDir)},MAKEFUN_OUTPUT_DIR:${JSON.stringify(out)}}});const r=process.resourceUsage();`
    : `const {spawnSync}=require('child_process');spawnSync(process.execPath,['-e','0'],{stdio:'inherit'});`;
  const r = spawnSync('bash', ['-c', `${JSON.stringify(process.execPath)} -e ${JSON.stringify(code)}; times`], { encoding: 'utf8' });
  // `times` prints shell then children lines: "0m0.000s 0m0.000s\n0m1.5s 0m0.2s"
  const lines = r.stdout.trim().split('\n');
  const [u, s] = lines.at(-1).split(' ').map((t) => { const m = /(\d+)m([\d.]+)s/.exec(t); return Number(m[1]) * 60 + Number(m[2]); });
  return u + s;
}
for (let i = 0; i < rounds; i++) {
  for (const [name, script] of Object.entries(entries)) {
    const out = (outs[name] ??= mkdtempSync(join(tmpdir(), `claude-mf-${name.replace(/[^a-z0-9]/gi, '_')}-`)));
    times[name].push(cpuOf(script, out));
  }
}
const med = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const min = (xs) => Math.min(...xs);
const nul = med(times.null);
console.log(`null (startup control) median ${nul.toFixed(3)}s; CPU seconds net of it:`);
for (const name of Object.keys(entries)) {
  if (name === 'null') continue;
  const same = readFileSync(join(outs[name], 'answers.json'), 'utf8') === readFileSync(join(outs.baseline, 'answers.json'), 'utf8');
  console.log(`  ${name.padEnd(12)} median ${(med(times[name]) - nul).toFixed(3)}  min ${(min(times[name]) - min(times.null)).toFixed(3)}  same-as-baseline ${same}`);
}
const b = med(times.baseline) - nul, m = med(times.mine) - nul;
console.log(`speedup (median net): ${(b / m).toFixed(2)}x`);
