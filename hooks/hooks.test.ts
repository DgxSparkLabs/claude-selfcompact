import { test, expect, mock } from 'claude-code/testing'

// Hook-level tests: the engine below the mod is stubbed with `on`; the mod's own hooks run for real.
const MSG: any = { role: 'user', text: 'hi', toolUses: [] }
async function meter($: any): Promise<string> {
  const ui = await $.ui.mount({ plugin: 'selfcompact', component: 'AbovePrompt', requestId: 'm', props: {}, surface: 'terminal' })
  const t = await ui.find({ type: 'Text' }); await ui.unmount(); return String(t?.text ?? '')
}
const seen: string[] = []   // every $.ui.status text the mod set
const WINDOW = 1_000_000
function usage(on: any, box: { tokens: number }, file: string | null = null) {
  on('session.usage', () => ({ value: { context: { tokens: box.tokens, window: WINDOW } } }))
  on('session.id', () => ({ value: 's1' }))
  on('session.info', () => ({ value: {} }))
  on('fs.write', () => ({ value: {} }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  on('fs.exists', (_: any, e: any) => ({ value: file !== null && e.path === '/h/.claude/selfcompact.json' }))
  on('fs.read', () => ({ value: file ?? '' }))
  on('ui.status', (_: any, e: any) => { seen.push(String(e.text)); return { value: {} } })
  on('ui.toast', () => ({ value: {} }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', () => ({ value: {} }))
  on('command.register', () => ({ value: {} }))
  on('agent.list', () => ({ value: [] }))
  on('config.list', () => ({ value: [] }))
}

test('the status line and the row above the prompt both show the descriptive text', async ($, on) => {
  const box = { tokens: 190_000 }
  usage(on, box)
  seen.length = 0
  mock.clock(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  const row = await meter($)
  for (const t of [row, seen[seen.length - 1] ?? '']) for (const part of ['190k/1000k', '(19%)', 'next: level 1 at 25% (250k)', 'hard 600k']) expect(t).toContain(part)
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
test('the JSON file sets the levels and the hard stop, shown by /selfcompact', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": ["30%", "60%"], "hard": "95%"}')
  mock.clock(on)
  const t = await say($, '')
  expect(t).toContain('next: level 1 at 30%'); expect(t).toContain('hard 950k'); expect(t).not.toContain('selfcompact.json')
  expect(t.split('\n').length).toBe(1)
})
test('a bad JSON file is reported in one line and the defaults are used', async ($, on) => {
  const box = { tokens: 100_000 }
  usage(on, box, '{"levels": [oops')
  mock.clock(on)
  const t = await say($, '')
  expect(t.split('\n')[0]).toContain('selfcompact.json ignored: not valid JSON'); expect(t).toContain('using the other settings')
  expect(t).toContain('next: level 1 at 25%')   // the built-in defaults
})
test('/selfcompact status all lists every level; the default does not', async ($, on) => {
  const box = { tokens: 300_000 }
  usage(on, box, null)
  mock.clock(on)
  const short = await say($, ''), full = await say($, 'status all')
  expect(short.split('\n').length).toBe(1); expect(short).not.toContain('Levels:')
  expect(full).toContain('Hints fired:'); expect(full).toContain('Levels: level 1 25%')
})
