import { describe, expect, it } from 'vitest'
import { newEntry, removeEntry, swapEntry } from './swap-exercise.js'

const [BENCH, SQUAT, ROW, RUN] = ['0025', '0043', '0027', '0685']
const sets = (done, open) => [...Array(done).fill(0).map(() => ({ w: 50, r: 8, done: true })), ...Array(open).fill(0).map(() => ({ w: 50, r: 8, done: false }))]
const entry = (id, list, more) => ({ id, target: { mode: 'reps', sets: list.length, reps: 8, restSec: 120, weight: 50 }, sets: list, ...more })
const state = (entries, more) => ({ unit: 'kg', routines: [], workouts: [], exWeights: {}, active: { id: 'a', routineId: null, cur: 0, entries }, ...more })
const ids = s => s.active.entries.map(e => e.id)

describe('another exercise in the open workout', () => {
  it('takes the place, the sets, the reps and the rest of one that was not begun', () => {
    const s = state([entry(BENCH, sets(0, 4)), entry(ROW, sets(0, 1))], { exWeights: { [SQUAT]: { w: 80, d: '2026-01-01' } } })
    swapEntry(s, 0, SQUAT)
    expect(ids(s)).toEqual([SQUAT, ROW]); expect(s.active.cur).toBe(0)
    expect(s.active.entries[0]).toMatchObject({ target: { sets: 4, reps: 8, restSec: 120 }, sets: Array(4).fill({ w: 80, r: 8, done: false }) })
  })
  it('keeps what was logged under the old one, in front, and shows the new one', () => {
    const s = state([entry(ROW, sets(0, 1)), entry(BENCH, sets(1, 2))]); s.active.cur = 1
    swapEntry(s, 1, SQUAT)
    expect(ids(s)).toEqual([ROW, BENCH, SQUAT]); expect(s.active.cur).toBe(2)
    expect(s.active.entries[1]).toMatchObject({ target: { sets: 1, reps: 8 }, sets: sets(1, 0) }); expect(s.active.entries[2].sets).toHaveLength(2)
  })
  it('stays in its superset, and the logged part leaves it', () => {
    const s = state([entry(ROW, sets(0, 2), { sg: 'x' }), entry(BENCH, sets(1, 1), { sg: 'x' })])
    swapEntry(s, 1, SQUAT)
    expect(s.active.entries.map(e => [e.id, e.sg])).toEqual([[BENCH, undefined], [ROW, 'x'], [SQUAT, 'x']]); expect(s.active.cur).toBe(2)
  })
  it('does not turn reps into minutes', () => {
    const s = state([entry(BENCH, sets(0, 2))])
    swapEntry(s, 0, RUN)
    expect(s.active.entries[0].target.reps).toBeUndefined(); expect(s.active.entries[0].sets[0]).toEqual({ min: 20, speed: 8, done: false })
  })
  it('gets the same suggestion as one that is added', () => {
    const s = state([entry(BENCH, sets(0, 3))], { workouts: [{ d: '2026-01-01', entries: [entry(SQUAT, sets(3, 0))] }] }), added = newEntry(s, SQUAT, { ...entry(BENCH, []).target, weight: 0, sets: 3 })
    swapEntry(s, 0, SQUAT)
    expect(s.active.entries[0]).toEqual(added); expect(added.sets[0].w).toBeGreaterThan(50)
  })
})

describe('removing an exercise', () => {
  it('shows the one that follows, or the last; a superset of one is none', () => {
    const s = state([entry(ROW, sets(0, 1)), entry(BENCH, sets(0, 1), { sg: 'x' }), entry(SQUAT, sets(0, 1), { sg: 'x' })])
    removeEntry(s, 2); expect(ids(s)).toEqual([ROW, BENCH]); expect(s.active.cur).toBe(1); expect(s.active.entries[1].sg).toBeUndefined()
    removeEntry(s, 0); expect(s.active.cur).toBe(0)
    removeEntry(s, 0); expect(s.active).toMatchObject({ cur: 0, entries: [] })
  })
})
