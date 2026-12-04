# selfcompact: "Let the agent choose when to forget"

[![Sanity check](https://github.com/DgxSparkLabs/claude-selfcompact/actions/workflows/sanity.yml/badge.svg)](https://github.com/DgxSparkLabs/claude-selfcompact/actions/workflows/sanity.yml)

The idea came from IndyDevDan's video on a self-compacting agent: https://www.youtube.com/watch?v=3b0U4_02bAE

A Claude Code mod. A mod is a plugin that hooks into the Claude Code session. It was tested on Claude Code 2.1.336. Older versions may not work. The agent watches its own context, decides when to compact, and writes a note to itself.

The mod gives the agent context hints, a `self_compact` tool and a wake-up turn with its own note after the compaction.

![The agent calls self_compact, the conversation compacts, and the agent wakes with its own note and continues](media/self-compact/recording.svg)

The recording shows a real Claude Code session with a small model (Haiku). The levels were set low (1% and 2%) so a hint comes early.

## What it does

- **Hints.** After a tool call, and at every model request of the main agent, the mod checks how full the context is. When a level is crossed, the agent gets one short hint. A long stretch without a tool call still gets its hint. A hint is not a rule. The agent weighs it against what it is doing now.
- **A live meter.** One row above the prompt shows one line, and it says it is selfcompact: context tokens and window, percent, the next hint with its tokens, the forced-compact line, and `compact queued` when one is waiting. The row is cyan below the firm band, yellow in it and red in the urgent band. Example: `selfcompact · context 190k/1000k (19%) · next hint: level 1 at 25% (250k) · forced compact at 600k`.
- **A `self_compact` tool.** The agent calls it with a note to itself: goal, what is done, next step, open risks. It also says when: `asap`, `idle` or `after_agents`.
- **Compaction after the turn.** The compaction starts after the agent ends its turn. It never interrupts a running turn. It never holds a message you type.
- **A wake-up with the note.** Right after the compaction the agent gets one turn that repeats its own note. The turn says how long the compaction took. The mod also saves the note as a named row in the transcript. The agent continues where it was.
- **A forced compaction at the last level.** Past 60% the mod queues a compaction itself, with an automatic note.

## Before you start

- This mod was tested on Claude Code 2.1.336. Run `claude --version` to see yours. Other versions can differ.
- Claude Code writes `.claude-plugin/types/` on the first load of the mod. Git ignores it. Until then, a fresh clone shows type errors in an editor.
- This is early access. The hooks API may change between versions. A mod runs inside the session process. Installing one is full trust.

## Install

At the prompt of a terminal session:

```
/plugin marketplace add DgxSparkLabs/claude-selfcompact
/plugin install selfcompact@selfcompact
```

From a shell: `claude plugin marketplace add DgxSparkLabs/claude-selfcompact`, then `claude plugin install selfcompact@selfcompact`. Choose a scope when asked.

The tool asks for permission each time unless you allow it. Add this to your settings to let the agent use it freely: `"permissions": { "allow": ["mcp__selfcompact__self_compact", "mcp__selfcompact__selfcompact_status"] }`.

## Try it

Try it first in a scratch folder, so no real work is compacted.

1. Clone the repository: `git clone https://github.com/DgxSparkLabs/claude-selfcompact`
2. Go into it: `cd claude-selfcompact`
3. Check the manifest: `claude plugin validate .`
4. Run the unit tests: `claude plugin test .` (runs the unit and hook tests in `hooks/`; expect 0 fail)
5. Go back out, make a scratch folder and go into it: `cd .. && D="$(mktemp -d)" && cd "$D"`
6. Start Claude Code with the mod: `claude --plugin-dir <path to the clone>`
7. Set low levels, so a hint comes early: `/selfcompact levels 1% 2% hard off`
8. Ask the agent to read a few files, then to call `self_compact` with a short note.
9. Type `/selfcompact` to see the context and the next level. `/selfcompact status all` lists every level.

Steps 7 and 8 look like this. The agent runs a tool, sees the hint and says what it said:

![A tool result carries a hint, and the agent reports it](media/hint/recording.svg)

## What you will see

Before and after one self-compaction. Left: the agent has queued `self_compact` with its note. Right: after the compaction and the wake-up, the agent has repeated the note and has done its next step.

| Before the compaction | After the wake-up |
|---|---|
| ![Before: self_compact was called and the compaction is queued](media/self-compact/before.svg) | ![After: the wake-up message holds the note and the agent continues](media/self-compact/after.svg) |

- A meter row above the prompt with text such as `selfcompact · context 31k/1000k (3%) · next hint: level 1 at 25% (250k) · forced compact at 600k`. `/selfcompact` shows the same line.
- After a tool result, the agent mentions a `[selfcompact hint: level 1]` line and says what a compaction would lose.
- After `self_compact`, the tool answers `Compaction queued (when: asap)`. About 2 seconds after the turn ends, the conversation compacts.
- The agent then gets one message that starts with `[selfcompact wake, cycle 1]`. It repeats the note and goes on.

## Levels

The default is 10 levels and a hard line at 60%. A level is a percent of the context window, or a token count. The table shows the tokens for a 1M window.

| Level | Percent | Tokens at 1M |
|---|---|---|
| 1 | 25% | 250k |
| 2 | 32% | 320k |
| 3 | 38% | 380k |
| 4 | 43% | 430k |
| 5 | 47% | 470k |
| 6 | 50% | 500k |
| 7 | 52% | 520k |
| 8 | 54% | 540k |
| 9 | 56% | 560k |
| 10 | 58% | 580k |
| Hard line | 60% | 600k |

Level 10 (58%) comes just before the hard line (60%). At 60% the forced compaction takes over.

### The hint text at each default level

This is the exact text the agent gets at each default level (1M window, hard line 60%). It is built from the code's own constants by `tools/levels-table.ts`, so it cannot drift. Run `bun tools/levels-table.ts` to print it again after a change. You can replace the text of any level in the JSON config below.

<details>
<summary>All 10 levels with their hint text</summary>

| Level | At | Band | Hint text sent (1M window, hard line 60%) |
|---|---|---|---|
| level 1 | 25% | soft | [selfcompact hint: level 1] Context 250k of 1000k (25%). There is still room. This is a hint, not a rule. Weigh it against your current work: name what you are doing now and what a compact now would lose (for example a test run in the middle, output you still need). Ask yourself: is a yes-or-no choice right here, or does the work decide the moment? To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). Otherwise carry on. |
| level 2 | 32% | firm | [selfcompact hint: level 2] Context 320k of 1000k (32%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 3 | 38% | firm | [selfcompact hint: level 3] Context 380k of 1000k (38%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 4 | 43% | firm | [selfcompact hint: level 4] Context 430k of 1000k (43%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 5 | 47% | urgent | [selfcompact hint: level 5] Context 470k of 1000k (47%). I strongly urge you to compact now. The forced-compaction line is 130k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 6 | 50% | urgent | [selfcompact hint: level 6] Context 500k of 1000k (50%). I strongly urge you to compact now. The forced-compaction line is 100k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 7 | 52% | urgent | [selfcompact hint: level 7] Context 520k of 1000k (52%). I strongly urge you to compact now. The forced-compaction line is 80k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 8 | 54% | urgent | [selfcompact hint: level 8] Context 540k of 1000k (54%). I strongly urge you to compact now. The forced-compaction line is 60k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 9 | 56% | urgent | [selfcompact hint: level 9] Context 560k of 1000k (56%). I strongly urge you to compact now. The forced-compaction line is 40k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 10 | 58% | urgent | [selfcompact hint: level 10] Context 580k of 1000k (58%). I strongly urge you to compact now. The forced-compaction line is 20k tokens away (at 600k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |

</details>

The wording of a hint follows how full the context is, not the level number. Below 27% the hint is a light nudge. From 27% to 47% it is firm: compact soon. From 47% up it is a strong urge. The meter colour follows the same three bands. An older scheme stayed too soft until the context was already very full.

At the hard line the agent first gets a stronger hint. If it has not called `self_compact` by the end of the turn, the mod queues a compaction with an automatic note.

## JSON config

One small JSON file sets the levels, the hint text per level and the hard stop. Copy [selfcompact.example.json](selfcompact.example.json) to `selfcompact.json` in your Claude config folder (normally `~/.claude/selfcompact.json`, or the folder named by `CLAUDE_CONFIG_DIR`) and edit it by hand. A file with the same shape at `.claude/selfcompact.json` in a project applies to that project only.

```json
{
  "levels": [
    "40%",
    { "at": "180k", "name": "early", "text": "The context is getting large. If you are at a natural pause, compact now with a short note." },
    "70%",
    { "at": "85%", "text": "Compact now. Write the note first: goal, what is done, the next step." }
  ],
  "hard": "92%"
}
```

- `levels`: a list. Each entry is a string (`"180k"`, `"60%"`, `"1m"`) or an object with `at`, and optionally `name` and `text`. Any number of levels, in tokens or percent.
- `text`: what the agent is told at that level, after the line that gives the context size. Leave it out and the default text for that band is used (see the table above).
- `hard`: `"90%"`, `"800k"`, or `"off"` for no forced compaction. Leave it out for the default.
- Where the files are, strongest first: `/selfcompact levels` (this session only); `.claude/selfcompact.local.json` in the project (this machine and project; add it to `.gitignore`); `.claude/selfcompact.json` in the project (shared with the team); `selfcompact.json` in your Claude config folder (all projects). Then the `levels`/`hard`/`hints` fields in the plugin settings, then the built-in defaults.
- Files merge key by key. The nearer file wins a key. A nearer `levels` list replaces the whole farther list.
- `models`: an object whose keys are patterns and whose values hold `levels` and/or `hard`. A pattern is an exact id or a glob (`*` any run, `?` one character) and must match the whole id, so write `my-model*` for a prefix. The first matching pattern wins. It is tried against the model id the session reports and the id of the last request; `/selfcompact status all` prints both. No model ids are built in, so it works with any provider. A model no pattern matches gets the settings outside `models`.
- `effort`: the same, keyed by the effort the engine reports on a request (any text, such as `high`). Applied after the model block. If the engine reports no effort, these blocks do not match.
- Order: merge all files, pick the model block, then the effort block. `/selfcompact levels` replaces the result for one session. Then `(session override)` shows in the line. `/selfcompact levels reset` removes it.
- `"levels": []` means no hints from files. The hard line still applies. Leave the key out to inherit.
- At most 20 levels per list. Percent levels must be at least 1% apart. A file that breaks this is a bad file.
- The files apply live. The mod checks each file's modification time at every hint check and status call, and reads it again only when it changed. No restart is needed.
- A file that does not parse, or has a bad level, is reported in one line (a toast, and the top of `/selfcompact` and `selfcompact_status`). If the file was good before, its last good copy stays in force. If it was bad from the start, or was deleted, the next scope applies. Unknown keys are listed in `/selfcompact status all` with a suggestion (`unknown key 'level' (did you mean levels?)`), and shown once per file version.
- `/selfcompact status all` ends with a "Settings" section: where levels and hard line come from, the model ids and effort seen, and levels past the engine's own compaction window.
- Design notes and edge cases: [docs/DESIGN-config.md](docs/DESIGN-config.md).

```json
{
  "levels": ["25%", "40%"],
  "models": { "my-gateway/small-*": { "levels": ["30%", "45%"], "hard": "70%" } },
  "effort": { "high": { "hard": "off" } }
}
```

## Settings in Claude Code's own menu

The three plugin settings `levels`, `hard` and `hints` are rows in the `/config` menu, named `selfcompact.levels`, `selfcompact.hard` and `selfcompact.hints` (a screen for them also appears when you install the plugin with `/plugin`). A change there reaches a running session at once: the mod drops its cached value and redraws the row. No restart.

- `levels`: text, space separated, such as `25% 40% 180k`. Empty means the built-in 10 levels.
- `hard`: `60%`, `800k` or `off`. Empty means 60%.
- `hints`: on or off. Off turns the hints and the forced compaction off, unless a file or `/selfcompact levels` sets levels.
- Hint text per level is not in the menu. It needs a list of objects, which one menu row cannot hold. Use the JSON file.
- These settings sit below the JSON files and `/selfcompact levels`. A file is more specific (a project, a machine, a model), so it wins. `/selfcompact status all` says when a menu setting is overridden and by what.

## Security: project config files

A project file (`.claude/selfcompact.json`) can set hint `text`, which is sent to your agent, and a `hard` line, which forces compactions. A repository you clone can carry such a file. Review it like any other project config before you work in a project you do not trust. When a session starts in a project that has a project file or a local file in use, the mod shows one toast that names the file. The local file (`.claude/selfcompact.local.json`) is yours and is not shared through git if you ignore it.

## Commands and tools

- `/selfcompact` shows context use, the next level and the hard limit in one line. `/selfcompact status all` also lists every level and the hints that fired.
- `/selfcompact now <note>` queues a compaction by hand.
- `/selfcompact levels 40% 180k 80%` sets any number of levels, in tokens (`180k`, `1m`) or percent. Add `early=40%` to name a level.
- `/selfcompact levels reset` removes this session's override. `/selfcompact levels 40% 80% hard 95%` also sets the hard line. `hard off` removes it. A session keeps its own levels. A change in one session never touches another. Default levels for new sessions come from the `levels`, `hard` and `hints` fields in the plugin settings.
- `self_compact` is the tool for the agent. Inputs: `note` (up to 200,000 characters, no secrets) and `when`.
- `selfcompact_status` is a read-only tool. The agent uses it to check its own context. It answers in two short lines. With `{ "detail": true }` it lists every level and every hint that fired.

`when` has three values:

- `asap` (default): about 2 seconds after the turn ends, even if a background agent still runs.
- `idle`: only when the whole session is idle. Pick it while a person is talking to the agent.
- `after_agents`: wait until no background agent runs. Pick it when an agent result must be in the summary.

The recording shows `/selfcompact levels` with no arguments, which lists the levels, and the agent calling `selfcompact_status`:

![The levels listing and the answer of selfcompact_status](media/status/recording.svg)

| Before | After |
|---|---|
| ![Before: the session just started](media/status/before.svg) | ![After: the agent shows the status as a list](media/status/after.svg) |

A real answer of `selfcompact_status` with the default levels is now two short lines (a third line shows only when a compaction is queued):

```
Context: 194k of 1000k tokens (19%). Next level: 25% = 250k.
Hard limit: 60% = 600k.
```

The older recordings above show the long form from versions before 0.7.

## Tested

A scripted test bench drove real terminal sessions with a small model (Haiku). These are the original recordings of four passing tests. B12 is sped up 2 times and T6 is sped up 3 times. The text at the bottom of a frame says what happens. They ran on Claude Code 2.1.333 with an earlier build of the mod (0.2 to 0.3), not on this exact version.

**B5: two messages typed during a compaction.** Nothing typed while the conversation compacts is lost. Both messages wait, run in order after the compaction, and get answers.

![B5 test recording](media/tests/b5-two-messages.gif)

**B4: the add-on file changes during a compaction.** A reload of the mod in the middle of a compaction loses nothing. The agent still wakes once, with its note.

![B4 test recording](media/tests/b4-addon-changed.gif)

**B12: four compactions in an hour.** Three compactions run, each with its own wake-up. The fourth is refused with a clear message. The limit is three an hour.

![B12 test recording](media/tests/b12-four-compactions.gif)

**T6: a stream of messages, then a compaction.** A message arrives every 20 seconds, so there is no idle moment. The compaction waits. After 3 minutes the agent gets a notice that the note is saved. When the messages stop, the compaction runs and the agent wakes once.

![T6 test recording, 5 minutes sped up 3 times](media/tests/t6-message-stream.gif)

## Behind the scenes

How to read this: time runs top to bottom. Each coloured column is one actor. Arrows are messages; the step numbers match the list below.

```mermaid
sequenceDiagram
    box rgba(33, 150, 243, 0.18) 🖥️ Claude Code
      participant CC as 🖥️ Claude Code
    end
    box rgba(255, 152, 0, 0.18) 🔌 The mod
      participant Mod as 🔌 The mod
    end
    box rgba(156, 39, 176, 0.18) 🤖 The agent
      participant Agent as 🤖 The agent
    end
    Mod->>CC: 1. the session opens and the mod adds two tools and a command - $.tool.register
    Agent->>CC: 2. the agent runs a tool - tool.run
    CC->>Mod: 3. Claude Code lets the mod see the result - tool.run
    Mod->>CC: 4. the mod asks how full the context is - $.session.usage
    Mod-->>Agent: 5. a level is crossed so the mod adds a hint to the tool result's context field
    Agent->>CC: 6. the agent decides to compact and calls self_compact with a note - tool.run
    CC->>Mod: 7. the mod saves the note as a queued job - $.state.set
    Agent->>CC: 8. the agent ends its turn - turn.complete
    Note over Mod: it waits 2 seconds and never compacts inside a hook
    Mod->>CC: 9. the mod asks for a compaction and passes the note - $.session.compact
    CC-->>Mod: 10. the compaction is done
    Mod->>CC: 11. the mod adds the note as the named row selfcompact.note - $.session.append
    Mod->>CC: 12. the mod sends one wake-up message with the note - $.prompt.submit
    CC->>Agent: 13. the agent reads its own note and continues
```

<details>
<summary>Step by step</summary>

1. When the session opens, the mod adds the tools `self_compact` and `selfcompact_status` and the command `/selfcompact`. [`$.tool.register`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-tool-register)
2. The agent works and runs a tool. [`tool.run`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-tool-run)
3. Claude Code passes each tool result through the mod before the agent sees it. [`tool.run`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-tool-run)
4. The mod reads the context size and compares it with the levels. [`$.session.usage`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-usage)
5. When a new level is crossed, the mod adds one hint to the result. It marks the level as crossed, so the hint comes once. The hint rides on the `context` field of the tool result. `context` is a field, not an event.
6. The agent weighs the hint. If now is a good moment, it calls `self_compact` with a note to itself. `self_compact` is the tool that queues the compaction.
7. The mod stores the note, the choice of `when` and a counter in session state. A reload of the mod loses nothing. [`$.state`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-state-set)
8. The agent finishes its reply. Claude Code raises the end of the turn. [`turn.complete`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-turn-complete)
9. After a short wait, the mod starts the compaction. The note goes in as instructions for the summary. [`$.session.compact`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-compact)
10. Claude Code writes the summary and replaces the old conversation. If the engine refuses, the mod tries again at the next idle moment, up to 3 times.
11. The mod adds the note to the transcript as a named row, `selfcompact.note`. [`$.session.append`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-append)
12. The mod sends one message to the agent. It holds the note word for word and says how long the compaction took. [`$.prompt.submit`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-prompt-submit)
13. The agent reads the note and takes its next step. A message from you that came meanwhile is answered first.

</details>

Two things are not in the picture. With `idle`, the compaction waits for the idle event, [`session.state`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-session-state), instead of the end of the turn. At the hard line, the mod queues step 6 itself.

### How the wake-up works (self-submission)

A mod does not normally start a turn. You type, and that starts a turn. After a compaction nobody types. The mod still needs a turn, to hand the note back.

`$.prompt.submit` is the call that lets a mod start a turn. It puts text into the session as if it came from the prompt. The engine runs a normal turn on that text. The mod sends the wake-up text and does not wait for the reply. If the call fails, the mod waits 2 seconds and tries once more. Then it logs the failure.

One guard matters. A message from you that came during the compaction is answered first. The wake-up text says so, so the agent does not read its note as a new order.

**The note is also a named row.** A turn can scroll away, or a reload can come before the turn is read. So the mod also writes the note as its own row, `selfcompact.note`, with `$.session.append`. It carries the cycle number. A resume brings the row back even if the wake-up turn did not run. A named row is also easy to tell from a real message from you.

**The log comes from the session.** The mod asks the session for its scratch folder with `$.session.info().scratchpadDir`. It writes a `selfcompact-log` folder inside it, one per session. No scratch folder means no log. Nothing else breaks. No path is hard-coded.

The key idea: the engine only counts tokens. The agent knows what it is doing. So the mod gives the agent the number and the moment, and the agent chooses. The mod only keeps the order of events safe: one compaction, one wake-up, no lost message.

## How it works

- Event [`session.start`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-session-start) with calls [`$.tool.register`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-tool-register) and [`$.command.register`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-command-register): add the tools and `/selfcompact`.
- Event [`tool.run`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-tool-run), once with a matcher for each of the two tools, once for every tool: answer the tools, and add the hint to the result with [`$.session.usage`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-usage).
- Event `turn.step`: the same hint check at every model request of the main agent. One shared check and one crossed set mean a level fires once, whichever path sees it first. The meter above the prompt (`hooks/render.tsx`) updates here too.
- Event [`turn.complete`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-turn-complete) with [`$.clock.after`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-clock-after): start a queued compaction 2 seconds after the turn.
- Event `ui.render`: draws the meter (`hooks/render.tsx`) above the prompt.
- Event [`session.state`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-session-state): start a queued compaction at an idle moment, and recover after a reload.
- Event [`session.compact`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-session-compact): when you type `/compact` or the engine compacts, add the note to the instructions and send the wake-up.
- Event [`command.run`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-command-run): answer `/selfcompact`.
- Calls [`$.session.compact`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-compact), [`$.prompt.submit`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-prompt-submit), [`$.session.info`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-info) and [`$.agent.list`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-agent-list): compact, wake, read the session and see running background agents.
- Calls [`$.state.get`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-state-get) and [`$.state.set`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-state-set) keep the queued job and the crossed levels for the session. The levels you set with `/selfcompact` live in `$.state` too, so they stay with that session. Default levels come from the `levels`, `hard` and `hints` fields in `plugin.json`.
- Calls [`$.session.append`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-session-append) and [`$.fs.write`](https://github.com/DgxSparkLabs/claude-mods-showcase/blob/master/docs/DOLLAR_REFERENCE.md#ref-dollar-fs-write): add the named note row, and write one small log file per event. The log never holds the note text.

Files: `hooks/register.ts` is the module. `hooks/render.tsx` draws the meter. `hooks/levels.ts` holds the level logic and hint text (no imports). `hooks/levels.test.ts` and `hooks/hooks.test.ts` are the tests. Run them with `claude plugin test .`. For contributors: see [AGENTS.md](AGENTS.md).

## Limits

- The forced compaction at the hard line is checked by a unit test, and by a hand-test procedure (`tests/test_forced_compaction_at_hard_level`). The automated bench does not cover it.
- Early access: the plugin uses the hooks API, which may change between Claude Code versions.
- A compaction waits for the right moment. Under a constant stream of messages with `idle`, it waits. After 3 minutes the agent gets a notice. The note is kept.
- At most 3 self-compactions per hour. A fourth call is refused with a message.
- The note is capped at 200,000 characters. Do not put secrets in it. It goes to the summarizer.
- The log folder is a `selfcompact-log` folder inside the session's own scratch folder. If the session has no scratch folder, there is no log. Nothing else breaks.
- With levels in percent, the mod needs the window size. If Claude Code does not report it, those levels are skipped.

## Health check

A GitHub Actions workflow (`.github/workflows/sanity.yml`) runs every day, on every push to `master`, and by hand. It installs the newest Claude Code, prints its version, then runs `claude plugin validate .`, `claude plugin test .`, and a check that the hint table in this README matches the code. It needs no API key. When a scheduled run fails, the workflow opens an issue titled "Sanity check failed" with the Claude Code version and the failing step (or adds a comment to the open one). It closes the issue when a later run passes. Look at the badge above, the Actions tab, or the Issues tab.

## Recorded on / Version

Version 0.8.1. The recordings and test bench runs predate 0.6. They do not show the 0.6 features: the `turn.step` hints, the meter, the bands and per-session levels. Tested on Claude Code 2.1.336. A scripted test bench ran the earlier versions in real terminal sessions with a small model. Scenarios: messages typed during a compaction, a mod reload during a compaction, three compactions in an hour, a busy session, background subagents.

## License

MIT, see LICENSE.

## Testing

Hand tests for agents and people, one folder per test: [tests/README.md](tests/README.md).
