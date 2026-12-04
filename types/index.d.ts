export type Job = { cycle: number; note: string; phase: 'queued' | 'compacting'; at: number; sessionId: string; tokensBefore?: number; compactingSince?: number; skips: number; when?: 'asap' | 'idle' | 'after_agents'; noticed?: boolean }
export type Hints = { crossed: string[]; last: number; forced?: boolean; hardHinted?: boolean; fired?: { name: string; at: string; tokens: number; pct: number; t: number }[]; win?: number }
export type Meta = { cycle: number; delivered: number; stamps: number[] }
export type Meter = { text: string; tone: 'dim' | 'warn' | 'urgent' }

declare module 'claude-code' {
  interface PluginState {
    selfcompact: { job: Job | null; meta: Meta | null; hints: Hints | null; meter: Meter; levels: { levels: { name?: string; at: string }[]; hard?: string | null; off?: boolean } | null }
  }
}
