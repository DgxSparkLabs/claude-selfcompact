"""Turns the screens saved by real_session_check.sh into pictures.

Usage: python3 render_frames.py OUTPUT_FOLDER

- steps/NN-name.ans  ->  steps/NN-name.cast, .svg and .png (one still per checked step)
- frames/f_*.ans     ->  recording.cast and recording.svg (the whole run, animated)

The pictures are made with console2svg. Without it, only the .cast files (asciicast v2) are written.
"""
import glob
import json
import os
import shutil
import subprocess
import sys

W, H = 112, 30


def clean(path):
    lines = open(path, encoding="utf-8", errors="replace").read().rstrip("\n").split("\n")
    while lines and not lines[-1].strip():
        lines.pop()
    return "\r\n".join(lines)


def write_cast(path, events):
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps({"version": 2, "width": W, "height": H}) + "\n")
        for t, body in events:
            f.write(json.dumps([round(t, 2), "o", "\x1b[2J\x1b[H" + body]) + "\n")


def render(cast, out, video=False):
    exe = shutil.which("console2svg")
    if not exe:
        return False
    args = [exe, "cast", cast, "-o", out]
    if video:
        args.insert(3, "-v")
    return subprocess.run(args, capture_output=True).returncode == 0


def main(out):
    have = bool(shutil.which("console2svg"))
    for ans in sorted(glob.glob(os.path.join(out, "steps", "*.ans"))):
        base = ans[:-4]
        write_cast(base + ".cast", [(0.1, clean(ans))])
        if have:
            render(base + ".cast", base + ".svg")
            render(base + ".cast", base + ".png")
    events, prev = [], None
    for f in sorted(glob.glob(os.path.join(out, "frames", "f_*.ans"))):
        body = clean(f)
        if body == prev:
            continue
        prev = body
        events.append((float(open(f[:-4] + ".t").read() or 0), body))
    if events:
        t0 = events[0][0]
        write_cast(os.path.join(out, "recording.cast"), [(t - t0, b) for t, b in events])
        if have:
            render(os.path.join(out, "recording.cast"), os.path.join(out, "recording.svg"), video=True)
    if not have:
        print("note: console2svg not found; wrote .cast files only")


if __name__ == "__main__":
    main(sys.argv[1])
