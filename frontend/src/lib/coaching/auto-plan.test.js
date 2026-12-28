import { describe, expect, it } from 'vitest'
import { EXIDX } from '../exercises.js'
import { assignedTargetLabel } from './logger.js'
import { autoSets, autoWeightFor, canFindWeight, exerciseSummary } from './plan-edit.js'
import { personalPlanSource } from './plan-sources.js'

const BENCH = '0025', ROW = '0027', PULLUP = '0652'
const item = (exerciseId, weight = 0, more = {}) => ({ exerciseId, mode: 'reps', sets: [{ reps: 8, weight }], ...more })

describe('the app finds the weight', () => {
  it('is on where a weight is needed and nobody gave one', () => {
    expect(EXIDX[BENCH].eq).toBe('barbell')
    expect(autoWeightFor(item(BENCH))).toEqual({ autoWeight: true })
    expect([item(BENCH, 40), item(PULLUP), item(BENCH, 0, { mode: 'time' }), item('own', 0, { custom: {} })].map(autoWeightFor)).toEqual([{}, {}, {}, {}])
    const S = { unit: 'kg', routines: [{ id: 'r', name: 'Push', ex: [{ id: BENCH, sets: 3, reps: 8 }, { id: ROW, sets: 3, reps: 8, weight: 40 }] }], week: { 1: 'r' } }
    expect(personalPlanSource(S).days[0].exercises.map(one => !!one.autoWeight)).toEqual([true, false])
  })
  it('is never offered where more weight helps', () => {
    const helped = Object.values(EXIDX).filter(ex => /assisted/i.test(ex.n))
    expect(helped.length).toBeGreaterThan(7)
    expect(helped.filter(ex => canFindWeight(item(ex.id)))).toEqual([])
  })
  it('gives the typed weights back when it is turned off again', () => {
    const typed = [{ reps: 12, weight: 40 }, { reps: 10, weight: 45 }], on = autoSets(typed, true)
    expect(on.map(set => set.weight)).toEqual([0, 0])
    expect(autoSets([...on, { ...on[1] }], false, typed).map(set => set.weight)).toEqual([40, 45, 45])
  })
  it('is said in the plan, where no "0 kg" is left', () => {
    expect(exerciseSummary({ ...item(BENCH), autoWeight: true }, 'kg')).toBe('1 set · 8 reps · app finds the weight')
    expect(assignedTargetLabel({ mode: 'reps' }, { reps: 12, weight: 0 }, 'kg')).toBe('12 reps')
    expect(assignedTargetLabel({ mode: 'reps' }, { reps: 12, weight: 40 }, 'kg')).toBe('40 kg × 12 reps')
  })
})
