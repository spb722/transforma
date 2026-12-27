import { describe, expect, it } from 'vitest'
import { clashNames } from './clash-names.js'
import { fmtDate } from './format.js'
import { mergeStates } from './merge-states.js'
import { DEF } from './state.js'

const day = fmtDate('2026-01-12', true)
const names = (mine, theirs) => clashNames(mergeStates(null, { ...DEF, ...mine }, { ...DEF, ...theirs }).clashes)

describe('what the person reads when two versions were found', () => {
  it('names records', () => {
    const push = w => ({ workouts: [{ id: 'a', d: '2026-01-12', name: 'Push', entries: [{ id: '0025', sets: [{ w, r: 8, done: true }] }] }] })
    expect(names(push(60), push(65))).toBe(`Push (${day})`)
    expect(names({ routines: [{ id: 'r', name: 'Legs', ex: [] }] }, { routines: [{ id: 'r', name: 'Legs', ex: [{ id: '0025' }] }] })).toBe('Legs')
    expect(names({ customEx: [{ id: 'c', n: 'my press', t: 'chest' }] }, { customEx: [{ id: 'c', n: 'my press', t: 'delts' }] })).toBe('my press')
    expect(names({ bodyweight: [{ d: '2026-01-12', w: 80 }] }, { bodyweight: [{ d: '2026-01-12', w: 81 }] })).toBe(`Body weight (${day})`)
  })

  const routines = [{ id: 'r1', name: 'Push', ex: [] }, { id: 'r2', name: 'Pull', ex: [] }]
  it('names a day of the week and a single day', () => {
    expect(names({ routines, week: { 1: 'r1' } }, { routines, week: { 1: 'r2' } })).toBe('Week schedule (Monday)')
    expect(names({ dayPlan: { '2026-01-12': 'rest' } }, { dayPlan: { '2026-01-12': 'r1' } })).toBe(`Plan (${day})`)
  })

  it('names settings, once each', () => {
    expect(names({ targetW: 70 }, { targetW: 75 })).toBe('Target weight')
    expect(names({ restSec: 60 }, { restSec: 120 })).toBe('Rest timer')
    expect(names({ reminder: { on: true, time: '07:00', tz: 'UTC' } }, { reminder: { on: true, time: '09:00', tz: 'Asia/Kolkata' } })).toBe('Workout day reminder')
    expect(names({ coach: { cadence: 'weekly', profile: { goal: 'a' } } }, { coach: { cadence: 'off', profile: { goal: 'b' } } })).toBe('Coach')
  })

  it('survives an empty version and a whole setting of another shape', () => {
    expect(clashNames([{ list: 'week', id: '3', kept: 'r1', other: null }, { list: 'settings', id: 'coach', kept: {}, other: null },
      { list: 'settings', id: 'week', kept: {}, other: 'x' }])).toBe('Week schedule (Wednesday), Coach, Week schedule')
  })

  it('shows a few and counts the rest', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ list: 'routines', id: i, other: { name: 'R' + i } }))
    expect(clashNames(many)).toBe('R0, R1, R2, R3, R4, R5, R6, R7, 2 more')
    expect(clashNames(many.slice(0, 1), 5)).toBe('R0, 5 more')
  })
})
