# bench

Benchmark of selfcompact against Claude Code's own auto-compaction. See `results.md` for the pilot results, cost and method problems.

Run one cell (needs `claude`, `tmux`, `git`, `python3`; about 9 min and about $1.5 per run with Haiku 4.5):

    python3 bench/driver.py ledger A    # A = selfcompact on (HEAD of this repo, default levels), B = plugin off
    python3 bench/driver.py logscan B
    python3 bench/summarize.py          # table from bench/runs/*/result.json

The driver stops a run that costs more than `--budget` (default $3). It uses a scratch repo and a scratch copy of the plugin under another name; it passes `--setting-sources project,local`, so it never reads or writes your own Claude settings. Run it on a machine where you are fine with a few dollars of API use.
