// Equality suite: solve.js run() vs makefun-diff 1.0.0 (the kit's baseline) on the practice set, generator-drawn
// cases and fuzz cases. Usage: node test/equality.mjs <kit dir> [fuzzCount]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

const kit = resolve(process.argv[2] ?? '../kitdl/diff-speed-01-run-20261126-kit');
const fuzzN = Number(process.argv[3] ?? 3000);
const ref = (await import(join(kit, 'baselines/makefun-diff/vendor/makefun-diff/index.js'))).diffPatch;
const { pathToFileURL } = await import('node:url');
// SOLVE=<path> tests another build of solve.js (e.g. one with its line hash cut down to force collisions).
const { run } = await import(process.env.SOLVE ? pathToFileURL(resolve(process.env.SOLVE)).href : new URL('../solve.js', import.meta.url).href);
const { generate } = await import(join(kit, 'program/generator/subject/diff-pairs.mjs'));

let pass = 0, fail = 0;
function check(name, input, expected) {
  const want = expected ?? ref(input);
  const got = run(input);
  if (got === want) pass++;
  else {
    fail++;
    if (fail <= 5) {
      let i = 0; while (i < got.length && got[i] === want[i]) i++;
      console.log(`MISMATCH ${name} at ${i}: got ${JSON.stringify(got.slice(i - 40, i + 60))} want ${JSON.stringify(want.slice(i - 40, i + 60))}`);
    }
  }
}

// 1. practice set against the shipped expected answers and the live baseline
const cases = JSON.parse(readFileSync(join(kit, 'practice/input/cases.json'), 'utf8'));
const expected = JSON.parse(readFileSync(join(kit, 'practice/reference/expected.json'), 'utf8')).cases;
let p0 = pass, f0 = fail;
if (process.env.PRACTICE !== '0') cases.forEach((c, i) => check(`practice ${c.id}`, c.input, expected[i].output));
console.log(`practice: ${pass - p0} pass, ${fail - f0} fail`);

// 2. generator-drawn cases from other seeds (same rng as rng.ts, re-implemented in JS)
class Rng {
  constructor(key) { const v = new DataView(key.buffer, key.byteOffset, 16); this.a = v.getUint32(0) | 0; this.b = v.getUint32(4) | 0; this.c = v.getUint32(8) | 0; this.d = v.getUint32(12) | 0; }
  u32() { const rotl = (x, k) => (x << k) | (x >>> (32 - k)); const a = this.a, b = this.b; const r = Math.imul(rotl(Math.imul(b, 5), 7), 9) >>> 0; const t = b << 9; let c = this.c ^ a; let d = this.d ^ b; this.b = b ^ c; this.a = a ^ d; c ^= t; this.c = c; this.d = rotl(d, 11); return r; }
  int(lo, hi) { const span = hi - lo + 1; const limit = Math.floor(2 ** 32 / span) * span; let x = this.u32(); while (x >= limit) x = this.u32(); return lo + (x % span); }
  float() { return this.u32() / 2 ** 32; }
  pick(xs) { return xs[this.int(0, xs.length - 1)]; }
  chance(p) { return this.float() < p; }
}
const rngFor = (s) => new Rng(createHash('sha256').update(s).digest());
const genN = Number(process.env.GEN ?? 8);
p0 = pass; f0 = fail;
for (let i = 0; i < genN; i++) check(`gen ${i}`, generate(rngFor(`seed-${i}`), i));
console.log(`generator: ${pass - p0} pass, ${fail - f0} fail`);

// 3. fuzz
const r = rngFor('fuzz');
const vocabs = [
  ['a', 'b', 'c'],
  ['', '}', 'x', 'y y', '\r', 'é', '😀', 'line\r'],
  ['foo', 'bar', 'baz', 'qux', '', '', '  }', 'end', 'ünï', '\u{1F600}x', 'a\rb'],
];
function randText(vocab, len, sep) {
  const parts = [];
  for (let i = 0; i < len; i++) parts.push(r.pick(vocab));
  let t = parts.join(sep);
  const e = r.int(0, 3);
  if (e === 0) t += sep; else if (e === 1) t += '\n'; else if (e === 2 && len > 0) t += '\r\n';
  return t;
}
function mutate(text, vocab) {
  const lines = text.split('\n');
  const ops = r.int(0, 8);
  for (let o = 0; o < ops; o++) {
    const at = r.int(0, lines.length);
    const op = r.int(0, 5);
    if (op === 0) lines.splice(at, 1);
    else if (op === 1) lines.splice(at, 0, r.pick(vocab));
    else if (op === 2) lines[at] = r.pick(vocab);
    else if (op === 3) lines.splice(at, r.int(1, 5));
    else if (op === 4) { const blk = lines.splice(at, r.int(1, 6)); lines.splice(r.int(0, lines.length), 0, ...blk); }
    else lines.splice(at, 0, ...Array(r.int(1, 10)).fill(r.pick(vocab)));
  }
  return lines.join('\n');
}
const fixed = [
  ['', ''], ['', 'a'], ['a', ''], ['a', 'a'], ['a\n', 'a'], ['a', 'a\n'], ['\n', ''], ['', '\n'], ['\n', '\n\n'],
  ['a\r\nb\r\n', 'a\nb\r\n'], ['x', 'y'], ['x\n', 'y\n'], ['é\n😀', '😀\né'], ['a\nb\nc', 'a\nb\nc\n'],
  ['\n'.repeat(500), '\n'.repeat(437)], ['}\n'.repeat(1000) + 'x', '}\n'.repeat(999)],
  [Array.from({ length: 300 }, (_, i) => `l${i}\n`).join(''), Array.from({ length: 300 }, (_, i) => `l${(i * 7) % 300}\n`).join('')],
];
p0 = pass; f0 = fail;
fixed.forEach(([o, n], i) => check(`fixed ${i}`, { old: o, new: n }));
for (let i = 0; i < fuzzN; i++) {
  const vocab = r.pick(vocabs);
  const sep = r.chance(0.3) ? '\r\n' : '\n';
  const len = r.chance(0.1) ? r.int(0, 3) : r.int(0, r.chance(0.2) ? 400 : 60);
  const old = randText(vocab, len, sep);
  const neu = r.chance(0.15) ? randText(vocab, r.int(0, 60), sep) : r.chance(0.05) ? old : mutate(old, vocab);
  check(`fuzz ${i}`, r.chance(0.5) ? { old, new: neu } : { old: neu, new: old });
}
console.log(`fuzz: ${pass - p0} pass, ${fail - f0} fail`);

// 4. large fuzz: low-uniqueness texts (one huge gap between unique anchors) and mostly-unique texts with moved blocks
p0 = pass; f0 = fail;
const bigN = Number(process.env.BIG ?? 40);
for (let i = 0; i < bigN; i++) {
  const lowUnique = i % 2 === 0;
  const len = r.int(500, 4000);
  const lines = [];
  for (let t = 0; t < len; t++) lines.push(lowUnique ? r.pick(['', '}', 'x', '  }', 'end']) : r.chance(0.2) ? r.pick(['', '}']) : `w${r.int(0, 1e6)} ${r.int(0, 99)}`);
  const neu = lines.slice();
  const edits = r.int(1, lowUnique ? 120 : 400);
  for (let e = 0; e < edits; e++) {
    const at = r.int(0, neu.length);
    const op = r.int(0, 4);
    if (op === 0) neu.splice(at, r.int(1, 3));
    else if (op === 1) neu.splice(at, 0, lowUnique ? r.pick(['', '}', 'y']) : `n${r.int(0, 1e6)}`);
    else if (op === 2) neu[at] = lowUnique ? 'z' : `c${r.int(0, 1e6)}`;
    else if (op === 3) { const blk = neu.splice(at, r.int(4, 30)); neu.splice(Math.max(0, Math.min(neu.length, at + r.int(-500, 500))), 0, ...blk); }
    else neu.splice(at, 0, ...Array(r.int(1, 12)).fill(r.pick(['', '}'])));
  }
  const crlf = r.chance(0.3) ? '\r' : '';
  const old = lines.map((l) => l + crlf).join('\n') + (r.chance(0.5) ? '\n' : '');
  const nw = neu.map((l) => l + (crlf && r.chance(0.995) ? '\r' : '')).join('\n') + (r.chance(0.5) ? '\n' : '');
  check(`big ${i}`, { old, new: nw });
}
console.log(`big fuzz: ${pass - p0} pass, ${fail - f0} fail`);
console.log(`TOTAL: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
