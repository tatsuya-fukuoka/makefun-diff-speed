// In-process CPU-time microbench: node test/micro.mjs <cases dir> <solve.js path> [reps]
// Reports cold first pass (as graded: one pass over the cases) and the best warm pass, in CPU ms.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const cases = JSON.parse(readFileSync(resolve(process.argv[2], 'cases.json'), 'utf8'));
const { run } = await import(pathToFileURL(resolve(process.argv[3])).href);
const reps = Number(process.argv[4] ?? 6);
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const passes = [];
for (let r = 0; r < reps; r++) { const t = cpu(); for (const c of cases) run(c.input); passes.push(cpu() - t); }
console.log(`cold ${passes[0].toFixed(1)}ms  best warm ${Math.min(...passes.slice(1)).toFixed(1)}ms  all ${passes.map((x) => x.toFixed(0)).join(' ')}`);
