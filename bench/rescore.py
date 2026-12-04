#!/usr/bin/env python3
"""Re-run the acceptance tests on a kept scratch repo and update runs/<run>/result.json. Used after the acceptance tests were corrected.
  python3 bench/rescore.py RUN_NAME SCRATCH_DIR    (e.g. ledger-A /tmp/scbench.abc)"""
import json, os, re, shutil, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import driver
run, scratch = sys.argv[1], Path(sys.argv[2])
rd = Path(__file__).parent / "runs" / run; res = json.loads((rd / "result.json").read_text())
task = driver.load_task(res["task"]); seq = task.STEPS + task.FILLER
notes = [m.group(0) for st in seq[:res["steps_run"]] for m in [re.search(r"notes/[\w.]+\.txt", st)] if m]
shutil.copy(Path(__file__).parent / "tasks" / f"accept_{res['task']}.py", scratch / "repo/accept.py")
acc = subprocess.run([sys.executable, "-m", "unittest", "accept"], capture_output=True, text=True, cwd=scratch / "repo", env=dict(os.environ, TRUTH=str(scratch / "truth.json"), NOTES=",".join(notes)))
ran = int(re.search(r"Ran (\d+) test", acc.stderr).group(1)); failed = len(re.findall(r"^(?:FAIL|ERROR): ", acc.stderr, re.M))
res["acceptance_total"], res["acceptance_passed"], res["rescored"] = ran, ran - failed, True
(rd / "result.json").write_text(json.dumps(res, indent=1)); (rd / "acceptance.txt").write_text(acc.stderr.replace(str(Path.home()), "$HOME").replace(str(scratch), "$SCRATCH"))
print(run, res["acceptance_passed"], "/", ran)
