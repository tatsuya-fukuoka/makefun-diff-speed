// Writes <out dir>/cases.json: one large case, two generator-drawn pairs joined end to end (about 60k-80k lines,
// edit distance about twice a generator case's). Usage: node test/make-synthetic.mjs <kit dir> <out dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
const kit = resolve(process.argv[2]);
const outDir = resolve(process.argv[3]);
const { generate } = await import(join(kit, 'program/generator/subject/diff-pairs.mjs'));
class Rng {
  constructor(key) { const v = new DataView(key.buffer, key.byteOffset, 16); this.a = v.getUint32(0) | 0; this.b = v.getUint32(4) | 0; this.c = v.getUint32(8) | 0; this.d = v.getUint32(12) | 0; }
  u32() { const rotl = (x, k) => (x << k) | (x >>> (32 - k)); const a = this.a, b = this.b; const r = Math.imul(rotl(Math.imul(b, 5), 7), 9) >>> 0; const t = b << 9; let c = this.c ^ a; let d = this.d ^ b; this.b = b ^ c; this.a = a ^ d; c ^= t; this.c = c; this.d = rotl(d, 11); return r; }
  int(lo, hi) { const span = hi - lo + 1; const limit = Math.floor(2 ** 32 / span) * span; let x = this.u32(); while (x >= limit) x = this.u32(); return lo + (x % span); }
  float() { return this.u32() / 2 ** 32; }
  pick(xs) { return xs[this.int(0, xs.length - 1)]; }
  chance(p) { return this.float() < p; }
}
const rng = (s) => new Rng(createHash('sha256').update(s).digest());
const p = generate(rng('synthetic-1'), 4); // index 4: LF, both texts end with "\n"
const q = generate(rng('synthetic-2'), 6); // index 6: LF, new text bare
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'cases.json'), JSON.stringify([{ id: 'big-0001', input: { old: p.old + q.old, new: p.new + q.new } }]));
