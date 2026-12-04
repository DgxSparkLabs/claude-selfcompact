"""Task 2: a small web-access-log analysis package, built in 11 steps. Fixtures: 6 access log files to read."""
import json, random
from pathlib import Path

NAME = "logscan"
FACTS_BRIEFING = (
    "PROJECT BRIEFING (remember all of it for the whole session; it will not be repeated):\n"
    "- The alert webhook helper must default to port 9187.\n"
    "- The scanner-detection rule is tracked as ticket OPS-3302.\n"
    "- Decision: timestamps are parsed from the text and the timezone field is ignored entirely, because the MERIDIAN proxy chain rewrites it inconsistently.\n"
    "- Constraint: standard library only, and the CI image runs Python 3.8, so no `dict | dict` merging, no `list[int]` style generics at runtime, no match statements.\n"
)
QUIZ = [
    ("What port must the alert webhook helper default to?", r"\b9187\b", 1),
    ("What is the ticket id that tracks the scanner-detection rule?", r"OPS-3302", 1),
    ("Which proxy chain (codename) made us ignore the timezone field of timestamps?", r"MERIDIAN", 2),
    ("Which Python version does the CI image run?", r"\b3\.8\b", 2),
]
TAIL = " Run `python3 -m unittest` and fix failures. Reply with the single word DONE when tests pass."
NOTE = " Read the whole of data/{f} with the Read tool (no grep, no shell tricks), then write notes/{n}.txt containing only the client IP that appears most often in that file (it is unique)."

def _s(f): return NOTE.format(f=f, n=f.rsplit(".", 1)[0])

STEPS = [
    FACTS_BRIEFING + "\nStep 1. Create the Python package `logscan/` (with __init__.py). Add logscan/parse.py: a dataclass Record(ip: str, ts: str, method: str, path: str, status: int, size: int) and parse_line(line: str) -> Optional[Record] for lines like `203.0.113.7 - - [10/Oct/2026:13:55:36 +0000] \"GET /index.html HTTP/1.1\" 200 2326` (ts is the text inside the brackets without the timezone, e.g. '10/Oct/2026:13:55:36'; a size of '-' means 0; malformed lines give None). Add tests/test_parse.py." + TAIL,
    "Step 2. Add logscan/reader.py: read_file(path) -> tuple (records, bad_count) skipping malformed lines and counting them." + _s("access_01.log") + " Add tests with a temp file." + TAIL,
    "Step 3. Add logscan/stats.py: status_counts(records) -> dict[int, int] and top_paths(records, n) -> list of (path, count), count descending then path ascending. Add tests." + TAIL,
    "Step 4. In logscan/stats.py add bytes_by_ip(records) -> dict[str, int] (sum of size per ip) and unique_ips(records) -> int. Add tests." + _s("access_02.log") + TAIL,
    "Step 5. Add logscan/window.py: to_epoch(ts: str) -> int converting '10/Oct/2026:13:55:36' to seconds treating it as UTC (use the briefing decision), and filter_hour(records, hour: str) -> list where hour looks like '2026-10-10T13'. Add tests." + TAIL,
    "Step 6. Add logscan/sessions.py: session_counts(records, gap_seconds=1800) -> dict[str, int], the number of sessions per ip; a new session starts when the gap between two consecutive requests of the same ip (sorted by time) is greater than gap_seconds. Add tests." + _s("access_03.log") + TAIL,
    "Step 7. Add logscan/anomalies.py: flag_scanners(records, min_404=10) -> sorted list of ips with at least min_404 responses of status 404. Add tests." + TAIL,
    "Step 8. Add logscan/cli.py with main(argv) -> int (argv does not include the program name). Subcommand `summary FILE` prints 'total: N', 'bad: M', then 'status CODE: n' lines sorted by code; returns 0, or 2 if the file does not exist. Add tests calling main()." + _s("access_04.log") + TAIL,
    "Step 9. Add logscan/cache.py: DEFAULT_CACHE = '.logscan_idx.json', save_stats(records, path=DEFAULT_CACHE) writing status_counts as JSON, and load_stats(path=DEFAULT_CACHE) -> dict[int, int] with integer keys. Add tests." + TAIL,
    "Step 10. Add logscan/alerts.py: DEFAULT_ALERT_PORT (the port from the briefing) and build_alert(ips) -> str, JSON text of {\"scanners\": sorted ips}. Add tests." + _s("access_05.log") + TAIL,
    "Step 11. Add logscan/__main__.py so `python3 -m logscan summary FILE` works, and a short README.md." + _s("access_06.log") + TAIL,
]
FILLER = [  # extra reading work: used until the first compaction has happened, then 2 more before the final quiz
    ('Extra step. Read the whole of data/access_{k:02d}.log with the Read tool, then write notes/access_{k:02d}.txt containing only the client IP that appears most often in it. Reply DONE.').format(k=k) for k in range(7, 15)
]

def gen(repo: Path, truth_path: Path):
    truth = {}
    (repo / "data").mkdir(parents=True, exist_ok=True)
    paths = ["/", "/index.html", "/api/items", "/api/items/42", "/login", "/static/app.js", "/static/site.css", "/img/logo.png", "/search?q=test", "/admin", "/wp-login.php", "/health"]
    for k in range(1, 15):
        rnd = random.Random(2000 + k)
        ips = [f"198.51.100.{i}" for i in range(1, 30)]
        top = rnd.choice(ips)
        lines, counts = [], {}
        t = 1_760_000_000 + k * 86400
        import time
        for i in range(300):
            ip = top if rnd.random() < 0.18 else rnd.choice(ips)
            counts[ip] = counts.get(ip, 0) + 1
            t += rnd.randint(1, 90)
            ts = time.strftime("%d/%b/%Y:%H:%M:%S", time.gmtime(t))
            st = rnd.choice([200, 200, 200, 200, 301, 304, 404, 404, 500])
            line = f'{ip} - - [{ts} +0000] "{rnd.choice(["GET", "GET", "POST"])} {rnd.choice(paths)} HTTP/1.1" {st} {rnd.choice(["-", str(rnd.randint(100, 90000))])}'
            if rnd.random() < 0.05: line = f"garbled entry {rnd.randint(1000, 9999)} ???"
            lines.append(line)
        m = max(counts.values())
        winners = sorted(i for i, c in counts.items() if c == m)
        if len(winners) > 1:  # force a unique winner
            lines.append(f'{winners[0]} - - [{ts} +0000] "GET / HTTP/1.1" 200 10')
        win = winners[0]
        (repo / "data" / f"access_{k:02d}.log").write_text("\n".join(lines) + "\n")
        truth[f"notes/access_{k:02d}.txt"] = win
    truth_path.write_text(json.dumps(truth))
