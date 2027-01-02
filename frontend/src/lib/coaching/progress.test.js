import { expect, it } from 'vitest'
import { strengthOf } from './progress.js'

const set = (actual, number = 1) => ({ number, actual })
const ex = (exerciseId, mode, ...sets) => ({ exerciseId, name: exerciseId, mode, sets: sets.map(set) })
const day = (scheduledDate, exercises, actualUnit = 'kg') => ({ scheduledDate, actualUnit, exercises })

it('compares the heaviest set of the last day with the one of the first day, newest workout first', () => {
  const rows = strengthOf([
    day('2026-12-29', [ex('squat', 'reps', { w: 60, r: 8 }, { w: 70, r: 5 }), ex('raise', 'reps', { w: 7, r: 12 })]),
    day('2026-12-01', [ex('squat', 'reps', { w: 90, r: 1 })]),
    day('2026-11-03', [ex('squat', 'reps', { w: 60, r: 8 }, { w: 40, r: 12 }), ex('raise', 'reps', { w: 7, r: 10 }), ex('curl', 'reps', { w: 12.5, r: 10 })])
  ])
  expect(rows).toEqual([
    { key: 'squat reps', name: 'Squat', unit: 'kg', now: 70, date: '2026-12-29', start: { value: 60, date: '2026-11-03' }, change: 10 },
    { key: 'raise reps', name: 'Raise', unit: 'kg', now: 7, date: '2026-12-29', start: { value: 7, date: '2026-11-03' }, change: 0 },
    { key: 'curl reps', name: 'Curl', unit: 'kg', now: 12.5, date: '2026-11-03', start: null, change: null }
  ])
})
it('compares seconds of a timed exercise, and reps when there is never a weight', () => {
  const rows = strengthOf([
    day('2026-12-29', [ex('plank', 'time', { sec: 40, w: 5 }), ex('pull up', 'reps', { w: 0, r: 8 }), ex('run', 'cardio', { min: 20, speed: 9 })]),
    day('2026-12-01', [ex('plank', 'time', { sec: 45 }), ex('pull up', 'reps', { w: null, r: 5 })])
  ])
  expect(rows.map(row => [row.name, row.start.value, row.now, row.unit, row.change])).toEqual([['Plank', 45, 40, 'sec', -5], ['Pull up', 5, 8, 'reps', 3]])
})
it('keeps one unit when the client changed theirs, and leaves out sets not done and exercises outside the plan', () => {
  const rows = strengthOf([
    day('2026-12-29', [ex('bench', 'reps', { w: 45, r: 5 }, null), { ...ex('curl', 'reps', { w: 10, r: 9 }), additional: true }]),
    day('2026-12-15', [ex('bench', 'reps', null)]),
    day('2026-12-01', [ex('bench', 'reps', { w: 88.18490487395103, r: 5 })], 'lb'),
    { scheduledDate: '2026-11-30', actualUnit: 'kg' }
  ])
  expect(rows).toMatchObject([{ name: 'Bench', unit: 'kg', now: 45, start: { value: 40, date: '2026-12-01' }, change: 5 }])
})
