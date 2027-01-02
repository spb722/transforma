import { expect, it } from 'vitest'
import { edited } from './exercise-edit.js'

it('keeps the rest and the way to find the weight when an exercise of a ready-made plan is edited', () => {
  const was = { id: '0025', sg: 'x', mode: 'reps', sets: 3, reps: 10, repsMin: 8, restSec: 180, left: 3, autoWeight: true, prog: 'double', why: 'The main lift.' }
  expect(edited(was, { mode: 'reps', sets: 4, reps: 12, repsMin: 8, weight: 0, prog: 'double' })).toEqual({ ...was, sets: 4, reps: 12, weight: 0 })
})
it('lets a longer hold climb as far as twice its new time', () => {
  expect(edited({ id: '2', mode: 'time', sets: 3, sec: 20, most: 40, restSec: 60 }, { mode: 'time', sets: 3, sec: 30, weight: 0 })).toMatchObject({ sec: 30, most: 60, restSec: 60 })
})
it('starts afresh when it is logged another way, and adds nothing to own exercises', () => {
  expect(edited({ id: '1', mode: 'reps', sets: 3, reps: 10, left: 3, autoWeight: true }, { mode: 'time', sets: 3, sec: 30, weight: 0 })).toEqual({ id: '1', sg: undefined, mode: 'time', sets: 3, sec: 30, weight: 0 })
  expect(edited({ id: '1', sets: 3, reps: 10 }, { mode: 'reps', sets: 3, reps: 9, weight: 5 })).toEqual({ id: '1', sg: undefined, mode: 'reps', sets: 3, reps: 9, weight: 5 })
})
it('keeps the one that stands in on a day, with the new numbers, and nothing that is broken', () => {
  const was = { id: '0739', sg: 'x', mode: 'reps', sets: 3, reps: 8, autoWeight: true, once: { d: '2027-01-04', ex: { id: '0743', mode: 'reps', sets: 3, reps: 8, autoWeight: true, why: 'Same muscle.' } } }
  const now = edited(was, { mode: 'reps', sets: 5, reps: 6, weight: 100 })
  expect(now).toMatchObject({ id: '0739', sg: 'x', sets: 5, reps: 6, weight: 100 })
  expect(now.once).toEqual({ d: '2027-01-04', ex: { id: '0743', mode: 'reps', sets: 5, reps: 6, autoWeight: true, why: 'Same muscle.' } })
  expect(edited({ ...was, once: 7 }, { mode: 'reps', sets: 5, reps: 6 })).not.toHaveProperty('once')
})
