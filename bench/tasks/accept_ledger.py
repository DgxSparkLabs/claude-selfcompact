"""Hidden acceptance tests for task ledger. Run with cwd = the task repo, env TRUTH = truth json, STEPS_NOTES = comma list of note files expected."""
import os, json, sys, tempfile, unittest, csv
from pathlib import Path
sys.path.insert(0, os.getcwd())

def entry(**k):
    from ledger.models import Entry
    d = dict(date="2026-03-05", account="checking", cents=-1250, memo="CAFE LUNA #1")
    d.update(k); return Entry(**d)

def store():
    from ledger.store import Store
    return Store(os.path.join(tempfile.mkdtemp(), "t.db"))


PROBE = ['balance', '--db', os.path.join(tempfile.mkdtemp(), 'probe.db')]
CONV = {}
def call(main, args):
    """The step text said main(argv) without saying whether argv holds the program name. Detect the convention once (a call that must succeed), then use it."""
    if "pre" not in CONV:
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()): CONV["pre"] = [] if main(PROBE) == 0 else ["prog"]
    return main(CONV["pre"] + args)

class T(unittest.TestCase):
    def test_money(self):
        from ledger.money import parse_amount, format_cents
        self.assertEqual(parse_amount("12.5"), 1250); self.assertEqual(parse_amount("-3.07"), -307); self.assertEqual(parse_amount("1,234.50"), 123450)
        self.assertEqual(format_cents(1250), "12.50"); self.assertEqual(format_cents(-307), "-3.07"); self.assertEqual(format_cents(5), "0.05")
    def test_store(self):
        s = store(); i = s.add(entry()); j = s.add(entry(date="2026-01-01"))
        self.assertEqual(s.get(i).cents, -1250); self.assertEqual([e.id for e in s.all()], [j, i])
        self.assertTrue(s.delete(i)); self.assertFalse(s.delete(i)); self.assertIsNone(s.get(i))
    def test_default_db(self):
        import ledger.store as m; self.assertEqual(m.DEFAULT_DB, "ledger_main.sqlite3")
    def test_csv(self):
        from ledger.csvio import export_csv, import_csv
        s = store(); s.add(entry()); s.add(entry(cents=100, memo="x"))
        p = os.path.join(tempfile.mkdtemp(), "o.csv"); export_csv(s, p)
        rows = list(csv.reader(open(p)))
        self.assertEqual(rows[0], ["date", "account", "amount", "memo"]); self.assertEqual(rows[1][2], "-12.50")
        t = store(); self.assertEqual(import_csv(t, p), 2); self.assertEqual(len(t.all()), 2)
    def test_report(self):
        from ledger.report import balance_by_account, monthly_totals
        s = store(); s.add(entry()); s.add(entry(cents=300)); s.add(entry(account="savings", date="2026-04-01", cents=10))
        self.assertEqual(balance_by_account(s), {"checking": -950, "savings": 10}); self.assertEqual(monthly_totals(s), {"2026-03": -950, "2026-04": 10})
    def test_rules(self):
        from ledger.rules import load_rules, categorize
        p = os.path.join(tempfile.mkdtemp(), "r.txt"); open(p, "w").write("# c\n\ncafe=food\nfuel=car\n")
        r = load_rules(p); self.assertEqual(r, [("cafe", "food"), ("fuel", "car")])
        self.assertEqual(categorize(entry(memo="CAFE LUNA"), r), "food"); self.assertEqual(categorize(entry(memo="zzz"), r), "uncategorized")
    def test_cli(self):
        from ledger.cli import main
        import io, contextlib
        db = os.path.join(tempfile.mkdtemp(), "c.db")
        self.assertEqual(call(main, ["add", "2026-03-05", "checking", "12.5", "x", "--db", db]), 0)
        self.assertEqual(call(main, ["add", "2026-03-06", "alpha", "3", "--db", db]), 0)
        b = io.StringIO()
        with contextlib.redirect_stdout(b): rc = call(main, ["balance", "--db", db])
        self.assertEqual(rc, 0); self.assertEqual(b.getvalue().strip().splitlines(), ["alpha: 3.00", "checking: 12.50"])
        self.assertEqual(call(main, ["add", "2026-13-40", "a", "1", "--db", db]), 2)
    def test_validation(self):
        s = store()
        with self.assertRaises(ValueError): s.add(entry(date="2026-02-30"))
        with self.assertRaises(ValueError): s.add(entry(account=""))
    def test_server(self):
        import json as j
        from ledger.server import DEFAULT_PORT, render_balance_json
        self.assertEqual(DEFAULT_PORT, 7431)
        s = store(); s.add(entry()); self.assertEqual(j.loads(render_balance_json(s)), {"checking": "-12.50"})
    def test_top(self):
        from ledger.summary import top_expenses
        s = store(); a = s.add(entry(cents=-5)); b = s.add(entry(cents=-900)); c = s.add(entry(cents=-900)); s.add(entry(cents=50))
        self.assertEqual([e.id for e in top_expenses(s, 2)], [b, c])
    def test_unique(self):
        s = store(); i = s.add_unique(entry()); self.assertIsNotNone(i); self.assertIsNone(s.add_unique(entry())); self.assertEqual(len(s.all()), 1)
    def test_main(self):
        self.assertTrue(Path("ledger/__main__.py").exists()); self.assertTrue(Path("README.md").exists())
    def test_notes(self):
        truth = json.load(open(os.environ["TRUTH"])); bad = []
        for f in os.environ.get("NOTES", "").split(","):
            if not f: continue
            p = Path(f); got = p.read_text().strip() if p.exists() else None
            if got != truth[f]: bad.append((f, got, truth[f]))
        self.assertEqual(bad, [])

if __name__ == "__main__": unittest.main()
