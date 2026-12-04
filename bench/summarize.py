#!/usr/bin/env python3
"""Print the results table (markdown) from bench/runs/*/result.json."""
import json, sys
from pathlib import Path
rs = [json.loads(p.read_text()) for p in sorted((Path(__file__).parent / "runs").glob("*/result.json"))]
print("| task | arm | acceptance | quiz (after 1st compaction / end) | compactions (trigger, tokens, % of 200k) | self_compact calls / hints | in / out / cache-write / cache-read tokens | usage cost | est. compaction calls | wall |")
print("|---|---|---|---|---|---|---|---|---|---|")
tot = 0
for r in rs:
    u = r["usage"]; q = r["quiz"]; f = lambda x: "-" if x is None else ("ok" if x else "MISS")
    c = ", ".join(f"{t} {n // 1000}k ({p:.0f}%)" for t, n, p in [(x["trigger"], x["pre_tokens"], x["pct"]) for x in r["compactions"]]) or "none"
    lo, hi = r["compaction_cost_est_usd"]; tot += u["usd"] + (lo + hi) / 2
    print(f"| {r['task']} | {r['arm']} | {r['acceptance_passed']}/{r['acceptance_total']} | {f(q[0])},{f(q[1])} / {f(q[2])},{f(q[3])} | {c} | {r['self_compact_calls']} / {r['hint_rows']} | {u['inp']} / {u['out']} / {u['cw']} / {u['cr']} | ${u['usd']:.2f} | ${lo:.2f}-{hi:.2f} | {r['wall_s']} s |" + (f" ABORTED: {r['aborted']}" if r["aborted"] else ""))
n = len(rs)
if n: print(f"\nMean cost per run (usage + midpoint of the compaction estimate): ${tot / n:.2f}; projection for 60 runs at pilot length: ${60 * tot / n:.0f}; at 3x task length: ${180 * tot / n:.0f}.")
