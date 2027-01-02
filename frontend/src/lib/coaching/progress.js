// Who gets stronger: one row for each exercise of the trainer's plan, from the workouts in the answer of /progress.
import { capital } from '../format.js'
import { KG_PER_LB } from '../units.js'

const round = n => Number(n.toFixed(2))
const inUnit = (weight, from, to) => from === to ? weight : to === 'lb' ? weight / KG_PER_LB : weight * KG_PER_LB

/* Compares the best set of the last day with the best set of the first one: the heaviest weight, the seconds of a timed
   exercise, the reps when it never had a weight. start and change are null when it was done on one day only.
   shortcut: heavy and light days of one exercise are not told apart, as in the app; compare day by day if trainers plan them. */
export function strengthOf(sessions) {
  const groups = new Map()
  for (const session of sessions) for (const { exerciseId, name, mode, additional, sets } of session.exercises || []) {
    const done = additional || !['reps', 'time'].includes(mode) ? [] : sets.filter(set => set.actual).map(set => set.actual)
    if (!done.length) continue
    const key = `${exerciseId} ${mode}`
    if (!groups.has(key)) groups.set(key, { key, name: capital(name), timed: mode === 'time', days: [] })
    groups.get(key).days.push({ date: session.scheduledDate, unit: session.actualUnit, done })
  }
  return [...groups.values()].map(({ key, name, timed, days }) => {
    days.sort((a, b) => a.date.localeCompare(b.date))
    const last = days.at(-1).date, weighed = !timed && days.some(day => day.done.some(set => set.w > 0))
    const unit = timed ? 'sec' : weighed ? days.at(-1).unit : 'reps'
    const best = date => round(Math.max(...days.filter(day => day.date === date).flatMap(day =>
      day.done.map(set => timed ? Number(set.sec) || 0 : weighed ? inUnit(Number(set.w) || 0, day.unit, unit) : Number(set.r) || 0))))
    const first = days[0].date, now = best(last), start = first < last ? { value: best(first), date: first } : null
    return { key, name, unit, now, date: last, start, change: start && round(now - start.value) }
  })
}
