// Pure level logic and the hint wording: no imports, so tools/levels-table.ts can run it without Claude Code.
export const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)
export const DEFAULT_LEVELS = ['27%', '34%', '42%', '50%', '55%', '60%', '65%', '70%', '78%', '80%', '82%', '84%', '86%', '90%']   // the one place to change the defaults
export const DEFAULT_HARD = '90%'   // past this the mod forces a compact itself; /selfcompact levels ... hard off|<x>
export type LevelIn = { name?: string; at: string; text?: string }
export type RLevel = { name: string; at: string; tokens: number; pct: number; words: string; band: 'soft' | 'firm' | 'urgent'; text?: string }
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
// Band by ABSOLUTE context fill, not level rank (the hints must pressure earlier; with 14 levels the old floor(i*3/n) rank-thirds left 27-55% all 'soft'). soft < 40%, firm 40-70%, urgent >= 70%. A token level is banded by its resolved pct too.
export function bandForPct(pct: number): 'soft' | 'firm' | 'urgent' {
  return pct >= 70 ? 'urgent' : pct >= 40 ? 'firm' : 'soft'
}
// Hint wording by band (more enticing, still honest). soft = light nudge; firm = recommend now and name the cost of waiting; urgent = strongly urge, say how close the forced compaction is (only when a hard line is set).
export const HOW = 'To compact, call the self_compact tool with a note to yourself (goal, done, next step, open risks).'
export function softText(head: string): string {
  return `${head} There is still room. This is a hint, not a rule. Weigh it against your current work: name what you are doing now and what a compact now would lose (for example a test run in the middle, output you still need). Ask yourself: is a yes-or-no choice right here, or does the work decide the moment? ${HOW} Otherwise carry on.`
}
export function firmText(head: string): string {
  return `${head} I recommend compacting now, at your next natural pause. Waiting costs you: a compaction forced later interrupts your work at a moment you do not choose, and a bigger context makes a bigger summary that loses more detail. It is still a hint: weigh it against your current work, and if you are mid-step (a test run, output you still need), finish that step first, then compact. ${HOW}`
}
export function urgentText(head: string, tokens: number, hardTok: number): string {
  const close = Number.isFinite(hardTok) && hardTok > tokens ? `The forced-compaction line is ${fmt(hardTok - tokens)} tokens away (at ${fmt(hardTok)}); past it the mod compacts for you with an automatic note, and that loses more than a note you write.` : Number.isFinite(hardTok) ? 'You are at the forced-compaction line: the mod compacts for you at the end of this turn with an automatic note.' : 'No forced compaction is set, but the window is nearly full and every step makes the summary bigger.'
  return `${head} I strongly urge you to compact now. ${close} It is still a hint: only a step that would be lost (a test run in the middle, output you still need) is a reason to wait, and then only until that step ends. ${HOW}`
}
export function hintText(l: RLevel, tokens: number, window: number, hardTok = NaN): string {
  const pct = window ? Math.round((tokens * 100) / window) : 0
  const head = `[selfcompact hint: ${l.name}] Context ${fmt(tokens)} of ${fmt(window)} (${pct}%).`
  if (l.text) return `${head} ${l.text}`
  return l.band === 'urgent' ? urgentText(head, tokens, hardTok) : l.band === 'firm' ? firmText(head) : softText(head)
}

// Resolve against the window, drop levels that cannot be resolved (percent with an unknown window), sort ascending, name by rank unless named.
export function resolveLevels(levels: LevelIn[], window: number): RLevel[] {
  const rs = levels.map(l => ({ l, tokens: atTokens(l.at, window) })).filter(x => Number.isFinite(x.tokens) && x.tokens > 0).sort((a, b) => a.tokens - b.tokens)
  return rs.map((x, i) => { const pct = window > 0 ? Math.round(x.tokens * 100 / window) : 0; return { name: x.l.name || `level ${i + 1}`, at: x.l.at, tokens: x.tokens, pct, words: wordsFor(i, rs.length), band: bandForPct(pct), ...(x.l.text ? { text: x.l.text } : {}) } })
}
// The README table: every default level and the exact hint text sent at it, built from the constants above (1M window as the example).
export function levelsTable(window = 1_000_000): string {
  const hardTok = atTokens(DEFAULT_HARD, window)
  const rs = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), window)
  const rows = rs.map(l => `| ${l.name} | ${l.at} | ${l.band} | ${hintText(l, l.tokens, window, hardTok).replace(/\|/g, '\\|')} |`)
  return ['| Level | At | Band | Hint text sent (1M window, hard line ' + DEFAULT_HARD + ') |', '|---|---|---|---|', ...rows].join('\n')
}
