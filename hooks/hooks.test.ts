import { test, expect, mock } from 'claude-code/testing'

// Hook-level tests: the engine below the mod is stubbed with `on`; the mod's own hooks run for real.
const MSG: any = { role: 'user', text: 'hi', toolUses: [] }
async function meter($: any): Promise<string> {
  const ui = await $.ui.mount({ plugin: 'selfcompact', component: 'AbovePrompt', requestId: 'm', props: {}, surface: 'terminal' })
  const t = await ui.find({ type: 'Text' }); await ui.unmount(); return String(t?.text ?? '')
}
const toasts: string[] = []
const seen: string[] = []   // every $.ui.status text the mod set
const WINDOW = 1_000_000
type F = { text: string; mtime: number }
const files: Record<string, F> = {}
const USER = '/h/.claude/selfcompact.json', PROJ = '.claude/selfcompact.json', LOCAL = '.claude/selfcompact.local.json'
// the engine turns a relative path into one under the working folder: map it back
function key(p: string): string { return p.startsWith('/h/') ? p : p.endsWith('/.claude/selfcompact.local.json') ? LOCAL : p.endsWith('/.claude/selfcompact.json') ? PROJ : p }
function setFile(path: string, text: string | null) { if (text === null) delete files[path]; else files[path] = { text, mtime: (files[path]?.mtime ?? 0) + 1 } }
function usage(on: any, box: { tokens: number; model?: string; engineWindow?: number }, file: string | null = null, project: string | null = null, local: string | null = null) {
  for (const k of Object.keys(files)) delete files[k]
  toasts.length = 0
  setFile(USER, file); setFile(PROJ, project); setFile(LOCAL, local)
  on('session.usage', (_: any, e: any) => ({ value: { context: { tokens: box.tokens, window: WINDOW, ...(e?.breakdown && box.engineWindow ? { breakdown: { rawMaxTokens: box.engineWindow } } : {}) } } }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: {} }))
  on('fs.write', () => ({ value: {} }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  on('fs.exists', (_: any, e: any) => { return { value: key(e.path) in files } })
  on('fs.read', (_: any, e: any) => ({ value: files[key(e.path)]?.text ?? '' }))
  on('fs.stat', (_: any, e: any) => ({ value: { kind: 'file', size: files[key(e.path)]?.text.length ?? 0, mtimeMs: files[key(e.path)]?.mtime ?? 0, isLink: false, version: 1 } }))
  on('ui.status', (_: any, e: any) => { seen.push(String(e.text)); return { value: {} } })
  on('ui.toast', (_: any, e: any) => { toasts.push(String(e.text)); return { value: {} } })
  on('session.root', () => ({ value: '/proj' }))
  on('session.model', () => ({ value: box.model ?? 'big/model-1' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', () => ({ value: {} }))
  on('command.register', () => ({ value: {} }))
  on('agent.list', () => ({ value: [] }))
}

test('the row above the prompt shows the descriptive text, and no second status line is set', async ($, on) => {
  const box = { tokens: 190_000 }
  usage(on, box)
  seen.length = 0
  mock.clock(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  const row = await meter($)
  expect(seen.length).toBe(0)   // $.ui.status is never called: it showed the text twice
  for (const t of [row]) for (const part of ['190k/1000k', '(19%)', 'selfcompact', 'next hint: level 1 at 25% (250k)', 'forced compact at 600k']) expect(t).toContain(part)
})

test('a /compact started by the person refreshes the meter to the new count (no queued job)', async ($, on) => {
  const box = { tokens: 700_000 }
  usage(on, box)
  const clock = mock.clock(on)
  on('session.compact', () => { box.tokens = 100_000; return { messages: [MSG], tokensBefore: 700_000, tokensAfter: 100_000 } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  await $.session.compact({ trigger: 'manual', messages: [MSG], instructions: '' } as any)
  await clock.advance(3000)
  expect(await meter($)).toContain('(10%)')
})

test('an engine auto-compaction refreshes the meter even when the usage call still reports the old count', async ($, on) => {
  const box = { tokens: 900_000 }
  usage(on, box)
  const clock = mock.clock(on)
  on('session.compact', () => ({ messages: [MSG], tokensBefore: 900_000, tokensAfter: 120_000 }))   // box.tokens stays stale on purpose
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  await $.session.compact({ trigger: 'auto', messages: [MSG], instructions: '' } as any)
  await clock.advance(3000)
  expect(await meter($)).toContain('(12%)')
})

// ---- the JSON file, read through the real command ----
async function say($: any, args: string): Promise<string> { const r: any = await $.command.run({ command: 'selfcompact', args }); return String(r?.text ?? '') }
test('the JSON file sets the levels and the force stop, shown by /selfcompact', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%", "60%"], "forceCompactionAt": "95%"}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 30%'); expect(t).toContain('forced compact at 950k'); expect(t).not.toContain('selfcompact.json')
  expect(t.split('\n').length).toBe(1)
})
test('a bad JSON file is reported in one line and the defaults are used', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": [oops')
  mock.clock(on)
  const t = await say($, '')
  expect(t.split('\n')[0]).toContain('selfcompact.json ignored: not valid JSON'); expect(t).toContain('using the next scope down')
  expect(t).toContain('next hint: level 1 at 25%')   // the built-in defaults
})
test('/selfcompact status all lists every level; the default does not', async ($, on) => {
  const box = { tokens: 300_000 }
  usage(on, box, null)
  mock.clock(on)
  const short = await say($, ''), full = await say($, 'status all')
  expect(short.split('\n').length).toBe(1); expect(short).not.toContain('Levels:')
  expect(full).toContain('Hints fired:'); expect(full).toContain('Levels: level 1 25%')
})

test('live reload: a changed file is used at the next call, no restart', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"]}')
  mock.clock(on)
  expect(await say($, '')).toContain('next hint: level 1 at 30%')
  setFile(USER, '{"levels": ["45%"], "forceCompactionAt": "off"}')   // edited while the session runs
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 45%'); expect(t).not.toContain('forced compact')
  setFile(USER, '{oops')   // broken edit: reported at once, defaults apply
  const bad = await say($, '')
  expect(bad).toContain('keeping its last good copy'); expect(bad).toContain('next hint: level 1 at 45%')   // a bad edit keeps the last good settings
  setFile(USER, null)      // file removed: defaults again
  expect(await say($, '')).toContain('next hint: level 1 at 25%')
})
test('precedence: session > project > user file > defaults', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"], "forceCompactionAt": "90%"}', '{"levels": ["35%"]}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 35%')    // the project file wins on levels
  expect(t).toContain('forced compact at 900k')       // the user file still gives the force line
  const s = await say($, 'levels 15% force 80%')        // this session beats both files
  expect(s).toContain('next hint: level 1 at 15%'); expect(s).toContain('forced compact at 800k')
})

test('three file scopes: local beats project beats user, key by key', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"], "forceCompactionAt": "90%"}', '{"levels": ["35%"], "forceCompactionAt": "80%"}', '{"forceCompactionAt": "70%"}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 35%')        // project levels beat user levels
  expect(t).toContain('forced compact at 700k')           // local force beats project and user
  const all = await say($, 'status all')
  expect(all).toContain('levels from project file'); expect(all).toContain('forceCompactionAt from local file')
})
test('session override: shown in the short line, undone by levels reset', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"]}')
  mock.clock(on)
  expect(await say($, '')).not.toContain('session override')
  const s = await say($, 'levels 15%')
  expect(await meter($)).toContain('next hint: level 1 at 15%')   // the row follows the command at once
  expect(s).toContain('(session override)'); expect(s).toContain('next hint: level 1 at 15%')
  expect(await say($, 'status all')).toContain('levels from this session')
  const r = await say($, 'levels reset')
  expect(r).not.toContain('session override'); expect(r).toContain('next hint: level 1 at 30%')
})
test('a model block applies when the engine reports a matching id; status all prints both ids', async ($, on) => {
  const box = { tokens: 100_000, model: 'gw/small-fast-7' }
  usage(on, box, '{"levels": ["30%"], "models": {"gw/small-*": {"levels": ["12%"], "forceCompactionAt": "off"}, "gw/big*": {"levels": ["50%"]}}}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 12%'); expect(t).not.toContain('forced compact')
  const all = await say($, 'status all')
  expect(all).toContain('session says gw/small-fast-7'); expect(all).toContain('last request says none yet'); expect(all).toContain('matched "gw/small-*"')
  box.model = 'other/model'   // a model no pattern matches: top-level settings
  expect(await say($, '')).toContain('next hint: level 1 at 30%')
})
test('unknown keys are reported in status all with a suggestion, and toasted once', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"level": ["30%"]}')
  mock.clock(on)
  const all = await say($, 'status all')
  expect(all).toContain("unknown key 'level' (did you mean levels?)")
  await say($, ''); await say($, '')
  expect(toasts.filter(t => t.includes("unknown key 'level'")).length).toBe(1)
})
test('empty levels list: no hints from files; levels above the window are marked past engine auto-compact', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": []}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).not.toContain('next hint'); expect(t).toContain('forced compact at 600k')   // the force line still follows its default
  expect(await say($, 'status all')).toContain('empty list: no hints')
  setFile(USER, '{"levels": ["2m", "30%"]}')
  expect(await say($, 'status all')).toContain('past engine auto-compact (window 1000k): level 2 (2m)')
})
test('levels use the window the engine measures against, not the model name or the model window', async ($, on) => {
  const box = { tokens: 100_000, model: 'haiku', engineWindow: 200_000 }
  usage(on, box, '{"levels": ["75%"]}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('100k/200k (50%)'); expect(t).toContain('next hint: level 1 at 75% (150k)')   // 75% of 200k, not 750k of 1000k
})
test('session start warns once when a project or local file is in use, naming the file', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, null, null, '{"levels": ["30%"]}')
  mock.clock(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  const w = toasts.filter(t => t.includes('project settings'))
  expect(w.length).toBe(1); expect(w[0]).toContain('/proj/.claude/selfcompact.local.json'); expect(w[0]).toContain('send text to the agent and force compactions')
})
test('no project file: no warning at session start', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"]}')
  mock.clock(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  expect(toasts.filter(t => t.includes('project settings')).length).toBe(0)
})
test('a file of more than 20 levels is refused; the last good copy stays', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%"]}')
  mock.clock(on)
  await say($, '')
  setFile(USER, JSON.stringify({ levels: Array.from({ length: 21 }, (_, i) => `${i + 5}%`) }))
  const t = await say($, '')
  expect(t).toContain('at most 20 levels'); expect(t).toContain('next hint: level 1 at 30%')
})

// The plugin settings (the /config rows) arrive as the module's options; a change reloads the module with the new ones.
test('plugin options: used as defaults; a file overrides them and status all says so', { options: { levels: '40% 50%', forceCompactionAt: '80%' } }, async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box)
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next hint: level 1 at 40%'); expect(t).toContain('forced compact at 800k')
  expect(await say($, 'status all')).toContain('levels from plugin settings (/config)')
  setFile(USER, '{"levels": ["33%"]}')                                       // a file is more specific: it wins
  const f = await say($, 'status all')
  expect(f).toContain('Next level: level 1 at 33%'); expect(f).toContain('plugin setting "levels" (/config) is overridden')
})
test('plugin options: hints off turns the hints off; a file that sets levels still applies', { options: { hints: false } }, async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box)
  mock.clock(on)
  expect(await say($, '')).toContain('hints off')
  setFile(USER, '{"levels": ["33%"]}')
  expect(await say($, '')).toContain('next hint: level 1 at 33%')
})
test('plugin options: none set gives the built-in defaults', async ($, on) => {
  usage(on, { tokens: 100_000 }); mock.clock(on)
  expect(await say($, '')).toContain('next hint: level 1 at 25%')
})

// ---- natural break: one line after a commit, push or passing tests, once past the first level ----
async function bash($: any, stdout: string) { return await $.tool.run({ tool: 'Bash', command: 'x' } as any) as any }
test('good moment: a commit result past level 1 gets one line; the next one within ten minutes does not', async ($, on) => {
  const box = { tokens: 300_000 }   // past level 1 (25% of 1M)
  usage(on, box); mock.clock(on)
  on('tool.run', () => ({ result: { stdout: '[main 2a41b7c] Fix the meter' } }))
  const first = await bash($, ''); expect((first.context ?? []).join(' ')).toContain('natural break (commit done)')
  const second = await bash($, ''); expect((second.context ?? []).join(' ')).not.toContain('natural break')
})
test('good moment: nothing below level 1, and a file can turn it off', async ($, on) => {
  const box = { tokens: 100_000 }   // below level 1
  usage(on, box); mock.clock(on)
  on('tool.run', () => ({ result: { stdout: '[main 2a41b7c] Fix' } }))
  expect(((await bash($, '')).context ?? []).join(' ')).not.toContain('natural break')
})
test('good moment: goodMoments false in a file turns the line off', async ($, on) => {
  const box = { tokens: 300_000 }
  usage(on, box, '{"goodMoments": false}'); mock.clock(on)
  on('tool.run', () => ({ result: { stdout: '[main 2a41b7c] Fix' } }))
  await say($, '')   // loads the file
  expect(((await bash($, '')).context ?? []).join(' ')).not.toContain('natural break')
})

// ---- the note check on self_compact ----
const SELF = { tool: 'mcp__selfcompact__self_compact' }
const GOOD_NOTE = 'Goal: finish the config work. Done: schema, release script, first-run toast. Next step: the note check and its tests. Open risks: the real-session check has not run on CI yet, so the workflow is untested there. Files: hooks/register.ts.'
test('self_compact: a short note is refused with one line and queues nothing; a full note is queued', async ($, on) => {
  usage(on, { tokens: 100_000 }); mock.clock(on)
  const short = await $.tool.run({ ...SELF, note: 'too short' } as any) as any
  expect(String(short.result)).toContain('Refused: the note is not enough'); expect(String(short.result)).toContain('missing:')
  expect(await say($, '')).not.toContain('queued')
  const ok = await $.tool.run({ ...SELF, note: GOOD_NOTE } as any) as any
  expect(String(ok.result)).toContain('Compaction queued')
})
test('a person can queue a short note with /selfcompact now (only the agent\'s note is checked)', async ($, on) => {
  usage(on, { tokens: 100_000 }); mock.clock(on)
  expect(await say($, 'now short but mine')).toContain('Compaction queued')
})
