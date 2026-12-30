// Writes the plans of workout-plans/plans into the one file that the website, the app and the server read:
//   node workout-plans/build.mjs           writes it, with a higher version when a plan has changed
//   node workout-plans/build.mjs --check   changes nothing and fails when the files are not what the folder gives
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { EXDB } from '../frontend/src/lib/exercises-data.js'
import { isLoaded } from '../frontend/src/lib/set-weight.js'

const here = path => new URL(path, import.meta.url)
const FILES = ['../frontend/src/lib/ready-plans.json', '../api/state/ready-plans.json'].map(here)
const EX = Object.fromEntries(EXDB.map(ex => [ex.id, ex]))
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return { version: 0, plans: [] } } }

// How the app logs an exercise and goes on with it, so that nobody has to work it out again.
function exercise({ sg, why, ...e }) {
  const rest = { ...(sg != null && { sg }), ...(why && { why }) }
  if (e.mode === 'cardio') return { ...e, ...rest }
  if (e.mode === 'time') return { ...e, most: 2 * e.sec, prog: 'time', ...rest }
  return { ...e, mode: 'reps', prog: 'double', ...(isLoaded(EX[e.id]) && { autoWeight: true }), ...rest }
}
const plans = readdirSync(here('./plans')).filter(name => name.endsWith('.json')).sort()
  .map(name => JSON.parse(readFileSync(here(`./plans/${name}`), 'utf8')))
  .map(plan => ({ ...plan, routines: plan.routines.map(routine => ({ ...routine, ex: routine.ex.map(exercise) })) }))

const now = FILES.map(read), version = Math.max(...now.map(file => file.version)), text = JSON.stringify(plans)
const same = now.every(file => file.version === version && JSON.stringify(file.plans) === text)
if (process.argv.includes('--check')) {
  if (!same) { console.error('ready-plans.json is old. Run: node workout-plans/build.mjs'); process.exit(1) }
} else if (!same) {
  // Files that differ only between themselves become the same again; a plan that changed gets a new version.
  const next = now.some(file => file.version === version && JSON.stringify(file.plans) === text) ? version : version + 1
  for (const file of FILES) writeFileSync(file, `{"version":${next},"plans":[\n${plans.map(plan => JSON.stringify(plan)).join(',\n')}\n]}\n`)
}
console.log(same ? `${plans.length} plans, nothing has changed (version ${version}).` : `${plans.length} plans written.`)
