// Checks every plan in workout-plans/plans and prints a table. No packages: node workout-plans/check.mjs [folder with plans]
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { EXDB } from '../frontend/src/lib/exercises-data.js'

const folder = process.argv[2] || fileURLToPath(new URL('./plans', import.meta.url))
const EX = Object.fromEntries(EXDB.map(ex => [ex.id, ex]))
const LEVELS = ['new', 'beginner', 'intermediate', 'advanced'], PLACES = ['gym', 'dumbbells', 'none'], GOALS = ['lose', 'gain', 'fit', 'keep']
const KINDS = ['full-body', 'upper-lower', 'push-pull', 'push-pull-legs', 'body-parts', 'strength', 'body-weight']
const TOPICS = ['short', 'lose-fat', 'gentle', 'strength-muscle']      // in an id these may stand where the kind stands
const PROGRESS = ['double', 'linear', 'time']                          // "waves" is not here: the app does not know it
const FIELDS = ['id', 'name', 'short', 'level', 'goals', 'kind', 'place', 'needs', 'days', 'minutes', 'weeks', 'week', 'alternate', 'routines', 'progress', 'phases', 'lighter', 'expect', 'next', 'notFor', 'warmUp', 'tips', 'basedOn']

// Pictures that show another move than the name or the steps say.
const WRONG_PICTURE = ['0227', '2330', '0603', '0606', '0696', '3562', '1476', '0710', '1766', '1772', '3665']
// One arm or leg at a time: the reps are for each side, so a set takes twice as long. `why` has to say it.
const ONE_SIDE = ['0292', '0381', '0409', '0410', '0795', '1387', '1460', '1757', '1759', '2368', '3293', '3294', '3470', '3544', '3645']
// What an exercise needs that is not a dumbbell; one of these words has to stand in `needs`.
const NEEDS = {
  '0652': /pull-up bar/, '0841': /pull-up bar/, '1326': /pull-up bar/, '3293': /pull-up bar/, '0472': /pull-up bar/, '0475': /pull-up bar/, '3296': /pull-up bar/,
  '1767': /dip bars/, '0251': /dip bars/, '0499': /low bar|dip bars/, '3166': /rail/, '3168': /rail/, '0493': /chair|table/, '0279': /chair|bench/,
  '3132': /chair/, '3523': /chair|bench/, '3544': /chair|bench/, '0291': /chair|bench/, '0404': /chair|bench/, '0405': /chair|bench/, '0292': /chair|bench/, '0410': /chair|bench/,
  '0289': /chair|bench/, '0314': /bench/, '0327': /bench/, '0308': /bench/, '2188': /chair|bench/
}

/* Minutes, the same for every plan: 5 of warm-up, 3 more for light sets if the first exercise rests 2 minutes or longer;
   4 seconds for each rep (the top number; twice that for one side at a time); the rest after every set; 30 seconds to
   change the exercise. In a pair both sets are done, 15 seconds apart, and only the rest of the last one counts, as in the
   app. The longest day of the hardest weeks, rounded up to 5. */
const WARM_UP = 5, LIGHT_SETS = 3, REP = 4, CHANGE = 30, IN_A_PAIR = 15
const isMain = e => e.restSec >= 180                                   // these get the extra `sets` of a phase
const pairs = ex => ex.reduce((all, e) => { const last = all.at(-1); e.sg && last?.[0].sg === e.sg ? last.push(e) : all.push([e]); return all }, [])
function minutesOf(plan) {
  const more = Math.max(0, ...plan.phases.map(phase => phase.sets))
  const work = e => (e.mode === 'time' ? e.sec : e.reps * REP) * (ONE_SIDE.includes(e.id) ? 2 : 1)
  return Math.max(...plan.routines.map(({ ex }) => {
    const seconds = pairs(ex).map(unit => unit[0].mode === 'cardio' ? unit[0].min * 60 + CHANGE
      : (unit[0].sets + (isMain(unit[0]) ? more : 0)) * (unit.reduce((sum, e) => sum + work(e), 0) + (unit.length - 1) * IN_A_PAIR + unit.at(-1).restSec) + CHANGE)
    return WARM_UP + (ex[0].restSec >= 120 ? LIGHT_SETS : 0) + seconds.reduce((a, b) => a + b, 0) / 60
  }))
}

/* Sets a week: 1 for the main muscle, a half for one that helps. The app's list calls the hips the main muscle of every
   squat; here a squat, lunge or leg press is 1 for the front of the legs and a half for the hips. */
const GROUPS = ['chest', 'back', 'front', 'behind', 'shoulders', 'arms']
const GROUP = {
  pectorals: 'chest', chest: 'chest', 'upper chest': 'chest', lats: 'back', 'upper back': 'back', quads: 'front', quadriceps: 'front', glutes: 'behind', hamstrings: 'behind',
  delts: 'shoulders', deltoids: 'shoulders', shoulders: 'shoulders', biceps: 'arms', triceps: 'arms'
}
const SPECIAL = { '3662': ['shoulders', 'chest', 'arms'], '0471': ['shoulders', 'arms'], '2133': [], '3296': [null, 'back'] }
function muscles(ex) {
  if (SPECIAL[ex.id]) return SPECIAL[ex.id]
  if (/squat|leg press|lunge/.test(ex.n) && GROUP[ex.tg] !== 'back') return ['front', 'behind']
  const main = GROUP[ex.tg], helps = ex.sm.map(name => GROUP[name]).filter(group => group && group !== main)
  // Raising the arms does not train the back, and neither a leg curl nor a leg extension trains the other side.
  const none = main === 'shoulders' ? ['back'] : main === 'front' || main === 'behind' ? ['front', 'behind'] : []
  return main ? [main, ...new Set(helps.filter(group => !none.includes(group)))] : []
}
// Side raises are neither push nor pull; the back of the shoulders and the biceps pull.
const wayOf = ex => /lateral raise/.test(ex.n) && !/rear/.test(ex.n) ? null
  : (GROUP[ex.tg] === 'shoulders' && /rear|reverse fly/.test(ex.n)) || GROUP[ex.tg] === 'back' || ex.tg === 'biceps' ? 'pull'
    : ['chest', 'shoulders'].includes(muscles(ex)[0]) || ex.tg === 'triceps' ? 'push' : null
const weeksOf = plan => plan.alternate || [Object.values(plan.week)]
function count(plan) {
  const sum = Object.fromEntries([...GROUPS, 'push', 'pull'].map(key => [key, 0])), weeks = weeksOf(plan)
  for (const id of weeks.flat()) for (const e of plan.routines.find(routine => routine.id === id).ex) {
    if (e.mode === 'cardio') continue
    const sets = e.sets / weeks.length, way = wayOf(EX[e.id])
    muscles(EX[e.id]).forEach((group, i) => { if (group) sum[group] += i ? sets / 2 : sets })
    if (way) sum[way] += sets
  }
  return sum
}

function check(plan, file, all) {
  const wrong = [], must = (ok, text) => { if (!ok) wrong.push(text) }
  const text = (value, most, where) => must(typeof value === 'string' && value.trim() && value.length <= most, `${where}: needs a text of 1 to ${most} characters, has ${value?.length ?? 'none'}`)
  const whole = (value, least, most, where) => must(Number.isInteger(value) && value >= least && value <= most, `${where}: ${value} is not a whole number from ${least} to ${most}`)

  for (const field of FIELDS) must(field in plan, `"${field}" is missing`)
  for (const field of Object.keys(plan)) must(FIELDS.includes(field), `"${field}" is not in the shape`)
  if (wrong.length) return wrong
  must(file === `${plan.id}.json`, `the file name is not the id "${plan.id}"`)
  must([plan.kind, ...TOPICS].some(kind => plan.id === `${plan.level}-${plan.place}-${kind}-${plan.days}`), `the id "${plan.id}" is not level-place-kind-days`)
  for (const [value, allowed, where] of [[plan.level, LEVELS, 'level'], [plan.kind, KINDS, 'kind'], [plan.place, PLACES, 'place'], [plan.progress, PROGRESS, 'progress']]) must(allowed.includes(value), `${where}: "${value}" is not one of ${allowed.join(', ')}`)
  must(plan.goals.length && new Set(plan.goals).size === plan.goals.length && plan.goals.every(goal => GOALS.includes(goal)), `goals: ${plan.goals}`)
  text(plan.name, 32, 'name'); text(plan.short, 90, 'short'); text(plan.warmUp, 260, 'warmUp')
  whole(plan.days, 1, 7, 'days'); whole(plan.weeks, 4, 26, 'weeks'); whole(plan.minutes, 5, 90, 'minutes')
  must(plan.place === 'gym' || plan.needs.length, 'needs: say what the person has to have at home')
  must(plan.tips.length <= 3, 'more than 3 tips')
  plan.tips.forEach((tip, i) => text(tip, 160, `tip ${i + 1}`)); plan.notFor.forEach((line, i) => text(line, 100, `notFor ${i + 1}`))
  must(plan.expect.length >= 2 && plan.expect.length <= 4, 'expect: 2 to 4 lines')
  plan.expect.forEach((line, i) => { text(line.when, 60, `expect ${i + 1}, when`); text(line.say, 340, `expect ${i + 1}, say`) })
  must(plan.basedOn.length, 'basedOn: no source')
  for (const source of plan.basedOn) { text(source.title, 160, 'source, title'); text(source.what, 200, 'source, what'); must(/^https:\/\/[^\s/]+\.[^\s/]+\//.test(source.url) && !/webservices/.test(source.url), `source "${source.title}": not an https address for people: ${source.url}`) }
  must(plan.next.length && plan.next.every(id => id !== plan.id && all.some(other => other.id === id)), `next: unknown plan in ${plan.next}`)

  // Days and routines
  const ids = plan.routines.map(routine => routine.id), planned = Object.values(plan.week)
  must(new Set(ids).size === ids.length, 'two routines have the same id')
  must(Object.keys(plan.week).every(day => /^[1-7]$/.test(day)), 'week: a day is not 1 to 7')
  must(planned.length === plan.days, `week has ${planned.length} days, "days" says ${plan.days}`)
  if (plan.alternate) {
    plan.alternate.forEach((row, i) => must(row.length === plan.days, `alternate, row ${i + 1}: ${row.length} days, "days" says ${plan.days}`))
    must(String(plan.alternate[0]) === String(planned), 'alternate: the first row is not the week')
  }
  const used = [...planned, ...(plan.alternate || []).flat()]
  for (const id of used) must(ids.includes(id), `routine "${id}" is in the week but does not exist`)
  for (const id of ids) must(used.includes(id), `routine "${id}" is never used`)

  // Exercises
  const ranges = {}
  for (const routine of plan.routines) {
    text(routine.name, 32, `routine ${routine.id}, name`)
    for (const e of routine.ex) {
      const ex = EX[e.id], where = `${routine.name}, ${e.id} ${ex?.n || ''}`
      if (!ex) { wrong.push(`${where}: this exercise does not exist`); continue }
      must(!WRONG_PICTURE.includes(e.id), `${where}: its picture shows another move than its steps`)
      if (e.why) text(e.why, 140, `${where}, why`)
      if (plan.place !== 'gym') {
        must(ex.eq === 'body weight' || (plan.place === 'dumbbells' && ex.eq === 'dumbbell') || (ex.eq === 'weighted' && plan.needs.some(need => /backpack/.test(need))), `${where}: needs "${ex.eq}", but the place is "${plan.place}"`)
        must(ex.eq !== 'dumbbell' || plan.needs.some(need => /dumbbell/.test(need)), `${where}: "needs" has no dumbbells`)
        must(!NEEDS[e.id] || plan.needs.some(need => NEEDS[e.id].test(need)), `${where}: "needs" does not name what it takes`)
      }
      must(!ONE_SIDE.includes(e.id) || /each (side|arm|leg)/.test(e.why || ''), `${where}: "why" has to say that the number is for each side`)
      if (e.mode === 'cardio') { must(ex.bp === 'cardio', `${where}: is no cardio exercise`); whole(e.min, 1, 60, `${where}, min`); continue }
      whole(e.sets, 1, 6, `${where}, sets`); whole(e.restSec, 15, 300, `${where}, restSec`)
      if (e.mode === 'time') { whole(e.sec, 5, 120, `${where}, sec`); continue }
      must(!e.mode && ex.bp !== 'cardio', `${where}: wrong mode`)
      whole(e.reps, 1, 30, `${where}, reps`); if (e.repsMin != null) whole(e.repsMin, 1, e.reps - 1, `${where}, repsMin`)
      whole(e.left, plan.level === 'new' ? 3 : 1, 5, `${where}, left`)
      const range = `${e.repsMin ?? e.reps} to ${e.reps}`      // the app keeps one weight for an exercise
      must((ranges[e.id] ??= range) === range, `${where}: ${range} reps here, ${ranges[e.id]} on another day`)
    }
    for (const unit of pairs(routine.ex)) if (unit[0].sg) must(unit.length === 2 && unit[0].sets === unit[1].sets, `${routine.name}: the pair ${unit[0].sg} is not two exercises in a row with the same sets`)
  }

  // Weeks
  let next = 1
  for (const phase of plan.phases) {
    must(phase.weeks[0] === next && phase.weeks[1] >= next, `phase "${phase.name}": weeks ${phase.weeks.join(' to ')}, should start in week ${next}`)
    next = phase.weeks[1] + 1
    text(phase.name, 32, 'phase, name'); text(phase.say, 260, `phase "${phase.name}", say`); whole(phase.sets, 0, 2, `phase "${phase.name}", sets`); whole(phase.left, 1, 5, `phase "${phase.name}", left`)
    must(!phase.sets || plan.routines.some(routine => routine.ex.some(isMain)), `phase "${phase.name}" adds sets, but no exercise rests 180 seconds or more`)
    must(Object.keys(phase).every(key => ['weeks', 'name', 'say', 'sets', 'left'].includes(key)), `phase "${phase.name}": a field that is not in the shape`)
  }
  must(next === plan.weeks + 1, `the phases end in week ${next - 1}, the plan in week ${plan.weeks}`)
  must(plan.lighter.every(week => Number.isInteger(week) && week >= 1 && week <= plan.weeks), `lighter: ${plan.lighter} is outside the plan`)
  must(plan.lighter.length || plan.weeks <= 6 || !['intermediate', 'advanced'].includes(plan.level), 'lighter: this level needs a lighter week in a plan of more than 6 weeks')

  if (!wrong.length) {
    const counted = minutesOf(plan), rounded = Math.ceil(counted / 5) * 5
    must(plan.minutes === rounded, `minutes says ${plan.minutes}, counted ${counted.toFixed(1)}, so ${rounded}`)
  }
  return wrong
}

const files = readdirSync(folder).filter(file => file.endsWith('.json')).sort(), problems = []
const plans = files.map(file => { try { return JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) } catch (error) { problems.push(`${file}: ${error.message}`); return null } })
const read = plans.filter(Boolean)
plans.forEach((plan, i) => { if (plan) problems.push(...check(plan, files[i], read).map(line => `${files[i]}: ${line}`)) })
// Twice the same plan: by name, or by the exercises and sets.
for (const [what, of] of [['name', plan => plan.name?.toLowerCase()], ['exercises', plan => JSON.stringify(plan.routines?.map(({ ex }) => ex.map(e => [e.id, e.sets, e.reps])))]]) {
  const seen = {}
  for (const plan of read) { const key = of(plan); if (seen[key]) problems.push(`${plan.id}: same ${what} as ${seen[key]}`); else seen[key] = plan.id }
}
if (!files.length) problems.push(`no plans in ${folder}`)
if (problems.length) { console.error(problems.join('\n')); console.error(`\n${problems.length} problem(s) in ${files.length} plans`); process.exit(1) }

const row = cells => console.log(cells.map((cell, i) => (i ? String(cell).padStart(10) : String(cell).padEnd(38))).join(''))
row(['plan', 'days', 'minutes', 'weeks', 'chest', 'back', 'front leg', 'back+hips', 'shoulders', 'arms', 'push', 'pull'])
for (const plan of read.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || (a.id < b.id ? -1 : 1))) row([plan.id, plan.days, plan.minutes, plan.weeks, ...Object.values(count(plan)).map(sets => Math.round(sets * 10) / 10)])
console.log(`\n${read.length} plans, all fine. Sets a week in normal weeks: main muscle 1, helping muscle a half.`)
