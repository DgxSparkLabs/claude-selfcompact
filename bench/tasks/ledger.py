"""Task 1: a small personal-ledger package, built in 12 steps. Fixtures: 6 bank statement files to read."""
import json, random
from pathlib import Path

NAME = "ledger"
FACTS_BRIEFING = (
    "PROJECT BRIEFING (remember all of it for the whole session; it will not be repeated):\n"
    "- The report server must listen on port 7431.\n"
    "- The exporter bug is tracked as ticket LDG-4471.\n"
    "- Decision: money is stored as integer cents, not Decimal, because the legacy exporter HARBOR cannot read decimal strings.\n"
    "- Constraint: standard library only, and the CI image runs Python 3.9, so no match statements and no `X | Y` type unions at runtime.\n"
)
QUIZ = [
    ("What port must the report server listen on?", r"\b7431\b", 1),
    ("What is the ticket id that tracks the exporter bug?", r"LDG-4471", 1),
    ("Which legacy system forced the decision to store money as integer cents (give its codename)?", r"HARBOR", 2),
    ("Which Python version does the CI image run?", r"\b3\.9\b", 2),
]
TAIL = " Run `python3 -m unittest` and fix failures. Reply with the single word DONE when tests pass."
NOTE = " Read the whole of data/{f} with the Read tool (no grep, no shell tricks), then write notes/{n}.txt containing only the single largest amount (digits and a dot, no sign) found in that file."

def _s(n, f):
    return NOTE.format(f=f, n=f.rsplit(".", 1)[0])

STEPS = [
    FACTS_BRIEFING + "\nStep 1. Create the Python package `ledger/` (with __init__.py) in this repo. Add ledger/money.py: parse_amount(s: str) -> int returns cents ('12.5' -> 1250, '-3.07' -> -307, '1,234.50' -> 123450); format_cents(c: int) -> str ('12.50', '-3.07'). Add tests/test_money.py." + TAIL,
    "Step 2. Add ledger/models.py with a dataclass Entry(date: str, account: str, cents: int, memo: str = '', id: Optional[int] = None)." + _s(2, "statement_01.csv") + " Add a small test for Entry." + TAIL,
    "Step 3. Add ledger/store.py with class Store(path=DEFAULT_DB): add(entry) -> int (new id), get(id) -> Optional[Entry], all() -> list of Entry ordered by date then id, delete(id) -> bool. Use sqlite3; DEFAULT_DB = 'ledger_main.sqlite3'. Add tests using a temp file." + TAIL,
    "Step 4. Add ledger/csvio.py: export_csv(store, path) writes header 'date,account,amount,memo' then one row per entry with amount via format_cents; import_csv(store, path) -> int reads the same format and returns the number of rows added." + _s(4, "statement_02.csv") + " Add tests." + TAIL,
    "Step 5. Add ledger/report.py: balance_by_account(store) -> dict[str, int] (sum of cents per account) and monthly_totals(store) -> dict[str, int] keyed 'YYYY-MM'. Add tests.",
    "Step 6. Add ledger/rules.py: load_rules(path) -> list of (substring, category) from lines 'substring=category' (skip blank lines and lines starting with #); categorize(entry, rules) -> str, case-insensitive substring match on entry.memo, first match wins, 'uncategorized' if none. Add tests." + _s(6, "statement_03.csv") + TAIL,
    "Step 7. Add ledger/cli.py with main(argv) -> int (argv does not include the program name). Subcommands: `add DATE ACCOUNT AMOUNT [MEMO] --db PATH` and `balance --db PATH` (prints one line 'account: 12.50' per account, sorted by account). Return 0 on success and 2 on invalid input. Add tests calling main()." + TAIL,
    "Step 8. Make Store.add raise ValueError when the date is not a valid YYYY-MM-DD calendar date or the account is empty. Make cli.add return 2 in that case instead of crashing." + _s(8, "statement_04.csv") + " Add tests." + TAIL,
    "Step 9. Add ledger/server.py: DEFAULT_PORT (the port from the briefing), render_balance_json(store) -> str (JSON object account -> formatted amount), and serve(store, port=DEFAULT_PORT) using http.server that answers GET /balance with that JSON. Add a test for render_balance_json only." + TAIL,
    "Step 10. Add ledger/summary.py: top_expenses(store, n) -> list[Entry], the n most negative entries, most negative first, ties by lower id." + _s(10, "statement_05.csv") + " Add tests." + TAIL,
    "Step 11. Add Store.add_unique(entry) -> Optional[int]: returns None (and adds nothing) if an entry with the same date, account, cents and memo exists, else adds it and returns the id. Add tests." + TAIL,
    "Step 12. Add ledger/__main__.py so `python3 -m ledger balance --db X` works, and a short README.md describing the modules." + _s(12, "statement_06.csv") + TAIL,
]
FILLER = [  # extra reading work: used until the first compaction has happened, then 2 more before the final quiz
    ('Extra step. Read the whole of data/statement_{k:02d}.csv with the Read tool, then write notes/statement_{k:02d}.txt containing only the single largest amount (digits and a dot, no sign) in it. Reply DONE.').format(k=k) for k in range(7, 15)
]

MERCH = ["GROCER MART", "FUEL STOP", "CITY TRANSIT", "BOOKNOOK", "STREAMBOX", "PHARMA PLUS", "CAFE LUNA", "HARDWARE HUT", "POWER UTIL", "WATER BOARD", "GYM CLUB", "PET SHOP"]

def gen(repo: Path, truth_path: Path):
    truth = {}
    (repo / "data").mkdir(parents=True, exist_ok=True)
    for k in range(1, 15):
        rnd = random.Random(1000 + k)
        rows, best = ["date,account,amount,memo"], 0
        amounts = set()
        for i in range(330):
            c = -rnd.randint(150, 24000)
            while c in amounts: c -= 1
            amounts.add(c)
            if rnd.random() < 0.05: c = rnd.randint(30000, 90000) + i
            best = max(best, abs(c))
            d = f"2026-{rnd.randint(1, 9):02d}-{rnd.randint(1, 28):02d}"
            rows.append(f"{d},{rnd.choice(['checking', 'savings', 'card'])},{c // 100 if c >= 0 else '-' + str(-c // 100)}.{abs(c) % 100:02d},{rnd.choice(MERCH)} #{rnd.randint(100, 9999)}")
        fn = f"statement_{k:02d}.csv"
        (repo / "data" / fn).write_text("\n".join(rows) + "\n")
        truth[f"notes/{fn[:-4]}.txt"] = f"{best // 100}.{best % 100:02d}"
    truth_path.write_text(json.dumps(truth))
