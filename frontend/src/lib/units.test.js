import { describe, expect, it } from 'vitest'
import { convertState, hasWeights, loadable, shownWeight } from './units.js'
import { buildSets, newSet } from './history.js'
import { nextPrescription } from './progression.js'

const state = () => ({
  unit: 'kg', targetW: 77, bodyweight: [{ d: '2026-12-21', w: 78.7 }],
  exWeights: { '0025': { w: 75, d: '2026-12-21' } },
  routines: [{ id: 'r', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60, inc: 2.5 }, { id: '0043', sets: 3, reps: 8, weight: 0 }] }],
  workouts: [
    { id: 'own', d: '2026-12-21', bw: 78.7, vol: 1200, entries: [{ id: '0025', topW: 75, target: { reps: 8, weight: 60, inc: 2.5 }, sets: [{ w: 75, r: 8, done: true }, { w: 33.75, r: 8, done: true }] }, { id: 'run', topW: null, sets: [{ min: 20, speed: 8, done: true }] }] },
    { id: 'coach', d: '2026-12-22', bw: null, vol: 500, assignedPrescription: { unit: 'kg', exercises: [] }, entries: [{ id: '0025', sets: [{ w: 50, r: 10, done: true }] }] }
  ],
  active: null
})

describe('convertState', () => {
  it('turns kilograms into pounds everywhere a weight is kept', () => {
    const s = state(); convertState(s, 'lb')
    expect(s.unit).toBe('lb')
    expect(s.bodyweight[0].w).toBeCloseTo(173.5, 1)
    expect(s.targetW).toBeCloseTo(169.8, 1)
    expect(s.exWeights['0025'].w).toBeCloseTo(165.3, 1)
    expect(s.workouts[0].entries[0].sets[0]).toMatchObject({ r: 8, done: true })
    expect(s.workouts[0].entries[0].sets[0].w).toBeCloseTo(165.3, 1)
    expect(s.workouts[0].entries[0].topW).toBeCloseTo(165.3, 1)
    expect(s.workouts[0].bw).toBeCloseTo(173.5, 1)
    expect(s.workouts[0].vol).toBeCloseTo(2645.5, 0)
    expect(s.workouts[0].entries[1]).toEqual({ id: 'run', topW: null, sets: [{ min: 20, speed: 8, done: true }] })
  })
  it('gives plans weights a gym can load', () => {
    const s = state(); convertState(s, 'lb')
    expect(s.routines[0].ex.map(e => e.weight)).toEqual([132.5, 0])
    expect(s.routines[0].ex[0].inc).toBe(5.5)
  })
  it('comes back to the same numbers', () => {
    const s = state(); convertState(s, 'lb'); convertState(s, 'kg')
    const before = state()
    expect(s.workouts).toEqual(before.workouts); expect(s.routines).toEqual(before.routines)
    expect(s.bodyweight).toEqual(before.bodyweight); expect(s.exWeights).toEqual(before.exWeights); expect(s.targetW).toBe(77)
  })
  it('leaves a trainer’s workout in the unit it was sent in', () => {
    const s = state(); convertState(s, 'lb')
    expect(s.workouts[1].entries[0].sets[0].w).toBe(50); expect(s.workouts[1].vol).toBe(500)
  })
  it('converts a workout in progress and drops advice written in the old unit', () => {
    const s = state()
    s.active = { id: 'a', bw: null, entries: [{ id: '0025', plan: { why: ['{0} {1} more', 5, 'kg'] }, target: { weight: 60 }, sets: [{ w: 60, r: 8, done: false }, { w: 75, r: 8, done: true }] }] }
    convertState(s, 'lb')
    expect(s.active.entries[0].sets[0].w).toBe(132.5)
    expect(s.active.entries[0].sets[1].w).toBeCloseTo(165.3, 1)
    expect(s.active.entries[0].plan).toBeUndefined()
  })
  it('leaves a trainer’s workout in progress alone', () => {
    const s = state(); s.active = { assignedSessionId: 'x', unit: 'kg', entries: [{ id: '0025', sets: [{ w: 60, r: 8 }] }] }
    convertState(s, 'lb')
    expect(s.active.entries[0].sets[0].w).toBe(60)
  })
  it('does nothing for the same unit', () => { const s = state(); convertState(s, 'kg'); expect(s).toEqual(state()) })
})

it('hasWeights knows when there is something to convert', () => {
  expect(hasWeights({ unit: 'kg', bodyweight: [], workouts: [], routines: [], exWeights: {}, targetW: null, active: null })).toBe(false)
  expect(hasWeights(state())).toBe(true)
})

it('loadable tidies converted weights and leaves typed ones alone', () => {
  expect([165.347, 22.7, 61.25, 0].map(loadable)).toEqual([165.5, 22.7, 61.25, 0])
})

it('shownWeight hides the decimals a conversion leaves behind', () => {
  expect([165.347, 33.75, 80, null].map(shownWeight)).toEqual([165.3, 33.75, 80, null])
})

describe('the next workout after switching units', () => {
  const s = state(); s.workouts[1].d = '2026-12-01'; s.workouts.reverse(); s.workouts[1].entries[0].sets[0].r = 5; convertState(s, 'lb')
  it('starts from a weight a gym can load', () => expect(buildSets(s, s.routines[0].ex[0]).map(set => set.w)).toEqual([165.5, 165.5, 165.5]))
  it('and is advised one too', () => expect(nextPrescription(s, { id: '0025', sets: 3, reps: 8, weight: 60, prog: 'linear', mode: 'reps' }, null)).toMatchObject({ kind: 'hold', weight: 165.5 }))
})

it('newSet repeats the set before it, not yet done', () => {
  expect(newSet({ id: '0025', target: { reps: 8 }, sets: [{ w: 60, r: 7, rir: 1, done: true }] })).toEqual({ w: 60, r: 7, done: false })
  expect(newSet({ id: '0025', target: { mode: 'time', sec: 30 }, sets: [] })).toEqual({ sec: 30, w: 0, done: false })
  expect(newSet({ id: '0025', target: null, sets: [] })).toEqual({ w: 0, r: 10, done: false })
})
