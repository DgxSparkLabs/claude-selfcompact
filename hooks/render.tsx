import { atom, read } from 'claude-code'
import type { Register } from 'claude-code'

// selfcompact 0.6: the live context meter, a dim cell beside the prompt ("ctx 34% · next 42%"). register.ts writes the atom on every model request, tool result and turn end.
// Same atom key as register.ts; the colour is the tone it stored: dim, yellow past the firm third, red in the urgent third.
const meter = atom({ plugin: 'selfcompact', key: 'meter' } as const, { text: '', tone: 'dim' } as { text: string; tone: 'dim' | 'warn' | 'urgent' })

// register.ts calls this inside its own register (a plugin names one hooks module only).
export const registerMeter: Register = on => {
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const m = await read($, meter)
    if (!m.text || e.props.maxColumns < m.text.length + 2) return next(e)
    const { Text } = $.ui.resolve(e)
    return m.tone === 'urgent' ? <Text color="red" bold>{m.text}</Text> : m.tone === 'warn' ? <Text color="yellow">{m.text}</Text> : <Text dimColor>{m.text}</Text>
  })
}
