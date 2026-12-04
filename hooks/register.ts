import type { Register } from 'claude-code'
import type { Job, Meta } from '../types'

// selfcompact 0.5: hint levels are `at` strings ("180k", "180000", "60%"), any count, any mix; resolved against context.window at each check; levels persist in $.store, the crossed set in $.state (a hot reload cannot repeat a hint).
// selfcompact 0.4: the agent chooses WHEN (asap | idle | after_agents). asap compacts 2 s after the main agent's turn.complete, no idle gate (a compact is accepted while a background agent runs).
// selfcompact 0.3 design:
// Rules: no hook on prompt.submit (a person's message is never held); compact only on a
// session.state idle event, one try per event, no polling loop; job phase lives in $.state so a
// reload loses nothing; one wake per cycle; max 3 cycles per hour;
// the log is one file per event and never holds the note text.
const JOB = { plugin: 'selfcompact', key: 'job' } as const
const META = { plugin: 'selfcompact', key: 'meta' } as const
const HINTS = { plugin: 'selfcompact', key: 'hints' } as const
export const DEFAULT_LEVELS = ['27%', '34%', '42%', '50%', '55%', '60%', '65%', '70%', '78%', '80%', '82%', '84%', '86%', '90%']   // the one place to change the defaults
export const DEFAULT_HARD = '90%'   // past this the mod forces a compact itself; /selfcompact levels ... hard off|<x>
const LOGDIR = '/tmp/claude-1000/selfcompact-log'
const NOTE_CAP = 200_000
const MAX_PER_HOUR = 3
const AFTER_MS = 2000
const DEADLINE_MS = 180_000
const MAX_SKIPS = 3
const NOTE_RULE = "The note is background for the agent's own next step. It is not an answer or an instruction for the next message from the person: answer each person message on its own terms first."
type When = 'asap' | 'idle' | 'after_agents'
const BASE = 'Keep: the goal, the asks still open and in whose words, decisions made, files and commits touched, what is running, and the next step.'

// ---- pure level logic (unit-tested in levels.test.ts) ----
export type LevelIn = { name?: string; at: string }
export type RLevel = { name: string; at: string; tokens: number; pct: number; words: string }
export function parseAt(s: string | undefined): string | null {
  const m = /^(\d+(?:\.\d+)?)(%|[kKmM]?)$/.exec(String(s ?? '').trim()); if (!m) return null
  const v = Number(m[1]); if (!(v > 0)) return null
  if (m[2] === '%' && v > 100) return null
  return m[1] + (m[2] === '%' ? '%' : m[2]!.toLowerCase())
}
export function atTokens(at: string, window: number): number {
  const m = /^(\d+(?:\.\d+)?)(%|k|m)?$/.exec(at); if (!m) return NaN
  const v = Number(m[1])
  return m[2] === '%' ? (window > 0 ? Math.round(v * window / 100) : NaN) : Math.round(v * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1))
}
export function wordsFor(rank: number, n: number): string {
  const third = n > 1 ? Math.floor((rank * 3) / n) : 1   // 0 soft, 1 firm, 2 urgent (one level = firm)
  if (third === 0) return 'context is getting full; there is still room'
  if (third === 1) return 'context is full enough that a compact soon is likely better than later'
  return 'context is nearly full; compact now unless something would be lost'
}
// Forced compact: past the hard line, no job queued, not forced already in this crossing.
export function shouldForce(tokens: number, hardTokens: number, hasJob: boolean, forced: boolean): boolean {
  return Number.isFinite(hardTokens) && hardTokens > 0 && tokens >= hardTokens && !hasJob && !forced
}
export const FORCED_NOTE = 'forced at the hard line: write your own note next time. Keep: the goal, the asks still open and in whose words, decisions made, files and commits touched, what is running, and the next step.'
// Resolve against the window, drop levels that cannot be resolved (percent with an unknown window), sort ascending, name by rank unless named.
export function resolveLevels(levels: LevelIn[], window: number): RLevel[] {
  const rs = levels.map(l => ({ l, tokens: atTokens(l.at, window) })).filter(x => Number.isFinite(x.tokens) && x.tokens > 0).sort((a, b) => a.tokens - b.tokens)
  return rs.map((x, i) => ({ name: x.l.name || `level ${i + 1}`, at: x.l.at, tokens: x.tokens, pct: window > 0 ? Math.round(x.tokens * 100 / window) : 0, words: wordsFor(i, rs.length) }))
}
// Highest uncrossed level at or below `tokens` fires; it and every lower level are marked crossed. Keys are the `at` strings.
export function crossing(rs: RLevel[], tokens: number, crossed: string[]): { fire: RLevel | null; crossed: string[] } {
  const f = [...rs].reverse().find(x => tokens >= x.tokens && !crossed.includes(x.at)) ?? null
  if (!f) return { fire: null, crossed }
  return { fire: f, crossed: [...new Set([...crossed, ...rs.filter(x => x.tokens <= f.tokens).map(x => x.at)])] }
}
// "40% 180k 80%" or "early=40% 180k" (+ optional "hard 90%" / "hard off"). null = a bad token.
export function parseLevelArgs(args: string[]): { levels: LevelIn[]; hard: string | null | undefined } | null {
  const hi = args.indexOf('hard')
  const main = hi >= 0 ? args.slice(0, hi) : args
  const levels: LevelIn[] = []
  for (const a of main) {
    const eq = a.indexOf('='); const name = eq > 0 ? a.slice(0, eq) : undefined; const at = parseAt(eq > 0 ? a.slice(eq + 1) : a)
    if (!at) return null
    levels.push(name ? { name, at } : { at })
  }
  let hard: string | null | undefined = undefined
  if (hi >= 0) { if (args[hi + 1] === 'off') hard = null; else { const h = parseAt(args[hi + 1]); if (!h) return null; hard = h } }
  return { levels, hard }
}
export function statusReport(a: { tokens: number; window: number; levels: RLevel[]; fired: Fired[]; hard: string | null; job: { cycle: number; phase: string; when?: string } | null; now: number }): string {
  const pct = a.window ? Math.round(a.tokens * 100 / a.window) : 0
  const hardTok = a.hard ? atTokens(a.hard, a.window) : NaN
  const clock = (t: number) => new Date(t).toISOString().slice(11, 19) + 'Z'
  const lines = [`Context: ${a.tokens} of ${a.window} tokens (${pct}%).`]
  lines.push('Levels: ' + (a.levels.length ? a.levels.map(l => `${l.name} ${l.at.endsWith('%') ? l.at : l.pct + '%'} = ${l.tokens} tokens`).join('; ') : 'none') + '.')
  lines.push('Hints fired: ' + (a.fired.length ? a.fired.map(f => `${f.name} at ${clock(f.t)}, ${f.tokens} tokens (${f.pct}%)`).join('; ') : 'none yet') + '.')
  const n = a.levels.find(l => a.tokens < l.tokens)
  lines.push(n ? `Next level: ${n.name} at ${n.at.endsWith('%') ? n.at + ' = ' : ''}${n.tokens} tokens.` : 'Next level: none (past all levels).')
  lines.push(`Hard limit: ${a.hard ? `${a.hard}${Number.isFinite(hardTok) ? ' = ' + hardTok + ' tokens' : ''}; past it a compaction is forced` : 'off'}.`)
  lines.push(a.job ? `Queued job: cycle ${a.job.cycle}, phase ${a.job.phase}, when ${a.job.when ?? 'asap'}.` : 'Queued job: none.')
  return lines.join('\n')
}
export function nextText(rs: RLevel[], tokens: number): string {
  const n = rs.find(x => tokens < x.tokens)
  return n ? `next: ${n.name} at ${n.at.endsWith('%') ? `${n.at} (${fmt(n.tokens)})` : n.at}` : 'past all hints'
}

const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)
export type Fired = { name: string; at: string; tokens: number; pct: number; t: number }
export type HintsState = { crossed: string[]; last: number; forced?: boolean; hardHinted?: boolean; fired?: Fired[] }
const MAX_FIRED = 50
type Cfg = { levels: LevelIn[]; hard: string | null }
const STORE_KEY = 'levels'
async function getCfg($: any): Promise<Cfg> {
  try {
    const v: any = await $.store.get(STORE_KEY)
    if (v && Array.isArray(v.levels) && v.levels.length) {
      const levels = v.levels.filter((l: any) => l && parseAt(l.at)).map((l: any) => (l.name ? { name: String(l.name), at: String(l.at) } : { at: String(l.at) }))
      if (levels.length) return { levels, hard: v.hard && parseAt(v.hard) ? String(v.hard) : (v.hard === null ? null : DEFAULT_HARD) }
    }
  } catch { /* store unreadable: defaults */ }
  return { levels: DEFAULT_LEVELS.map(at => ({ at })), hard: DEFAULT_HARD }
}
async function getHints($: any): Promise<HintsState> { return (((await $.state.get(HINTS)) as any)?.value as any) ?? { crossed: [], last: 0, fired: [] } }
async function setHints($: any, crossed: string[], last: number, forced = false, fired?: Fired[], hardHinted?: boolean) { const o = await getHints($); await $.state.set(HINTS, { crossed, last, forced, hardHinted: hardHinted ?? (forced ? !!o.hardHinted : false), fired: fired ?? (o.fired ?? []) }) }
let queuedMirror = false
let inFlight = false
let logN = 0

async function ev($: any, kind: string, data: any = {}) {
  const t = Date.now(); logN++
  try { await $.fs.write(`${LOGDIR}/${t}-${String(logN).padStart(4, '0')}-${Math.random().toString(36).slice(2, 6)}-${kind}.json`, JSON.stringify({ t, kind, ...data })) } catch { /* logging never breaks */ }
}
async function getJob($: any): Promise<Job | null> { return (((await $.state.get(JOB)) as any)?.value as Job | null | undefined) ?? null }
async function getMeta($: any): Promise<Meta> { return (((await $.state.get(META)) as any)?.value as Meta | null | undefined) ?? { cycle: 0, delivered: 0, stamps: [] } }
async function tokensNow($: any): Promise<number> { try { return ((await $.session.usage()).context.tokens as number) ?? 0 } catch { return 0 } }
async function sessionId($: any): Promise<string> { try { return String((await $.session.info()).sessionId ?? '') } catch { return '' } }
async function tell($: any, text: string) { try { await $.prompt.submit({ text, wait: false } as any) } catch (err) { await ev($, 'tell.fail', { msg: String((err as any)?.message ?? err).slice(0, 120) }) } }

async function agentsRunning($: any): Promise<number> {
  try { return ((await $.agent.list()) as any[]).filter(a => a.status === 'running' || a.status === 'pending').length } catch { return 0 }
}

async function drop($: any, job: Job, why: string) {
  await $.state.set(JOB, null); queuedMirror = false
  await ev($, 'job.dropped', { cycle: job.cycle, why })
  await tell($, `[selfcompact] Compaction cycle ${job.cycle} was dropped: ${why}. Your note is below, word for word, so it is not lost.\n${job.note}`)
}

async function wake($: any, job: Job) {
  const meta = await getMeta($)
  if (meta.delivered >= job.cycle) { await ev($, 'wake.dedupe', { cycle: job.cycle }); await $.state.set(JOB, null); return }
  await $.state.set(META, { ...meta, delivered: job.cycle })   // set before the call
  await $.state.set(JOB, null); queuedMirror = false; await setHints($, [], 0)
  await ev($, 'wake.submit', { cycle: job.cycle })
  await tell($, `[selfcompact wake, cycle ${job.cycle}] You just compacted yourself. A background agent may still be running; its report will arrive as its own message. Your note to self, word for word: ${job.note}\nIf a message from the person arrived after the compaction, answer it first. Continue from it now: re-read your hand-off file if you keep one, then take the next step. If you are already working on it, ignore this wake. Do not compact again until you have done new work.`)
}

async function tryCompact($: any) {
  if (inFlight) return
  const job = await getJob($)
  if (!job || job.phase !== 'queued') return
  inFlight = true
  try {
    if (job.when === 'after_agents') { const n = await agentsRunning($); if (n > 0) { await ev($, 'compact.wait_agents', { cycle: job.cycle, n }); return } }
    const tokensBefore = await tokensNow($)
    await $.state.set(JOB, { ...job, phase: 'compacting', tokensBefore })
    await ev($, 'compact.call', { cycle: job.cycle, tokensBefore, noteLen: job.note.length })
    const r: any = await $.session.compact({ instructions: BASE + ' Note to self: ' + job.note + '\n' + NOTE_RULE } as any)
    if (r?.skip) {
      const skips = job.skips + 1
      await ev($, 'compact.skip', { cycle: job.cycle, skips, why: String(r.skip).slice(0, 120) })
      if (skips >= MAX_SKIPS) { await drop($, job, 'the compaction was vetoed ' + skips + ' times: ' + String(r.skip).slice(0, 100)); return }
      await $.state.set(JOB, { ...job, phase: 'queued', skips })
      $.clock.after(AFTER_MS, () => onIdle($))
      return
    }
    await ev($, 'compact.ok', { cycle: job.cycle, before: r?.tokensBefore, after: r?.tokensAfter })
    await wake($, job)
  } catch (err) {
    const m = String((err as any)?.message ?? err)
    await ev($, 'compact.error', { cycle: job.cycle, msg: m.slice(0, 160) })
    if (/not enough messages/i.test(m)) { await drop($, job, 'there are not enough messages to compact yet'); return }
    if (/a turn is (running|in flight)/i.test(m)) { await $.state.set(JOB, { ...job, phase: 'queued' }); await ev($, 'compact.busy', { cycle: job.cycle }); return }   // idle blip before a queued prompt (E11): wait for the next idle, not a failure
    const skips = job.skips + 1
    if (skips >= MAX_SKIPS) { await drop($, job, 'the compaction failed ' + skips + ' times: ' + m.slice(0, 100)); return }
    await $.state.set(JOB, { ...job, phase: 'queued', skips })
  } finally { inFlight = false }
}

// Reload recovery: phase compacting with no call in flight in THIS instance.
async function recover($: any, job: Job) {
  const tokens = await tokensNow($)
  const before = job.tokensBefore ?? 0
  await ev($, 'recover.check', { cycle: job.cycle, tokens, before })
  if (before > 0 && tokens < 0.7 * before) { await wake($, job); return }
  await $.state.set(JOB, { ...job, phase: 'queued', skips: job.skips + 1 })
  await tryCompact($)
}

// asap path: main agent's turn.complete. Kept apart from idle so 'idle' jobs never start here.
async function maybeForce($: any) {
  try {
    const c = await getCfg($); if (!c.hard) return
    const { context } = await $.session.usage()
    const tokens = context.tokens ?? 0, hardTok = atTokens(c.hard, context.window)
    const h = await getHints($)
    if (!shouldForce(tokens, hardTok, !!(await getJob($)), !!h.forced)) return
    await setHints($, h.crossed, h.last, true)   // once per crossing, even if the hourly cap refuses it
    await ev($, 'force.queue', { tokens, hard: c.hard })
    await queueJob($, FORCED_NOTE, 'asap')
  } catch { /* forcing never breaks a turn */ }
}
async function onTurnEnd($: any, agentId: any) {
  if (inFlight) return
  if (agentId === undefined) await maybeForce($)
  const job = await getJob($)
  if (!job || job.phase !== 'queued') return
  if (job.when === 'idle') return
  if (job.when === 'asap' && agentId !== undefined) return
  await ev($, 'turn.end.try', { cycle: job.cycle, when: job.when, agent: String(agentId ?? '') })
  await tryCompact($)
}

async function onIdle($: any) {
  if (inFlight) return
  const job = await getJob($)
  if (!job) return
  if (job.phase === 'queued') await tryCompact($)
  else if (job.phase === 'compacting') await recover($, job)
}

async function deadline($: any, cycle: number) {
  const job = await getJob($)
  if (!job || job.cycle !== cycle || job.phase !== 'queued' || job.noticed) return
  await $.state.set(JOB, { ...job, noticed: true })
  const min = Math.round((Date.now() - job.at) / 60000)
  await ev($, 'deadline.notice', { cycle, min })
  await tell($, `[selfcompact] compaction still waiting: no idle moment for ${min} min; your note is saved. It runs at the next idle moment.`)
}

function armDeadline($: any, job: Job) {
  const left = Math.max(0, job.at + DEADLINE_MS - Date.now())
  $.clock.after(left, () => deadline($, job.cycle))
}

function hintText(l: RLevel, tokens: number, window: number): string {
  const pct = window ? Math.round((tokens * 100) / window) : 0
  return [
    `[selfcompact hint: ${l.name}] Context ${fmt(tokens)} of ${fmt(window)} (${pct}%): ${l.words}.`,
    'This is a hint, not a rule. Weigh it against your current work: name what you are doing now and what a compact now would lose (for example a test run in the middle, output you still need).',
    'Ask yourself: is a yes-or-no choice right here, or does the work decide the moment?',
    'When you decide to compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks). Otherwise carry on.',
  ].join(' ')
}
function status(rs: RLevel[], tokens: number, window: number, hard: string | null) {
  const pct = window ? Math.round((tokens * 100) / window) : 0
  const h = hard ? atTokens(hard, window) : NaN
  return `ctx ${fmt(tokens)}/${fmt(window)} (${pct}%) · ${nextText(rs, tokens)}` + (Number.isFinite(h) ? ` · hard ${fmt(h)}` : '') + (queuedMirror ? ' · compact queued' : '')
}

function parseWhen(w: any): When { const x = String(w ?? '').trim().toLowerCase(); return x === 'idle' || x === 'after_agents' ? x : 'asap' }

async function queueJob($: any, noteIn: string, whenIn?: any): Promise<string> {
  const when = parseWhen(whenIn)
  const note = (noteIn.trim() || '(no note)').slice(0, NOTE_CAP)
  const old = await getJob($)
  if (old?.phase === 'compacting') return 'A compaction is already running. Finish your reply.'
  if (old) { await $.state.set(JOB, { ...old, note, when }); await ev($, 'job.note.replaced', { cycle: old.cycle, noteLen: note.length }); return 'Compaction was already queued; your note is replaced. Finish your reply.' }
  const meta = await getMeta($)
  const hour = meta.stamps.filter(t => Date.now() - t < 3_600_000)
  if (hour.length >= MAX_PER_HOUR) { await ev($, 'job.refused.cap', { n: hour.length }); return `Refused: ${MAX_PER_HOUR} self-compactions in the last hour already. Work on, and compact later.` }
  const cycle = meta.cycle + 1
  await $.state.set(META, { ...meta, cycle, stamps: [...hour, Date.now()] })
  const job: Job = { cycle, note, phase: 'queued', at: Date.now(), sessionId: await sessionId($), skips: 0, when }
  await $.state.set(JOB, job); queuedMirror = true
  await ev($, 'job.queued', { cycle, noteLen: note.length, when })
  armDeadline($, job)
  return `Compaction queued (when: ${when}). ` + (when === 'idle' ? 'It starts at the next idle moment, after you end this turn' : when === 'after_agents' ? 'It starts after you end this turn, once no background agent is running' : 'It starts about 2 s after you end this turn, even if a background agent still runs') + '; you will be woken with your note right after. Finish your reply.'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await $.tool.register({
      name: 'self_compact',
      description: 'Compact your own context after you end this turn, then continue from a note you write to yourself. Use it when your judgment says now is a good moment (a natural break, context getting full). The note is passed to the summarizer and given back to you after the compaction. At most 3 per hour. Finish your current reply after calling it. You choose WHEN: "asap" (default) = about 2 s after your turn ends, even while a background agent runs (it keeps running and its report still arrives); "idle" = only when the whole session is idle, pick it when a person is mid-conversation with you or you want nothing running; "after_agents" = wait until no background agent runs, pick it when an agent result must be in the summary.',
      inputSchema: { type: 'object', properties: { note: { type: 'string', description: 'Note to self: goal, what is done, the next step, open risks, anything the summary must not lose. Max 200,000 characters. No secrets.' }, when: { type: 'string', enum: ['asap', 'idle', 'after_agents'], description: 'When to compact. asap (default): 2 s after your turn ends. idle: when the session is idle. after_agents: when no background agent runs.' } }, required: ['note'] },
    })
    await $.tool.register({ name: 'selfcompact_status', description: 'Check your context alerts: context tokens and percent, every hint level with percent and tokens, which hints already fired (time and tokens), the next level, the hard limit, and any queued compaction. Read-only; no inputs.', inputSchema: { type: 'object', properties: {} } })
    await $.command.register({ name: 'selfcompact', description: 'Show context use and hint levels; "/selfcompact now <note>" queues a compaction; "/selfcompact levels 40% 180k 80% [hard 90%|off]" sets any number of levels (tokens or %)', argumentHint: '[now <note> | levels <at>... ]' })
    const job = await getJob($)
    await ev($, 'session.start', { phase: job?.phase ?? 'none', source: String((e as any).source ?? (e as any).reason ?? '') })
    if (job) {
      queuedMirror = true
      if (job.phase === 'queued') armDeadline($, job)
      let idle = false
      try { idle = (await $.session.info()).state?.status === 'idle' } catch { /* unknown */ }
      if (idle) $.clock.after(0, () => onIdle($))   // a reload while idle raises no idle event
    }
    return r
  })

  on('tool.run', { tool: 'mcp__selfcompact__self_compact' }, async ($, e) => {
    const text = await queueJob($, String((e as any).note ?? ''), (e as any).when)
    return { result: text } as any
  }).catch(() => ({ result: 'self_compact failed inside the mod; use /compact instead.' } as any))

  on('tool.run', { tool: 'mcp__selfcompact__selfcompact_status' }, async ($, e) => {
    try {
      const { context } = await $.session.usage()
      const c = await getCfg($), h = await getHints($), job = await getJob($)
      const tokens = context.tokens ?? 0
      return { result: statusReport({ tokens, window: context.window, levels: resolveLevels(c.levels, context.window), fired: h.fired ?? [], hard: c.hard, job: job ? { cycle: job.cycle, phase: job.phase, when: job.when } : null, now: Date.now() }) } as any
    } catch (err) { return { result: 'selfcompact_status failed: ' + String((err as any)?.message ?? err).slice(0, 120) } as any }
  }).catch(() => ({ result: 'selfcompact_status failed inside the mod.' } as any))

  on('tool.run', async ($, e, next) => {
    const r: any = await next(e)
    try {
      const { context } = await $.session.usage()
      const tokens = context.tokens ?? 0, window = context.window
      const c = await getCfg($), rs = resolveLevels(c.levels, window)
      const h = await getHints($)
      const reset = tokens < h.last * 0.7
      const crossed = reset ? [] : h.crossed
      const hardTok = c.hard ? atTokens(c.hard, window) : NaN
      const forced = reset ? false : !!h.forced
      const hardHinted = reset ? false : !!h.hardHinted
      $.ui.status(status(rs, tokens, window, c.hard))
      const main = (e as any).agentId === undefined   // a hint given inside a subagent's context is lost to the main agent 
      const x = crossing(rs, tokens, crossed)
      const past = Number.isFinite(hardTok) && tokens >= hardTok
      const wantHard = past && !hardHinted
      const deliverable = main && !!r && r.deny === undefined
      let fired = h.fired ?? [], nextCrossed = crossed, nextHard = hardHinted
      if (deliverable && (x.fire || wantHard)) {
        // mark and log ONLY when the hint really goes out; otherwise it stays pending for the next main-agent tool result
        nextCrossed = x.crossed; if (wantHard) nextHard = true
        if (x.fire) { const f = { name: x.fire.name, at: x.fire.at, tokens, pct: window ? Math.round(tokens * 100 / window) : 0, t: Date.now() }; fired = [...fired, f].slice(-MAX_FIRED); await ev($, 'hint.fired', { level: f.name, at: f.at, tokens, percent: f.pct, time: f.t }) }
        let txt = x.fire ? hintText(x.fire, tokens, window) : ''
        if (wantHard) txt += (txt ? ' ' : `[selfcompact hint: hard line] Context ${fmt(tokens)} of ${fmt(window)}. `) + `This is the last level (hard ${c.hard}): if you have not called self_compact by the end of this turn, the mod queues a compaction itself with an automatic note. Write your own note now to keep control.`
        await setHints($, nextCrossed, tokens, forced, fired, nextHard)
        return { ...r, context: [...(r.context ?? []), txt] }
      }
      if (x.fire && !deliverable) await ev($, 'hint.pending', { level: x.fire.name, tokens, why: !main ? 'subagent tool' : !r ? 'no result' : 'denied' })
      if (reset || tokens !== h.last) await setHints($, crossed, tokens, forced, fired, hardHinted)
    } catch { /* a hint is never worth breaking a tool call */ }
    return r
  }).catch(($, e, next) => next(e))

  // asap / after_agents trigger: a turn.complete. $.clock.after: never compact inline in the hook; one try per event.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    const agentId = (e as any).agentId
    $.clock.after(AFTER_MS, () => onTurnEnd($, agentId))
    return r
  }).catch(($, e, next) => next(e))

  // Idle trigger (when idle, and the second path for the others).
  // (v0.3 comment:) Idle is the only compaction trigger. $.clock.after(0): never compact inline in the hook.
  on('session.state', async ($, e, next) => {
    const r = await next(e)
    if ((e as any).status === 'idle') $.clock.after(0, () => onIdle($))
    return r
  })

  // For /compact and engine auto-compaction only (a plugin's own call does not fire this hook).
  on('session.compact', async ($, e, next) => {
    const trig = (e as any).trigger
    if (e.agentId || (trig !== 'manual' && trig !== 'auto')) return next(e)
    const job = await getJob($)
    if (!job || job.phase !== 'queued') return next(e)
    const r: any = await next({ ...e, instructions: [e.instructions, BASE, 'Note to self: ' + job.note, NOTE_RULE].filter(Boolean).join('\n') })
    if (!r?.skip) $.clock.after(0, async () => { await ev($, 'compact.other', { trig, cycle: job.cycle }); await wake($, job) })
    return r
  }).catch(async ($, e, next) => next(e))

  on('command.run', { command: 'selfcompact' }, async ($, e) => {
    const args = String((e as any).args ?? '').trim().split(/\s+/).filter(Boolean)
    if (args[0] === 'now') return { text: await queueJob($, args.slice(1).join(' ') || '(compact asked by a person)') }
    let err = ''
    if (args[0] === 'levels' && args.length > 1) {
      const p = parseLevelArgs(args.slice(1))
      if (!p || (!p.levels.length && p.hard === undefined)) err = 'Could not read that. Use e.g. /selfcompact levels 40% 180k 80% [hard 90%|off]; a level is a number with k, m or %.\n'
      else {
        const old = await getCfg($)
        await $.store.set(STORE_KEY, { levels: p.levels.length ? p.levels : old.levels, hard: p.hard === undefined ? old.hard : p.hard })
        await setHints($, [], (await getHints($)).last)
      }
    }
    const { context } = await $.session.usage()
    const meta = await getMeta($)
    const c = await getCfg($), rs = resolveLevels(c.levels, context.window)
    const list = rs.map(l => `${l.name} ${l.at.endsWith('%') ? `${l.at} = ${fmt(l.tokens)}` : `${fmt(l.tokens)} = ${l.pct}%`}`).join(', ')
    return { text: `${err}${status(rs, context.tokens ?? 0, context.window, c.hard)}\nlevels: ${list}; hard ${c.hard ?? 'off'}; cycles: ${meta.cycle}` }
  })
}
