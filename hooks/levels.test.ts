import { test, expect } from 'claude-code/testing'
import { DEFAULT_LEVELS, DEFAULT_FORCE, shouldForce, FORCED_NOTE, statusReport, parseAt, atTokens, resolveLevels, crossing, parseLevelArgs, nextText, meterView, wakeText, evalHints, resolveCfg, softText, firmText, urgentText, hintText, parseFileCfg, statusShort, sessionOverride, applyTexts, modelIds, readOptions } from './register'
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
test('resolveLevels: mixed, sorted ascending, ranked names', async () => {
  const r = resolveLevels([{ at: '80%' }, { at: '40%' }, { at: '180k' }], W)
  expect(r.map(x => x.at)).toEqual(['180k', '40%', '80%'])
  expect(r.map(x => x.name)).toEqual(['level 1', 'level 2', 'level 3'])
  expect(r.map(x => x.pct)).toEqual([18, 40, 80])
})
test('resolveLevels: window change re-sorts; named kept; unknown window drops percents', async () => {
  const lv = [{ name: 'early', at: '40%' }, { at: '180k' }]
  expect(resolveLevels(lv, W).map(x => x.at)).toEqual(['180k', '40%'])
  expect(resolveLevels(lv, 200_000).map(x => x.at)).toEqual(['40%', '180k'])
  expect(resolveLevels(lv, 200_000)[0]!.name).toBe('early')
  expect(resolveLevels(lv, 0).map(x => x.at)).toEqual(['180k'])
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
test('parseLevelArgs: mix, names, force, errors', async () => {
  expect(parseLevelArgs(['40%', '180k', '80%'])).toEqual({ levels: [{ at: '40%' }, { at: '180k' }, { at: '80%' }], force: undefined })
  expect(parseLevelArgs(['early=40%', '180k', 'force', '90%'])).toEqual({ levels: [{ name: 'early', at: '40%' }, { at: '180k' }], force: '90%' })
  expect(parseLevelArgs(['force', 'off'])).toEqual({ levels: [], force: null })
  expect(parseLevelArgs(['40%', 'nope'])).toBe(null); expect(parseLevelArgs(['force', 'x'])).toBe(null)
})
test('nextText: percent shows tokens, tokens shows at, past all', async () => {
  const rs = resolveLevels([{ at: '40%' }, { at: '60%' }, { at: '700k' }], W)
  expect(nextText(rs, 182_000)).toBe('next: level 1 at 40% (400k)')
  expect(nextText(rs, 450_000)).toBe('next: level 2 at 60% (600k)')
  expect(nextText(rs, 650_000)).toBe('next: level 3 at 700k')
  expect(nextText(rs, 900_000)).toBe('past all hints')
})
test('defaults: the 10 levels and force 60%', async () => {
  expect(DEFAULT_LEVELS.join(' ')).toBe('25% 32% 38% 43% 47% 50% 52% 54% 56% 58%')
  expect(DEFAULT_FORCE).toBe('60%')
  const r = resolveLevels(DEFAULT_LEVELS.map(at => ({ at })), W)
  expect(r.length).toBe(10); expect(r[9]!.name).toBe('level 10'); expect(r[0]!.tokens).toBe(250_000)
})
test('shouldForce: past force, no job, not yet forced; off/unknown never', async () => {
  expect(shouldForce(900_000, 900_000, false, false)).toBe(true)
  expect(shouldForce(899_999, 900_000, false, false)).toBe(false)
  expect(shouldForce(950_000, 900_000, true, false)).toBe(false)   // agent queued its own
  expect(shouldForce(950_000, 900_000, false, true)).toBe(false)   // once per crossing
  expect(shouldForce(950_000, NaN, false, false)).toBe(false)      // force off / unresolved
  expect(FORCED_NOTE).toContain('forced at the forced-compaction line: write your own note next time')
})
test('statusReport lists tokens, levels, fired, next, force, job', async () => {
  const levels = resolveLevels([{ at: '27%' }, { at: '50%' }, { at: '90%' }], W)
  const t = Date.UTC(2026, 11, 4, 5, 14, 9)
  const txt = statusReport({ tokens: 300_000, window: W, levels, fired: [{ name: 'level 1', at: '27%', tokens: 280_000, pct: 28, t }], force: '90%', job: { cycle: 2, phase: 'queued', when: 'asap' }, now: t })
  expect(txt).toContain('Context: 300000 of 1000000 tokens (30%).')
  expect(txt).toContain('level 1 27% = 270000 tokens'); expect(txt).toContain('level 3 90% = 900000 tokens')
  expect(txt).toContain('level 1 at 05:14:09Z, 280000 tokens (28%)')
  expect(txt).toContain('Next level: level 2 at 50% = 500000 tokens.')
  expect(txt).toContain('Force compaction at: 90% = 900000 tokens'); expect(txt).toContain('Queued job: cycle 2, phase queued, when asap.')
  const none = statusReport({ tokens: 950_000, window: W, levels, fired: [], force: null, job: null, now: t })
  expect(none).toContain('Hints fired: none yet.'); expect(none).toContain('Next level: none'); expect(none).toContain('Force compaction at: off.'); expect(none).toContain('Queued job: none.')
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
  const d = meterView(rs, 190_000, W, true, '60%').text   // the descriptive line: tokens/window, percent, next level with tokens, force, queued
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
  expect(d.fire).toBe(null); expect(d.wantForce).toBe(true)
  d = evalHints(rs, 950_000, { crossed: ['40%', '60%', '80%'], last: 900_000, forceHinted: true }, 900_000)
  expect(d.wantForce).toBe(false)
})

test('resolveCfg: session setting > userConfig > defaults; off; default', async () => {
  const dflt = DEFAULT_LEVELS.map(at => ({ at }))
  expect(resolveCfg(null, {})).toEqual({ levels: dflt, force: '60%', off: false })
  expect(resolveCfg(null, { levels: '40% 180k', force: 'off' })).toEqual({ levels: [{ at: '40%' }, { at: '180k' }], force: null, off: false })
  expect(resolveCfg(null, { levels: 'junk', force: 'x' })).toEqual({ levels: dflt, force: '60%', off: false })
  expect(resolveCfg({ levels: [{ at: '1%' }] }, { levels: '40%' })).toEqual({ levels: [{ at: '1%' }], force: '60%', off: false })   // one session's levels never touch another: the other passes null
  expect(resolveCfg({ levels: [{ at: '1%' }], force: null }, {}).force).toBe(null)
  expect(resolveCfg({ levels: [], force: null, off: true }, { levels: '40%' }).off).toBe(true)
  expect(resolveCfg(null, { hints: false })).toEqual({ levels: [], force: null, off: true })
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
  expect(urgentText('H', 950_000, NaN)).toContain('No forced compaction is set')   // honest when the force line is off
  expect(urgentText('H', 950_000, NaN)).not.toContain('tokens away')
  expect(firmText('H').length).toBeLessThan(700); expect(urgentText('H', 1, 2).length).toBeLessThan(700)
})

test('parseFileCfg: levels as text or objects, texts per level, force off, errors are one line', async () => {
  const ok = parseFileCfg('{"levels": ["180k", {"at": "60%", "name": "mid"}, 90], "texts": {"60%": " Compact now. ", "180K": "Early."}, "forceCompactionAt": "off"}')
  expect(ok.error).toBeUndefined()
  expect(ok.cfg).toEqual({ levels: [{ at: '180k' }, { at: '60%', name: 'mid' }, { at: '90' }], force: null, texts: { '60%': 'Compact now.', '180k': 'Early.' } })
  expect(parseFileCfg('{"forceCompactionAt": "800k"}').cfg).toEqual({ force: '800k' })
  expect(parseFileCfg('{"forceCompactionAt": false}').cfg).toEqual({ force: null })
  expect(parseFileCfg('{}').cfg).toEqual({})
  for (const bad of ['{nope', '[]', '{"levels": "40%"}', '{"levels": ["x"]}', '{"levels": [{"name": "a"}]}', '{"levels": [{"at": "40%", "name": 3}]}', '{"forceCompactionAt": "soon"}', '{"texts": []}', '{"texts": {"40%": 3}}']) {
    const r = parseFileCfg(bad); expect(typeof r.error).toBe('string'); expect(r.error!.includes('\n')).toBe(false); expect(r.cfg).toBeUndefined()
  }
  expect(parseFileCfg('{"hard": "90%"}').cfg!.unknown).toEqual(["unknown key 'hard'"])   // no alias for any other name
})
test('resolveCfg: session > file > userConfig > defaults', async () => {
  const file = { levels: [{ at: '10%', text: 'x' }], force: null as string | null }
  expect(resolveCfg(null, { levels: '40%', force: '80%' }, file)).toEqual({ levels: [{ at: '10%', text: 'x' }], force: null, off: false })
  expect(resolveCfg({ levels: [{ at: '1%' }] }, {}, file)).toEqual({ levels: [{ at: '1%' }], force: null, off: false })
  expect(resolveCfg(null, { levels: '40%', force: '80%' }, { force: '70%' })).toEqual({ levels: [{ at: '40%' }], force: '70%', off: false })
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
  const a = statusShort({ tokens: 300_000, window: W, levels: rs, force: '90%', job: null })
  expect(a.split('\n').length).toBe(2); expect(a).toContain('300k of 1000k tokens (30%)'); expect(a).toContain('Next level: 32%'); expect(a).toContain('Force compaction at: 90% = 900k.'); expect(a).not.toContain('Queued')
  expect(statusShort({ tokens: 300_000, window: W, levels: rs, force: null, job: { cycle: 2, phase: 'queued' } })).toContain('Force compaction at: off.\nQueued job: cycle 2, phase queued, when asap.')
  expect(statusShort({ tokens: 990_000, window: W, levels: rs, force: null, job: null })).toContain('No level ahead.')
})

test('parseFileCfg: models with nested effort, unknown keys with a suggestion, caps', async () => {
  const ok = parseFileCfg('{"levels": ["30%"], "models": {"a/*": {"levels": ["10%"], "forceCompactionAt": "70%", "texts": {"10%": "Hi."}, "effort": {"high": {"forceCompactionAt": "off"}}}}}')
  expect(ok.error).toBeUndefined()
  expect(ok.cfg!.models).toEqual([['a/*', { levels: [{ at: '10%' }], force: '70%', texts: { '10%': 'Hi.' }, effort: { high: { force: null } } }]])
  expect(parseFileCfg('{"effort": {"high": {}}}').cfg!.unknown).toEqual(["unknown key 'effort'"])   // effort lives inside a model
  const u = parseFileCfg('{"level": ["30%"], "models": {"x": {"forceCompaction": "70%", "effort": {"high": {"level": []}}}}, "levels": [{"at": "30%", "nme": "a"}]}')
  expect(u.error).toBeUndefined()
  expect(u.cfg!.unknown).toEqual(["unknown key 'level' (did you mean levels?)", "level 1: unknown key 'nme' (did you mean name?)", `models "x": unknown key 'forceCompaction' (did you mean forceCompactionAt?)`, `models "x" effort "high": unknown key 'level' (did you mean levels?)`])
  const many = JSON.stringify({ levels: Array.from({ length: MAX_LEVELS + 1 }, (_, i) => `${i + 5}%`) })
  expect(parseFileCfg(many).error).toContain('at most 20 levels')
  expect(parseFileCfg(JSON.stringify({ levels: Array.from({ length: MAX_LEVELS }, (_, i) => `${i + 5}%`) })).error).toBeUndefined()
  expect(parseFileCfg('{"levels": ["30%", "30.5%"]}').error).toContain('less than 1% apart')
  expect(parseFileCfg('{"levels": ["30%", "30%"]}').error).toContain('less than 1% apart')
  expect(parseFileCfg('{"levels": ["30%", "180k", "31%"]}').error).toBeUndefined()
  expect(parseFileCfg('{"models": {"a": {"levels": ["1%", "1%"]}}}').error).toContain('models "a"')
  expect(parseFileCfg('{"models": {"a": {"effort": {"high": {"levels": ["1%", "1%"]}}}}}').error).toContain('effort "high"')
  expect(parseFileCfg('{"models": []}').error).toContain('"models" must be an object')
})
test('globMatch: only * and ?, whole id, case matters', async () => {
  expect(globMatch('gw/small-*', 'gw/small-fast-7')).toBe(true); expect(globMatch('gw/small-*', 'gw/big')).toBe(false)
  expect(globMatch('a?c', 'abc')).toBe(true); expect(globMatch('a?c', 'abbc')).toBe(false)
  expect(globMatch('gpt', 'gpt-4')).toBe(false)   // no implicit prefix match: write gpt*
  expect(globMatch('Model.1', 'model.1')).toBe(false); expect(globMatch('m.1', 'mx1')).toBe(false)
})
const L = (scope: Loaded['scope'], cfg: any): Loaded => ({ scope, label: scope + ' file', path: '/p/' + scope, cfg })
test('resolveFiles: merge scopes first, then the model block', async () => {
  const user = L('user', { levels: [{ at: '30%' }], force: '90%', models: [['m/*', { levels: [{ at: '11%' }] }]] })
  const project = L('project', { levels: [{ at: '35%' }], force: '80%' })
  // the user's model block still applies on top of the project's file default (models are picked after the merge)
  let r = resolveFiles([user, project], ['m/x'])
  expect(r.levels).toEqual([{ at: '11%' }]); expect(r.force).toBe('80%'); expect(r.sources.levels).toContain('models "m/*" in user file')
  r = resolveFiles([user, project], ['other'])
  expect(r.levels).toEqual([{ at: '35%' }]); expect(r.sources.levels).toBe('project file'); expect(r.sources.force).toBe('project file'); expect(r.model).toBeUndefined()
  // the same pattern in a nearer file wins key by key
  const local = L('local', { models: [['m/*', { levels: [{ at: '22%' }] }]] })
  expect(resolveFiles([user, project, local], ['m/x']).levels).toEqual([{ at: '22%' }])
  // first matching pattern in order wins; the nearer file's patterns come first
  const a = L('project', { models: [['m/x*', { force: '50%' }], ['m/*', { force: '55%' }]] })
  expect(resolveFiles([a], ['m/xy']).force).toBe('50%')
  // either reported id can match
  expect(resolveFiles([user], ['', 'm/last']).model).toBe('m/*'); expect(resolveFiles([user], ['', '']).model).toBeUndefined()
  // texts merge per level: the file default, then the model's
  const t = L('user', { levels: [{ at: '30%' }], texts: { '30%': 'file', '50%': 'file50' }, models: [['m*', { texts: { '30%': 'model' } }]] })
  expect(resolveFiles([t], ['m1']).texts).toEqual({ '30%': 'model', '50%': 'file50' }); expect(resolveFiles([t], ['zz']).texts['30%']).toBe('file')
})
test('resolveFiles: effort is inside a model: file default, then model, then its effort entry; free-form keys', async () => {
  const f = L('user', { levels: [{ at: '30%' }], models: [['m*', { levels: [{ at: '20%' }], force: '70%', effort: { high: { levels: [{ at: '10%' }] }, '3': { force: '40%' }, 'ultra-x': { force: null } } }]] })
  let r = resolveFiles([f], ['m1'], 'high')
  expect(r.levels).toEqual([{ at: '10%' }]); expect(r.force).toBe('70%'); expect(r.effort).toBe('high'); expect(r.sources.levels).toContain('effort "high"')   // model, then effort on top
  expect(resolveFiles([f], ['m1'], undefined).levels).toEqual([{ at: '20%' }])
  expect(resolveFiles([f], ['m1'], '3').force).toBe('40%')            // a numeric effort is matched as text
  expect(resolveFiles([f], ['m1'], 'ultra-x').force).toBe(null)       // any provider's effort name
  expect(resolveFiles([f], ['m1'], 'low').effort).toBeUndefined()
  expect(resolveFiles([f], ['zz'], 'high').levels).toEqual([{ at: '30%' }])   // no matching model: its effort entries are not used
  // the same model pattern in two files: effort entries merge per level, the nearer file wins the same one
  const p = L('project', { models: [['m*', { effort: { high: { force: '55%' } } }]] })
  const r2 = resolveFiles([f, p], ['m1'], 'high'); expect(r2.levels).toEqual([{ at: '10%' }]); expect(r2.force).toBe('55%')
})
test('resolveCfg: an empty levels list in a file means no hints, and the force line stays; session override flag', async () => {
  expect(resolveCfg(null, {}, { levels: [] })).toEqual({ levels: [], force: '60%', off: false })
  expect(resolveCfg(null, { hints: false }, { levels: [] }).off).toBe(false)
  expect(resolveCfg(null, {}, { levels: [], force: null })).toEqual({ levels: [], force: null, off: false })
  expect(sessionOverride(null)).toBe(false); expect(sessionOverride({ levels: [{ at: '1%' }] })).toBe(true); expect(sessionOverride({ levels: [], force: null })).toBe(true); expect(sessionOverride({ levels: [], force: null, off: true })).toBe(false)
})
test('applyTexts: a text goes to the level with that "at" or that name; others keep none', async () => {
  const out = applyTexts([{ at: '30%' }, { at: '180K'.toLowerCase(), name: 'early' }, { at: '70%' }], { '30%': 'a', early: 'b' })
  expect(out).toEqual([{ at: '30%', text: 'a' }, { at: '180k', name: 'early', text: 'b' }, { at: '70%' }])
  const lv = [{ at: '40%' }]; expect(applyTexts(lv, {})).toBe(lv)
  expect(hintText(resolveLevels(applyTexts([{ at: '50%' }], { '50%': 'Wrap up.' }), W)[0]!, 500_000, W)).toContain('Wrap up.')
})
test('modelIds: the session model wins after a switch; the last request is the fallback', async () => {
  expect(modelIds('claude-b', 'claude-a')).toEqual(['claude-b']); expect(modelIds('', 'claude-a')).toEqual(['claude-a']); expect(modelIds('', '')).toEqual([])
  const f = L('user', { levels: [{ at: '30%' }], models: [['*a', { levels: [{ at: '10%' }] }]] })
  expect(resolveFiles([f], modelIds('claude-b', 'claude-a')).model).toBeUndefined()   // switched to b: the pattern for a no longer applies
})
test('readOptions: only the three known options, with the right types', async () => {
  expect(readOptions({ levels: '40% 50%', forceCompactionAt: 'off', hints: false, other: 1 })).toEqual({ levels: '40% 50%', force: 'off', hints: false })
  expect(readOptions({ levels: 3, forceCompactionAt: null, hints: 'no' })).toEqual({})
  expect(readOptions(undefined)).toEqual({})
})
import { DEFAULT_MOMENTS, matchMoment, momentLine, momentDue, GOOD_MOMENT_WAIT_MS } from './moments'
test('matchMoment: a commit, a push and a passing test run match; failures and other output do not', async () => {
  const m = (text: string, tool = 'Bash') => matchMoment(tool, text, DEFAULT_MOMENTS)
  expect(m('[main 2a41b7c] Fix the meter\n 2 files changed, 10 insertions(+)')).toBe('commit done')
  expect(m('To github.com:x/y.git\n   41db166..9a5b09f  master -> master')).toBe('push done')
  expect(m(' 28 pass\n 0 fail\nRan 28 tests across 3 files.')).toBe('tests passed')
  expect(m('===== 12 passed in 0.31s =====')).toBe('tests passed')
  expect(m('All tests passed')).toBe('tests passed')
  expect(m(' 27 pass\n 1 fail')).toBe(null)
  expect(m('===== 1 failed, 11 passed in 0.9s =====')).toBe(null)
  expect(m('On branch main\nnothing to commit, working tree clean')).toBe(null)
  expect(m('[main 2a41b7c] Fix', 'Read')).toBe(null)                      // only the Bash tool
  expect(momentLine('commit done')).toBe('selfcompact: natural break (commit done): a good moment to compact.')
})
test('matchMoment: custom patterns, a bad pattern is skipped, an empty list matches nothing', async () => {
  expect(matchMoment('Bash', 'deployed v2', [{ name: 'deploy done', pattern: '^deployed ' }])).toBe('deploy done')
  expect(matchMoment('Bash', 'x', [{ name: 'bad', pattern: '(' }, { name: 'ok', pattern: 'x' }])).toBe('ok')
  expect(matchMoment('Bash', '[main 2a41b7c] m', [])).toBe(null)
})
test('momentDue: once per crossing and at most one line in ten minutes', async () => {
  expect(momentDue(undefined, 1000)).toBe(true)
  expect(momentDue({ at: 1000, shown: true }, 1000 + 3 * GOOD_MOMENT_WAIT_MS)).toBe(false)   // already shown in this crossing
  expect(momentDue({ at: 1000, shown: false }, 1000 + GOOD_MOMENT_WAIT_MS - 1)).toBe(false)  // under ten minutes
  expect(momentDue({ at: 1000, shown: false }, 1000 + GOOD_MOMENT_WAIT_MS)).toBe(true)
})
test('parseFileCfg: goodMoments list, false, and bad entries', async () => {
  expect(parseFileCfg('{"goodMoments": [{"name": "deploy done", "pattern": "^deployed ", "tool": "Bash"}]}').cfg!.goodMoments).toEqual([{ name: 'deploy done', pattern: '^deployed ', tool: 'Bash' }])
  expect(parseFileCfg('{"goodMoments": false}').cfg!.goodMoments).toEqual([])
  for (const bad of ['{"goodMoments": "x"}', '{"goodMoments": [1]}', '{"goodMoments": [{"pattern": "a"}]}', '{"goodMoments": [{"name": "a", "pattern": "("}]}', '{"goodMoments": [{"name": "a"}]}']) expect(typeof parseFileCfg(bad).error).toBe('string')
  expect(parseFileCfg('{"goodMoments": [{"name": "a", "pattern": "a", "tol": "Bash"}]}').cfg!.unknown).toEqual(["goodMoments 1: unknown key 'tol' (did you mean tool?)"])
})
import { checkNote, MIN_NOTE_CHARS } from './note'
const GOOD = 'Goal: finish the config work. Done: schema, release script, first-run toast. Next step: the note check and its tests. Open risks: the real-session check has not run on CI yet, so the workflow is untested there. Files: hooks/register.ts.'
test('checkNote: long enough with the four parts passes; wording may vary', async () => {
  expect(GOOD.length).toBeGreaterThanOrEqual(MIN_NOTE_CHARS); expect(checkNote(GOOD)).toBe(null)
  const varied = 'Objective: ship the release. Progress so far: tests are green and the notes are written. Remaining: tag and push. Watch out: the token may be expired. ' + 'x'.repeat(60)
  expect(checkNote(varied)).toBe(null)
})
test('checkNote: too short, and each missing part is named in one line', async () => {
  expect(checkNote('short note')).toContain('it has 10 characters (at least 200)')
  const noRisk = GOOD.replace('Open risks:', 'Extra:').replace('risks', 'stuff')
  expect(checkNote(noRisk)).toContain('missing: open risks')
  const none = checkNote('a'.repeat(250))!
  expect(none).toContain('missing: goal, what is done, next step, open risks'); expect(none.includes('\n')).toBe(false)
  expect(checkNote(GOOD.replace(/goal|task|purpose/gi, 'thing'))).toContain('missing: goal')
})
