#!/bin/sh
# Before/after for docs/perf-and-verification.md: the same harness on main's build and this
# branch's, interleaved so machine load hits both alike, then the Node microbenchmarks.
#   sh scripts/perf/final.sh /tmp/lp-main   (a worktree of main with dist/ built)
MAIN=$1; OUT=${2:-logs/final}; mkdir -p "$OUT"
for i in 1 2; do
  node scripts/perf-bench.mjs --dist "$MAIN/dist" --out "$OUT/main-$i.json" --label main --port 4311
  node scripts/perf-bench.mjs --dist dist --out "$OUT/branch-$i.json" --label branch --port 4311
done
node scripts/perf/micro.mjs --root "$MAIN" --out "$OUT/micro-main.json"
node scripts/perf/micro.mjs --out "$OUT/micro-branch.json"
echo FINAL-DONE
