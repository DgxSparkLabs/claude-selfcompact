# selfcompact benchmark, pilot results

Question: does letting the agent compact itself with a note (selfcompact) beat Claude Code's own auto-compaction on long tasks?
This is a PILOT of the method and its cost: 2 tasks x 2 arms x 1 run = 4 runs. It cannot answer the question (n=1 per cell). Date: 2026-12-04, Claude Code 2.1.336, model `claude-haiku-4-5` (200k window) in both arms, selfcompact 0.9.0 at commit 0e6ceb1 (built-in default levels; the working tree has uncommitted edits that the bench does not use, it runs `git archive HEAD`).

## Results (4 runs)

| task | arm | acceptance | quiz (after 1st compaction / end) | compactions (trigger, tokens, % of 200k) | self_compact calls / hints | in / out / cache-write / cache-read tokens | usage cost | est. compaction calls | wall |
|---|---|---|---|---|---|---|---|---|---|
| ledger | A | 13/13 | ok,ok / ok,ok | manual 128k (64%) | 0 / 11 | 665 / 36104 / 140369 / 6000019 | $0.96 | $0.03-0.14 | 483 s |
| ledger | B | 13/13 | ok,ok / ok,MISS | auto 193k (97%) | 0 / 0 | 917 / 44161 / 228842 / 10503438 | $1.56 | $0.03-0.21 | 567 s |
| logscan | A | 11/11 | ok,ok / ok,MISS | manual 136k (68%) | 0 / 14 | 895 / 46526 / 202246 / 8665876 | $1.35 | $0.03-0.15 | 553 s |
| logscan | B | 11/11 | ok,MISS / MISS,MISS | auto 202k (101%) | 0 / 0 | 987 / 49320 / 280023 / 13377593 | $1.94 | $0.04-0.22 | 544 s |

- Acceptance = the hidden unittest file for the task (13 tests for ledger, 11 for logscan), incl. a check that the notes files built from reading the data files are right.
- Quiz: 4 planted facts, 2 asked right after the first compaction (Q1 Q2) and 2 asked at the end (Q3 Q4), each fact asked once, no tools allowed. MISS = wrong or "I do not have this".
- Usage cost = transcript token counts x Haiku 4.5 list prices ($1 in, $5 out, $1.25 cache write, $0.10 cache read per million; PRICES ARE ASSUMED, check before quoting). The compaction summary calls are NOT in the transcript usage; the "est." column is a bracket (all cache-read to all fresh input, 3k output tokens per compaction).
- Wall time includes the 5 s idle checks of the driver.

## What the pilot shows (weak evidence, one run per cell)

- Arm A compacted once at 64-68% of the window; arm B compacted once at 97-101% (engine trigger, 33k buffer). Arm B had to carry larger contexts for longer, which is also why it cost more (about 1.3-1.6x). Cost per run was between $0.96 and $1.94 (usage); no run came near the $3 stop.
- Quiz: A kept 7 of 8 facts, B kept 4 of 8 (ledger A 4/4, ledger B 3/4, logscan A 3/4, logscan B 1/4). Direction favours A, but with n=1 and 8 questions per arm this is a hint, not a result.
- Acceptance: all four runs passed all hidden tests (after the tests were corrected, see below). On these tasks the compaction arm does not change whether the code works; the tasks are probably too easy for that signal.
- In both A runs the agent did NOT call `self_compact` itself (0 calls, 11 and 14 hints seen). The compaction in arm A was the mod's FORCED compaction at the 60% line (120k), trigger "manual", automatic note. So the pilot measured "mod forces an early compaction with an automatic note", not "agent compacts itself with its own note". See problem 1.

## Cost

| | per run |
|---|---|
| usage (transcript) | $0.96 to $1.94, mean $1.45 |
| compaction summary calls (estimate) | $0.03 to $0.22 |
| total mean | $1.56 |

Projection of the full run (10 tasks x 3 runs x 2 arms = 60 runs): about $93 with tasks as long as the pilot tasks. Real long tasks would need 2-3 compactions per run (context grows past the trigger several times), so the realistic range is $150 to $300 (cost grows faster than length, because every turn re-reads the whole context from cache). Wall time: about 9 min per run, so about 9 h sequential for 60 runs (2 runs in parallel would halve it; not tried).

## Method problems found (read before trusting any number)

1. **The agent did not use the tool.** Haiku 4.5 read the hints and kept working; the compaction came from the forced line. The default hint text at level 1 says "there is still room" and the next hints come late (the first at 50k, the forced line at 120k). A fair arm A needs either a model that follows hints or the report to name the forced compaction as the mechanism. The full run should log `self_compact_calls` per run (the driver does) and count runs with 0 calls as "forced".
2. **The window is not what the mod reads.** For `haiku` (alias, Haiku 5.5) the mod reads a 1,000k window while `/context` shows 400k, so the default levels (25-58%, force 60%) sit above the engine's own trigger (about 367k) and never fire first. With `CLAUDE_CODE_AUTO_COMPACT_WINDOW` set the engine uses a smaller window but the mod still reads 1,000k, so the hints are wrong ("5% used"). A first attempt that way gave an arm A identical to arm B (19 hints ignored, 4 auto compactions). The pilot therefore uses `claude-haiku-4-5` (mod and engine agree on 200k) and no override.
3. **Ceiling effect on the quiz and one compaction only.** At 200k the pilot tasks reach one compaction; the facts are asked soon after. Two of the four facts (port, python version) also appear in code the agent writes. A full run needs longer tasks (2-3 compactions) and more memory-only facts.
4. **The acceptance tests were wrong at first.** Three spec ambiguities ("main(argv)" with or without the program name, a negative amount read as an option, what "total" counts) failed correct code. The tests were corrected and all four runs re-scored on the kept scratch repos (`rescore.py`, `"rescored": true` in result.json). The step text for the next runs now says argv excludes the program name. The pilot runs used the older wording.
5. **Arm B compaction can arrive after the last step.** In an earlier attempt arm B ended at 172k, just below the trigger, with no compaction at all. The driver now adds reading steps until a compaction has happened and two more afterwards.
6. **n=1, one model, synthetic tasks.** Tasks are small greenfield Python packages with explicit specs; padding is reading generated data files. Real long tasks have exploration and dead ends. Haiku 4.5 only; results may not carry to larger models. Noise between two runs of the same cell is unknown (needs the 3 repeats).
7. **Cost is partly estimated** (compaction calls) and the prices are assumed.
8. Runs happen on the box user's account (auth) with `--setting-sources project,local`, so user settings, plugins and memory files are not loaded; arm A uses a renamed copy of the plugin (`tests/test_setup_isolated/setup.sh`).

## Files

- `driver.py` runs one task x arm; `tasks/<task>.py` holds steps, planted facts, quiz and fixture generator; `tasks/accept_<task>.py` the hidden tests; `summarize.py` makes the table; `rescore.py` re-runs acceptance on a kept scratch repo.
- `runs/<task>-<arm>/`: `result.json`, `events.json` (driver timeline), `acceptance.txt`, `screens/` (terminal captures after each compaction, quiz answers, final), `transcript.jsonl.gz` (session transcript, home and scratch paths replaced).
