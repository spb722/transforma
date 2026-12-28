// Rules for editing a workout plan, kept apart from the screen so they can be tested.
import { findsWeight } from '../auto-weight.js'
import { EXIDX } from '../exercises.js'
import { isLoaded } from '../set-weight.js'

const MAX_SETS = 20
const MAX_NAME = 100

// Sets already typed in are never touched: a new set copies the last one, a removed set comes off the end.
export function resizeSets(sets, count, fallback) {
  const size = Math.max(1, Math.min(MAX_SETS, Math.round(Number(count)) || 1))
  return Array.from({ length: size }, (_, index) => index < sets.length ? sets[index] : structuredClone(sets.at(-1) ?? fallback))
}

// The numbers an exercise asks for, with the ones trainers use most.
export const targetFields = (mode, unit) => mode === 'cardio'
  ? [{ field: 'minutes', title: 'Minutes', decimal: true, quick: [5, 10, 20, 30] }, { field: 'speed', title: 'Speed (km/h)', step: 0.5, decimal: true }]
  : [mode === 'time' ? { field: 'seconds', title: 'Seconds', step: 5, quick: [20, 30, 45, 60] } : { field: 'reps', title: 'Reps', quick: [5, 8, 10, 12, 15] },
    { field: 'weight', title: `Weight (${unit})`, step: 2.5, decimal: true }]
export const sameSets = (sets, fields) => sets.every(set => fields.every(({ field }) => (Number(set[field]) || 0) === (Number(sets[0][field]) || 0)))

/* Whether the app can find the weight: only where more weight is harder. With a band, an assisted machine or no
   weight at all it is not. Of an exercise of their own only the trainer knows. */
const helps = ex => /\bassisted\b/i.test(ex?.n)      // some of them are listed as ordinary machines
export const canFindWeight = item => item.mode === 'reps' && (!!item.custom || (isLoaded(EXIDX[item.exerciseId]) && !helps(EXIDX[item.exerciseId])))
// A new exercise starts that way when no weight was given for it. Spread into the exercise.
export const autoWeightFor = item => (!item.custom && canFindWeight(item) && !item.sets.some(set => set.weight) ? { autoWeight: true } : {})
// Turned on, the weights that were typed go; `before` has them for whoever turns it off again.
export const autoSets = (sets, on, before = []) => sets.map((set, i) => ({ ...set, weight: on ? 0 : (before[i] || before.at(-1))?.weight || 0 }))

const span = (sets, field) => {
  const values = sets.map(set => Number(set[field]) || 0)
  const low = Math.min(...values), high = Math.max(...values)
  return { high, text: low === high ? `${high}` : `${low}–${high}` }
}

// One line that says what a folded exercise holds, e.g. "3 sets · 8 reps · 50–60 kg".
export function exerciseSummary(exercise, unit) {
  const sets = exercise.sets
  const part = (field, word, one = word) => { const { high, text } = span(sets, field); return `${text} ${high === 1 ? one : word}` }
  const extra = (field, word) => span(sets, field).high ? part(field, word) : ''
  const targets = exercise.mode === 'cardio' ? [part('minutes', 'min'), extra('speed', 'km/h')]
    : exercise.mode === 'time' ? [part('seconds', 'sec'), extra('weight', unit)]
      : [part('reps', 'reps', 'rep'), findsWeight(exercise) ? 'app finds the weight' : extra('weight', unit)]
  return [`${sets.length} set${sets.length === 1 ? '' : 's'}`, ...targets].filter(Boolean).join(' · ')
}

// The first thing the server would refuse, and where it is, so the screen can take the trainer to it.
export function planProblem(plan) {
  if (!plan.name?.trim()) return { message: 'The plan needs a name.' }
  if (plan.name.trim().length > MAX_NAME) return { message: `The plan name is too long. Use up to ${MAX_NAME} characters.` }
  const claimed = new Set()
  for (const [index, day] of plan.days.entries()) {
    const problem = message => ({ dayId: day.id, message })
    if (!day.name?.trim()) return problem(`Workout ${index + 1} needs a name.`)
    if (day.name.trim().length > MAX_NAME) return problem(`The name of workout ${index + 1} is too long. Use up to ${MAX_NAME} characters.`)
    if (!day.weekdays.length) return problem(`Pick a weekday for ${day.name}.`)
    if (day.weekdays.some(weekday => claimed.has(weekday))) return problem(`${day.name} shares a weekday with another workout. Each weekday can have one workout.`)
    day.weekdays.forEach(weekday => claimed.add(weekday))
    if (!day.exercises.length) return problem(`Add at least one exercise to ${day.name}.`)
    const unnamed = day.exercises.findIndex(exercise => !exercise.name?.trim())
    if (unnamed >= 0) return { ...problem(`Exercise ${unnamed + 1} in ${day.name} needs a name.`), entryId: day.exercises[unnamed].entryId }
  }
  return null
}

// Each weekday can hold one workout, so a new training day starts on the first free one.
export const freeWeekday = days => [1, 2, 3, 4, 5, 6, 7].filter(weekday => !days.some(day => day.weekdays.includes(weekday))).slice(0, 1)
