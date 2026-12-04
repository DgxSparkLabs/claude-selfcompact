"""Hidden acceptance tests for task logscan. cwd = task repo, env TRUTH, NOTES."""
import os, json, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0, os.getcwd())
L1 = '203.0.113.7 - - [10/Oct/2026:13:55:36 +0000] "GET /index.html HTTP/1.1" 200 2326'

def recs(spec):
    from logscan.parse import parse_line
    return [parse_line(f'{ip} - - [10/Oct/2026:{t} +0000] "GET {p} HTTP/1.1" {st} 10') for ip, t, p, st in spec]


_P = os.path.join(tempfile.mkdtemp(), 'probe.log'); open(_P, 'w').write(L1 + '\n')
PROBE = ['summary', _P]
CONV = {}
def call(main, args):
    """The step text said main(argv) without saying whether argv holds the program name. Detect the convention once (a call that must succeed), then use it."""
    if "pre" not in CONV:
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()): CONV["pre"] = [] if main(PROBE) == 0 else ["prog"]
    return main(CONV["pre"] + args)

class T(unittest.TestCase):
    def test_parse(self):
        from logscan.parse import parse_line
        r = parse_line(L1); self.assertEqual((r.ip, r.ts, r.method, r.path, r.status, r.size), ("203.0.113.7", "10/Oct/2026:13:55:36", "GET", "/index.html", 200, 2326))
        self.assertEqual(parse_line(L1.replace("2326", "-")).size, 0); self.assertIsNone(parse_line("garbage"))
    def test_reader(self):
        from logscan.reader import read_file
        p = os.path.join(tempfile.mkdtemp(), "a.log"); open(p, "w").write(L1 + "\nbad\n" + L1 + "\n")
        r, bad = read_file(p); self.assertEqual((len(r), bad), (2, 1))
    def test_stats(self):
        from logscan.stats import status_counts, top_paths, bytes_by_ip, unique_ips
        r = recs([("a", "10:00:00", "/x", 200), ("a", "10:00:05", "/y", 404), ("b", "10:00:09", "/y", 200)])
        self.assertEqual(status_counts(r), {200: 2, 404: 1}); self.assertEqual(top_paths(r, 1), [("/y", 2)])
        self.assertEqual(bytes_by_ip(r), {"a": 20, "b": 10}); self.assertEqual(unique_ips(r), 2)
    def test_window(self):
        from logscan.window import to_epoch, filter_hour
        self.assertEqual(to_epoch("10/Oct/2026:13:55:36"), 1791640536)
        r = recs([("a", "13:00:00", "/", 200), ("a", "14:00:00", "/", 200)]); self.assertEqual(len(filter_hour(r, "2026-10-10T13")), 1)
    def test_sessions(self):
        from logscan.sessions import session_counts
        r = recs([("a", "10:00:00", "/", 200), ("a", "10:10:00", "/", 200), ("a", "11:00:00", "/", 200), ("b", "10:00:00", "/", 200)])
        self.assertEqual(session_counts(r), {"a": 2, "b": 1}); self.assertEqual(session_counts(r, 60), {"a": 3, "b": 1})
    def test_scanners(self):
        from logscan.anomalies import flag_scanners
        r = recs([("b", "10:00:%02d" % i, "/", 404) for i in range(3)] + [("a", "10:01:%02d" % i, "/", 404) for i in range(3)] + [("c", "10:02:00", "/", 404)])
        self.assertEqual(flag_scanners(r, 3), ["a", "b"])
    def test_cli(self):
        from logscan.cli import main
        import io, contextlib
        p = os.path.join(tempfile.mkdtemp(), "a.log"); open(p, "w").write(L1 + "\nbad\n" + L1.replace(" 200 ", " 404 ") + "\n")
        b = io.StringIO()
        with contextlib.redirect_stdout(b): rc = call(main, ["summary", p])
        self.assertEqual(rc, 0); self.assertEqual(b.getvalue().strip().splitlines()[1:], ["bad: 1", "status 200: 1", "status 404: 1"])   # "total: N" is ambiguous in the task text (parsed records or all lines): not scored
        self.assertEqual(call(main, ["summary", p + ".nope"]), 2)
    def test_cache(self):
        import logscan.cache as c
        self.assertEqual(c.DEFAULT_CACHE, ".logscan_idx.json")
        p = os.path.join(tempfile.mkdtemp(), "c.json"); c.save_stats(recs([("a", "10:00:00", "/", 200)]), p); self.assertEqual(c.load_stats(p), {200: 1})
    def test_alerts(self):
        from logscan.alerts import DEFAULT_ALERT_PORT, build_alert
        self.assertEqual(DEFAULT_ALERT_PORT, 9187); self.assertEqual(json.loads(build_alert(["b", "a"])), {"scanners": ["a", "b"]})
    def test_main(self):
        self.assertTrue(Path("logscan/__main__.py").exists()); self.assertTrue(Path("README.md").exists())
    def test_notes(self):
        truth = json.load(open(os.environ["TRUTH"])); bad = []
        for f in os.environ.get("NOTES", "").split(","):
            if not f: continue
            p = Path(f); got = p.read_text().strip() if p.exists() else None
            if got != truth[f]: bad.append((f, got, truth[f]))
        self.assertEqual(bad, [])

if __name__ == "__main__": unittest.main()
