#!/usr/bin/env python3
"""selfcompact bench driver (pilot). One run = one task x one arm, in a scratch git repo, in a tmux session.

  python3 bench/driver.py TASK ARM [--model claude-haiku-4-5] [--model haiku] [--budget 3] [--out DIR]
  TASK: ledger | logscan.   ARM: A (selfcompact on, committed HEAD of this repo, built-in default levels) | B (no plugin, engine auto-compaction only)

Needs: claude, tmux, git, python3. It never reads or writes the user's Claude settings (--setting-sources project,local),
and arm A runs a renamed copy of the plugin (tests/test_setup_isolated/setup.sh), so a real selfcompact install is untouched.
"""
import argparse, gzip, importlib.util, json, os, re, shutil, subprocess, sys, tempfile, time, uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
PRICE = {"haiku": dict(inp=1.0, out=5.0, cw=1.25, cr=0.10)}   # USD per million tokens, Haiku 4.5 list prices (assumed; check before quoting)

def sh(*a, **k): return subprocess.run(a, capture_output=True, text=True, **k)

def load_task(name):
    spec = importlib.util.spec_from_file_location(name, HERE / "tasks" / f"{name}.py")
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

class Run:
    def __init__(s, task, arm, window, model, budget, out):
        s.task, s.arm, s.window, s.model, s.budget, s.out = task, arm, window, model, budget, Path(out)
        s.t0 = time.time(); s.scratch = Path(tempfile.mkdtemp(prefix="scbench."))
        s.repo = s.scratch / "repo"; s.repo.mkdir(); s.truth = s.scratch / "truth.json"
        (s.out / "screens").mkdir(parents=True, exist_ok=True)
        sh("git", "init", "-q", str(s.repo)); task.gen(s.repo, s.truth)
        (s.repo / "notes").mkdir(); (s.repo / "tests").mkdir()
        sh("git", "-C", str(s.repo), "-c", "user.name=bench", "-c", "user.email=b@b", "add", "-A")
        sh("git", "-C", str(s.repo), "-c", "user.name=bench", "-c", "user.email=b@b", "commit", "-qm", "fixtures")
        allow = ["Bash", "Edit", "Write", "Read", "Glob", "Grep"]
        plug = ""
        if arm == "A":
            src = s.scratch / "src"; src.mkdir()
            tar = subprocess.run(["git", "-C", str(REPO), "archive", "HEAD"], capture_output=True).stdout
            subprocess.run(["tar", "-x", "-C", str(src)], input=tar, check=True)
            r = sh("bash", str(src / "tests/test_setup_isolated/setup.sh"), str(src))
            root = re.search(r"TC_ROOT=(\S+)", r.stdout).group(1)
            s.mod = Path(root) / "mod"; s.setup_root = Path(root)
            allow += ["mcp__selfcompact-test__self_compact", "mcp__selfcompact-test__selfcompact_status"]
            s.head = sh("git", "-C", str(REPO), "rev-parse", "--short", "HEAD").stdout.strip()
            plug = f"--plugin-dir {s.mod}"
        (s.repo / ".claude").mkdir(exist_ok=True)
        (s.repo / ".claude/settings.json").write_text(json.dumps({"permissions": {"allow": allow}}))
        s.sid = str(uuid.uuid4()); s.name = f"scbench-{os.getpid()}-{arm}"
        slug = re.sub(r"[^A-Za-z0-9]", "-", str(s.repo))
        s.transcript = Path.home() / ".claude/projects" / slug / f"{s.sid}.jsonl"
        s.typed = []
        sh("tmux", "new-session", "-d", "-s", s.name, "-x", "200", "-y", "50", "-c", str(s.repo),
           f"DISABLE_AUTOUPDATER=1 claude {plug} --setting-sources project,local --model {model} --session-id {s.sid}")
        s.start()

    def screen(s): return sh("tmux", "capture-pane", "-t", f"={s.name}:", "-p").stdout
    def keys(s, *k): sh("tmux", "send-keys", "-t", f"={s.name}:", *k)
    def snap(s, label): (s.out / "screens" / f"{label}.txt").write_text(s.clean(s.screen()))
    def clean(s, t): return t.replace(str(Path.home()), "$HOME").replace(str(s.scratch), "$SCRATCH")

    def start(s):
        for _ in range(90):
            sc = s.screen()
            if "trust this folder" in sc.lower():
                for _ in range(6):
                    if any(l.strip().startswith("❯") and "Yes, I trust" in l for l in s.screen().splitlines()): break
                    s.keys("Down"); time.sleep(.7)
                s.keys("Enter"); time.sleep(2); continue
            if "❯" in sc: return
            time.sleep(1)
        raise RuntimeError("claude did not reach the prompt:\n" + s.screen())

    def rows(s):
        if not s.transcript.exists(): return []
        out = []
        for l in s.transcript.read_text().splitlines():
            try: out.append(json.loads(l))
            except Exception: pass
        return out

    def idle(s):
        sc = s.screen()
        if "esc to interrupt" in sc: return False
        pl = [l for l in sc.splitlines() if l.strip().startswith("❯")]
        if not pl or (s.typed and s.typed[-1][:25] in pl[-1]): return False
        return not s.transcript.exists() or time.time() - s.transcript.stat().st_mtime > 5

    def wait_idle(s, timeout=900):
        end = time.time() + timeout; time.sleep(3)
        while time.time() < end:
            if s.idle():
                time.sleep(3)
                if s.idle(): return True
            time.sleep(2)
        return False

    def type(s, text):
        s.typed.append(text); s.keys("-l", text.replace("\n", " ")); time.sleep(.5); s.keys("Enter")
        for _ in range(3):
            time.sleep(2)
            pl = [l for l in s.screen().splitlines() if l.strip().startswith("❯")]
            if not (pl and text.replace("\n", " ")[:25] in pl[-1]): return
            s.keys("Enter")

    def usage(s):
        """dedupe by message id (streaming writes several rows per message); returns sums and the cost."""
        byid = {}
        for d in s.rows():
            m = d.get("message") or {}
            if d.get("type") == "assistant" and m.get("usage"): byid[m.get("id") or d["uuid"]] = m["usage"]
        t = dict(inp=0, out=0, cw=0, cr=0)
        for u in byid.values():
            t["inp"] += u.get("input_tokens", 0); t["out"] += u.get("output_tokens", 0)
            t["cw"] += u.get("cache_creation_input_tokens", 0); t["cr"] += u.get("cache_read_input_tokens", 0)
        p = PRICE["haiku"]; t["calls"] = len(byid)
        t["usd"] = round((t["inp"] * p["inp"] + t["out"] * p["out"] + t["cw"] * p["cw"] + t["cr"] * p["cr"]) / 1e6, 4)
        return t

    def boundaries(s): return [d for d in s.rows() if d.get("subtype") == "compact_boundary"]
    def last_text(s):
        for d in reversed(s.rows()):
            if d.get("type") == "assistant":
                t = " ".join(x.get("text", "") for x in d["message"]["content"] if x.get("type") == "text")
                if t.strip(): return t
        return ""

def comp_est(bs, u):
    """The compaction summary calls are not in the transcript's usage. Estimate: input = preTokens (cheapest: all cache-read, dearest: all fresh), output = 3000 tokens each."""
    p = PRICE["haiku"]; n = sum((d.get("compactMetadata") or {}).get("preTokens") or 0 for d in bs)
    return [round((n * p["cr"] + len(bs) * 3000 * p["out"]) / 1e6, 3), round((n * p["inp"] + len(bs) * 3000 * p["out"]) / 1e6, 3)]

def ask(r, task, which, ev):
    qs = [(n, t) for n, (t, _, w) in enumerate(task.QUIZ, 1) if w == which]
    r.type("QUIZ. Answer from memory only. Do not use any tool and do not read any file. Reply with exactly one line per question, 'A<number>: <answer>'. " + " ".join(f"Q{n}) {t}" for n, t in qs))
    ev(f"quiz{which}"); r.wait_idle(300); ans = r.last_text(); r.snap(f"quiz{which}_answer"); ev(f"quiz{which}_done"); return ans

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("task"); ap.add_argument("arm", choices=["A", "B"])
    ap.add_argument("--window", type=int, default=200000, help="context window of the model, only used to print percent"); ap.add_argument("--model", default="claude-haiku-4-5")
    ap.add_argument("--budget", type=float, default=3.0); ap.add_argument("--out")
    a = ap.parse_args()
    task = load_task(a.task); out = Path(a.out or HERE / "runs" / f"{a.task}-{a.arm}"); out.mkdir(parents=True, exist_ok=True)
    r = Run(task, a.arm, a.window, a.model, a.budget, out)
    log = []; quiz = None; quiz2 = None; quiz_at = None; steps = list(task.STEPS); filler = list(task.FILLER); aborted = None; seen_b = 0
    def ev(k, **kw): log.append(dict(t=round(time.time() - r.t0, 1), kind=k, **kw))
    ev("start", arm=a.arm, window=a.window, model=a.model, sid=r.sid)
    try:
        i = 0; notes = []
        while steps or (quiz is None and not r.boundaries() and filler):
            if not steps: steps.append(filler.pop(0)); ev("filler")
            step = steps.pop(0); i += 1
            m = re.search(r"notes/[\w.]+\.txt", step)
            r.type(step); ev("step", n=i, chars=len(step))
            if not r.wait_idle(): aborted = f"step {i} did not finish in 900 s"; break
            if m: notes.append(m.group(0))
            u = r.usage(); b = r.boundaries()
            ev("after_step", n=i, usd=u["usd"], boundaries=len(b))
            if len(b) > seen_b: seen_b = len(b); r.snap(f"compaction{len(b)}_after_step{i}")
            if u["usd"] > a.budget: aborted = f"cost {u['usd']} > budget {a.budget}"; break
            if b and quiz is None:
                quiz, quiz_at = ask(r, task, 1, ev), i
                steps += [filler.pop(0) for _ in range(min(2, len(filler)))]   # 2 more reading steps after the first compaction, before the final quiz
        if quiz is None: ev("no_compaction_reached")
        else:
            quiz2 = ask(r, task, 2, ev)
        r.snap("final")
    except Exception as e:
        aborted = f"exception: {e}"
    # score
    qs = []
    for n, (t, rx, w) in enumerate(task.QUIZ, 1):
        ans = quiz if w == 1 else quiz2
        if ans is None: qs.append(None); continue
        line = next((l for l in ans.splitlines() if re.match(rf"\s*\**A{n}\b", l)), ans)
        qs.append(bool(re.search(rx, line)))
    env = dict(os.environ, TRUTH=str(r.truth), NOTES=",".join(notes))
    shutil.copy(HERE / "tasks" / f"accept_{a.task}.py", r.repo / "accept.py")
    acc = subprocess.run([sys.executable, "-m", "unittest", "accept"], capture_output=True, text=True, cwd=r.repo, env=env, timeout=300)
    txt = acc.stderr; ran = int((re.search(r"Ran (\d+) test", txt) or [0, 0])[1])
    failed = len(re.findall(r"^(?:FAIL|ERROR): ", txt, re.M))
    u = r.usage(); bs = r.boundaries()
    comp = [dict(pre_tokens=(d.get("compactMetadata") or {}).get("preTokens"), trigger=(d.get("compactMetadata") or {}).get("trigger"), pct=round(100 * ((d.get("compactMetadata") or {}).get("preTokens") or 0) / a.window, 1)) for d in bs]
    rows = r.rows(); sc_calls = sum(1 for d in rows if d.get("type") == "assistant" for x in d["message"]["content"] if x.get("type") == "tool_use" and x.get("name", "").endswith("self_compact"))
    hints = sum(1 for d in rows if d.get("type") == "attachment" and "selfcompact hint" in json.dumps(d))
    res = dict(task=a.task, self_compact_calls=sc_calls, hint_rows=hints, arm=a.arm, model=a.model, window=a.window, selfcompact_commit=getattr(r, "head", None),
               acceptance_total=ran, acceptance_passed=ran - failed, quiz=qs, quiz_score=sum(1 for x in qs if x), quiz_after_step=quiz_at,
               compactions=comp, steps_run=i, wall_s=round(time.time() - r.t0), usage=u, aborted=aborted, quiz_answers=[quiz, quiz2], compaction_cost_est_usd=comp_est(bs, u))
    r.snap("end_screen"); sh("tmux", "kill-session", "-t", f"={r.name}")
    (out / "result.json").write_text(json.dumps(res, indent=1))
    (out / "events.json").write_text(json.dumps(log, indent=1))
    (out / "acceptance.txt").write_text(r.clean(acc.stderr))
    raw = r.transcript.read_bytes() if r.transcript.exists() else b""
    san = raw.decode(errors="replace").replace(str(Path.home()), "$HOME").replace(str(r.scratch), "$SCRATCH")
    with gzip.open(out / "transcript.jsonl.gz", "wt") as f: f.write(san)
    print(json.dumps({k: res[k] for k in ("task", "arm", "acceptance_passed", "acceptance_total", "quiz", "compaction_cost_est_usd", "usage", "wall_s", "aborted")} | {"compactions": [(c["trigger"], c["pre_tokens"], c["pct"]) for c in comp]}, indent=1))
    print("scratch kept:", r.scratch)

if __name__ == "__main__": main()
