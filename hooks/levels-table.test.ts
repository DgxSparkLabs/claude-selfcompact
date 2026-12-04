import { test, expect } from 'claude-code/testing'
import { DEFAULT_LEVELS } from './register'
import { levelsTable } from './levels'

// The README table comes from levelsTable() (print it with `bun tools/levels-table.ts`). This test keeps its shape.
test('levels table: one row per default level, each with its hint text', async () => {
  const rows = levelsTable().split('\n').slice(2)
  expect(rows.length).toBe(DEFAULT_LEVELS.length)
  expect(rows[0]).toContain('[selfcompact hint: level 1]'); expect(rows[0]).toContain('There is still room')
  expect(rows[rows.length - 1]).toContain('strongly urge')
})
