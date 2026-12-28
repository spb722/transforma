import { describe, expect, it } from 'vitest'
import { fillNext, firstWeight, nextWeight } from './auto-weight.js'

const next = (w, r, rir, reps, unit = 'kg') => nextWeight({ w, r, rir }, reps, unit)

describe('the next set', () => {
  it('gets the weights of the example: 12, 10 and 8 reps', () => {
    expect(next(40, 12, 3, 10)).toBe(42.5)
    expect(next(42.5, 10, 2, 8)).toBe(45)
    expect(next(42.5, 10, 0, 8)).toBe(42.5)
  })
  it('gets lighter after a set that was too heavy', () => {
    expect(next(40, 10, 0, 10)).toBe(37.5)
    expect(next(60, 6, 0, 10)).toBeLessThan(55)
  })
  it('never gets heavier when less was left, for any reps', () => {
    for (const w of [2, 5, 8, 10, 20, 47.5, 100, 180]) for (const reps of [3, 5, 8, 12, 15]) for (const unit of ['kg', 'lb']) {
      const all = [0, 1, 2, 3, 4].map(rir => next(w, 10, rir, reps, unit))
      expect(all).toEqual([...all].sort((a, b) => a - b))
      expect(all[0]).toBeGreaterThan(0)
    }
  })
  it('never jumps by more than 15 percent or one step, and never up after a set that left too little', () => {
    for (let w = 1; w < 200; w += 0.5) for (const unit of ['kg', 'lb']) {
      const step = unit === 'lb' ? (w < 20 ? 2.5 : 5) : w < 10 ? 1 : 2.5
      for (const r of [5, 10, 15]) for (const rir of [0, 1, 2, 3, 4]) for (const reps of [1, 5, 10, 15]) {
        const found = next(w, r, rir, reps, unit)
        expect(found).toBeLessThanOrEqual(Math.max(w * 1.15, w + step) + 1e-9)
        if (rir <= 2 && reps >= r) expect(found).toBeLessThanOrEqual(w)
      }
    }
    expect([next(12, 10, 0, 10), next(24, 10, 0, 10, 'lb'), next(12, 12, 4, 10)]).toEqual([12, 24, 12.5])
    expect(next(100, 20, 4, 1)).toBe(115)
  })
  it('is something a gym has', () => {
    expect(next(6, 12, 4, 10)).toBe(7)
    expect(next(90, 12, 3, 10, 'lb') % 5).toBe(0)
  })
  it('says nothing without a weight, reps or an answer', () => {
    expect([next(0, 12, 3, 10), next(40, 0, 3, 10), next(40, 12, undefined, 10)]).toEqual([null, null, null])
  })
})

describe('filling in the sets', () => {
  const sets = () => [{ w: 40, r: 12, rir: 3, done: true }, { w: 0, r: 10, done: false }, { w: 0, r: 8, done: false }]
  it('fills only the next one', () => { const all = sets(); fillNext(all, 0, 'kg'); expect(all.map(set => set.w)).toEqual([40, 42.5, 0]) })
  it('follows an answer that was changed', () => { const all = sets(); fillNext(all, 0, 'kg'); all[0].rir = 0; fillNext(all, 0, 'kg'); expect(all[1].w).toBe(40) })
  it('goes on with the same weight without an answer', () => { const all = sets(); delete all[0].rir; fillNext(all, 0, 'kg'); expect(all[1].w).toBe(40) })
  it('leaves sets that are done alone', () => { const all = sets(); all[1] = { w: 50, r: 10, done: true }; fillNext(all, 0, 'kg'); expect(all.map(set => set.w)).toEqual([40, 50, 0]) })
  it('follows a corrected weight, also without an answer', () => { const all = sets(); delete all[0].rir; fillNext(all, 0, 'kg'); all[0].w = 30; fillNext(all, 0, 'kg'); expect(all[1].w).toBe(30) })
})

describe('the first set', () => {
  const plan = { target: { autoWeight: true, sets: [{ reps: 12 }, { reps: 10 }, { reps: 8 }] } }
  const done = (w, r, rir) => ({ w, r, ...(rir != null && { rir }), done: true })
  const S = (sets, { d = '2026-12-20', unit = 'kg', entry = plan, ...workout } = {}) => ({ unit, workouts: [{ d, entries: [{ id: 'bench', sets, ...entry }], ...workout }] })
  const first = (state, reps = 12, unit = 'kg') => firstWeight(state, 'bench', reps, unit, '2026-12-29')

  it('has no weight the first time, and says what to do', () => expect(first({ unit: 'kg', workouts: [] })).toEqual({ weight: null, why: ['First time: pick a weight you can lift easily.'] }))
  it('goes up after an easy first set', () => expect(first(S([done(40, 12, 3), done(42.5, 10, 2), done(45, 8, 2)]))).toEqual({ weight: 42.5, why: ['Last time was easy, so a little more today.'] }))
  it('stays when everything was done with nothing to spare', () => expect(first(S([done(40, 12, 1), done(40, 10, 1), done(42.5, 8, 0)])).weight).toBe(40))
  it('goes down when reps were missed', () => expect(first(S([done(40, 8, 0), done(35, 8, 0), done(35, 8, 0)])).weight).toBeLessThan(40))
  it('is lighter after four weeks without it', () => {
    const { weight, why } = first(S([done(40, 12, 3), done(42.5, 10, 2), done(45, 8, 2)], { d: '2026-11-20' }))
    expect(weight).toBeLessThan(40); expect(why).toEqual(['A little lighter after your break.'])
  })
  it('works from a workout of their own, without answers', () => expect(first(S([done(50, 8), done(50, 8)], { entry: { target: { reps: 8 } } }))).toEqual({ weight: 42.5, why: ['Based on your last workout.'] }))
  it('reads each workout in its own unit', () => {
    const own = S([done(100, 10, 2)], { unit: 'lb', entry: {} }), trainers = S([done(45, 10, 2)], { unit: 'lb', entry: {}, assignedPrescription: { unit: 'kg' } })
    expect(first(own, 10).weight).toBe(45)
    expect(first(trainers, 10).weight).toBe(45)
    expect(first(trainers, 10, 'lb').weight).toBe(100)
  })
  it('takes the newest by date, in whatever order they are listed', () => {
    const own = S([done(60, 10, 2)], { d: '2026-12-27' }).workouts[0], trainers = S([done(100, 10, 2)], { d: '2026-12-10' }).workouts[0]
    for (const workouts of [[own, trainers], [trainers, own]]) expect(first({ unit: 'kg', workouts }, 10).weight).toBe(60)
    expect(first({ unit: 'kg', workouts: [{ ...own, start: 5 }, { ...trainers, d: own.d, start: 9 }] }, 10).weight).toBe(100)
  })
  it('never calls a heavier weight lighter', () => {
    const { weight } = first(S([done(40, 12, 3), done(45, 10, 3), done(50, 8, 3)], { d: '2026-10-10' }))
    expect(weight).toBeLessThanOrEqual(40)
  })
  it('gets past damaged history and a goal of 0 reps', () => {
    const state = S([done(40, 12, 2)], { entry: { target: { sets: [null] } } })
    state.workouts.push({ d: '2026-12-28', entries: [{ id: 'bench', sets: null }] }, { d: '2026-12-28' })
    expect(first(state).weight).toBe(40); expect(first(state, 0).weight).toBe(40)
  })
  it('skips a last time without weight', () => {
    const state = S([done(40, 12, 2)]); state.workouts.push({ d: '2026-12-28', entries: [{ id: 'bench', sets: [{ w: 0, r: 12, done: true }, { w: 99, r: 9, done: false }] }] })
    expect(first(state).weight).toBe(40)
  })
})
