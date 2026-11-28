# makefun-diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/tatsuya-fukuoka/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/tatsuya-fukuoka/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

## What this is

An entry for the `diff-speed-01-run-20261126` bounty: a faster drop-in
replacement for `makefun-diff` 1.0.0. Its `run(input)` returns exactly the same
patch text, byte for byte, as the original, and uses less CPU time to do it.

## Layout

- `solve.js` exports `run(input)`, the implementation.
- `main.ts` is the harness driver. It reads `cases.json` from the input
  directory (`/input` by default, or `MAKEFUN_INPUT_DIR`), calls `run` on each
  case, and writes `answers.json` to the output directory (`/output` by
  default, or `MAKEFUN_OUTPUT_DIR`).
- `test/` holds the checks and benchmarks:
  - `equality.mjs` compares `run` with the original `makefun-diff` 1.0.0 on
    the practice set, generator-drawn cases and random fuzz cases.
  - `bench.mjs` compares whole-process CPU time of the baseline driver with
    this one.
  - `micro.mjs` is an in-process CPU-time microbenchmark.
  - `make-synthetic.mjs` builds one large synthetic case for benchmarking.
- `.makefun/owner.json` records the wallet for the bounty reward.

## Running the tests

The scripts need the bounty kit directory, which holds the baseline and the
practice cases. They are plain Node ES modules with no dependencies.

```sh
# Equality against makefun-diff 1.0.0 (optional second argument: fuzz case count, default 3000)
node test/equality.mjs <kit dir> [fuzzCount]

# CPU-time comparison against the baseline
node test/bench.mjs <kit dir> <input dir> [rounds]

# Build a large synthetic case, then time solve.js on it
node test/make-synthetic.mjs <kit dir> <out dir>
node test/micro.mjs <out dir> solve.js [reps]
```

`equality.mjs` prints a `MISMATCH` line for any case where the output differs
from the baseline. Correctness here means no mismatches.

## License

See `LICENSE`.
