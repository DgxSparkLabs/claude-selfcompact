import { test, expect } from 'claude-code/testing'
import { DEFAULT_LEVELS, DEFAULT_HARD, wordsFor, shouldForce, FORCED_NOTE, statusReport, parseAt, atTokens, resolveLevels, crossing, parseLevelArgs, nextText, firmFrom, meterView, wakeText, evalHints, resolveCfg, softText, firmText, urgentText, hintText, parseFileCfg, statusShort, sessionOverride } from './register'
import { globMatch, resolveFiles, MAX_LEVELS } from './config'
import type { Loaded } from './config'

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
test('defaults: the 10 levels and hard 60%', async () => {
  expect(DEFAULT_LEVELS.join(' ')).toBe('25% 32% 38% 43% 47% 50% 52% 54% 56% 58%')
  expect(DEFAULT_HARD).toBe('60%')
  const r = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  expect(r.length).toBe(10); expect(r[9]!.name).toBe('level 10'); expect(r[0]!.tokens).toBe(250_000)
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

test('firmFrom: first level of the firm third', async () => {
  expect(firmFrom(0)).toBe(-1); expect(firmFrom(1)).toBe(0); expect(firmFrom(3)).toBe(1); expect(firmFrom(14)).toBe(5); expect(firmFrom(2)).toBe(1)
})
test('meterView: text, next level, tone dim -> warn -> urgent by absolute fill, queued, no levels', async () => {
  const rs = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  expect(meterView(rs, 260_000, W, false)).toEqual({ text: 'selfcompact · context 260k/1000k (26%) · next hint: level 2 at 32% (320k)', tone: 'dim' })   // 26% < 27% = dim
    expect(meterView(rs, 270_000, W, false).tone).toBe('warn')                                       // 27% opens the firm band
  expect(meterView(rs, 460_000, W, false).tone).toBe('warn')                                       // 46% still firm
  expect(meterView(rs, 470_000, W, false).tone).toBe('urgent')                                     // 47% opens the urgent band
  expect(meterView(rs, 590_000, W, true)).toEqual({ text: 'selfcompact · context 590k/1000k (59%) · no more hints · compact queued', tone: 'urgent' })
  expect(meterView([], 100_000, W, false)).toEqual({ text: 'selfcompact · context 100k/1000k (10%)', tone: 'dim' })
  expect(meterView(rs, 10, 0, false).text).toContain('(0%)')
  const d = meterView(rs, 190_000, W, true, '60%').text   // the descriptive line: tokens/window, percent, next level with tokens, hard, queued
  for (const part of ['190k/1000k', '(19%)', 'selfcompact', 'next hint: level 1 at 25% (250k)', 'forced compact at 600k', 'compact queued']) expect(d).toContain(part)
})
test('wakeText: note word for word, seconds only when known', async () => {
  const a = wakeText(2, 'the note', 12.4)
  expect(a).toContain('[selfcompact wake, cycle 2]'); expect(a).toContain('The compaction took 12 s.'); expect(a).toContain('word for word: the note')
  expect(wakeText(2, 'n')).not.toContain('took'); expect(wakeText(2, 'n', NaN)).not.toContain('took')
})
test('evalHints: fires once, no double fire from a second path, subagent state untouched, reset after compaction', async () => {
  const rs = resolveLevels([{ at: '40%' }, { at: '60%' }, { at: '80%' }], W)
  let d = evalHints(rs, 450_000, { crossed: [], last: 0 }, NaN)
  expect(d.fire!.at).toBe('40%'); expect(d.nextCrossed).toEqual(['40%'])
  d = evalHints(rs, 460_000, { crossed: d.nextCrossed, last: 450_000 }, NaN)   // the second path sees the same crossed set
  expect(d.fire).toBe(null)
  d = evalHints(rs, 100_000, { crossed: ['40%'], last: 460_000 }, NaN)        // compaction: below 70% of last = reset
  expect(d.reset).toBe(true); expect(d.crossed).toEqual([])
  d = evalHints(rs, 950_000, { crossed: ['40%', '60%', '80%'], last: 900_000 }, 900_000)
  expect(d.fire).toBe(null); expect(d.wantHard).toBe(true)
  d = evalHints(rs, 950_000, { crossed: ['40%', '60%', '80%'], last: 900_000, hardHinted: true }, 900_000)
  expect(d.wantHard).toBe(false)
})

test('resolveCfg: session setting > userConfig > defaults; off; default', async () => {
  const dflt = DEFAULT_LEVELS.map(at => ({ at }))
  expect(resolveCfg(null, {})).toEqual({ levels: dflt, hard: '60%', off: false })
  expect(resolveCfg(null, { levels: '40% 180k', hard: 'off' })).toEqual({ levels: [{ at: '40%' }, { at: '180k' }], hard: null, off: false })
  expect(resolveCfg(null, { levels: 'junk', hard: 'x' })).toEqual({ levels: dflt, hard: '60%', off: false })
  expect(resolveCfg({ levels: [{ at: '1%' }] }, { levels: '40%' })).toEqual({ levels: [{ at: '1%' }], hard: '60%', off: false })   // one session's levels never touch another: the other passes null
  expect(resolveCfg({ levels: [{ at: '1%' }], hard: null }, {}).hard).toBe(null)
  expect(resolveCfg({ levels: [], hard: null, off: true }, { levels: '40%' }).off).toBe(true)
  expect(resolveCfg(null, { hints: false })).toEqual({ levels: [], hard: null, off: true })
  expect(resolveCfg({ levels: [{ at: '2%' }] }, { hints: false }).off).toBe(false)   // a session's own levels win over the global off
  expect(resolveCfg(null, { levels: '40%' }).levels).toEqual([{ at: '40%' }])
})
test('evalHints: a changed window starts the crossed set over', async () => {
  const rs = resolveLevels([{ at: '10%' }, { at: '20%' }], 1_000_000)
  const d = evalHints(rs, 250_000, { crossed: ['10%', '20%'], last: 250_000, win: 200_000 }, NaN, 1_000_000)
  expect(d.reset).toBe(true); expect(d.crossed).toEqual([]); expect(d.fire!.at).toBe('20%')
  const e = evalHints(rs, 250_000, { crossed: ['10%', '20%'], last: 250_000, win: 1_000_000 }, NaN, 1_000_000)
  expect(e.reset).toBe(false); expect(e.fire).toBe(null)
})

test('hint wording by band: soft nudge, firm recommends and names the cost, urgent urges and names the forced line; all stay hints', async () => {
  const rs = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  // bands follow absolute fill: soft < 27%, firm 27-47%, urgent >= 47% (levels 25 32 38 43 47 50 52 54 56 58)
  expect(rs[0]!.band).toBe('soft'); expect(rs[1]!.band).toBe('firm')          // 25%
  expect(rs[3]!.band).toBe('firm')          // 32% .. 43%
  expect(rs[4]!.band).toBe('urgent'); expect(rs[9]!.band).toBe('urgent')     // 47% .. 58%
  expect(resolveLevels([{ at: '40%' }], W)[0]!.band).toBe('firm')
  const soft = hintText(rs[0]!, 250_000, W, 600_000), firm = hintText(rs[2]!, 380_000, W, 600_000), urg = hintText(rs[9]!, 580_000, W, 600_000)
  expect(soft).toContain('still room'); expect(soft).toContain('not a rule'); expect(soft).not.toContain('recommend'); expect(soft).not.toContain('forced')
  expect(firm).toContain('I recommend compacting now'); expect(firm).toContain('forced later interrupts your work'); expect(firm).toContain('bigger summary that loses more detail')
  expect(firm).toContain('weigh it against your current work'); expect(firm).not.toContain('strongly')
  expect(urg).toContain('I strongly urge you to compact now'); expect(urg).toContain('20k tokens away (at 600k)'); expect(urg).toContain('still a hint')
  for (const x of [soft, firm, urg]) expect(x).toContain('self_compact')
  expect(urgentText('H', 950_000, 900_000)).toContain('at the forced-compaction line')
  expect(urgentText('H', 950_000, NaN)).toContain('No forced compaction is set')   // honest when the hard line is off
  expect(urgentText('H', 950_000, NaN)).not.toContain('tokens away')
  expect(firmText('H').length).toBeLessThan(700); expect(urgentText('H', 1, 2).length).toBeLessThan(700)
})

test('parseFileCfg: levels as text or objects, per-level text, hard off, errors are one line', async () => {
  const ok = parseFileCfg('{"levels": ["180k", {"at": "60%", "name": "mid", "text": " Compact now. "}, 90], "hard": "off"}')
  expect(ok.error).toBeUndefined()
  expect(ok.cfg).toEqual({ levels: [{ at: '180k' }, { at: '60%', name: 'mid', text: 'Compact now.' }, { at: '90' }], hard: null })
  expect(parseFileCfg('{"hard": "800k"}').cfg).toEqual({ hard: '800k' })
  expect(parseFileCfg('{"hard": false}').cfg).toEqual({ hard: null })
  expect(parseFileCfg('{}').cfg).toEqual({})
  for (const bad of ['{nope', '[]', '{"levels": "40%"}', '{"levels": ["x"]}', '{"levels": [{"text": "a"}]}', '{"levels": [{"at": "40%", "text": 3}]}', '{"hard": "soon"}']) {
    const r = parseFileCfg(bad); expect(typeof r.error).toBe('string'); expect(r.error!.includes('\n')).toBe(false); expect(r.cfg).toBeUndefined()
  }
})
test('resolveCfg: session > file > userConfig > defaults', async () => {
  const file = { levels: [{ at: '10%', text: 'x' }], hard: null as string | null }
  expect(resolveCfg(null, { levels: '40%', hard: '80%' }, file)).toEqual({ levels: [{ at: '10%', text: 'x' }], hard: null, off: false })
  expect(resolveCfg({ levels: [{ at: '1%' }] }, {}, file)).toEqual({ levels: [{ at: '1%' }], hard: null, off: false })
  expect(resolveCfg(null, { levels: '40%', hard: '80%' }, { hard: '70%' })).toEqual({ levels: [{ at: '40%' }], hard: '70%', off: false })
  expect(resolveCfg(null, {}, null).levels.length).toBe(DEFAULT_LEVELS.length)
  expect(resolveCfg(null, { hints: false }, file).off).toBe(false)   // a file with levels wins over hints:false
})
test('per-level text replaces the band text; the head line stays', async () => {
  const rs = resolveLevels([{ at: '50%', text: 'Wrap up and compact.' }, { at: '80%' }], W)
  const t = hintText(rs[0]!, 500_000, W, 900_000)
  expect(t).toBe('[selfcompact hint: level 1] Context 500k of 1000k (50%). Wrap up and compact.')
  expect(hintText(rs[1]!, 800_000, W, 900_000)).toContain('strongly urge')
})
test('statusShort: two lines, no fired list, queued job only when there is one', async () => {
  const rs = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  const a = statusShort({ tokens: 300_000, window: W, levels: rs, hard: '90%', job: null })
  expect(a.split('\n').length).toBe(2); expect(a).toContain('300k of 1000k tokens (30%)'); expect(a).toContain('Next level: 32%'); expect(a).toContain('Hard limit: 90% = 900k.'); expect(a).not.toContain('Queued')
  expect(statusShort({ tokens: 300_000, window: W, levels: rs, hard: null, job: { cycle: 2, phase: 'queued' } })).toContain('Hard limit: off.\nQueued job: cycle 2, phase queued, when asap.')
  expect(statusShort({ tokens: 990_000, window: W, levels: rs, hard: null, job: null })).toContain('No level ahead.')
})

test('parseFileCfg: models and effort blocks, unknown keys with a suggestion, caps', async () => {
  const ok = parseFileCfg('{"levels": ["30%"], "models": {"a/*": {"levels": ["10%"], "hard": "70%"}}, "effort": {"high": {"hard": "off"}}}')
  expect(ok.error).toBeUndefined()
  expect(ok.cfg!.models).toEqual([['a/*', { levels: [{ at: '10%' }], hard: '70%' }]]); expect(ok.cfg!.effort).toEqual({ high: { hard: null } })
  const u = parseFileCfg('{"level": ["30%"], "models": {"x": {"hardd": "70%"}}, "levels": [{"at": "30%", "txt": "a"}]}')
  expect(u.error).toBeUndefined()
  expect(u.cfg!.unknown).toEqual(["unknown key 'level' (did you mean levels?)", "level 1: unknown key 'txt' (did you mean text?)", `models "x": unknown key 'hardd' (did you mean hard?)`])
  expect(parseFileCfg('{"foo": 1}').cfg!.unknown).toEqual(["unknown key 'foo'"])
  const many = JSON.stringify({ levels: Array.from({ length: MAX_LEVELS + 1 }, (_, i) => `${i + 5}%`) })
  expect(parseFileCfg(many).error).toContain('at most 20 levels')
  expect(parseFileCfg(JSON.stringify({ levels: Array.from({ length: MAX_LEVELS }, (_, i) => `${i + 5}%`) })).error).toBeUndefined()
  expect(parseFileCfg('{"levels": ["30%", "30.5%"]}').error).toContain('less than 1% apart')
  expect(parseFileCfg('{"levels": ["30%", "30%"]}').error).toContain('less than 1% apart')
  expect(parseFileCfg('{"levels": ["30%", "180k", "31%"]}').error).toBeUndefined()
  expect(parseFileCfg('{"models": {"a": {"levels": ["1%", "1%"]}}}').error).toContain('models "a"')
  expect(parseFileCfg('{"models": []}').error).toContain('"models" must be an object')
})
test('globMatch: only * and ?, whole id, case matters', async () => {
  expect(globMatch('gw/small-*', 'gw/small-fast-7')).toBe(true); expect(globMatch('gw/small-*', 'gw/big')).toBe(false)
  expect(globMatch('a?c', 'abc')).toBe(true); expect(globMatch('a?c', 'abbc')).toBe(false)
  expect(globMatch('gpt', 'gpt-4')).toBe(false)   // no implicit prefix match: write gpt*
  expect(globMatch('Model.1', 'model.1')).toBe(false); expect(globMatch('m.1', 'mx1')).toBe(false)
})
const L = (scope: Loaded['scope'], cfg: any): Loaded => ({ scope, label: scope + ' file', path: '/p/' + scope, cfg })
test('resolveFiles: merge scopes first, then the model block, then the effort block', async () => {
  const user = L('user', { levels: [{ at: '30%' }], hard: '90%', models: [['m/*', { levels: [{ at: '11%' }] }]] })
  const project = L('project', { levels: [{ at: '35%' }], hard: '80%' })
  // the user's model block still applies on top of the project's top-level levels (models are picked after the merge)
  let r = resolveFiles([user, project], ['m/x'])
  expect(r.levels).toEqual([{ at: '11%' }]); expect(r.hard).toBe('80%'); expect(r.sources.levels).toContain('models "m/*" in user file')
  r = resolveFiles([user, project], ['other'])
  expect(r.levels).toEqual([{ at: '35%' }]); expect(r.sources.levels).toBe('project file'); expect(r.sources.hard).toBe('project file'); expect(r.model).toBeUndefined()
  // the same pattern in a nearer scope wins
  const local = L('local', { models: [['m/*', { levels: [{ at: '22%' }] }]] })
  expect(resolveFiles([user, project, local], ['m/x']).levels).toEqual([{ at: '22%' }])
  // first matching pattern in order wins; the nearer scope's patterns come first
  const a = L('project', { models: [['m/x*', { hard: '50%' }], ['m/*', { hard: '55%' }]] })
  expect(resolveFiles([a], ['m/xy']).hard).toBe('50%')
  // either reported id can match
  expect(resolveFiles([user], ['', 'm/last']).model).toBe('m/*'); expect(resolveFiles([user], ['', '']).model).toBeUndefined()
})
test('resolveFiles: effort block after the model block; free-form keys; absent effort matches nothing', async () => {
  const f = L('user', { levels: [{ at: '30%' }], models: [['m*', { levels: [{ at: '20%' }], hard: '70%' }]], effort: { high: { levels: [{ at: '10%' }] }, '3': { hard: '40%' }, 'ultra-x': { hard: null } } })
  let r = resolveFiles([f], ['m1'], 'high')
  expect(r.levels).toEqual([{ at: '10%' }]); expect(r.hard).toBe('70%'); expect(r.effort).toBe('high')   // model, then effort on top
  expect(resolveFiles([f], ['m1'], undefined).levels).toEqual([{ at: '20%' }])
  expect(resolveFiles([f], ['zz'], '3').hard).toBe('40%')            // a numeric effort is matched as text
  expect(resolveFiles([f], ['zz'], 'ultra-x').hard).toBe(null)       // any provider's effort name
  expect(resolveFiles([f], ['zz'], 'low').effort).toBeUndefined()
})
test('resolveCfg: an empty levels list in a file means no hints, and the hard line stays; session override flag', async () => {
  expect(resolveCfg(null, {}, { levels: [] })).toEqual({ levels: [], hard: '60%', off: false })
  expect(resolveCfg(null, { hints: false }, { levels: [] }).off).toBe(false)
  expect(resolveCfg(null, {}, { levels: [], hard: null })).toEqual({ levels: [], hard: null, off: false })
  expect(sessionOverride(null)).toBe(false); expect(sessionOverride({ levels: [{ at: '1%' }] })).toBe(true); expect(sessionOverride({ levels: [], hard: null })).toBe(true); expect(sessionOverride({ levels: [], hard: null, off: true })).toBe(false)
})
