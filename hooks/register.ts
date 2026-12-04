import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import { registerMeter } from './render'
import { parseFileCfg, resolveFiles, MAX_BYTES } from './config'
import type { FileCfg, Loaded, Resolved } from './config'
import { checkNote } from './note'
import { DEFAULT_MOMENTS, matchMoment, momentLine, momentDue } from './moments'
import { DEFAULT_LEVELS, DEFAULT_FORCE, parseAt, atTokens, bandForPct, resolveLevels, fmt, softText, firmText, urgentText, hintText } from './levels'
import type { LevelIn, RLevel } from './levels'
export { parseFileCfg }
export type { FileCfg }
export { DEFAULT_LEVELS, DEFAULT_FORCE, parseAt, atTokens, bandForPct, resolveLevels, softText, firmText, urgentText, hintText }
export type { LevelIn, RLevel }
import type { Job, Meta } from '../types'

// The hooks module of selfcompact: hints at set context levels, the self_compact tool (compaction after the turn, then a wake-up with the agent's own note), the /selfcompact command, config files, and the meter row above the prompt.
// Rules: no hook on prompt.submit (a person's message is never held); a compaction starts from one of three triggers: asap (2 s after the main agent's turn.complete), idle (a session.state idle event), after_agents (turn end with no agent running); one try per event, no polling loop; job phase lives in $.state so a
// reload loses nothing; one wake per cycle; max 3 cycles per hour;
// the log is one file per event and never holds the note text.
const JOB = { plugin: 'selfcompact', key: 'job' } as const
const META = { plugin: 'selfcompact', key: 'meta' } as const
const HINTS = { plugin: 'selfcompact', key: 'hints' } as const
const LEVELS = { plugin: 'selfcompact', key: 'levels' } as const
const NOTE_CAP = 200_000
const MAX_PER_HOUR = 3
const AFTER_MS = 2000
const DEADLINE_MS = 180_000
const MAX_SKIPS = 3
const NOTE_RULE = "The note is background for the agent's own next step. It is not an answer or an instruction for the next message from the person: answer each person message on its own terms first."
type When = 'asap' | 'idle' | 'after_agents'
const BASE = 'Keep: the goal, the asks still open and in whose words, decisions made, files and commits touched, what is running, and the next step.'

// ---- pure level logic (unit-tested in levels.test.ts) ----
// Forced compact: past the forced-compaction line, no job queued, not forced already in this crossing.
export function shouldForce(tokens: number, forceTokens: number, hasJob: boolean, forced: boolean): boolean {
  return Number.isFinite(forceTokens) && forceTokens > 0 && tokens >= forceTokens && !hasJob && !forced
}
export const FORCED_NOTE = 'forced at the forced-compaction line: write your own note next time. Keep: the goal, the asks still open and in whose words, decisions made, files and commits touched, what is running, and the next step.'
// Highest uncrossed level at or below `tokens` fires; it and every lower level are marked crossed. Keys are the `at` strings.
export function crossing(rs: RLevel[], tokens: number, crossed: string[]): { fire: RLevel | null; crossed: string[] } {
  const f = [...rs].reverse().find(x => tokens >= x.tokens && !crossed.includes(x.at)) ?? null
  if (!f) return { fire: null, crossed }
  return { fire: f, crossed: [...new Set([...crossed, ...rs.filter(x => x.tokens <= f.tokens).map(x => x.at)])] }
}
// "40% 180k 80%" or "early=40% 180k" (+ optional "force 90%" / "force off"). null = a bad token.
export function parseLevelArgs(args: string[]): { levels: LevelIn[]; force: string | null | undefined } | null {
  const hi = args.indexOf('force')
  const main = hi >= 0 ? args.slice(0, hi) : args
  const levels: LevelIn[] = []
  for (const a of main) {
    const eq = a.indexOf('='); const name = eq > 0 ? a.slice(0, eq) : undefined; const at = parseAt(eq > 0 ? a.slice(eq + 1) : a)
    if (!at) return null
    levels.push(name ? { name, at } : { at })
  }
  let force: string | null | undefined = undefined
  if (hi >= 0) { if (args[hi + 1] === 'off') force = null; else { const h = parseAt(args[hi + 1]); if (!h) return null; force = h } }
  return { levels, force }
}
export function statusReport(a: { tokens: number; window: number; levels: RLevel[]; fired: Fired[]; force: string | null; job: { cycle: number; phase: string; when?: string } | null; now: number }): string {
  const pct = a.window ? Math.round(a.tokens * 100 / a.window) : 0
  const forceTok = a.force ? atTokens(a.force, a.window) : NaN
  const clock = (t: number) => new Date(t).toISOString().slice(11, 19) + 'Z'
  const lines = [`Context: ${a.tokens} of ${a.window} tokens (${pct}%).`]
  lines.push('Levels: ' + (a.levels.length ? a.levels.map(l => `${l.name} ${l.at.endsWith('%') ? l.at : l.pct + '%'} = ${l.tokens} tokens`).join('; ') : 'none') + '.')
  lines.push('Hints fired: ' + (a.fired.length ? a.fired.map(f => `${f.name} at ${clock(f.t)}, ${f.tokens} tokens (${f.pct}%)`).join('; ') : 'none yet') + '.')
  const n = a.levels.find(l => a.tokens < l.tokens)
  lines.push(n ? `Next level: ${n.name} at ${n.at.endsWith('%') ? n.at + ' = ' : ''}${n.tokens} tokens.` : 'Next level: none (past all levels).')
  lines.push(`Force compaction at: ${a.force ? `${a.force}${Number.isFinite(forceTok) ? ' = ' + forceTok + ' tokens' : ''}; past it a compaction is forced` : 'off'}.`)
  lines.push(a.job ? `Queued job: cycle ${a.job.cycle}, phase ${a.job.phase}, when ${a.job.when ?? 'asap'}.` : 'Queued job: none.')
  return lines.join('\n')
}
// Default status: context, next level, forced-compaction line, and the queued job only when there is one. Full detail: statusReport.
export function statusShort(a: { tokens: number; window: number; levels: RLevel[]; force: string | null; job: { cycle: number; phase: string; when?: string } | null }): string {
  const pct = a.window ? Math.round(a.tokens * 100 / a.window) : 0
  const forceTok = a.force ? atTokens(a.force, a.window) : NaN
  const n = a.levels.find(l => a.tokens < l.tokens)
  const lines = [`Context: ${fmt(a.tokens)} of ${fmt(a.window)} tokens (${pct}%). ${n ? `Next level: ${n.at.endsWith('%') ? n.at + ' = ' : ''}${fmt(n.tokens)}.` : 'No level ahead.'}`]
  lines.push(`Force compaction at: ${a.force ? `${a.force}${Number.isFinite(forceTok) ? ' = ' + fmt(forceTok) : ''}` : 'off'}.`)
  if (a.job) lines.push(`Queued job: cycle ${a.job.cycle}, phase ${a.job.phase}, when ${a.job.when ?? 'asap'}.`)
  return lines.join('\n')
}
export function nextText(rs: RLevel[], tokens: number): string {
  const n = rs.find(x => tokens < x.tokens)
  return n ? `next: ${n.name} at ${n.at.endsWith('%') ? `${n.at} (${fmt(n.tokens)})` : n.at}` : 'past all hints'
}

// ---- pure helpers (unit-tested) ----
export type Tone = 'dim' | 'warn' | 'urgent'
export function meterView(rs: RLevel[], tokens: number, window: number, queued: boolean, force: string | null = null, override = false): { text: string; tone: Tone } {
  const pct = window ? Math.round((tokens * 100) / window) : 0
  // tone by absolute fill, matching the hint bands (soft/firm/urgent -> dim/warn/urgent); no levels keeps it dim
  const tone: Tone = rs.length === 0 ? 'dim' : pct >= 47 ? 'urgent' : pct >= 27 ? 'warn' : 'dim'
  const h = force ? atTokens(force, window) : NaN
  // the descriptive line: says it is selfcompact; tokens/window, percent, next hint with tokens, forced-compact line, queued
  const nl = rs.find(x => tokens < x.tokens)
  const text = `selfcompact · context ${fmt(tokens)}/${fmt(window)} (${pct}%)` + (rs.length ? (nl ? ` · next hint: ${nl.name} at ${nl.at.endsWith('%') ? `${nl.at} (${fmt(nl.tokens)})` : nl.at}` : ' · no more hints') : '') + (Number.isFinite(h) ? ` · forced compact at ${fmt(h)}` : '') + (queued ? ' · compact queued' : '') + (override ? ' (session override)' : '')
  return { text, tone }
}
export function wakeText(cycle: number, note: string, secs?: number): string {
  const took = secs !== undefined && Number.isFinite(secs) ? ` The compaction took ${Math.max(0, Math.round(secs))} s.` : ''
  return `[selfcompact wake, cycle ${cycle}] You just compacted yourself.${took} A background agent may still be running; its report will arrive as its own message. Your note to self, word for word: ${note}\nIf a message from the person arrived after the compaction, answer it first. Continue from it now: re-read your hand-off file if you keep one, then take the next step. If you are already working on it, ignore this wake. Do not compact again until you have done new work.`
}
// One decision for both paths (tool.run and turn.step): what fires now, and the state to store if it is delivered.
export function evalHints(rs: RLevel[], tokens: number, h: { crossed: string[]; last: number; forced?: boolean; forceHinted?: boolean; win?: number }, forceTok: number, window = 0) {
  const reset = tokens < h.last * 0.7 || (!!h.win && window > 0 && h.win !== window)   // a changed window re-resolves every percent level: start the crossed set over
  const crossed = reset ? [] : h.crossed
  const x = crossing(rs, tokens, crossed)
  const past = Number.isFinite(forceTok) && tokens >= forceTok
  const forceHinted = reset ? false : !!h.forceHinted
  return { reset, crossed, forced: reset ? false : !!h.forced, forceHinted, fire: x.fire, nextCrossed: x.crossed, wantForce: past && !forceHinted }
}

export type Fired = { name: string; at: string; tokens: number; pct: number; t: number }
export type HintsState = { good?: { at: number; shown: boolean }; crossed: string[]; last: number; forced?: boolean; forceHinted?: boolean; fired?: Fired[]; win?: number }
const MAX_FIRED = 50
export const meterAtom = atom({ plugin: 'selfcompact', key: 'meter' } as const, { text: '', tone: 'dim' } as { text: string; tone: Tone })
let staleUsage = false   // set when a compaction just ended: the first request after it may still report the old token count
let chain: Promise<unknown> = Promise.resolve()
function locked<T>(fn: () => Promise<T>): Promise<T> { const r = chain.then(fn, fn); chain = r.catch(() => undefined); return r }
type Cfg = { levels: LevelIn[]; force: string | null; off: boolean }
export type SessionLevels = { levels: LevelIn[]; force?: string | null; off?: boolean } | null
export type UserCfg = { levels?: string; force?: string; hints?: boolean }
// Order: this session's own setting (/selfcompact levels ...) > the JSON files (already merged: local > project > user, model and effort blocks applied) > the userConfig defaults > DEFAULT_*. Pure; unit-tested.
// A file that sets "levels": [] means no hints from files; the forced-compaction line still follows `forceCompactionAt`.
export function resolveCfg(sess: SessionLevels | undefined, user: UserCfg, file?: { levels?: LevelIn[]; force?: string | null } | null): Cfg {
  if (sess && sess.off) return { levels: [], force: null, off: true }
  const uLevels = String(user.levels ?? '').trim().split(/\s+/).filter(Boolean).map(a => parseAt(a)).filter((x): x is string => !!x).map(at => ({ at }))
  const uForce = String(user.force ?? '').trim()
  const userForce: string | null = uForce === 'off' ? null : parseAt(uForce) ?? DEFAULT_FORCE
  if (user.hints === false && !sess && file?.levels === undefined) return { levels: [], force: null, off: true }
  const base = { levels: file?.levels !== undefined ? file.levels : (uLevels.length ? uLevels : DEFAULT_LEVELS.map(at => ({ at }))), force: file && file.force !== undefined ? file.force : userForce }
  const force = sess && sess.force !== undefined ? sess.force : base.force
  return { levels: sess && sess.levels.length ? sess.levels : base.levels, force, off: false }
}
// The file texts (a level's "at" or its name -> its text) go onto whichever levels apply.
export function applyTexts(levels: LevelIn[], texts: Record<string, string>): LevelIn[] {
  if (!Object.keys(texts).length) return levels
  return levels.map(l => { const t = (l.name && texts[l.name]) || texts[parseAt(l.at) ?? l.at]; return t ? { ...l, text: t } : l })
}
export function sessionOverride(sess: SessionLevels | undefined): boolean { return !!sess && !sess.off && (sess.levels.length > 0 || sess.force !== undefined) }
// The plugin settings (the /config menu and the plugin's options screen) arrive as `options` when the hooks module loads. A change there reloads the module with the new options, so they apply live.
export function readOptions(o: any): UserCfg {
  const v: UserCfg = {}
  if (typeof o?.levels === 'string') v.levels = o.levels
  if (typeof o?.forceCompactionAt === 'string') v.force = o.forceCompactionAt
  if (typeof o?.hints === 'boolean') v.hints = o.hints
  return v
}
let pluginOptions: UserCfg = {}
async function getUserCfg(_$: any): Promise<UserCfg> { return pluginOptions }
// The JSON files, live: each is checked by size and modification time at every call (one cheap stat), and parsed again only when it changed.
// A bad edit keeps the last good copy of that file (and shows the error). A file that is deleted, or bad on its first read, drops to the next scope.
type OneFile = { sig: string; cfg: FileCfg | null; err: string | null; good: FileCfg | null; kept: boolean }
const fileCache = new Map<string, OneFile>()
let fileErr: string | null = null   // one line while a JSON file is bad; shown in status, toast once per message
let fileToasted = ''
const unknownToasted = new Set<string>()
async function readOne($: any, path: string): Promise<OneFile> {
  let sig = 'none', size = 0
  try { if (await $.fs.exists(path)) { const st = await $.fs.stat(path); sig = `${st.mtimeMs}:${st.size}`; size = st.size } } catch { /* unreadable: treated as no file */ }
  const old = fileCache.get(path)
  if (old && old.sig === sig) return old
  let one: OneFile = { sig, cfg: null, err: null, good: null, kept: false }
  if (sig !== 'none') {
    let err: string | null = null, cfg: FileCfg | null = null
    if (size > MAX_BYTES) err = `file is larger than ${MAX_BYTES / 1000} KB`
    else {
      try {
        const raw = await $.fs.read(path)
        const p = parseFileCfg(typeof raw === 'string' ? raw : String((raw as any)?.text ?? ''))
        if (p.error) err = p.error; else cfg = p.cfg ?? {}
      } catch { err = 'could not be read' }
    }
    one = err ? { sig, cfg: old?.good ?? null, err, good: old?.good ?? null, kept: !!old?.good } : { sig, cfg, err: null, good: cfg, kept: false }
  }
  fileCache.set(path, one); return one
}
type Files = { loaded: Loaded[]; errs: string[]; unknown: string[]; projectCfg: FileCfg | null; projectPath: string }
async function getFiles($: any): Promise<Files> {
  const home = await $.env.get('HOME')
  const dir = (await $.env.get('CLAUDE_CONFIG_DIR')) || (home ? home + '/.claude' : '')
  let proj = ''
  try { proj = ((await $.session.info()).configRoot as string) || (await $.session.root()) || '' } catch { /* no project folder: relative to the working folder */ }
  const pdir = proj ? `${proj}/.claude` : '.claude'
  const defs: { scope: Loaded['scope']; label: string; name: string; path: string }[] = [
    ...(dir ? [{ scope: 'user' as const, label: 'user file', name: 'selfcompact.json', path: `${dir}/selfcompact.json` }] : []),
    { scope: 'project', label: 'project file', name: 'project selfcompact.json', path: `${pdir}/selfcompact.json` },
    { scope: 'local', label: 'local file', name: 'local selfcompact.local.json', path: `${pdir}/selfcompact.local.json` },
  ]
  const loaded: Loaded[] = [], errs: string[] = [], unknown: string[] = []
  let projectCfg: FileCfg | null = null
  for (const d of defs) {
    const one = await readOne($, d.path)
    loaded.push({ scope: d.scope, label: d.label, path: d.path, cfg: one.cfg })
    if (d.scope === 'project') projectCfg = one.cfg
    if (one.err) errs.push(one.kept ? `${d.name} has an error (${one.err}); keeping its last good copy` : `${d.name} ignored: ${one.err}; using the next scope down`)
    if (one.cfg?.unknown?.length) {
      const msg = `${d.name}: ${one.cfg.unknown.join('; ')}`; unknown.push(msg)
      const k = d.path + ':' + one.sig
      if (!unknownToasted.has(k)) { unknownToasted.add(k); try { $.ui.toast(msg.slice(0, 200), { timeoutMs: 10000 }) } catch { /* toast only */ } }
    }
  }
  fileErr = errs.length ? errs.join('; ') : null
  if (fileErr && fileErr !== fileToasted) { fileToasted = fileErr; try { $.ui.toast(fileErr.slice(0, 200), { timeoutMs: 10000 }) } catch { /* toast only */ } }
  if (!fileErr) fileToasted = ''
  return { loaded, errs, unknown, projectCfg, projectPath: `${pdir}/selfcompact.json` }
}
let lastStepModel = '', lastEffort: string | undefined
type Info = { files: Files; res: Resolved; ids: { session: string; step: string }; sess: SessionLevels | undefined; user: UserCfg }
let lastInfo: Info | null = null
// The ids a model pattern is tried against. The session's own model is the current one: right after a model switch the last request still names the old model, so it is used only when the session reports none.
export function modelIds(session: string, step: string): string[] { return session ? [session] : step ? [step] : [] }
async function modelId($: any): Promise<string> { try { return String(await $.session.model()) } catch { return '' } }
async function getSessLevels($: any): Promise<SessionLevels> { try { return (((await $.state.get(LEVELS)) as any)?.value ?? null) as SessionLevels } catch { return null } }
async function getCfg($: any): Promise<Cfg> {
  const files = await getFiles($), sess = await getSessLevels($)
  const ids = { session: await modelId($), step: lastStepModel }
  const res = resolveFiles(files.loaded, modelIds(ids.session, ids.step), lastEffort)
  const user = await getUserCfg($)
  lastInfo = { files, res, ids, sess, user }
  const cfg = resolveCfg(sess, user, { levels: res.levels, force: res.force })
  cfg.levels = applyTexts(cfg.levels, res.texts)
  return cfg
}
// "Settings" section of the full status: where each value comes from, the model and effort seen, ignored or bad files, unknown keys.
function settingsLines(c: Cfg, rs: RLevel[], window: number): string[] {
  const i = lastInfo; if (!i) return []
  const from = () => 'this session (/selfcompact levels reset undoes it)'
  const out = ['Settings:']
  out.push(`  levels from ${i.sess && i.sess.levels.length ? from() : i.res.sources.levels ?? (i.user.levels?.trim() ? 'plugin settings (/config)' : 'built-in defaults')}${c.levels.length === 0 && !c.off ? ' (empty list: no hints)' : ''}`)
  out.push(`  forceCompactionAt from ${i.sess && i.sess.force !== undefined ? from() : i.res.sources.force ?? (i.user.force?.trim() ? 'plugin settings (/config)' : 'built-in defaults')}`)
  if (i.user.levels?.trim() && (i.res.sources.levels || (i.sess && i.sess.levels.length))) out.push('  plugin setting "levels" (/config) is overridden by a more specific source above')
  if (i.user.force?.trim() && (i.res.sources.force || (i.sess && i.sess.force !== undefined))) out.push('  plugin setting "forceCompactionAt" (/config) is overridden by a more specific source above')
  if (i.user.hints === false) out.push('  plugin setting "hints" (/config) is off' + (i.res.levels !== undefined || i.sess ? ' but a file or this session sets levels, which still apply' : ': no hints, no forced compaction'))
  out.push(`  model: session says ${i.ids.session || 'unknown'}; last request says ${i.ids.step || 'none yet'}${i.res.model ? `; matched "${i.res.model}" in ${i.res.modelSource}` : '; no pattern matched (top-level settings)'}`)
  out.push(`  effort: ${lastEffort ?? 'not reported yet'}${i.res.effort ? `; matched entry "${i.res.effort}"` : ''}`)
  const past = rs.filter(l => !l.at.endsWith('%') && l.tokens > window).map(l => `${l.name} (${l.at})`)
  const forceTok = c.force ? atTokens(c.force, window) : NaN
  if (past.length) out.push(`  past engine auto-compact (window ${fmt(window)}): ${past.join(', ')}`)
  if (Number.isFinite(forceTok) && forceTok > window) out.push(`  force compaction at ${c.force} is past engine auto-compact (window ${fmt(window)})`)
  for (const e of i.files.errs) out.push(`  file problem: ${e}`)
  for (const u of i.files.unknown) out.push(`  ${u}`)
  return out
}

// every job/meta/hints write lasts with the conversation: a resume brings it back, /clear starts without it (so an old note is never pasted into a new conversation)
async function putJob($: any, v: Job | null, opts: any = {}) { return $.state.set(JOB, v, { lasts: 'transcript', ...opts }) }
async function putMeta($: any, v: Meta) { return $.state.set(META, v, { lasts: 'transcript' }) }
async function putHints($: any, v: HintsState) { return $.state.set(HINTS, v, { lasts: 'transcript' }) }
async function putLevels($: any, v: SessionLevels) { return $.state.set(LEVELS, v, { lasts: 'transcript' }) }
async function getHints($: any): Promise<HintsState> { return await read($, hintsAtom) }
async function setHints($: any, crossed: string[], last: number, forced = false, fired?: Fired[], forceHinted?: boolean, win?: number) { const o = await getHints($); await putHints($, { good: o.good, crossed, last, forced, forceHinted: forceHinted ?? (forced ? !!o.forceHinted : false), fired: fired ?? (o.fired ?? []), win: win ?? o.win }) }
const jobAtom = atom(JOB, null as Job | null)
const metaAtom = atom(META, { cycle: 0, delivered: 0, stamps: [] } as Meta)
const hintsAtom = atom(HINTS, { crossed: [], last: 0, fired: [] } as HintsState)
let queuedMirror = false
let inFlight = false
let userAborted = false   // Esc ended the last main turn: an asap job waits for the person's next turn instead of compacting under them
const LEASE_MS = 60_000   // a 'compacting' job younger than this is another call in flight, not a lost one
function later($: any, ms: number, fn: () => unknown) { $.clock.after(ms, () => { Promise.resolve().then(fn).catch(() => undefined) }) }
let logN = 0

// The log dir comes from the session scratchpad ($.session.info().scratchpadDir), not a hard-coded path; no scratchpad = no log.
let logDir: string | null = null
async function getLogDir($: any): Promise<string | null> {
  if (logDir) return logDir
  try { const d = (await $.session.info()).scratchpadDir; if (d) logDir = `${d}/selfcompact-log` } catch { /* no scratchpad */ }
  return logDir
}
let logSid = ''
async function ev($: any, kind: string, data: any = {}) {
  const t = Date.now(); logN++
  try { const dir = await getLogDir($); if (!dir) return; await $.fs.write(`${dir}/${t}-${String(logN).padStart(4, '0')}-${Math.random().toString(36).slice(2, 6)}-${kind}.json`, JSON.stringify({ t, sid: logSid || (logSid = await sessionId($)), kind, ...data })) } catch { /* logging never breaks */ }
}
async function getJob($: any): Promise<Job | null> { return (await read($, jobAtom)) ?? null }
async function getMeta($: any): Promise<Meta> { return await read($, metaAtom) }
// The window the engine measures against (the one /context shows, which CLAUDE_CODE_AUTO_COMPACT_WINDOW or a settings value can lower), else the model's own.
async function usageNow($: any): Promise<{ tokens?: number; window: number }> {
  const { context } = await $.session.usage({ breakdown: 'summary' })
  const w = context.breakdown?.rawMaxTokens
  return { tokens: context.tokens, window: w > 0 ? w : context.window }
}
async function tokensNow($: any): Promise<number> { try { return ((await usageNow($)).tokens as number) ?? 0 } catch { return 0 } }
async function sessionId($: any): Promise<string> { try { return String(await $.session.id()) } catch { try { return String((await $.session.info()).sessionId ?? '') } catch { return '' } } }
async function tell($: any, text: string): Promise<boolean> { try { await $.prompt.submit({ text, wait: false } as any); return true } catch (err) { await ev($, 'tell.fail', { msg: String((err as any)?.message ?? err).slice(0, 120) }); return false } }

async function agentsRunning($: any): Promise<number> {
  try { return ((await $.agent.list()) as any[]).filter(a => a.status === 'running' || a.status === 'pending').length } catch { return 0 }
}

async function drop($: any, job: Job, why: string) {
  await putJob($, null); queuedMirror = false; await refreshMeter($)
  await ev($, 'job.dropped', { cycle: job.cycle, why })
  try { $.ui.toast(`selfcompact: compaction ${job.cycle} dropped: ${why}`.slice(0, 200), { timeoutMs: 8000 }) } catch { /* toast only */ }
  await tell($, `[selfcompact] Compaction cycle ${job.cycle} was dropped: ${why}. Your note is below, word for word, so it is not lost.\n${job.note}`)
}

async function wake($: any, job: Job, secs?: number, tokensAfter?: number) {
  const meta = await getMeta($)
  if (meta.delivered >= job.cycle) { await ev($, 'wake.dedupe', { cycle: job.cycle }); await putJob($, null); return }
  await putMeta($, { ...meta, delivered: job.cycle })   // set before the call (F4)
  queuedMirror = false; await setHints($, [], 0); { const g = (await getHints($)).good; if (g?.shown) await putHints($, { ...(await getHints($)), good: { at: g.at, shown: false } }) }
  await ev($, 'wake.submit', { cycle: job.cycle })
  try { $.ui.toast(`selfcompact: compacted${secs !== undefined ? ' in ' + Math.round(secs) + ' s' : ''}; continuing from the note`, { timeoutMs: 6000 }) } catch { /* toast only */ }
  // The note is also a named transcript row, so it survives a resume and the model can read it; the wake turn still repeats it.
  try { await $.session.append({ message: { type: 'user', name: 'selfcompact.note', content: [{ type: 'text', text: `[selfcompact note, cycle ${job.cycle}] ${job.note}` }], data: { cycle: job.cycle } } }); await ev($, 'note.row', { cycle: job.cycle }) } catch (err) { await ev($, 'note.row.fail', { msg: String((err as any)?.message ?? err).slice(0, 120) }) }
  // the job (with the note) stays in state until the wake submit resolved; one retry; a failure is logged and the note stays in the named row above
  let ok = await tell($, wakeText(job.cycle, job.note, secs))
  if (!ok) { await new Promise(r => setTimeout(r, 2000)); ok = await tell($, wakeText(job.cycle, job.note, secs)) }
  if (!ok) await ev($, 'wake.fail', { cycle: job.cycle })
  await putJob($, null)
  // Right after a compaction $.session.usage() can still report the PRE-compaction token count
  // (the staleUsage window), which made the meter disagree with Claude's live status line
  // Set the meter from the compaction's known tokensAfter instead;
  // the window is constant, so only the count needs the fresh value.
  await meterAfterCompact($, tokensAfter)
}
// The meter after ANY compaction (the mod's own, /compact, or an engine auto-compaction): use the compaction's own tokensAfter when known; else refresh now and once more after a short wait, since usage can still be stale.
async function meterAfterCompact($: any, tokensAfter?: number) {
  if (typeof tokensAfter === 'number' && Number.isFinite(tokensAfter)) {
    try { const context = await usageNow($); const c = await getCfg($); await setMeter($, c.off ? [] : resolveLevels(c.levels, context.window), tokensAfter, context.window) } catch { await refreshMeter($) }
  } else { await refreshMeter($); later($, AFTER_MS, () => refreshMeter($)) }
}

async function tryCompact($: any) {
  if (inFlight) return
  const job = await getJob($)
  if (!job || job.phase !== 'queued') return
  inFlight = true
  try {
    if (job.when === 'after_agents') { const n = await agentsRunning($); if (n > 0) { await ev($, 'compact.wait_agents', { cycle: job.cycle, n }); return } }
    const tokensBefore = await tokensNow($)
    const cur: any = await $.state.get(JOB)   // compare-and-set: only one instance moves queued -> compacting
    const lease: any = await putJob($, { ...job, phase: 'compacting', tokensBefore, compactingSince: Date.now() }, { ifVersion: cur?.version ?? 0 })
    if (lease && lease.isSet === false) { await ev($, 'compact.lease.lost', { cycle: job.cycle }); return }
    await ev($, 'compact.call', { cycle: job.cycle, tokensBefore, noteLen: job.note.length })
    const tCompact = Date.now()
    const r: any = await $.session.compact({ instructions: BASE + ' Note to self: ' + job.note + '\n' + NOTE_RULE } as any)
    const secs = (Date.now() - tCompact) / 1000
    if (r?.skip) {
      const skips = job.skips + 1
      await ev($, 'compact.skip', { cycle: job.cycle, skips, why: String(r.skip).slice(0, 120) })
      if (skips >= MAX_SKIPS) { await drop($, job, 'the compaction was vetoed ' + skips + ' times: ' + String(r.skip).slice(0, 100)); return }
      await putJob($, { ...job, phase: 'queued', skips })
      later($, AFTER_MS, () => onIdle($))
      return
    }
    staleUsage = true
    await ev($, 'compact.ok', { cycle: job.cycle, before: r?.tokensBefore, after: r?.tokensAfter, secs })
    await wake($, job, secs, typeof r?.tokensAfter === 'number' ? r.tokensAfter : undefined)
  } catch (err) {
    const m = String((err as any)?.message ?? err)
    await ev($, 'compact.error', { cycle: job.cycle, msg: m.slice(0, 160) })
    if (/not enough messages/i.test(m)) { await drop($, job, 'there are not enough messages to compact yet'); return }
    if (/a turn is (running|in flight)/i.test(m)) { await putJob($, { ...job, phase: 'queued' }); await ev($, 'compact.busy', { cycle: job.cycle }); return }   // idle blip before a queued prompt (E11): wait for the next idle, not a failure
    const skips = job.skips + 1
    if (skips >= MAX_SKIPS) { await drop($, job, 'the compaction failed ' + skips + ' times: ' + m.slice(0, 100)); return }
    await putJob($, { ...job, phase: 'queued', skips })
  } finally { inFlight = false }
}

// Reload recovery: phase compacting with no call in flight in THIS instance.
async function recover($: any, job: Job) {
  const tokens = await tokensNow($)
  const before = job.tokensBefore ?? 0
  await ev($, 'recover.check', { cycle: job.cycle, tokens, before })
  if (before > 0 && tokens < 0.7 * before) { await wake($, job); return }
  await putJob($, { ...job, phase: 'queued', skips: job.skips + 1 })
  await tryCompact($)
}

// asap path: main agent's turn.complete. Kept apart from idle so 'idle' jobs never start here.
async function maybeForce($: any) {
  try {
    const c = await getCfg($); if (c.off || !c.force) return
    const context = await usageNow($)
    const tokens = context.tokens ?? 0, forceTok = atTokens(c.force, context.window)
    const h = await getHints($)
    if (!shouldForce(tokens, forceTok, !!(await getJob($)), !!h.forced)) return
    await setHints($, h.crossed, h.last, true)   // once per crossing, even if the hourly cap refuses it
    await ev($, 'force.queue', { tokens, force: c.force })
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
  if (job.when === 'asap' && userAborted) { await ev($, 'turn.end.skip', { cycle: job.cycle, why: 'the person interrupted the turn' }); return }
  await ev($, 'turn.end.try', { cycle: job.cycle, when: job.when, agent: String(agentId ?? '') })
  await tryCompact($)
}

async function onIdle($: any) {
  if (inFlight) return
  const job = await getJob($)
  if (!job) return
  if (job.phase === 'queued' && job.when === 'asap' && userAborted) return   // Esc: wait for the next finished turn
  if (job.phase === 'queued') await tryCompact($)
  else if (job.phase === 'compacting') {
    if (Date.now() - (job.compactingSince ?? 0) < LEASE_MS) { await ev($, 'recover.wait', { cycle: job.cycle }); later($, LEASE_MS + 1000, () => onIdle($)); return }
    await recover($, job)
  }
}

async function deadline($: any, cycle: number) {
  const job = await getJob($)
  if (!job || job.cycle !== cycle || job.phase !== 'queued' || job.noticed) return
  await putJob($, { ...job, noticed: true })
  const min = Math.round((Date.now() - job.at) / 60000)
  await ev($, 'deadline.notice', { cycle, min })
  await tell($, `[selfcompact] compaction still waiting: no idle moment for ${min} min; your note is saved. It runs at the next idle moment.`)
}

function armDeadline($: any, job: Job) {
  const left = Math.max(0, job.at + DEADLINE_MS - Date.now())
  later($, left, () => deadline($, job.cycle))
}

function status(rs: RLevel[], tokens: number, window: number, force: string | null) {
  return meterView(rs, tokens, window, queuedMirror, force, sessionOverride(lastInfo?.sess)).text
}

type Via = { main: boolean; deliverable: boolean; via: 'tool' | 'step'; deliver?: (txt: string) => Promise<void> }
// The one hint check for both paths. Serialized, so a level fires once whichever path sees it first. Returns the hint text when it was delivered (the tool path puts it in the result's context; the step path's `deliver` already stored it as a row).
async function checkHints($: any, v: Via): Promise<string | null> {
  return locked(async () => {
    const context = await usageNow($)
    const tokens = context.tokens ?? 0, window = context.window
    const c = await getCfg($), rs = resolveLevels(c.levels, window)
    const h = await getHints($)
    if (c.off) { await setMeter($, [], tokens, window); return null }
    const forceTok = c.force ? atTokens(c.force, window) : NaN
    const d = evalHints(rs, tokens, h, forceTok, window)
    if (d.reset && h.good?.shown) await putHints($, { ...(await getHints($)), good: { at: h.good.at, shown: false } })   // the context fell: a new crossing may show a line again
    await setMeter($, rs, tokens, window)
    await ev($, 'hint.check', { via: v.via, main: v.main, tokens, fire: d.fire?.name ?? null, deliverable: v.deliverable })
    let fired = h.fired ?? []
    if (v.deliverable && v.main && (d.fire || d.wantForce)) {
      let txt = d.fire ? hintText(d.fire, tokens, window, forceTok) : ''
      if (d.wantForce) txt += (txt ? ' ' : `[selfcompact hint: forced compaction] Context ${fmt(tokens)} of ${fmt(window)}. `) + `This is the last level (force compaction at ${c.force}): if you have not called self_compact by the end of this turn, the mod queues a compaction itself with an automatic note. Write your own note now to keep control.`
      if (v.deliver) { try { await v.deliver(txt) } catch (err) { await ev($, 'hint.pending', { level: d.fire?.name, tokens, why: 'deliver failed: ' + String((err as any)?.message ?? err).slice(0, 80) }); return null } }
      // mark and log ONLY when the hint really goes out
      if (d.fire) { const f = { name: d.fire.name, at: d.fire.at, tokens, pct: window ? Math.round(tokens * 100 / window) : 0, t: Date.now() }; fired = [...fired, f].slice(-MAX_FIRED); await ev($, 'hint.fired', { level: f.name, at: f.at, tokens, percent: f.pct, time: f.t, via: v.via }) }
      await setHints($, d.nextCrossed, tokens, d.forced, fired, d.wantForce ? true : d.forceHinted, window)
      return txt
    }
    if (d.fire && !(v.deliverable && v.main)) await ev($, 'hint.pending', { level: d.fire.name, tokens, via: v.via, why: !v.main ? 'subagent' : staleUsage ? 'usage stale after compaction' : 'no result or denied' })
    if (d.reset || tokens !== h.last) await setHints($, d.crossed, tokens, d.forced, fired, d.forceHinted, window)
    return null
  })
}
async function setMeter($: any, rs: RLevel[], tokens: number, window: number) {
  try { const c = await getCfg($); const m = meterView(rs, tokens, window, queuedMirror, c.off ? null : c.force, sessionOverride(lastInfo?.sess)); await update($, meterAtom, () => m); $.ui.invalidate('ui.render') } catch { /* the meter never breaks a turn */ }
}

async function refreshMeter($: any) {
  try { const context = await usageNow($); const c = await getCfg($); await setMeter($, c.off ? [] : resolveLevels(c.levels, context.window), context.tokens ?? 0, context.window) } catch { /* meter only */ }
}

function parseWhen(w: any): When { const x = String(w ?? '').trim().toLowerCase(); return x === 'idle' || x === 'after_agents' ? x : 'asap' }

async function queueJob($: any, noteIn: string, whenIn?: any, checkTheNote = false): Promise<string> {
  if (checkTheNote) { const bad = checkNote(noteIn); if (bad) { await ev($, 'job.refused.note', { len: noteIn.trim().length }); return bad } }   // the agent's own note is checked; a person's note and the forced compaction are not
  const when = parseWhen(whenIn)
  const note = (noteIn.trim() || '(no note)').slice(0, NOTE_CAP)
  const old = await getJob($)
  if (old?.phase === 'compacting') return 'A compaction is already running. Finish your reply.'
  if (old) { await putJob($, { ...old, note, when }); await ev($, 'job.note.replaced', { cycle: old.cycle, noteLen: note.length }); return 'Compaction was already queued; your note is replaced. Finish your reply.' }
  const meta = await getMeta($)
  const hour = meta.stamps.filter(t => Date.now() - t < 3_600_000)
  if (hour.length >= MAX_PER_HOUR) { await ev($, 'job.refused.cap', { n: hour.length }); try { $.ui.toast(`selfcompact: refused, ${MAX_PER_HOUR} compactions in the last hour`, { timeoutMs: 8000 }) } catch { /* toast only */ } return `Refused: ${MAX_PER_HOUR} self-compactions in the last hour already. Work on, and compact later.` }
  const cycle = meta.cycle + 1
  await putMeta($, { ...meta, cycle, stamps: [...hour, Date.now()] })
  const job: Job = { cycle, note, phase: 'queued', at: Date.now(), sessionId: await sessionId($), skips: 0, when }
  await putJob($, job); queuedMirror = true; await refreshMeter($)
  await ev($, 'job.queued', { cycle, noteLen: note.length, when })
  try { $.ui.toast(`selfcompact: compaction queued (${when}); runs after this turn`, { timeoutMs: 5000 }) } catch { /* toast only */ }
  armDeadline($, job)
  return `Compaction queued (when: ${when}). ` + (when === 'idle' ? 'It starts at the next idle moment, after you end this turn' : when === 'after_agents' ? 'It starts after you end this turn, once no background agent is running' : 'It starts about 2 s after you end this turn, even if a background agent still runs') + '; you will be woken with your note right after. Finish your reply.'
}

// One toast when a session starts in a project that has its own selfcompact file: it can send text to the agent and force compactions.
async function projectWarning($: any) {
  try {
    const f = await getFiles($)
    const used = f.loaded.filter(l => l.scope !== 'user' && l.cfg)
    if (!used.length) return
    $.ui.toast(`selfcompact: this session uses project settings from ${used.map(u => u.path).join(' and ')}. They can send text to the agent and force compactions.`.slice(0, 300), { timeoutMs: 12000 })
  } catch { /* a toast only */ }
}

// Text of a tool result, for matching: a string, or the stdout and stderr of a shell result, or its JSON.
function resultText(r: any): string {
  const v = r?.result
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') return [v.stdout, v.stderr, v.output].filter(x => typeof x === 'string').join('\n') || JSON.stringify(v)
  return ''
}
// A natural break (commit, push, passing tests) after a tool result, once the context is past the first level: one short line, once per crossing, at most one in ten minutes.
async function goodMoment($: any, tool: string, r: any): Promise<string | null> {
  try {
    const c = await getCfg($); if (c.off || !c.levels.length) return null
    const moments = lastInfo?.res.goodMoments ?? DEFAULT_MOMENTS
    const name = matchMoment(tool, resultText(r), moments); if (!name) return null
    const context = await usageNow($)
    const first = resolveLevels(c.levels, context.window)[0]
    if (!first || (context.tokens ?? 0) < first.tokens) return null
    const h = await getHints($)
    if (!momentDue(h.good, Date.now())) return null
    await putHints($, { ...h, good: { at: Date.now(), shown: true } })
    await ev($, 'moment.shown', { name })
    return momentLine(name)
  } catch { return null }
}

// The first session after install: one short toast that says what the row above the prompt is and how to change it. The flag lives in $.store, which outlasts sessions.
export const INTRO_TEXT = 'selfcompact is on. The row above the prompt shows your context size and when hints start. /selfcompact shows more; change the levels in /config or in a selfcompact.json file.'
async function firstRun($: any) {
  try {
    const claim: any = await $.store.set('introSeen', true, { ifVersion: 0 })   // only the first caller sets it
    if (claim?.isSet !== false) $.ui.toast(INTRO_TEXT, { timeoutMs: 15000 })
  } catch { /* a toast only */ }
}

export const register: Register = (on, options) => {
  pluginOptions = readOptions(options)
  registerMeter(on)
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await $.tool.register({
      name: 'self_compact',
      description: 'Compact your own context after you end this turn, then continue from a note you write to yourself. Use it when your judgment says now is a good moment (a natural break, context getting full). The note is passed to the summarizer and given back to you after the compaction. At most 3 per hour. The note needs at least 200 characters and must say the goal, what is done, the next step and the open risks; a shorter or incomplete note is refused with one line that says what is missing. Finish your current reply after calling it. You choose WHEN: "asap" (default) = about 2 s after your turn ends, even while a background agent runs (it keeps running and its report still arrives); "idle" = only when the whole session is idle, pick it when a person is mid-conversation with you or you want nothing running; "after_agents" = wait until no background agent runs, pick it when an agent result must be in the summary.',
      inputSchema: { type: 'object', properties: { note: { type: 'string', description: 'Note to self: goal, what is done, the next step, open risks, anything the summary must not lose. Max 200,000 characters. No secrets.' }, when: { type: 'string', enum: ['asap', 'idle', 'after_agents'], description: 'When to compact. asap (default): 2 s after your turn ends. idle: when the session is idle. after_agents: when no background agent runs.' } }, required: ['note'] },
    })
    await $.tool.register({ name: 'selfcompact_status', description: 'Check your context: tokens and percent, the next level, the force-compaction line, and a queued compaction if any (two short lines). Pass detail: true for every level, the hints that fired, and the config source. Read-only.', inputSchema: { type: 'object', properties: { detail: { type: 'boolean', description: 'true = full detail (all levels, fired hints)' } } } })
    await $.command.register({ name: 'selfcompact', description: 'Show context use in two short lines; "/selfcompact status all" shows every level; "/selfcompact now <note>" queues a compaction; "/selfcompact levels 40% 180k 80% [force 90%|off]" sets levels for this session', argumentHint: '[status [all] | now <note> | levels <at>... | levels reset]' })
    const job = await getJob($)
    await ev($, 'session.start', { sid: await sessionId($), phase: job?.phase ?? 'none', source: String((e as any).source ?? (e as any).reason ?? '') })
    if (job) {
      queuedMirror = true
      if (job.phase === 'queued') armDeadline($, job)
      let idle = false
      try { idle = (await $.session.info()).state?.status === 'idle' } catch { /* unknown */ }
      if (idle) later($, 0, () => onIdle($))   // a reload while idle raises no idle event
    }
    await firstRun($)
    await projectWarning($)
    await refreshMeter($)   // show the live meter from the first turn, not a blank cell until the first hint check
    return r
  })

  on('tool.run', { tool: 'mcp__selfcompact__self_compact' }, async ($, e) => {
    const text = await queueJob($, String((e as any).note ?? ''), (e as any).when, true)
    return { result: text } as any
  }).catch(() => ({ result: 'self_compact failed inside the mod; use /compact instead.' } as any))

  on('tool.run', { tool: 'mcp__selfcompact__selfcompact_status' }, async ($, e) => {
    try {
      const context = await usageNow($)
      const c = await getCfg($), h = await getHints($), job = await getJob($)
      const tokens = context.tokens ?? 0
      const a = { tokens, window: context.window, levels: resolveLevels(c.levels, context.window), force: c.force, job: job ? { cycle: job.cycle, phase: job.phase, when: job.when } : null }
      const body = (e as any).detail === true ? statusReport({ ...a, fired: h.fired ?? [], now: Date.now() }) + '\n' + settingsLines(c, a.levels, context.window).join('\n') : statusShort(a)
      return { result: (fileErr ? fileErr + '\n' : '') + body } as any
    } catch (err) { return { result: 'selfcompact_status failed: ' + String((err as any)?.message ?? err).slice(0, 120) } as any }
  }).catch(() => ({ result: 'selfcompact_status failed inside the mod.' } as any))

  // Path 1: after a main-agent tool result, the hint rides on the result's context.
  on('tool.run', async ($, e, next) => {
    const r: any = await next(e)
    try {
      staleUsage = false   // a tool ran, so a response (with fresh usage) came before it
      const main = (e as any).agentId === undefined
      const txt = await checkHints($, { main, deliverable: !!r && r.deny === undefined, via: 'tool' })
      const moment = main && r && r.deny === undefined ? await goodMoment($, String((e as any).tool ?? ''), r) : null
      const add = [txt, moment].filter((x): x is string => !!x)
      if (add.length) return { ...r, context: [...(r.context ?? []), ...add] }
    } catch { /* a hint is never worth breaking a tool call */ }
    return r
  }).catch(($, e, next) => next(e))

  // Path 2: every MAIN-agent model request. Covers a stretch without a tool call. The hint is one named user row, appended before the request goes out; a subagent's request never consumes a level.
  on('turn.step', async function* ($, e, next) {
    try {
      if ((e as any).agentId === undefined) {
        lastStepModel = String((e as any).model ?? lastStepModel); const ef = (e as any).effort; lastEffort = ef === undefined ? undefined : String(ef)
        await checkHints($, { main: true, deliverable: !staleUsage, via: 'step', deliver: async txt => { const r: any = await $.session.append({ message: { type: 'user', name: 'selfcompact.hint', content: [{ type: 'text', text: txt }] } }); if (r?.deny) throw new Error('append denied: ' + String(r.deny).slice(0, 80)) } })
      }
    } catch (err) { await ev($, 'hint.step.fail', { msg: String((err as any)?.message ?? err).slice(0, 120) }) }
    return yield* next(e)
  })

    // asap / after_agents trigger: a turn.complete. $.clock.after: never compact inline in the hook; one try per event.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    const agentId = (e as any).agentId
    if (agentId === undefined) userAborted = !!(e as any).isAborted || ((e as any).reason !== undefined && (e as any).reason !== 'answer')
    if (agentId === undefined) { staleUsage = false; locked(() => refreshMeter($)) }
    later($, AFTER_MS, () => onTurnEnd($, agentId))
    return r
  }).catch(($, e, next) => next(e))

  // Idle trigger (when idle, and the second path for the others).
  // later($, 0): never compact inline in the hook.
  on('session.state', async ($, e, next) => {
    const r = await next(e)
    if ((e as any).status === 'idle') later($, 0, () => onIdle($))
    return r
  }).catch(($, e, next) => next(e))

  // /clear, /resume, a rewind: the conversation is swapped. State written with lasts:'transcript' follows the conversation, so only the module's own mirrors are reset here.
  on('session.load', async ($, e, next) => {
    const r: any = await next(e)
    if (!r?.skip) { queuedMirror = false; userAborted = false; staleUsage = false; logSid = ''; later($, 0, async () => { queuedMirror = !!(await getJob($)); await refreshMeter($) }) }
    return r
  }).catch(($, e, next) => next(e))

  // For /compact and engine auto-compaction only (a plugin's own call does not fire this hook, E2).
  on('session.compact', async ($, e, next) => {
    const trig = (e as any).trigger
    if (e.agentId || (trig !== 'manual' && trig !== 'auto')) return next(e)
    const job = await getJob($)
    if (!job || job.phase !== 'queued') {
      // A compaction the person or the engine started, with no job queued: let it run, then bring the meter to the new count.
      const r0: any = await next(e)
      if (!r0?.skip) { staleUsage = true; later($, 0, async () => { await ev($, 'compact.other', { trig, cycle: 0 }); await meterAfterCompact($, r0?.tokensAfter) }) }
      return r0
    }
    const r: any = await next({ ...e, instructions: [e.instructions, BASE, 'Note to self: ' + job.note, NOTE_RULE].filter(Boolean).join('\n') })
    if (!r?.skip) staleUsage = true
    if (!r?.skip) later($, 0, async () => { await ev($, 'compact.other', { trig, cycle: job.cycle }); await wake($, job, undefined, r?.tokensAfter) })
    return r
  }).catch(async ($, e, next) => next(e))

  on('command.run', { command: 'selfcompact' }, async ($, e) => {
    const args = String((e as any).args ?? '').trim().split(/\s+/).filter(Boolean)
    if (args[0] === 'now') return { text: await queueJob($, args.slice(1).join(' ') || '(compact asked by a person)') }
    await getCfg($)   // loads the files first, so a file problem shows on the first answer
    let err = '', full = (args[0] === 'status' && args[1] === 'all') || args[0] === 'all'
    if (fileErr) err = fileErr + '\n'
    if (args[0] === 'levels' && (args[1] === 'off' || args[1] === 'default' || args[1] === 'reset') && args.length === 2) {
      await putLevels($, args[1] === 'off' ? { levels: [], force: null, off: true } : null)   // this session only
      await setHints($, [], (await getHints($)).last)
      err += args[1] === 'off' ? 'Hints and the forced compaction are off for this session. /selfcompact levels default turns them on.\n' : 'This session now uses the settings from your files and the defaults.\n'
    } else if (args[0] === 'levels' && args.length > 1) {
      const p = parseLevelArgs(args.slice(1))
      if (!p || (!p.levels.length && p.force === undefined)) err += 'Could not read that. Use e.g. /selfcompact levels 40% 180k 80% [force 90%|off], /selfcompact levels off, /selfcompact levels default; a level is a number with k, m or %.\n'
      else {
        const old = await getCfg($)
        await putLevels($, { levels: p.levels.length ? p.levels : old.levels, force: p.force === undefined ? old.force : p.force })   // this session only
        await setHints($, [], (await getHints($)).last)
      }
    }
    await refreshMeter($)   // the row above the prompt follows a changed level list at once
    const context = await usageNow($)
    const meta = await getMeta($)
    const c = await getCfg($), rs = resolveLevels(c.levels, context.window)
    const list = rs.map(l => `${l.name} ${l.at.endsWith('%') ? `${l.at} = ${fmt(l.tokens)}` : `${fmt(l.tokens)} = ${l.pct}%`}`).join(', ')
    if (c.off) return { text: `${err}selfcompact: hints off for this session; context ${fmt(context.tokens ?? 0)}/${fmt(context.window)}; cycles: ${meta.cycle}` }
    const job = await getJob($)
    if (full) return { text: `${err}${statusReport({ tokens: context.tokens ?? 0, window: context.window, levels: rs, fired: (await getHints($)).fired ?? [], force: c.force, job: job ? { cycle: job.cycle, phase: job.phase, when: job.when } : null, now: Date.now() })}\nCycles: ${meta.cycle}\n${settingsLines(c, rs, context.window).join('\n')}` }
    return { text: `${err}${status(rs, context.tokens ?? 0, context.window, c.force)}` + (args[0] === 'levels' ? `\nLevels: ${list}` : '') }
  }).catch(() => ({ text: 'selfcompact: the command failed inside the mod' } as any))
}
