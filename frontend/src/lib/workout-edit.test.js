import { describe, expect, it } from 'vitest'
import { saveWorkout } from './workout-edit.js'

const set = (w, r = 8, done = true) => ({ w, r, done })
const workout = (id, d, weights, extra = {}) => ({ id, d, start: Date.parse(d + 'T10:00:00'), end: Date.parse(d + 'T11:00:00'), name: id, entries: [{ id: '0025', topW: Math.max(...weights), sets: weights.map(w => set(w)) }], prs: [], vol: 0, ...extra })
const state = () => ({ unit: 'kg', exWeights: { '0025': { w: 75, d: '2026-12-21' } }, workouts: [workout('a', '2026-12-14', [70]), workout('b', '2026-12-21', [75], { prs: ['0025'] })] })
const clone = value => JSON.parse(JSON.stringify(value))

describe('saveWorkout', () => {
  it('replaces an edited workout and its volume', () => {
    const s = state(), edited = clone(s.workouts[1])
    edited.entries[0].sets = [set(72.5, 10)]
    saveWorkout(s, edited)
    expect(s.workouts).toHaveLength(2)
    expect(s.workouts[1]).toMatchObject({ id: 'b', vol: 725, prs: ['0025'] })
    expect(s.workouts[1].entries[0].topW).toBe(72.5)
  })
  it('forgets a mistyped record', () => {
    const s = state()
    s.workouts[1] = workout('b', '2026-12-21', [750], { prs: ['0025'] }); s.exWeights['0025'].w = 750
    const edited = clone(s.workouts[1]); edited.entries[0].sets = [set(65)]
    saveWorkout(s, edited)
    expect(s.exWeights['0025'].w).toBe(70)
    expect(s.workouts[1].prs).toEqual([])
  })
  it('keeps a heavier working weight that came from somewhere else', () => {
    const s = state(); s.exWeights['0025'].w = 80
    const edited = clone(s.workouts[1]); edited.entries[0].sets = [set(60)]
    saveWorkout(s, edited)
    expect(s.exWeights['0025'].w).toBe(80)
  })
  it('puts a past workout in date order and works out later records again', () => {
    const s = state()
    saveWorkout(s, { ...workout('new', '2026-12-18', [90]), prs: undefined, vol: undefined })
    expect(s.workouts.map(w => w.id)).toEqual(['a', 'new', 'b'])
    expect(s.workouts.map(w => w.prs)).toEqual([[], ['0025'], []])
    expect(s.exWeights['0025']).toEqual({ w: 90, d: '2026-12-18' })
  })
  it('moves a workout to another day', () => {
    const s = state(), edited = { ...clone(s.workouts[1]), d: '2026-12-10' }
    saveWorkout(s, edited)
    expect(s.workouts.map(w => w.id)).toEqual(['b', 'a'])
  })
  it('drops exercises without a finished set', () => {
    const s = state(), edited = clone(s.workouts[1])
    edited.entries.push({ id: '0043', sets: [set(60, 8, false)] })
    saveWorkout(s, edited)
    expect(s.workouts[1].entries.map(e => e.id)).toEqual(['0025'])
  })
  it('does not call a rounded converted weight a record', () => {
    const s = { unit: 'lb', exWeights: {}, workouts: [workout('a', '2026-12-14', [165.347], { prs: ['0025'] })] }
    saveWorkout(s, workout('b', '2026-12-21', [165.5]))
    expect(s.workouts.map(w => w.prs)).toEqual([['0025'], []])
  })
})
