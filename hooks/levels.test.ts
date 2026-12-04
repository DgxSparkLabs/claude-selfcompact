import { test, expect } from 'claude-code/testing'
import { DEFAULT_LEVELS, DEFAULT_HARD, wordsFor, shouldForce, FORCED_NOTE, statusReport, parseAt, atTokens, resolveLevels, crossing, parseLevelArgs, nextText } from './register'

const W = 1_000_000
test('parseAt accepts k, m, %, plain; rejects junk', async () => {
  expect(parseAt('180k')).toBe('180k'); expect(parseAt('180K')).toBe('180k'); expect(parseAt('180000')).toBe('180000')
  expect(parseAt('60%')).toBe('60%'); expect(parseAt('1.5m')).toBe('1.5m')
  for (const bad of ['', 'x', '0', '0%', '101%', '-5', '60 %', '%']) expect(parseAt(bad)).toBe(null)
})
test('atTokens resolves percent against the window', async () => {
  expect(atTokens('60%', W)).toBe(600_000); expect(atTokens('60%', 200_000)).toBe(120_000)
  expect(atTokens('180k', W)).toBe(180_000); expect(atTokens('180000', W)).toBe(180_000); expect(atTokens('1.5m', W)).toBe(1_500_000)
  expect(Number.isNaN(atTokens('60%', 0))).toBe(true)
})
test('resolveLevels: mixed, sorted ascending, ranked names and words', async () => {
  const r = resolveLevels([{ at: '80%' }, { at: '40%' }, { at: '180k' }], W)
  expect(r.map(x => x.at)).toEqual(['180k', '40%', '80%'])
  expect(r.map(x => x.name)).toEqual(['level 1', 'level 2', 'level 3'])
  expect(r.map(x => x.pct)).toEqual([18, 40, 80])
  expect(r[0]!.words).toContain('still room'); expect(r[1]!.words).toContain('soon is likely better'); expect(r[2]!.words).toContain('compact now unless')
})
test('resolveLevels: window change re-sorts; named kept; unknown window drops percents', async () => {
  const lv = [{ name: 'early', at: '40%' }, { at: '180k' }]
  expect(resolveLevels(lv, W).map(x => x.at)).toEqual(['180k', '40%'])
  expect(resolveLevels(lv, 200_000).map(x => x.at)).toEqual(['40%', '180k'])
  expect(resolveLevels(lv, 200_000)[0]!.name).toBe('early')
  expect(resolveLevels(lv, 0).map(x => x.at)).toEqual(['180k'])
  expect(resolveLevels([{ at: '50%' }], W)[0]!.words).toContain('soon is likely better')   // one level: middle words
  expect(resolveLevels([], W)).toEqual([])
})
test('crossing: highest uncrossed fires once, marks lower ones', async () => {
  const rs = resolveLevels([{ at: '40%' }, { at: '60%' }, { at: '80%' }], W)
  let x = crossing(rs, 100_000, []); expect(x.fire).toBe(null)
  x = crossing(rs, 650_000, []); expect(x.fire!.at).toBe('60%'); expect(x.crossed.sort()).toEqual(['40%', '60%'])
  x = crossing(rs, 700_000, x.crossed); expect(x.fire).toBe(null)
  x = crossing(rs, 850_000, x.crossed); expect(x.fire!.at).toBe('80%')
  x = crossing(rs, 900_000, x.crossed); expect(x.fire).toBe(null)
  x = crossing(rs, 450_000, ['40%']); expect(x.fire).toBe(null)
})
test('parseLevelArgs: mix, names, hard, errors', async () => {
  expect(parseLevelArgs(['40%', '180k', '80%'])).toEqual({ levels: [{ at: '40%' }, { at: '180k' }, { at: '80%' }], hard: undefined })
  expect(parseLevelArgs(['early=40%', '180k', 'hard', '90%'])).toEqual({ levels: [{ name: 'early', at: '40%' }, { at: '180k' }], hard: '90%' })
  expect(parseLevelArgs(['hard', 'off'])).toEqual({ levels: [], hard: null })
  expect(parseLevelArgs(['40%', 'nope'])).toBe(null); expect(parseLevelArgs(['hard', 'x'])).toBe(null)
})
test('nextText: percent shows tokens, tokens shows at, past all', async () => {
  const rs = resolveLevels([{ at: '40%' }, { at: '60%' }, { at: '700k' }], W)
  expect(nextText(rs, 182_000)).toBe('next: level 1 at 40% (400k)')
  expect(nextText(rs, 450_000)).toBe('next: level 2 at 60% (600k)')
  expect(nextText(rs, 650_000)).toBe('next: level 3 at 700k')
  expect(nextText(rs, 900_000)).toBe('past all hints')
})
test('defaults: the 14 levels and hard 90%', async () => {
  expect(DEFAULT_LEVELS.join(' ')).toBe('27% 34% 42% 50% 55% 60% 65% 70% 78% 80% 82% 84% 86% 90%')
  expect(DEFAULT_HARD).toBe('90%')
  const r = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  expect(r.length).toBe(14); expect(r[13]!.name).toBe('level 14'); expect(r[0]!.tokens).toBe(270_000)
})
test('words rise in thirds across 14 levels', async () => {
  const w = Array.from({ length: 14 }, (_, i) => wordsFor(i, 14))
  expect(new Set(w).size).toBe(3)
  expect(w[0]).toContain('still room'); expect(w[4]).toContain('still room')
  expect(w[5]).toContain('soon is likely better'); expect(w[9]).toContain('soon is likely better')
  expect(w[10]).toContain('compact now'); expect(w[13]).toContain('compact now')
})
test('shouldForce: past hard, no job, not yet forced; off/unknown never', async () => {
  expect(shouldForce(900_000, 900_000, false, false)).toBe(true)
  expect(shouldForce(899_999, 900_000, false, false)).toBe(false)
  expect(shouldForce(950_000, 900_000, true, false)).toBe(false)   // agent queued its own
  expect(shouldForce(950_000, 900_000, false, true)).toBe(false)   // once per crossing
  expect(shouldForce(950_000, NaN, false, false)).toBe(false)      // hard off / unresolved
  expect(FORCED_NOTE).toContain('forced at the hard line: write your own note next time')
})
test('statusReport lists tokens, levels, fired, next, hard, job', async () => {
  const levels = resolveLevels([{ at: '27%' }, { at: '50%' }, { at: '90%' }], W)
  const t = Date.UTC(2026, 11, 4, 5, 14, 9)
  const txt = statusReport({ tokens: 300_000, window: W, levels, fired: [{ name: 'level 1', at: '27%', tokens: 280_000, pct: 28, t }], hard: '90%', job: { cycle: 2, phase: 'queued', when: 'asap' }, now: t })
  expect(txt).toContain('Context: 300000 of 1000000 tokens (30%).')
  expect(txt).toContain('level 1 27% = 270000 tokens'); expect(txt).toContain('level 3 90% = 900000 tokens')
  expect(txt).toContain('level 1 at 05:14:09Z, 280000 tokens (28%)')
  expect(txt).toContain('Next level: level 2 at 50% = 500000 tokens.')
  expect(txt).toContain('Hard limit: 90% = 900000 tokens'); expect(txt).toContain('Queued job: cycle 2, phase queued, when asap.')
  const none = statusReport({ tokens: 950_000, window: W, levels, fired: [], hard: null, job: null, now: t })
  expect(none).toContain('Hints fired: none yet.'); expect(none).toContain('Next level: none'); expect(none).toContain('Hard limit: off.'); expect(none).toContain('Queued job: none.')
})
