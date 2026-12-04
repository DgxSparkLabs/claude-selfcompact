// Pure config logic (no Claude Code imports): parse one JSON file, find unknown keys, merge scopes, pick the model and effort blocks.
// Rules: docs/DESIGN-config.md. No model ids, effort names or window sizes are built in.
import { parseAt } from './levels'
import type { LevelIn } from './levels'

export type Block = { levels?: LevelIn[]; hard?: string | null }
export type FileCfg = Block & { models?: [string, Block][]; effort?: Record<string, Block>; unknown?: string[] }
export const MAX_LEVELS = 20
export const MAX_BYTES = 256_000

const TOP_KEYS = ['levels', 'hard', 'models', 'effort']
const BLOCK_KEYS = ['levels', 'hard']
const LEVEL_KEYS = ['at', 'name', 'text']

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
      if (x.text !== undefined) { if (typeof x.text !== 'string') return { error: `${where}level ${i + 1}: "text" must be text` }; if (x.text.trim()) o.text = x.text.trim() }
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
  if (j.hard !== undefined) {
    if (j.hard === false || j.hard === 'off') cfg.hard = null
    else { const h = parseAt(typeof j.hard === 'number' ? String(j.hard) : j.hard); if (!h) return { error: `${where}"hard" must be "off" or a level like "90%" or "800k"` }; cfg.hard = h }
  }
  return { cfg }
}
// Pure parse: { cfg } or { error } (one line). Unknown keys are not errors: they go in cfg.unknown.
export function parseFileCfg(text: string): { cfg?: FileCfg; error?: string } {
  let j: any
  try { j = JSON.parse(text) } catch (err) { return { error: 'not valid JSON (' + String((err as any)?.message ?? err).slice(0, 80) + ')' } }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { error: 'the top level must be an object like {"levels": [...], "hard": "90%"}' }
  const unknown: string[] = unknownKeys(j, TOP_KEYS, '')
  const top = parseBlock(j, '', unknown); if (top.error) return { error: top.error }
  const cfg: FileCfg = { ...top.cfg }
  if (j.models !== undefined) {
    if (!j.models || typeof j.models !== 'object' || Array.isArray(j.models)) return { error: '"models" must be an object of patterns' }
    cfg.models = []
    for (const [pat, b] of Object.entries<any>(j.models)) {
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: `models "${pat}" must be an object` }
      unknown.push(...unknownKeys(b, BLOCK_KEYS, `models "${pat}": `))
      const p = parseBlock(b, `models "${pat}": `, unknown); if (p.error) return { error: p.error }
      cfg.models.push([pat, p.cfg!])
    }
  }
  if (j.effort !== undefined) {
    if (!j.effort || typeof j.effort !== 'object' || Array.isArray(j.effort)) return { error: '"effort" must be an object of levels' }
    cfg.effort = {}
    for (const [k, b] of Object.entries<any>(j.effort)) {
      if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: `effort "${k}" must be an object` }
      unknown.push(...unknownKeys(b, BLOCK_KEYS, `effort "${k}": `))
      const p = parseBlock(b, `effort "${k}": `, unknown); if (p.error) return { error: p.error }
      cfg.effort[k] = p.cfg!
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
export type Resolved = { levels?: LevelIn[]; hard?: string | null; sources: { levels?: string; hard?: string }; model?: string; modelSource?: string; effort?: string; notes: string[] }
// Merge across scopes first (the nearer scope wins a key; models and effort merge per pattern / key, the nearer scope wins the same one), then pick the first model pattern that matches any reported id, then the effort block.
export function resolveFiles(loaded: Loaded[], ids: string[], effort?: string): Resolved {
  const order: Scope[] = ['local', 'project', 'user']   // strongest first
  const files = order.map(s => loaded.find(l => l.scope === s)).filter((l): l is Loaded => !!l && !!l.cfg)
  const r: Resolved = { sources: {}, notes: [] }
  for (const f of [...files].reverse()) {   // weak to strong: stronger overwrites
    if (f.cfg!.levels !== undefined) { r.levels = f.cfg!.levels; r.sources.levels = f.label }
    if (f.cfg!.hard !== undefined) { r.hard = f.cfg!.hard; r.sources.hard = f.label }
  }
  const models: { pat: string; block: Block; label: string }[] = []
  for (const f of files) for (const [pat, block] of f.cfg!.models ?? []) if (!models.some(m => m.pat === pat)) models.push({ pat, block, label: f.label })
  const effs = new Map<string, { block: Block; label: string }>()
  for (const f of files) for (const [k, block] of Object.entries(f.cfg!.effort ?? {})) if (!effs.has(k)) effs.set(k, { block, label: f.label })
  const m = models.find(x => ids.some(id => id && globMatch(x.pat, id)))
  const apply = (b: Block, what: string) => {
    if (b.levels !== undefined) { r.levels = b.levels; r.sources.levels = what }
    if (b.hard !== undefined) { r.hard = b.hard; r.sources.hard = what }
  }
  if (m) { apply(m.block, `models "${m.pat}" in ${m.label}`); r.model = m.pat; r.modelSource = m.label }
  const e = effort !== undefined ? effs.get(effort) : undefined
  if (e) { apply(e.block, `effort "${effort}" in ${e.label}`); r.effort = effort }
  return r
}

