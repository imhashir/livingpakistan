#!/bin/sh
# Interleaved A/B runs of render-cost.mjs, so background load hits both builds alike.
#   sh scripts/perf/ab.sh <distA> <distB> [rounds] [extra args…]
A=$1; B=$2; N=${3:-3}; shift 3 2>/dev/null
for i in $(seq 1 "$N"); do
  for d in "$A" "$B"; do
    printf '%s ' "$d"; node "$(dirname "$0")/render-cost.mjs" --dist "$d" --port 4322 "$@" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);console.log(Object.entries(r.views).map(([v,x])=>v+' all '+x.all+' board '+(x.all-x['without board']).toFixed(1)+' peaks '+(x.all-x['without peaks']).toFixed(1)+' sites '+(x.all-x['without sites']).toFixed(1)).join(' | '))})"
  done
done
