// A faster, exact drop-in for makefun-diff 1.0.0's diffPatch: run({ old, new }) returns the very same patch string.
//
// Same rule as makefun-diff (lines cut after every "\n", prefix then suffix stripped, Myers's greedy search with the
// deletion winning ties, no edge pruning, the first path to reach both ends), done with:
//   - lines interned to integer ids (one Map over both texts), so line equality is an int compare;
//   - the Myers frontier kept as one flat Int32Array of rows (row d: its diagonals, step 2, between two pads), so the
//     search allocates nothing per step, and the script recovered by walking the rows back, re-deciding each step by
//     the very rule that made it;
//   - only the cells (d, k) with d + |k - delta| <= U computed, U the length of a cheap valid script (unique-line
//     anchors, exact distance between them): that set holds every cell of every path ending within U edits and every
//     cell each of its cells is computed from, so its values, and the script found, are exactly the full search's
//     (about half the cells when U is tight); a U that falls short only means a second, full search;
//   - the patch built in one linear pass over per-line change flags.
//
// Scratch buffers (the rows' store) are reused between calls; every cell is written before it is read, so nothing
// carries from one case to the next.

const CONTEXT = 3;

let hist = new Int32Array(0);

/**
 * Interns the lines of `parts` (a text split at "\n": every part but the last is a line that had its "\n", the last
 * one, when not empty, a line without one) into `ids`, through `map` shared by both texts. A line's key is its text
 * without the "\n"; a last line with no "\n" is keyed with one, which no other key can end in (split removes every
 * "\n"), so keys are equal exactly when the lines are the same code units, newline or its absence included.
 * Returns the line count.
 */
function intern(parts, map, ids) {
  const last = parts.length - 1;
  let next = map.size;
  for (let i = 0; i < last; i++) {
    const s = parts[i];
    let id = map.get(s);
    if (id === undefined) {
      id = next++;
      map.set(s, id);
    }
    ids[i] = id;
  }
  const tail = parts[last];
  if (tail === '') return last;
  const key = tail + '\n';
  let id = map.get(key);
  if (id === undefined) {
    id = next++;
    map.set(key, id);
  }
  ids[last] = id;
  return last + 1;
}

const NEG = -(1 << 29);
let rowBase = new Int32Array(1024);
let rowL = new Int32Array(1024);

/** The cells of rows 0..U of the pruned search, each row with its two pads (myers's layout). */
function storeSize(N, M, U) {
  const delta = N - M;
  let total = 3;
  for (let d = 1; d <= U; d++) {
    let L = -d;
    let t = delta - (U - d);
    if (t > L) L = t;
    if (-M > L) L = -M;
    if ((L + d) & 1) L++;
    let R = d;
    t = delta + (U - d);
    if (t < R) R = t;
    if (N < R) R = N;
    if ((R + d) & 1) R--;
    if (L > R) break;
    total += ((R - L) >> 1) + 3;
  }
  return total;
}

/**
 * Myers's greedy search over A[0..N) and B[0..M) (each with a sentinel after its end that equals nothing), computing
 * only the cells (d, k) with d + |k - (N - M)| <= U: every cell a path ending at (N, M) within U edits passes through,
 * a set closed under the cells each one is computed from, so each of its cells holds exactly the value the full
 * search gives it. Marks deleted old lines in delA[aLo + i] and inserted new lines in insB[bLo + j]. Returns false
 * when no path of at most U edits reaches the ends (U below the true distance).
 *
 * Row d holds diagonals L_d..R_d (step 2) at rowBase[d] + 1 .., with a NEG pad before and after (an unreached
 * diagonal, as are all outside the row).
 */
function myers(A, N, B, M, U, delA, aLo, insB, bLo) {
  const delta = N - M;
  if (U > N + M) U = N + M;
  if (rowBase.length < U + 2) {
    rowBase = new Int32Array(U + 2);
    rowL = new Int32Array(U + 2);
  }
  const total = storeSize(N, M, U);
  if (hist.length < total) hist = new Int32Array(total + (total >> 3));
  const h = hist;
  let x = 0;
  while (A[x] === B[x]) x++;
  h[0] = NEG;
  h[1] = x;
  h[2] = NEG;
  rowBase[0] = 0;
  rowL[0] = 0;
  let endD = -1;
  if (x >= N && x >= M) endD = 0;
  else {
    let pBase = 0;
    let pL = 0;
    let next = 3;
    for (let d = 1; d <= U; d++) {
      let L = -d;
      let t = delta - (U - d);
      if (t > L) L = t;
      if (-M > L) L = -M;
      if ((L + d) & 1) L++;
      let R = d;
      t = delta + (U - d);
      if (t < R) R = t;
      if (N < R) R = N;
      if ((R + d) & 1) R--;
      if (L > R) return false;
      rowBase[d] = next;
      rowL[d] = L;
      h[next] = NEG;
      let out = next + 1;
      let src = pBase + 1 + ((L - 1 - pL) >> 1);
      let p1 = h[src];
      let found = false;
      for (let k = L; k <= R; k += 2) {
        const p2 = h[++src];
        const del = p1 < N ? p1 + 1 : NEG;
        const ins = p2 - k <= M ? p2 : NEG;
        p1 = p2;
        // the larger of the two (a value, so the tie needs no rule here; the walk back applies it)
        const df = (del - ins) | 0;
        let xx = (del - (df & (df >> 31))) | 0;
        if (xx < 0) {
          h[out++] = NEG;
          continue;
        }
        let yy = xx - k;
        while (A[xx] === B[yy]) {
          xx++;
          yy++;
        }
        h[out++] = xx;
        if (xx >= N && yy >= M) {
          found = true;
          break;
        }
      }
      if (found) {
        endD = d;
        break;
      }
      h[out] = NEG;
      pBase = next;
      pL = L;
      next = out + 1;
    }
    if (endD < 0) return false;
  }

  // Walk back from (endD, delta), re-deciding each step by the rule that made it.
  let d = endD;
  let k = delta;
  while (d > 0) {
    const idx = rowBase[d - 1] + 1 + ((k - 1 - rowL[d - 1]) >> 1);
    const p1 = h[idx];
    const p2 = h[idx + 1];
    const del = p1 < N ? p1 + 1 : NEG;
    const ins = p2 - k <= M ? p2 : NEG;
    if (del >= ins) {
      delA[aLo + del - 1] = 1;
      k -= 1;
    } else {
      insB[bLo + ins - k - 1] = 1;
      k += 1;
    }
    d--;
  }
  return true;
}

/**
 * An upper bound on the edit distance of A[0..N) and B[0..M): the length of a valid (not necessarily shortest) edit
 * script, built by matching lines unique to both texts (their longest increasing run, as patience diff does) and
 * running the exact search on each gap between two matched lines. Any valid script bounds the distance from above.
 */
function upperBound(A, N, B, M, nIds) {
  const cntA = new Int32Array(nIds);
  const cntB = new Int32Array(nIds);
  const posB = new Int32Array(nIds);
  for (let i = 0; i < N; i++) cntA[A[i]]++;
  for (let j = 0; j < M; j++) {
    const id = B[j];
    cntB[id]++;
    posB[id] = j;
  }
  // Pairs (i, posB) of uniquely shared lines in A's order; their longest run increasing in B (patience sorting).
  const ai = [];
  const bj = [];
  for (let i = 0; i < N; i++) {
    const id = A[i];
    if (cntA[id] === 1 && cntB[id] === 1) {
      ai.push(i);
      bj.push(posB[id]);
    }
  }
  const P = ai.length;
  const tailIdx = new Int32Array(P + 1);
  const parent = new Int32Array(P);
  let len = 0;
  for (let t = 0; t < P; t++) {
    const v = bj[t];
    let lo = 0;
    let hi = len;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bj[tailIdx[mid]] < v) lo = mid + 1;
      else hi = mid;
    }
    parent[t] = lo > 0 ? tailIdx[lo - 1] : -1;
    tailIdx[lo] = t;
    if (lo === len) len++;
  }
  const chainA = new Int32Array(len + 1);
  const chainB = new Int32Array(len + 1);
  for (let t = len > 0 ? tailIdx[len - 1] : -1, c = len - 1; t >= 0; t = parent[t], c--) {
    chainA[c] = ai[t];
    chainB[c] = bj[t];
  }
  chainA[len] = N;
  chainB[len] = M;
  let total = 0;
  let pa = 0;
  let pb = 0;
  gapBudget = GAP_BUDGET;
  for (let c = 0; c <= len; c++) {
    const ea = chainA[c];
    const eb = chainB[c];
    total += gapDistance(A, pa, ea, B, pb, eb);
    pa = ea + 1;
    pb = eb + 1;
  }
  return total;
}

/**
 * Cells the gap searches may visit per case: past it a gap is bounded by n + m (deleting and inserting it all), which
 * only loosens the bound (the pruned search stays exact, just larger), so no input makes the bound cost more than this.
 */
const GAP_BUDGET = 1 << 21;
let gapBudget = 0;

/** The edit distance of A[a0..a1) and B[b0..b1) (Myers's distance-only search), or n + m once over the budget. */
function gapDistance(A, a0, a1, B, b0, b1) {
  // trim shared ends first
  while (a0 < a1 && b0 < b1 && A[a0] === B[b0]) {
    a0++;
    b0++;
  }
  while (a0 < a1 && b0 < b1 && A[a1 - 1] === B[b1 - 1]) {
    a1--;
    b1--;
  }
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 || m === 0) return n + m;
  const max = n + m;
  const off = max + 1;
  const V = new Int32Array(2 * max + 3);
  V[off + 1] = 0;
  for (let d = 0; d <= max; d++) {
    gapBudget -= d + 1;
    if (gapBudget < 0) return max;
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && V[off + k - 1] < V[off + k + 1])) x = V[off + k + 1];
      else x = V[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && A[a0 + x] === B[b0 + y]) {
        x++;
        y++;
      }
      V[off + k] = x;
      if (x >= n && y >= m) return d;
    }
  }
  return max;
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ot = input.old;
  const nt = input.new;
  const op = ot.split('\n');
  const np = nt.split('\n');
  const a = new Int32Array(op.length);
  const b = new Int32Array(np.length);
  const map = new Map();
  const n = intern(op, map, a);
  const m = intern(np, map, b);
  const nIds = map.size;
  const oBare = n === op.length; // the last line has no "\n"
  const nBare = m === np.length;

  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const delA = new Uint8Array(n + 1);
  const insB = new Uint8Array(m + 1);
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  if (N > 0 || M > 0) {
    const A = new Int32Array(N + 1);
    A.set(a.subarray(prefix, prefix + N));
    A[N] = -1;
    const B = new Int32Array(M + 1);
    B.set(b.subarray(prefix, prefix + M));
    B[M] = -2;
    const U = upperBound(A, N, B, M, nIds);
    if (!myers(A, N, B, M, U, delA, prefix, insB, prefix)) myers(A, N, B, M, N + M, delA, prefix, insB, prefix);
  }

  // Change clusters: (o, p, dels, ins) as flat arrays.
  const cO = [];
  const cP = [];
  const cD = [];
  const cI = [];
  let deleted = 0;
  let inserted = 0;
  {
    let i = prefix;
    let j = prefix;
    const iEnd = n - suffix;
    const jEnd = m - suffix;
    while (i < iEnd || j < jEnd) {
      if (delA[i] === 0 && insB[j] === 0) {
        i++;
        j++;
        continue;
      }
      const o = i;
      const p = j;
      while (delA[i] === 1) i++;
      while (insB[j] === 1) j++;
      cO.push(o);
      cP.push(p);
      cD.push(i - o);
      cI.push(j - p);
      deleted += i - o;
      inserted += j - p;
    }
  }

  const nc = cO.length;
  // Group into hunks.
  const hStart = [];
  for (let c = 0; c < nc; c++) {
    if (c === 0 || cO[c] - (cO[c - 1] + cD[c - 1]) > 2 * CONTEXT) hStart.push(c);
  }
  const H = hStart.length;
  const out = [];
  out.push(`makefun-diff/1 old=${n} new=${m} hunks=${H} deleted=${deleted} inserted=${inserted}\n`);
  // A line is written as its op, its text and "\n"; the last line of a text with no final "\n" is followed by "%".
  const oLastBare = oBare ? n - 1 : -1;
  const nLastBare = nBare ? m - 1 : -1;
  for (let hh = 0; hh < H; hh++) {
    const f = hStart[hh];
    const l = hh + 1 < H ? hStart[hh + 1] - 1 : nc - 1;
    const fo = cO[f];
    const oldStart = fo > CONTEXT ? fo - CONTEXT : 0;
    const newStart = cP[f] - (fo - oldStart);
    const lastEndO = cO[l] + cD[l];
    const rest = n - lastEndO;
    const after = rest < CONTEXT ? rest : CONTEXT;
    const oldEnd = lastEndO + after;
    const newEnd = cP[l] + cI[l] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let c = f; c <= l; c++) {
      const co = cO[c];
      for (; at < co; at++) out.push('=', op[at], at === oLastBare ? '\n%\n' : '\n');
      const de = co + cD[c];
      for (let i = co; i < de; i++) out.push('-', op[i], i === oLastBare ? '\n%\n' : '\n');
      const cp = cP[c];
      const ie = cp + cI[c];
      for (let i = cp; i < ie; i++) out.push('+', np[i], i === nLastBare ? '\n%\n' : '\n');
      at = de;
    }
    for (; at < oldEnd; at++) out.push('=', op[at], at === oLastBare ? '\n%\n' : '\n');
  }
  return out.join('');
}
