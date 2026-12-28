// Import a multi-week plan that a trainer had ChatGPT/Claude write in our JSON shape.
// Everything here runs in the browser; the server re-validates each week on save.
import { autoWeightFor } from './plan-edit.js'
import { EXDB } from '../exercises.js'

export const IMPORT_FORMAT = 'transforma-plan-import'
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const MODES = { reps: 'reps', time: 'seconds', cardio: 'minutes' }

export const buildImportPrompt = unit => `Convert the workout program we discussed in this conversation into JSON for the transforma app.

Reply with ONLY the JSON inside one \`\`\`json code block. No intro, no explanation after it.

FORMAT RULES

Top level:
- "format": always "${IMPORT_FORMAT}"
- "version": always 1
- "name": a short program name (max 80 characters)
- "unit": "${unit}". Convert any weights given in the other unit.
- "weeks": a list of every week in the program, in order
- "unmapped": a list of strings. Put anything from the program that does not fit these rules here, word for word. Use [] if nothing is left over.

Each week:
- "week": the week number (1, 2, 3, ...)
- "days": the training days in that week, listed Monday to Sunday (at most 7)
- Weeks start on Monday. Place each workout on the weekday it falls on in a Monday-to-Sunday week.
- Write EVERY week out in full. If the program says "repeat week 1" or "same as last week", copy that week's content. Never refer to another week.

Each day:
- "name": e.g. "Push", "Lower A", "Full body"
- "weekday": one of "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun". Each weekday can appear only once per week. If the program doesn't say which weekdays, spread the days sensibly (e.g. Mon/Wed/Fri).
- "exercises": the exercises in order

Each exercise:
- "name": the plain, common exercise name with the equipment spelled out, e.g. "Dumbbell incline bench press", "Barbell back squat", "Cable seated row". Don't use abbreviations like DB, BB or KB.
- "type": "reps" (default, can be left out), "time" (holds such as planks) or "cardio"
- "sets": a list with ONE entry PER WORKING SET, so 3 sets of 10 means three entries.
    - reps:   {"reps": 10, "weight": 60}  (leave "weight" out if it is bodyweight or not given)
    - time:   {"seconds": 45}             (add "weight" only if the program gives one)
    - cardio: {"minutes": 20}
- "restSec": rest between sets in seconds. If the program gives one general rest rule, put it on every exercise.
- "notes": anything else about the exercise: RPE, RIR, tempo, % of 1RM, to failure, superset partner, cardio speed or incline, form cues. Max 500 characters.

Ranges and missing values:
- Rep range like "8-12": use the LOWER number in "reps" and write "8-12 reps" in "notes".
- Weight given as a percentage or RPE only: leave "weight" out and put the percentage or RPE in "notes".
- Never invent weights or exercises that are not in the program. If a weight is unknown, leave it out.
- Every set MUST have a number for "reps", "seconds" or "minutes". If the program doesn't give one, use the usual number for that exercise and write "reps not given in the program" (or seconds/minutes) in "notes".
- Leave out general warm-ups. Include only the sets the program counts as working sets.

EXAMPLE OF THE EXACT SHAPE

\`\`\`json
{
  "format": "${IMPORT_FORMAT}",
  "version": 1,
  "name": "4-week upper/lower",
  "unit": "${unit}",
  "weeks": [
    { "week": 1, "days": [
      { "name": "Upper A", "weekday": "Mon", "exercises": [
        { "name": "Barbell bench press", "sets": [{ "reps": 8, "weight": 60 }, { "reps": 8, "weight": 60 }, { "reps": 8, "weight": 60 }], "restSec": 120, "notes": "RPE 7" },
        { "name": "Pull-up", "sets": [{ "reps": 6 }, { "reps": 6 }], "restSec": 90, "notes": "6-10 reps, bodyweight" }
      ]},
      { "name": "Lower A", "weekday": "Wed", "exercises": [
        { "name": "Plank", "type": "time", "sets": [{ "seconds": 45 }, { "seconds": 45 }] },
        { "name": "Stationary bike", "type": "cardio", "sets": [{ "minutes": 15 }], "notes": "Easy pace" }
      ]}
    ]},
    { "week": 2, "days": [
      { "name": "Upper A", "weekday": "Mon", "exercises": [
        { "name": "Barbell bench press", "sets": [{ "reps": 8, "weight": 62.5 }, { "reps": 8, "weight": 62.5 }, { "reps": 8, "weight": 62.5 }], "restSec": 120 }
      ]}
    ]}
  ],
  "unmapped": ["Deload in week 4 if joints feel beat up"]
}
\`\`\`

Now convert the full program from this conversation using exactly these rules.`

const num = value => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

const list = value => Array.isArray(value) ? value : []

// Returns { plan } or { errors: [plain sentences] }.
export function parsePlanImport(text) {
  const raw = String(text || '')
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0) return { errors: ['This doesn\'t look like the AI\'s JSON reply. Paste everything it sent, including the { and } brackets.'] }
  if (end <= start) return { errors: ['The reply isn\'t valid JSON, it looks cut off before the end. Ask the AI to send the rest.'] }
  let data
  try { data = JSON.parse(raw.slice(start, end + 1)) } catch (error) {
    return { errors: [`The reply isn't valid JSON, it may have been cut off (${error.message}).`] }
  }
  const errors = []
  if (data.format !== IMPORT_FORMAT || Number(data.version) !== 1) errors.push(`The reply is missing "format": "${IMPORT_FORMAT}" and "version": 1.`)
  if (!['kg', 'lb'].includes(data.unit)) errors.push('"unit" must be "kg" or "lb".')
  if (!Array.isArray(data.weeks) || !data.weeks.length) errors.push('The reply has no "weeks".')
  const weeks = list(data.weeks).map((week, weekIndex) => {
    const w = `Week ${num(week?.week) ?? weekIndex + 1}`
    const seen = new Set()
    if (!Array.isArray(week?.days) || !week.days.length) errors.push(`${w} has no training days.`)
    const days = list(week?.days).map((day, dayIndex) => {
      const d = `${w}, "${day?.name || `day ${dayIndex + 1}`}"`
      const weekday = WEEKDAYS.indexOf(String(day?.weekday || '').slice(0, 3).toLowerCase()) + 1
      if (!weekday) errors.push(`${d} needs a "weekday" from Mon to Sun.`)
      else if (seen.has(weekday)) errors.push(`${w} uses ${day.weekday} twice. Each weekday can hold only one workout.`)
      seen.add(weekday)
      if (!Array.isArray(day?.exercises) || !day.exercises.length) errors.push(`${d} has no exercises.`)
      const exercises = list(day?.exercises).map((exercise, exerciseIndex) => {
        const e = `${d}, exercise ${exerciseIndex + 1}${exercise?.name ? ` ("${exercise.name}")` : ''}`
        const mode = exercise?.type || 'reps'
        const field = MODES[mode]
        if (!String(exercise?.name || '').trim()) errors.push(`${e} has no "name".`)
        if (!field) errors.push(`${e} has an unknown "type". Use "reps", "time" or "cardio".`)
        if (!Array.isArray(exercise?.sets) || !exercise.sets.length) errors.push(`${e} has no sets.`)
        if (exercise?.restSec != null && num(exercise.restSec) === null) errors.push(`${e} has a "restSec" that isn't a number of seconds.`)
        const sets = list(exercise?.sets).map(set => {
          if (field && num(set?.[field]) === null) errors.push(`${e} has a set without a number for "${field}".`)
          if (set?.weight != null && num(set.weight) === null) errors.push(`${e} has a "weight" that isn't a number. Leave it out if unknown.`)
          return mode === 'cardio' ? { minutes: num(set?.minutes) ?? 0, speed: 0 }
            : mode === 'time' ? { seconds: num(set?.seconds) ?? 0, weight: num(set?.weight) ?? 0 }
              : { reps: num(set?.reps) ?? 0, weight: num(set?.weight) ?? 0 }
        })
        return { name: String(exercise?.name || '').trim(), mode, sets, restSec: num(exercise?.restSec) ?? 0, notes: String(exercise?.notes || '').slice(0, 500) }
      })
      return { name: String(day?.name || `Day ${dayIndex + 1}`).slice(0, 100), weekday, exercises }
    }).sort((a, b) => a.weekday - b.weekday)
    return { week: weekIndex + 1, days }
  })
  if (errors.length) return { errors: [...new Set(errors)].slice(0, 8) }
  const unmapped = list(data.unmapped).map(String).filter(Boolean)
  return { plan: { name: String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Imported plan', unit: data.unit, weeks, unmapped } }
}

export const fixupMessage = errors => `Your JSON didn't pass the transforma import check. Please fix these problems and send the complete corrected JSON again, in the same format:\n\n${errors.map(error => `- ${error}`).join('\n')}`

/* ------------------------------------------------------------ matching ---- */

// Gym words → the catalog's words. Hyphens become spaces on both sides, so "pull-up" = "pull up".
const PHRASES = [['ez curl bar', 'ez barbell'], ['ez bar', 'ez barbell'], ['stiff legged', 'stiff leg'], ['straight legged', 'straight leg'], ['parallel bar dip', 'chest dip'], ['behind the neck', 'behind neck'], ['rdl', 'romanian deadlift'], ['biceps curl', 'curl'], ['bicep curl', 'curl']]
const WORDS = { db: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', kb: 'kettlebell', machine: 'lever', bicep: 'biceps', tricep: 'triceps', dips: 'dip' }
const STOP = new Set(['the', 'a', 'an', 'with', 'on', 'and', 'of', 'to', 'for'])

export function normalizeName(name) {
  let s = ` ${String(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `
  for (const [from, to] of PHRASES) s = s.replaceAll(` ${from} `, ` ${to} `)
  return s.trim().split(' ').map(word => WORDS[word] || word).filter(word => word && !STOP.has(word)).join(' ')
}

// Catalog equipment → the word a gym name would use for it (after normalizeName).
const EQUIPMENT = { barbell: 'barbell', 'olympic barbell': 'barbell', 'ez barbell': 'barbell', 'trap bar': 'barbell', dumbbell: 'dumbbell', cable: 'cable', 'leverage machine': 'lever', band: 'band', 'resistance band': 'band', 'smith machine': 'smith', kettlebell: 'kettlebell', 'sled machine': 'sled' }
const EQUIPMENT_WORDS = new Set(Object.values(EQUIPMENT))
// When the AI names no equipment, suggest the most common gym version first.
const EQUIPMENT_RANK = ['barbell', 'dumbbell', 'cable', 'leverage machine', 'body weight', 'smith machine', 'sled machine', 'kettlebell']
const rank = exercise => { const index = EQUIPMENT_RANK.indexOf(exercise.eq); return index < 0 ? EQUIPMENT_RANK.length : index }
// Words that turn one movement into a different one. A suggestion that adds one the AI didn't
// write ("cable curl" → "cable lying bicep curl") is a different exercise, not a closer match.
const MODIFIERS = new Set(['lying', 'seated', 'alternate', 'incline', 'decline', 'reverse', 'one', 'single', 'behind', 'close', 'wide', 'kneeling', 'prone', 'concentration', 'preacher', 'drag', 'hammer', 'sumo', 'front', 'bent', 'twisting', 'rocking', 'floor', 'donkey', 'assisted', 'weighted', 'pronated', 'supinated'])

let catalog = null
const catalogIndex = () => catalog || (catalog = EXDB.map(exercise => {
  const norm = normalizeName(exercise.n)
  return { exercise, norm, words: new Set(norm.split(' ')), equipment: EQUIPMENT[exercise.eq] }
}))

// status: 'ok' (exact name), 'check' (a likely match the trainer must confirm), 'missing' (nothing close).
export function matchName(name) {
  const norm = normalizeName(name)
  const words = new Set(norm.split(' '))
  const named = [...words].filter(word => EQUIPMENT_WORDS.has(word))
  const scored = []
  for (const item of catalogIndex()) {
    if (item.norm === norm) return { status: 'ok', exercise: item.exercise, candidates: [item.exercise] }
    // The AI said "barbell": a band or dumbbell version is the wrong exercise, so "not found" is the honest answer.
    if (named.length && !named.includes(item.equipment)) continue
    let common = 0
    for (const word of words) if (item.words.has(word)) common += 1
    if (!common) continue
    // Every word the AI wrote counts in full; a catalog word it didn't write costs half,
    // a full point if it changes the movement (see MODIFIERS), a quarter if it only names equipment.
    let extra = 0
    for (const word of item.words) if (!words.has(word)) extra += MODIFIERS.has(word) ? 1 : EQUIPMENT_WORDS.has(word) ? 0.25 : 0.5
    scored.push({ exercise: item.exercise, score: common / (words.size + extra) })
  }
  scored.sort((a, b) => b.score - a.score || rank(a.exercise) - rank(b.exercise) || a.exercise.n.length - b.exercise.n.length)
  const candidates = scored.filter(item => item.score >= 0.2).slice(0, 3).map(item => item.exercise)
  return { status: scored[0]?.score >= 0.34 ? 'check' : 'missing', exercise: scored[0]?.score >= 0.34 ? scored[0].exercise : null, candidates }
}

// choices: { [normalizedName]: { exerciseId, name } | { custom: true } } — one decision per distinct name.
export function weekContents(plan, choices) {
  const total = plan.weeks.length
  const customIds = {} // one id per custom exercise, so its history links up across days and weeks
  return plan.weeks.map(week => {
    const name = `${plan.name} · Week ${week.week} of ${total}`
    return {
      name,
      content: {
        name,
        unit: plan.unit,
        days: week.days.map(day => ({
          id: crypto.randomUUID(),
          name: day.name,
          weekdays: [day.weekday],
          exercises: day.exercises.map(exercise => {
            const key = normalizeName(exercise.name)
            const choice = choices[key]
            if (!choice) throw new Error(`No exercise chosen for "${exercise.name}"`)
            const item = {
              entryId: crypto.randomUUID(),
              exerciseId: choice.custom ? (customIds[key] ||= crypto.randomUUID()) : choice.exerciseId,
              name: choice.custom ? exercise.name.slice(0, 100) : choice.name,
              mode: exercise.mode,
              sets: exercise.sets,
              restSec: exercise.restSec,
              notes: exercise.notes,
              ...(choice.custom ? { custom: { muscle: '', equipment: '' } } : {})
            }
            return { ...item, ...autoWeightFor(item) }
          })
        }))
      }
    }
  })
}

// "Remember for my next imports" — per browser.
// shortcut: stored in localStorage, so it doesn't follow the trainer across devices; move server-side if trainers ask.
const MEMORY_KEY = 'transforma.planImportChoices'
export function rememberedChoices() {
  try { return JSON.parse(localStorage.getItem(MEMORY_KEY)) || {} } catch { return {} }
}
export function rememberChoice(name, choice) {
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify({ ...rememberedChoices(), [normalizeName(name)]: choice })) } catch { /* storage blocked: still works for this import */ }
}
