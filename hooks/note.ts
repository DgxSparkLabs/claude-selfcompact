// The check on the note the agent gives to self_compact: long enough, and with the four parts. Pure; no imports.
export const MIN_NOTE_CHARS = 200
// Each part is found by a few common words, so a differently worded note still passes.
const PARTS: { name: string; re: RegExp }[] = [
  { name: 'goal', re: /\b(goal|objective|aim|purpose|mission|task)\b/i },
  { name: 'what is done', re: /\b(done|completed|finished|progress|so far|achieved|accomplished)\b/i },
  { name: 'next step', re: /\b(next|to[- ]?do|remaining)\b/i },
  { name: 'open risks', re: /\b(risks?|open (issues?|questions?|items?)|blockers?|unknowns?|caveats?|concerns?|pitfalls?|watch out)\b/i },
]
// null when the note is fine, else one line that says what is missing.
export function checkNote(note: string): string | null {
  const n = note.trim().length
  const missing = PARTS.filter(p => !p.re.test(note)).map(p => p.name)
  const problems: string[] = []
  if (n < MIN_NOTE_CHARS) problems.push(`it has ${n} characters (at least ${MIN_NOTE_CHARS})`)
  if (missing.length) problems.push(`it is missing: ${missing.join(', ')}`)
  return problems.length ? `Refused: the note is not enough for your next self (${problems.join('; ')}). Write goal, what is done, next step, open risks, then call self_compact again.` : null
}
