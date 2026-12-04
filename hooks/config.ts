// Pure config logic (no Claude Code imports): parse one JSON file, find unknown keys, merge scopes, pick the model and effort blocks.
// Rules: docs/DESIGN-config.md. No model ids, effort names or window sizes are built in.
import { parseAt } from './levels'
import type { LevelIn } from './levels'
import type { Moment } from './moments'

export type Block = { levels?: LevelIn[]; force?: string | null; texts?: Record<string, string> }
export type ModelBlock = Block & { effort?: Record<string, Block> }
export type FileCfg = Block & { models?: [string, ModelBlock][]; goodMoments?: Moment[]; unknown?: string[] }
export const MAX_LEVELS = 20
export const MAX_BYTES = 256_000

const TOP_KEYS = ['$schema', 'levels', 'forceCompactionAt', 'texts', 'models', 'goodMoments']
const MOMENT_KEYS = ['name', 'pattern', 'tool']
const BLOCK_KEYS = ['levels', 'forceCompactionAt', 'texts']
const MODEL_KEYS = [...BLOCK_KEYS, 'effort']
const LEVEL_KEYS = ['at', 'name']

function dist(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0]![j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length]![b.length]!
}
export function unknownKeys(obj: any, allowed: string[], where: string): string[] {
  const out: string[] = []
  for (const k of Object.keys(obj ?? {})) {
    if (allowed.includes(k)) continue
    const g = [...allowed].sort((x, y) => dist(k.toLowerCase(), x.toLowerCase()) - dist(k.toLowerCase(), y.toLowerCase())).find(a => dist(k.toLowerCase(), a.toLowerCase()) <= 2)
    out.push(`${where}unknown key '${k}'${g ? ` (did you mean ${g}?)` : ''}`)
  }
  return out
}
function parseLevels(list: any, where: string, unknown: string[]): { levels?: LevelIn[]; error?: string } {
  if (!Array.isArray(list)) return { error: `${where}"levels" must be a list` }
  if (list.length > MAX_LEVELS) return { error: `${where}at most ${MAX_LEVELS} levels (got ${list.length})` }
  const levels: LevelIn[] = []
  for (const [i, x] of list.entries()) {
    const raw = typeof x === 'string' || typeof x === 'number' ? x : x && typeof x === 'object' ? x.at : undefined
    const at = parseAt(typeof raw === 'number' ? String(raw) : raw)
    if (!at) return { error: `${where}level ${i + 1} has no valid "at" (use "180k", "60%" or a number)` }
    const o: LevelIn = { at }
    if (x && typeof x === 'object') {
      unknown.push(...unknownKeys(x, LEVEL_KEYS, `${where}level ${i + 1}: `))
      if (x.name !== undefined) { if (typeof x.name !== 'string') return { error: `${where}level ${i + 1}: "name" must be text` }; if (x.name) o.name = x.name }
    }
    levels.push(o)
  }
  const pcts = levels.filter(l => l.at.endsWith('%')).map(l => parseFloat(l.at)).sort((a, b) => a - b)
  for (let i = 1; i < pcts.length; i++) if (pcts[i]! - pcts[i - 1]! < 1) return { error: `${where}levels ${pcts[i - 1]}% and ${pcts[i]}% are less than 1% apart` }
  return { levels }
}
function parseBlock(j: any, where: string, unknown: string[]): { cfg?: Block; error?: string } {
  const cfg: Block = {}
  if (j.levels !== undefined) { const p = parseLevels(j.levels, where, unknown); if (p.error) return { error: p.error }; cfg.levels = p.levels }
  if (j.forceCompactionAt !== undefined) {
    const f = j.forceCompactionAt
    if (f === false || f === 'off') cfg.force = null
    else { const h = parseAt(typeof f === 'number' ? String(f) : f); if (!h) return { error: `${where}"forceCompactionAt" must be "off" or a level like "90%" or "800k"` }; cfg.force = h }
  }
  if (j.texts !== undefined) {
    if (!j.texts || typeof j.texts !== 'object' || Array.isArray(j.texts)) return { error: `${where}"texts" must be an object: a level ("85%" or its name) to its text` }
    cfg.texts = {}
    for (const [k, v] of Object.entries<any>(j.texts)) {
      if (typeof v !== 'string') return { error: `${where}texts "${k}" must be text` }
      if (v.trim()) cfg.texts[parseAt(k) ?? k] = v.trim()
    }
  }
  return { cfg }
}
// Pure parse: { cfg } or { error } (one line). Unknown keys are not errors: they go in cfg.unknown.
export function parseFileCfg(text: string): { cfg?: FileCfg; error?: string } {
  let j: any
  try { j = JSON.parse(text) } catch (err) { return { error: 'not valid JSON (' + String((err as any)?.message ?? err).slice(0, 80) + ')' } }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { error: 'the top level must be an object like {"levels": [...], "forceCompactionAt": "90%"}' }
  const unknown: string[] = unknownKeys(j, TOP_KEYS, '')
  const top = parseBlock(j, '', unknown); if (top.error) return { error: top.error }
  const cfg: FileCfg = { ...top.cfg }
  if (j.models !== undefined) {
    if (!j.models || typeof j.models !== 'object' || Array.isArray(j.models)) return { error: '"models" must be an object of patterns' }
    cfg.models = []
    for (const [pat, b] of Object.entries<any>(j.models)) {
      const where = `models "${pat}": `
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: `models "${pat}" must be an object` }
      unknown.push(...unknownKeys(b, MODEL_KEYS, where))
      const p = parseBlock(b, where, unknown); if (p.error) return { error: p.error }
      const mb: ModelBlock = { ...p.cfg }
      if (b.effort !== undefined) {
        if (!b.effort || typeof b.effort !== 'object' || Array.isArray(b.effort)) return { error: `${where}"effort" must be an object of levels` }
        mb.effort = {}
        for (const [k, e] of Object.entries<any>(b.effort)) {
          const w2 = `models "${pat}" effort "${k}": `
          if (!e || typeof e !== 'object' || Array.isArray(e)) return { error: `${w2}must be an object` }
          unknown.push(...unknownKeys(e, BLOCK_KEYS, w2))
          const q = parseBlock(e, w2, unknown); if (q.error) return { error: q.error }
          mb.effort[k] = q.cfg!
        }
      }
      cfg.models.push([pat, mb])
    }
  }
  if (j.goodMoments !== undefined) {
    if (j.goodMoments === false) cfg.goodMoments = []
    else {
      if (!Array.isArray(j.goodMoments)) return { error: '"goodMoments" must be a list of { name, pattern } or false' }
      cfg.goodMoments = []
      for (const [i, m] of j.goodMoments.entries()) {
        const w = `goodMoments ${i + 1}: `
        if (!m || typeof m !== 'object' || Array.isArray(m)) return { error: `${w}must be an object` }
        unknown.push(...unknownKeys(m, MOMENT_KEYS, w))
        if (typeof m.name !== 'string' || !m.name.trim()) return { error: `${w}"name" must be text` }
        if (typeof m.pattern !== 'string') return { error: `${w}"pattern" must be a regular expression as text` }
        try { new RegExp(m.pattern, 'm') } catch { return { error: `${w}"pattern" is not a valid regular expression` } }
        if (m.tool !== undefined && typeof m.tool !== 'string') return { error: `${w}"tool" must be text` }
        cfg.goodMoments.push({ name: m.name.trim(), pattern: m.pattern, ...(m.tool ? { tool: m.tool } : {}) })
      }
    }
  }
  if (unknown.length) cfg.unknown = unknown
  return { cfg }
}

// Glob only: * any run, ? one character; the whole id must match. Case matters.
export function globMatch(pattern: string, id: string): boolean {
  const re = '^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$'
  try { return new RegExp(re).test(id) } catch { return false }
}

export type Scope = 'user' | 'project' | 'local'
export type Loaded = { scope: Scope; label: string; path: string; cfg: FileCfg | null }
export type Resolved = { levels?: LevelIn[]; force?: string | null; texts: Record<string, string>; goodMoments?: Moment[]; sources: { levels?: string; force?: string }; model?: string; modelSource?: string; effort?: string }
// A stronger block overrides a weaker one key by key: levels and force replace, texts merge per level.
function over(weak: Block, strong: Block): Block {
  const o: Block = { ...weak, ...(strong.levels !== undefined ? { levels: strong.levels } : {}), ...(strong.force !== undefined ? { force: strong.force } : {}) }
  if (weak.texts || strong.texts) o.texts = { ...(weak.texts ?? {}), ...(strong.texts ?? {}) }
  return o
}
// Order: merge the files first (local > project > user; models merge per pattern and effort per level, the nearer file wins the same one).
// Then: the file default, then the first model pattern that matches any reported id, then that model's entry for the reported effort.
export function resolveFiles(loaded: Loaded[], ids: string[], effort?: string): Resolved {
  const order: Scope[] = ['local', 'project', 'user']   // strongest first
  const files = order.map(s => loaded.find(l => l.scope === s)).filter((l): l is Loaded => !!l && !!l.cfg)
  const r: Resolved = { texts: {}, sources: {} }
  let base: Block = {}
  for (const f of [...files].reverse()) {   // weak to strong
    const c = f.cfg!
    if (c.levels !== undefined) r.sources.levels = f.label
    if (c.force !== undefined) r.sources.force = f.label
    if (c.goodMoments !== undefined) r.goodMoments = c.goodMoments   // the nearer file replaces the whole list
    base = over(base, c)
  }
  const models: { pat: string; block: ModelBlock; label: string }[] = []   // nearest file's patterns first, in file order
  for (const f of files) for (const [pat, b] of f.cfg!.models ?? []) {
    const have = models.find(m => m.pat === pat)
    if (!have) models.push({ pat, block: b, label: f.label })
    else { have.block = { ...over(b, have.block), effort: mergeEffort(b.effort, have.block.effort) } }   // weaker file's block under the stronger one
  }
  let cur: Block = base
  const m = models.find(x => ids.some(id => id && globMatch(x.pat, id)))
  if (m) {
    cur = over(cur, m.block); r.model = m.pat; r.modelSource = m.label
    if (m.block.levels !== undefined) r.sources.levels = `models "${m.pat}" in ${m.label}`
    if (m.block.force !== undefined) r.sources.force = `models "${m.pat}" in ${m.label}`
    const e = effort !== undefined ? m.block.effort?.[effort] : undefined
    if (e) {
      cur = over(cur, e); r.effort = effort
      if (e.levels !== undefined) r.sources.levels = `models "${m.pat}" effort "${effort}" in ${m.label}`
      if (e.force !== undefined) r.sources.force = `models "${m.pat}" effort "${effort}" in ${m.label}`
    }
  }
  r.levels = cur.levels; r.force = cur.force; r.texts = cur.texts ?? {}
  return r
}
function mergeEffort(weak?: Record<string, Block>, strong?: Record<string, Block>): Record<string, Block> | undefined {
  if (!weak && !strong) return undefined
  const out: Record<string, Block> = { ...(weak ?? {}) }
  for (const [k, b] of Object.entries(strong ?? {})) out[k] = out[k] ? over(out[k]!, b) : b
  return out
}
