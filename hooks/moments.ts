// Natural breaks: a successful git commit, a git push, or a passing test run in a Bash result. Pure; no imports.
// The patterns are JavaScript regular expressions (multiline). The user can replace them with "goodMoments" in a settings file.
export type Moment = { name: string; pattern: string; tool?: string }
export const GOOD_MOMENT_WAIT_MS = 10 * 60_000   // never more than one line in ten minutes

export const DEFAULT_MOMENTS: Moment[] = [
  { name: 'commit done', tool: 'Bash', pattern: '^\\[[^\\]\\n]+ [0-9a-f]{7,40}\\] ' },
  { name: 'push done', tool: 'Bash', pattern: '^\\s*[0-9a-f]{7,40}\\.\\.[0-9a-f]{7,40}\\s+\\S+\\s+->\\s+\\S+' },
  { name: 'tests passed', tool: 'Bash', pattern: '^\\s*\\d+ pass\\s*\\n\\s*0 fail|^(?![\\s\\S]*\\b(failed|errors?)\\b)[\\s\\S]*\\b[1-9]\\d* passed\\b|\\bAll tests passed\\b' },
]

// The name of the first moment that matches this tool result, or null. A bad pattern never matches.
export function matchMoment(tool: string, text: string, moments: Moment[]): string | null {
  for (const m of moments) {
    if (m.tool && m.tool !== tool) continue
    try { if (new RegExp(m.pattern, 'm').test(text)) return m.name } catch { /* a bad pattern is skipped */ }
  }
  return null
}
export function momentLine(name: string): string { return `selfcompact: natural break (${name}): a good moment to compact.` }
// One line per crossing (until the context falls after a compaction) and at most one in ten minutes.
export function momentDue(s: { at?: number; shown?: boolean } | undefined, now: number): boolean {
  return !(s?.shown) && (s?.at === undefined || now - s.at >= GOOD_MOMENT_WAIT_MS)
}
