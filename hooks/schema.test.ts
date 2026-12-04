import { test, expect } from 'claude-code/testing'
import { schema, example } from './schema'
import { parseFileCfg } from './config'

// A small JSON Schema checker for the keywords selfcompact.schema.json uses. Returns the list of problems.
type S = any
function check(v: any, s: S, root: S, path = '$'): string[] {
  if (s.$ref) return check(v, s.$ref.split('/').slice(1).reduce((o: any, k: string) => o[k], root), root, path)
  if (s.anyOf) { const all = s.anyOf.map((x: S) => check(v, x, root, path)); return all.some((e: string[]) => e.length === 0) ? [] : [`${path}: matches none of the allowed forms`] }
  const errs: string[] = []
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: not one of ${JSON.stringify(s.enum)}`)
  if (s.type === 'string' && typeof v !== 'string') return [`${path}: must be text`]
  if (s.type === 'number' && typeof v !== 'number') return [`${path}: must be a number`]
  if (s.type === 'array' && !Array.isArray(v)) return [`${path}: must be a list`]
  if (s.type === 'object' && (typeof v !== 'object' || v === null || Array.isArray(v))) return [`${path}: must be an object`]
  if (typeof v === 'string' && s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${path}: "${v}" does not match ${s.pattern}`)
  if (typeof v === 'number' && s.exclusiveMinimum !== undefined && !(v > s.exclusiveMinimum)) errs.push(`${path}: must be above ${s.exclusiveMinimum}`)
  if (Array.isArray(v)) { if (s.maxItems !== undefined && v.length > s.maxItems) errs.push(`${path}: at most ${s.maxItems} items`); if (s.items) v.forEach((x, i) => errs.push(...check(x, s.items, root, `${path}[${i}]`))) }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const r of s.required ?? []) if (!(r in v)) errs.push(`${path}: "${r}" is required`)
    for (const [k, x] of Object.entries(v)) {
      if (s.properties && k in s.properties) errs.push(...check(x, s.properties[k], root, `${path}.${k}`))
      else if (s.additionalProperties === false) errs.push(`${path}: unknown key "${k}"`)
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') errs.push(...check(x, s.additionalProperties, root, `${path}.${k}`))
    }
  }
  return errs
}
const problems = (v: any) => check(v, schema, schema)

test('the example file is valid against the schema and is read without errors or unknown keys', async () => {
  expect(problems(example)).toEqual([])
  const p = parseFileCfg(JSON.stringify(example))
  expect(p.error).toBeUndefined(); expect(p.cfg!.unknown).toBeUndefined()
  expect(example.$schema).toBe(schema.$id)
})
test('the schema rejects what the reader rejects or ignores', async () => {
  expect(problems({ forceCompactionAt: 'soon' }).length).toBeGreaterThan(0)
  expect(problems({ hard: '90%' })).toEqual(['$: unknown key "hard"'])
  expect(problems({ effort: {} })).toEqual(['$: unknown key "effort"'])                     // effort lives inside a model
  expect(problems({ models: { 'a*': { effort: { high: { effort: {} } } } } }).length).toBeGreaterThan(0)
  expect(problems({ levels: Array.from({ length: 21 }, (_, i) => `${i + 5}%`) })).toEqual(['$.levels: at most 20 items'])
  expect(problems({ levels: [{ name: 'x' }] }).length).toBeGreaterThan(0)                    // a level object needs "at"
  expect(problems({ texts: { '40%': 3 } }).length).toBeGreaterThan(0)
  expect(problems({ levels: ['40%', 180000, { at: '1.5m', name: 'big' }], forceCompactionAt: 'off', models: { 'x?': { forceCompactionAt: false } } })).toEqual([])
})
test('goodMoments in the schema', async () => {
  expect(problems({ goodMoments: false })).toEqual([])
  expect(problems({ goodMoments: [{ name: 'deploy done', pattern: '^deployed ', tool: 'Bash' }] })).toEqual([])
  expect(problems({ goodMoments: [{ name: 'x' }] }).length).toBeGreaterThan(0)
  expect(problems({ goodMoments: true }).length).toBeGreaterThan(0)
})
test('every key the reader knows is in the schema, and the other way round', async () => {
  const top = Object.keys((schema as any).properties).filter(k => k !== '$schema').sort()
  expect(top).toEqual(['forceCompactionAt', 'goodMoments', 'levels', 'models', 'texts'])
  expect(Object.keys((schema as any).definitions.block.properties).sort()).toEqual(['forceCompactionAt', 'levels', 'texts'])
  expect(Object.keys((schema as any).definitions.model.properties).sort()).toEqual(['effort', 'forceCompactionAt', 'levels', 'texts'])
})
