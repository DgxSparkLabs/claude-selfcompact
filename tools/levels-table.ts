// Prints the table of default levels and the exact hint text sent at each, from the mod's own constants.
// Run: bun tools/levels-table.ts  
import { levelsTable } from '../hooks/levels'
console.log(levelsTable())
