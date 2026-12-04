# Design: config scopes, models and effort

This page records the rules for config scopes, model and effort blocks, and the decisions behind them. The code is in `hooks/config.ts` and `hooks/register.ts`.

## Goals

1. A person sets hint levels, hint text and the forced-compact line once, in a file, in plain JSON.
2. The same settings work for the whole user, for one project, for one machine and project, and for one session.
3. A person can ask for different settings per model and per thinking level.
4. A change to a file applies at once. No restart.
5. A person can always see which setting is active and which file it came from.
6. A bad setting is never silent. The mod says so in one line.

## Design rule: nothing is hard-coded about providers

People run Claude Code with other providers, gateways and model catalogs. So:

- The mod has no list of model ids, effort names or window sizes.
- A model rule is a glob the person writes (`*` any run, `?` one character). It must match the whole id. `gw/small-*` matches `gw/small-fast-7`. To match a prefix, end the pattern with `*`.
- Patterns are matched against the id the engine reports in `$.session.model()`. The `model` of the last main-agent request is used only when the session reports none. Right after a model switch the last request still names the old model, so it must not match. `status all` prints both ids.
- The window size comes from the engine (`$.session.usage().context.window`) every time. Never from a table.
- Effort keys are free strings inside a model. The mod matches the key against the effort the engine reports on a request, written as text (a number `3` matches the key `"3"`). `low` and `high` are only examples in the docs.
- An unknown model, or a model no pattern matches, gets the settings that are not inside a model block. That is not an error.

## Scopes

Strongest first:

| Scope | Where | Meaning |
|---|---|---|
| Session | `/selfcompact levels ...` | This session only. Lives in session state. `/selfcompact levels reset` removes it. |
| Local | `<project>/.claude/selfcompact.local.json` | This machine and this project. Git-ignored. |
| Project | `<project>/.claude/selfcompact.json` | Shared with the team through git. |
| User | `selfcompact.json` in the Claude config folder | All projects of this user. |
| Plugin fields | `userConfig` in plugin settings (the `/config` menu) | Global defaults set in the menu. |
| Built-in | the code | The default ladder. |

The project folder is `$.session.root()`. If the engine reports a `configRoot` for the session, that folder is used instead. The user folder is `CLAUDE_CONFIG_DIR`, else `~/.claude`.

## The plugin fields in Claude Code's menu

Source: the plugin-authoring reference and types, and a real session. Each non-secret `userConfig` field is a row in the `/config` menu with the key `<plugin>.<field>` (`selfcompact.levels`, `.forceCompactionAt`, `.hints`). `/plugin install` also shows a screen for them. A change reloads the hooks module with the new `options`.

- The mod reads its settings from the `options` argument of `register`. A change in `/config` reloads the module with the new options, so it applies at the next check with no restart. `$.config.list()` is not used: in a real session its rows kept the old value after an edit in the menu, while the module reload brought the new one. The job and the crossed levels live in `$.state`, so a reload loses nothing.
- Exposed: `levels` (text), `forceCompactionAt` (text), `hints` (toggle). Per-level texts are not exposed: a row holds one value, and a map does not fit. The JSON file is the place for it.
- Precedence: plugin fields stay below the files. Reason: a file can be specific (a project, a machine, a model) and a menu row is one global value. If a person sets both, the specific one should win, and a global menu row should not override a project's rule.
- To keep this from being silent, `status all` says "plugin setting ... is overridden by a more specific source" whenever a menu value is set and a file or the session wins.
- `hints` off turns hints and the forced compaction off unless a file or the session sets levels. A person who set levels in a file asked for hints.

## One file shape

```json
{
  "levels": ["25%", "40%", "55%"],
  "forceCompactionAt": "60%",
  "texts": { "55%": "Compact now." },
  "models": {
    "gw/small-fast-*": {
      "levels": ["30%", "45%"],
      "forceCompactionAt": "70%",
      "effort": { "high": { "levels": ["20%", "35%"] } }
    },
    "gw/big-*": { "forceCompactionAt": "off" }
  }
}
```

The top level is the file's default. A `models` entry is that model's default. An `effort` entry sits inside a model, because effort is a property of a model: a pattern that matches no model never uses an effort entry. A block (the top level, a model, an effort entry) can set `levels`, `forceCompactionAt` and `texts`. A model can also set `effort`.

`texts` maps a level (its `at` such as `"55%"`, or its name) to the text the agent gets there. A level with no text gets the default text for its band.

## Order of work

1. Merge across scopes first. For `levels` and `forceCompactionAt`, the nearer scope that sets the key wins. A stronger `levels` list replaces the weaker list. It does not add to it. `texts` merge per level.
2. `models` merge per pattern. The nearer scope wins the same key inside the same pattern, and effort entries merge per effort name. Patterns are tried in this order: the nearest scope's patterns in file order, then the next scope's.
3. Start from the file default. The first pattern that matches any reported id applies on top: its `levels` and `forceCompactionAt` replace, its `texts` merge.
4. Then that model's `effort` entry for the reported effort applies on top the same way.
5. Then the session override, if any, replaces `levels` and `forceCompactionAt`.

So a user-file model block still applies on top of a project file's default. A person who wants a project to beat it writes the same pattern in the project file.

## Decisions on project files

- A project file may carry hint `texts` and a `forceCompactionAt` line. Both apply. There are no trust switches. This is on purpose: a team can share its text and its forced-compact line.
- The risk is real: a cloned repo's `.claude/selfcompact.json` can send its text to your agent and force compactions. So:
  - README has a "Security" section that says so and says to review the file like any project config.
  - When a session starts in a project that has a project file or a local file in use, the mod shows one toast. It names the file path and says the settings can send text to the agent and force compactions.
  - The toast is not repeated in the status line or in `status all`.
- Caps apply to every file: at most 20 levels per list, and percent levels less than 1% apart are refused. A file that breaks a cap is a bad file.

## What the mod can learn from the engine

| Fact | Source | Note |
|---|---|---|
| Model id | `$.session.model()` and `model` of the last `turn.step` | The session id is matched; the last request's id is the fallback. Both are printed in `status all`. |
| Effort | the `effort` field of a `turn.step` event | Exposed only there. Absent when the model has none. Unknown until the first request of a session. A number is turned into text. |
| Window | `$.session.usage().context.window` | The window the engine measures against, the compaction window when it is smaller than the model's. Changes with the model. |
| Project folder | `$.session.root()`, or `configRoot` of `$.session.info()` | |

Past the engine's compaction window: a token level or a forced-compaction line larger than that window can never fire before the engine compacts. `status all` marks it "past engine auto-compact". Percent levels never exceed the window.

## Which setting is active, and why

`/selfcompact status all` ends with a "Settings" section:

```
Settings:
  levels from project file
  forceCompactionAt from local file
  model: session says gw/small-fast-7; last request says gw/small-fast-7; matched "gw/small-*" in user file
  effort: high; matched entry "high"
```

It also lists file problems, unknown keys, and levels past the engine's compaction window.

The short line stays short. It adds `(session override)` when this session's own levels or forced-compaction line are set. `/selfcompact levels reset` removes the override.

## Files, live

- At each hint check and each status call the mod stats every file once (modification time and size).
- It parses a file again only when that pair changed. No timers, no watchers.
- A new file, a changed file and a deleted file all apply at the next check.
- A hint already sent is never taken back. Crossed levels are kept by their `at` text.

## Failure and edge cases

Rule for all: say it in one line, never stop the agent.

- **Bad edit of a file that was good.** The last good copy of that file stays in force. The error shows with "keeping its last good copy".
- **Bad on first read.** The file is ignored as a whole and the next scope down applies. The line says so. This also holds after the file was deleted and then came back bad.
- **File deleted.** The file's settings go away at once, and the last good copy is dropped too. The next scope applies. No message: a delete is a normal edit.
- **One bad level inside a file.** The whole file counts as bad. A half-applied file is hard to reason about.
- **Unknown keys.** The file still applies. The keys are listed in `status all` with a suggestion (`unknown key 'level' (did you mean levels?)`) and shown in one toast per file version. Older installs can read newer files this way.
- **Conflicting scopes.** Not an error. The nearer scope wins. `status all` shows the source.
- **Unknown model id.** Settings outside model blocks. No message.
- **Effort not reported.** A model's effort entries never match. `status all` says "not reported yet".
- **Window changes mid-session** (model switch). Percent levels resolve again and the crossed set is reset. This already exists in `evalHints`. A token level keeps its value.
- **Level above the forced-compaction line.** Kept, but it cannot fire before the forced compaction.
- **Empty level list.** `"levels": []` in a file means no hints from files. The forced-compaction line still follows `forceCompactionAt`. Leave the key out to inherit. To turn everything off use `/selfcompact levels off`, or `"levels": [], "forceCompactionAt": "off"`.
- **Force compaction off.** `"forceCompactionAt": "off"` or `false`. No forced compaction.
- **Permission error or unreadable file.** Handled as a bad file. One line says "could not be read".
- **Huge file.** Over 256 KB is a bad file, with one line. A config is a few lines.
- **Two sessions, one file.** Both read it and both see a change at their next check. The mod writes nothing. Session settings are per session.
- **Subagents.** Hints go to the main agent only. A subagent request never uses a level and never sets the model or effort the mod remembers.
- **Compaction while a file changes.** The hint check runs under the same lock as before. A compaction uses the numbers it had when it started. The row uses the new file at the next check.
- **Window unknown.** Percent levels are skipped. Token levels still work.
- **A file copied with an old time.** The pair (time, size) can stay the same after a real edit. This is rare. A touch fixes it.

## Extension

Cut for now (decision): no code-loading provider and no extension event. Files are the only extension point. A person who wants dynamic levels writes a small script that writes the JSON file. It applies live. Revisit only on a real request.

## UX choices

- One JSON shape in every scope.
- Plain names: `levels`, `forceCompactionAt`, `texts`, `models`, `effort`.
- `models` and `effort` are objects. The key is what the person types. Effort sits inside its model.
- The short line stays short. Detail is asked for.
- Errors name the file, because a person may have three.
- No UI to edit config. A file is easy to copy, share and review.
- `.claude/selfcompact.local.json` is in this repo's `.gitignore`. Users should git-ignore it in their projects.

## Good moments

`goodMoments` is a top-level key (not per model). It is a list of `{ name, pattern, tool? }` or `false`. The nearer file replaces the whole list, as with `levels`. The built-in list is in `hooks/moments.ts`. The line is added to the tool result's context, only for the main agent, only when the context is at or past the first level, once until the context falls (a compaction), and at most once in ten minutes (`GOOD_MOMENT_WAIT_MS`). The state is `good: { at, shown }` in the hints state, so a reload keeps it. A bad pattern is a bad file, so the person hears about it.

## The note check

The check is in `hooks/note.ts`. The four parts are found by a few common words each. The check runs only on the `self_compact` tool call. `/selfcompact now` and the forced compaction call the queue without it. A refused note leaves no job and uses no cycle.

## Tests

Pure tests in `hooks/levels.test.ts`: parsing, caps, unknown keys, globs, merge then model then effort, empty list, session-override flag. Hook tests in `hooks/hooks.test.ts`: three scopes, live edit, last good copy, first-read bad, model block with both ids, unknown keys, past-window mark, warning at session start, 21 levels refused. Effort is tested through the pure resolver only. The `turn.step` capture of the effort is not covered by a hook test.
