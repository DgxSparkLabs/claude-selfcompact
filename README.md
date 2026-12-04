# selfcompact: "Let the agent choose when to forget"

[![Sanity check](https://github.com/DgxSparkLabs/claude-selfcompact/actions/workflows/sanity.yml/badge.svg)](https://github.com/DgxSparkLabs/claude-selfcompact/actions/workflows/sanity.yml)

The idea came from IndyDevDan's video on a self-compacting agent: https://www.youtube.com/watch?v=3b0U4_02bAE

A Claude Code mod. A mod is a plugin that hooks into the Claude Code session. It was tested on Claude Code 2.1.336. Older versions may not work. The agent watches its own context, decides when to compact, and writes a note to itself.

The mod gives the agent context hints, a `self_compact` tool and a wake-up turn with its own note after the compaction.

![The agent calls self_compact, the conversation compacts, and the agent wakes with its own note and continues](media/self-compact/recording.svg)

The recording shows a real Claude Code session with a small model (Haiku). The levels were set low (1% and 2%) so a hint comes early.

## What it does

- **Hints.** After a tool call, and at every model request of the main agent, the mod checks how full the context is. When a level is crossed, the agent gets one short hint. A long stretch without a tool call still gets its hint. A hint is not a rule. The agent weighs it against what it is doing now.
- **A live meter.** A small cell above the prompt shows the context percent and the next level. Its colour follows how full the context is.
- **A `self_compact` tool.** The agent calls it with a note to itself: goal, what is done, next step, open risks. It also says when: `asap`, `idle` or `after_agents`.
- **Compaction after the turn.** The compaction starts after the agent ends its turn. It never interrupts a running turn. It never holds a message you type.
- **A wake-up with the note.** Right after the compaction the agent gets one turn that repeats its own note. The turn says how long the compaction took. The mod also saves the note as a named row in the transcript. The agent continues where it was.
- **A forced compaction at the last level.** Past 90% the mod queues a compaction itself, with an automatic note.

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

- A meter above the prompt with text such as `ctx 3% · next 27%`. `/selfcompact` shows `ctx 31k/1M (3%) · next: level 2 at 2% (20k)`.
- After a tool result, the agent mentions a `[selfcompact hint: level 1]` line and says what a compaction would lose.
- After `self_compact`, the tool answers `Compaction queued (when: asap)`. About 2 seconds after the turn ends, the conversation compacts.
- The agent then gets one message that starts with `[selfcompact wake, cycle 1]`. It repeats the note and goes on.

## Levels

The default is 14 levels and a hard line at 90%. A level is a percent of the context window, or a token count. The table shows the tokens for a 1M window.

| Level | Percent | Tokens at 1M |
|---|---|---|
| 1 | 27% | 270k |
| 2 | 34% | 340k |
| 3 | 42% | 420k |
| 4 | 50% | 500k |
| 5 | 55% | 550k |
| 6 | 60% | 600k |
| 7 | 65% | 650k |
| 8 | 70% | 700k |
| 9 | 78% | 780k |
| 10 | 80% | 800k |
| 11 | 82% | 820k |
| 12 | 84% | 840k |
| 13 | 86% | 860k |
| 14 | 90% | 900k |
| Hard line | 90% | 900k |

Level 14 (90%) and the hard line (90%) are the same point. At 90% the forced compaction takes over.

### The hint text at each default level

This is the exact text the agent gets at each default level (1M window, hard line 90%). It is built from the code's own constants by `tools/levels-table.ts`, so it cannot drift. Run `bun tools/levels-table.ts` to print it again after a change. You can replace the text of any level in the JSON config below.

<details>
<summary>All 14 levels with their hint text</summary>

| Level | At | Band | Hint text sent (1M window, hard line 90%) |
|---|---|---|---|
| level 1 | 27% | soft | [selfcompact hint: level 1] Context 270k of 1000k (27%). There is still room. This is a hint, not a rule. Weigh it against your current work: name what you are doing now and what a compact now would lose (for example a test run in the middle, output you still need). Ask yourself: is a yes-or-no choice right here, or does the work decide the moment? To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). Otherwise carry on. |
| level 2 | 34% | soft | [selfcompact hint: level 2] Context 340k of 1000k (34%). There is still room. This is a hint, not a rule. Weigh it against your current work: name what you are doing now and what a compact now would lose (for example a test run in the middle, output you still need). Ask yourself: is a yes-or-no choice right here, or does the work decide the moment? To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). Otherwise carry on. |
| level 3 | 42% | firm | [selfcompact hint: level 3] Context 420k of 1000k (42%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 4 | 50% | firm | [selfcompact hint: level 4] Context 500k of 1000k (50%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 5 | 55% | firm | [selfcompact hint: level 5] Context 550k of 1000k (55%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 6 | 60% | firm | [selfcompact hint: level 6] Context 600k of 1000k (60%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 7 | 65% | firm | [selfcompact hint: level 7] Context 650k of 1000k (65%). I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 8 | 70% | urgent | [selfcompact hint: level 8] Context 700k of 1000k (70%). I strongly urge you to compact now. The forced-compaction line is 200k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 9 | 78% | urgent | [selfcompact hint: level 9] Context 780k of 1000k (78%). I strongly urge you to compact now. The forced-compaction line is 120k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 10 | 80% | urgent | [selfcompact hint: level 10] Context 800k of 1000k (80%). I strongly urge you to compact now. The forced-compaction line is 100k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 11 | 82% | urgent | [selfcompact hint: level 11] Context 820k of 1000k (82%). I strongly urge you to compact now. The forced-compaction line is 80k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 12 | 84% | urgent | [selfcompact hint: level 12] Context 840k of 1000k (84%). I strongly urge you to compact now. The forced-compaction line is 60k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 13 | 86% | urgent | [selfcompact hint: level 13] Context 860k of 1000k (86%). I strongly urge you to compact now. The forced-compaction line is 40k tokens away (at 900k); past it the mod compacts for you with an automatic note, and that loses more than a note you write. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |
| level 14 | 90% | urgent | [selfcompact hint: level 14] Context 900k of 1000k (90%). I strongly urge you to compact now. You are at the forced-compaction line: the mod compacts for you at the end of this turn with an automatic note. It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). |

</details>

The wording of a hint follows how full the context is, not the level number. Below 40% the hint is a light nudge. From 40% to 70% it is firm: compact soon. From 70% up it is a strong urge. The meter colour follows the same three bands. An older scheme stayed too soft until the context was already very full.

At the hard line the agent first gets a stronger hint. If it has not called `self_compact` by the end of the turn, the mod queues a compaction with an automatic note.

## JSON config

One small JSON file sets the levels, the hint text per level and the hard stop. Copy [selfcompact.example.json](selfcompact.example.json) to `selfcompact.json` in your Claude config folder (normally `~/.claude/selfcompact.json`, or the folder named by `CLAUDE_CONFIG_DIR`) and edit it by hand.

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
- Order of precedence: the levels you set with `/selfcompact levels` in one session, then this file, then the `levels`/`hard`/`hints` fields in the plugin settings, then the built-in defaults.
- The file is read again within about 10 seconds of a change.
- A file that does not parse, or that has a bad level, is ignored as a whole. The mod says so in one line in a toast and at the top of `/selfcompact` and `selfcompact_status`, and the other settings apply. A missing file is not an error.

## Commands and tools

- `/selfcompact` shows context use, the next level and the hard limit in one line. `/selfcompact status all` also lists every level and the hints that fired.
- `/selfcompact now <note>` queues a compaction by hand.
- `/selfcompact levels 40% 180k 80%` sets any number of levels, in tokens (`180k`, `1m`) or percent. Add `early=40%` to name a level.
- `/selfcompact levels 40% 80% hard 95%` also sets the hard line. `hard off` removes it. A session keeps its own levels. A change in one session never touches another. Default levels for new sessions come from the `levels`, `hard` and `hints` fields in the plugin settings.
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
Context: 194k of 1000k tokens (19%). Next level: 27% = 270k.
Hard limit: 90% = 900k.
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

Version 0.7.0. The recordings and test bench runs predate 0.6. They do not show the 0.6 features: the `turn.step` hints, the meter, the bands and per-session levels. Tested on Claude Code 2.1.336. A scripted test bench ran the earlier versions in real terminal sessions with a small model. Scenarios: messages typed during a compaction, a mod reload during a compaction, three compactions in an hour, a busy session, background subagents.

## License

MIT, see LICENSE.

## Testing

Hand tests for agents and people, one folder per test: [tests/README.md](tests/README.md).
