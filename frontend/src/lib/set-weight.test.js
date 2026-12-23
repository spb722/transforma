import { describe, expect, it } from 'vitest'
import { missingWeight, fillWeight } from './set-weight.js'

const barbell = { eq: 'barbell' }
const sets = (...rows) => rows.map(([w, done = false]) => ({ w, r: 10, done }))

describe('missingWeight', () => {
  it('flags a barbell set ticked at 0', () => expect(missingWeight(barbell, 'reps', sets([0]), 0)).toBe(true))
  it('accepts a set with a weight', () => expect(missingWeight(barbell, 'reps', sets([20]), 0)).toBe(false))
  it('lets a set be unticked', () => expect(missingWeight(barbell, 'reps', sets([0, true]), 0)).toBe(false))
  it('leaves body weight, band and custom exercises alone', () => {
    for (const eq of ['body weight', 'band', 'assisted', 'custom', undefined]) expect(missingWeight({ eq }, 'reps', sets([0]), 0)).toBe(false)
  })
  it('leaves timed holds and cardio alone', () => {
    for (const mode of ['time', 'cardio']) expect(missingWeight(barbell, mode, sets([0]), 0)).toBe(false)
  })
  it('asks once: a set already logged at 0 was the answer', () => expect(missingWeight(barbell, 'reps', sets([0, true], [0]), 1)).toBe(false))
})

describe('fillWeight', () => {
  it('gives later empty sets the weight that was just lifted', () => {
    const rows = sets([40, true], [0], [0])
    fillWeight(barbell, 'reps', rows, 0)
    expect(rows.map(row => row.w)).toEqual([40, 40, 40])
  })
  it('never changes a weight someone entered, a done set or an earlier set', () => {
    const rows = sets([0], [40, true], [50], [0, true])
    fillWeight(barbell, 'reps', rows, 1)
    expect(rows.map(row => row.w)).toEqual([0, 40, 50, 0])
  })
  it('does not load a body weight exercise', () => {
    const rows = sets([10, true], [0])
    fillWeight({ eq: 'body weight' }, 'reps', rows, 0)
    expect(rows[1].w).toBe(0)
  })
})
