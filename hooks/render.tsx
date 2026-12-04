import { atom, read } from 'claude-code'
import type { Register } from 'claude-code'

// The live context meter: a row above the prompt, on the left ("ctx 190k/1000k (19%) · next: level 1 at 25% (250k) · hard 600k"). register.ts writes the atom on every model request, tool result and turn end.
// 0.7.1: moved from the BesidePrompt cell (drawn far right, beside the agents list, easy to miss) to an AbovePrompt row.
// Same atom key as register.ts; the colour is the tone it stored: dim, yellow in the firm band, red in the urgent band.
const meter = atom({ plugin: 'selfcompact', key: 'meter' } as const, { text: '', tone: 'dim' } as { text: string; tone: 'dim' | 'warn' | 'urgent' })

// register.ts calls this inside its own register (a plugin names one hooks module only).
export const registerMeter: Register = on => {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const m = await read($, meter)
    if (!m.text) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const t = m.tone === 'urgent' ? <Text color="red" bold>{m.text}</Text> : m.tone === 'warn' ? <Text color="yellow">{m.text}</Text> : <Text color="cyan">{m.text}</Text>
    return <Box>{t}</Box>
  })
}
