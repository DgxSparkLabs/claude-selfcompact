# Design: config scopes, models and effort

Status: design only. Not built. The 0.7.2 code has two scopes (user file, project file) plus the per-session command. This page says what comes next and why.

## Goals

1. A person sets hint levels, hint text and the forced-compact line once, in a file, in plain JSON.
2. The same settings work for the whole machine, for one project, and for one session.
3. A person can ask for different settings per model and per thinking level.
4. A change to a file applies at once. No restart.
5. A person can always see which setting is active and which file it came from.
6. A bad setting is never silent. The mod says so in one line and uses the next scope down.

## Design rule: nothing is hard-coded about providers

People run Claude Code with other providers, gateways and model catalogs. So:

- The mod has no list of model ids, effort names or window sizes.
- A model rule is a pattern the person writes. It is matched against whatever id the engine reports (`$.session.model()`). A pattern is an exact id, a prefix (ends with `*` or is a plain prefix), or a glob (`*` and `?`).
- The window size comes from the engine (`$.session.usage().context.window`) every time. Never from a table.
- Effort keys are free strings. They are matched to whatever effort string the engine reports on a request. `low`, `high` and so on are only examples in the docs.
- An unknown model, or a model no pattern matches, gets the top-level settings. That is not an error.
- Percent levels follow the window the engine reports now. A token level (`180k`) does not.

## Scopes

From strongest to weakest:

| Scope | Where | Meaning |
|---|---|---|
| Session | `/selfcompact levels ...` | This session only. Lives in session state. |
| Machine and project | `<project>/.claude/selfcompact.local.json` | This machine, this project. Git-ignored. |
| Project | `<project>/.claude/selfcompact.json` | Shared with the team through git. |
| Global | `selfcompact.json` in the Claude config folder | All projects of this user. |
| Plugin fields | `userConfig` in plugin settings | Old defaults, kept for compatibility. |
| Built-in | the code | The default ladder. |

Merging is key by key. The keys are `levels` and `hard`. A stronger scope that sets `levels` replaces the whole list of the weaker scope. It does not add to it. Lists that half-merge are hard to read, so we do not do it.

The project folder is the working folder of the session. If the session has no working folder, the project scopes are skipped.

## Models and effort inside a file

One file has top-level settings and optional blocks:

```json
{
  "levels": ["25%", "40%", "55%"],
  "hard": "60%",
  "models": {
    "small-fast-*": { "levels": ["30%", "45%"], "hard": "70%" },
    "my-gateway/big-model": { "hard": "off" }
  },
  "effort": {
    "high": { "levels": [{ "at": "20%", "text": "Think less, compact early." }] }
  }
}
```

Rules:

1. Start from the top-level `levels` and `hard`.
2. Apply the best matching `models` block. Best means the most specific: exact beats glob beats prefix, and a longer pattern beats a shorter one. A tie is an error in that file, reported in one line. The first listed wins.
3. Then apply the matching `effort` block.
4. A block can set `levels` and `hard`. Texts live inside `levels` entries, so they follow.
5. This is done per file. The result of each file is then merged across scopes as above. So a project file's top-level `levels` beats a global file's `models` block. This is simple to explain: the nearer file wins. If a person wants a model rule in the project, they write it in the project file.

Alternative we rejected: apply the model block of every scope before merging. It makes "nearer wins" false. The person then cannot tell why a global model rule beat a project default.

## What the mod can learn from the engine

| Fact | Source | Note |
|---|---|---|
| Model id | `$.session.model()` | A string. Asked at each check. A model switch is seen at the next check. |
| Effort | the `effort` field of a `turn.step` event | Absent when the model has none. May be a level string or a number. The mod keeps the last value it saw. |
| Window | `$.session.usage().context.window` | Changes with the model. |

Effort is exposed only on `turn.step`. Before the first request of a session the mod does not know it, so no effort block applies until then. A numeric effort matches only a key that is that number as text. If the engine never reports effort, `effort` blocks never match, and `/selfcompact status all` says "effort: not reported".

## Which setting is active, and why

`/selfcompact status all` gets a "Settings" section. One line per value:

```
levels   25% 32% 38% ...   from built-in
hard     60% = 600k        from project: .claude/selfcompact.json
model    my-gateway/big-model matched "my-gateway/*" in user file
effort   high              block "high" in project file
```

The default `/selfcompact` line stays short. It adds `(project config)` only when a file, not the built-in ladder, is active. This keeps the common case short and still answers "why is it different".

## Files, live

- At each hint check and each status call the mod stats every file once (modification time and size).
- It parses a file again only when that pair changed. A stat is cheap. No timers, no watchers.
- A new file, a changed file and a deleted file all apply at the next check.
- A hint already sent is never taken back. The crossed levels are kept by their `at` text, so a new ladder can fire a level the old one had. A level crossed under an old ladder with the same `at` stays crossed.

## Failure and edge cases

Rule for all: say it in one line, use the next scope down, never stop the agent.

- **Bad JSON in one scope.** That file is ignored as a whole. The other scopes still apply. The line names the file: `project selfcompact.json ignored: not valid JSON (...)`. A toast shows it once per message.
- **One bad level inside a file.** The whole file is ignored, not that level. A half-applied file is harder to reason about.
- **Conflicting scopes.** Not an error. Nearer wins. `status all` shows the source.
- **Unknown model id.** Top-level settings. No message.
- **Pattern matches two blocks equally.** One-line error for that file. The first wins.
- **Effort not exposed.** Effort blocks never match. `status all` says so.
- **Window changes mid-session** (model switch). Percent levels resolve again. The crossed set is reset when the window changes. This already exists in `evalHints`. A token level keeps its token value.
- **Level above the hard stop.** Kept, but it can never fire before the forced compaction. `status all` marks it "past the hard line".
- **Empty level list.** `"levels": []` in a file means "no hints from this scope" if the person wrote it on purpose. We read an empty list as that, and the forced compaction still follows `hard`. To turn everything off use `/selfcompact levels off` or set `"hard": "off"` and an empty list.
- **Hard off.** `"hard": "off"` or `false`. No forced compaction. The urgent hint says so honestly.
- **File deleted mid-session.** The next check sees it gone and uses the next scope. No message. A deleted file is a normal edit.
- **Permission error or unreadable file.** Treated as a bad file: one line, next scope. It is not treated as "missing", so the person learns why their file does nothing.
- **Huge file.** Over 256 KB is refused with one line. A config is a few lines. A huge file is a mistake, and reading it on every change would be slow.
- **Two sessions, one file.** Both read it. Both see the change at their next check. Nothing is written by the mod. Session settings are per session, so one session never changes another.
- **Subagents and the main agent.** Hints go to the main agent only. A subagent request never uses up a level and never sets the effort the mod remembers. Settings are the main agent's.
- **Compaction in the middle of a reload.** A compaction and a file change can meet. The check is serialized with the same lock the hints use. The compaction uses the numbers it had when it started. The meter uses the new file at the next check.
- **Window unknown.** Percent levels are skipped. Token levels still work. This already exists.
- **Clock skew or a file copied with an old time.** The pair (time, size) can stay the same after a real edit. This is rare. A touch fixes it. We accept it.

## Extension points

Goal: others can supply levels or text from code, without editing this plugin.

Option A, a file only. Nothing new. Most people need only this.

Option B, a module. A key `"provider": "./my-levels.js"` in a config file, relative to that file. The module exports one function: `(ctx) => { levels?, hard?, text? }`. `ctx` holds `{ model, effort, tokens, window, project }`. The mod calls it at each hint check. A thrown error is one line and falls back. This needs a safe way to load code. Claude Code mods already run with full trust, but a config file that loads code is a new risk: a cloned repo could carry a project file that runs code. So the project scopes would not be allowed to name a provider. Only the user file may.

Option C, an event. The mod raises a named event with the proposed settings, and other plugins can change them. We have not found a documented way for one plugin to call another. We do not build this until there is one.

Opinionated default: build A and the per-model and per-effort blocks first. Build B only on a real request. Never C without a documented event.

## UX choices

- One JSON shape in every scope. A person who learns one file knows all.
- Plain names: `levels`, `hard`, `text`, `models`, `effort`. No new words.
- `models` and `effort` are objects, not lists. The key is what the person types, so the file reads like the thing it means.
- The short line stays short. Detail is asked for.
- Errors name the file. A person with three files must know which one is wrong.
- No UI to edit config. A file is easier to copy, share and review.
- The `.local.json` file is git-ignored by name, as other Claude Code tools do. We add it to our `.gitignore` and say so in the README.

## Migration from 0.7

- The user file keeps its name, place and shape. It works unchanged.
- The project file `.claude/selfcompact.json` already works in 0.7.2.
- New in the next version: `.claude/selfcompact.local.json`, and the `models` and `effort` blocks. Old files have neither, so nothing changes for them.
- The `userConfig` fields (`levels`, `hard`, `hints`) keep working at the weakest file-like level. We do not remove them.
- A file that has an unknown top-level key is accepted and the key is ignored. This lets a 0.7 install read a newer file. It does not report the key, because a newer file would then spam an older install. Status shows it once as "unknown key: models" in `status all`.

## Tests we will write

1. Each scope alone, then each pair: the nearer wins, key by key.
2. A model block: exact, prefix, glob, no match, tie.
3. An effort block: matches, absent, numeric.
4. Model then effort on the same key.
5. A live edit, a delete, a bad edit and a repair, in one session.
6. A huge file and an unreadable file.
7. A window change with percent and token levels.
8. `status all` shows the source of each value.

## Open questions

1. Should an empty `levels` list mean "no hints" or "use the weaker scope"? We chose "no hints" above. The other reading is also fair.
2. Should the project scopes be trusted at all for the forced compaction line? A cloned repo could set `"hard": "5%"` and compact a person's session all the time. We lean to let project files set `levels` and texts, and let only the user and local files set `hard`. This needs a decision.
