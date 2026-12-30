import { describe, expect, it } from 'vitest'
import { applyPrescription, nextPrescription } from './progression.js'
import { fillFirst, fillNext, firstWeight, gotReps, nextSet } from './auto-weight.js'
import { fingerprint } from './format.js'

// A leg exercise with reps that a trainer set, so only the weight changes.
const nextWeight = (set, reps, unit, leave, kind = 'legs') => nextSet(set, { reps }, unit, leave, kind)?.w ?? null
const next = (w, r, rir, reps, unit = 'kg') => nextWeight({ w, r, rir }, reps, unit)
const SQUAT = '0743', BENCH = '0025', CURL = '0294'      // legs, upper body, small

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
  it('goes up a step after "4 or more", also where rounding would keep the weight', () => {
    const climb = (w, leave, unit) => { const sets = Array.from({ length: 4 }, () => ({ w: 0, r: 8 })); sets[0].w = w; sets.forEach((set, i) => { Object.assign(set, { rir: 4, done: true }); fillNext({ id: SQUAT, sets, target: { left: leave } }, i, unit) }); return sets.map(set => set.w) }
    expect(climb(10, 1, 'kg')).toEqual([10, 12.5, 15, 17.5])
    expect(climb(10, 2, 'kg')).toEqual([10, 12.5, 15, 17.5])
    expect(climb(3, 1, 'kg')).toEqual([3, 4, 5, 6])
    expect(climb(20, 2, 'lb')).toEqual([20, 25, 30, 35])
    for (let w = 1; w < 200; w += 0.5) for (const unit of ['kg', 'lb']) for (const leave of [1, 2]) expect(nextWeight({ w, r: 8, rir: 4 }, 8, unit, leave)).toBeGreaterThan(w)
  })
  it('stays when more should be left, reps are missing or fewer than 4 were left', () => {
    const kept = (r, rir, leave) => nextWeight({ w: 10, r, rir }, 8, 'kg', leave)
    expect([kept(8, 4, 3), kept(8, 4, 4), kept(7, 4, 1), kept(8, 3, 1)]).toEqual([10, 10, 10, 10])
  })
  it('is something a gym has', () => {
    expect(next(6, 12, 4, 10)).toBe(7)
    expect(next(90, 12, 3, 10, 'lb') % 5).toBe(0)
  })
  it('says nothing without a weight, reps or an answer', () => {
    expect([next(0, 12, 3, 10), next(40, 0, 3, 10), next(40, 12, undefined, 10)]).toEqual([null, null, null])
  })
})

describe('the size of the exercise', () => {
  const heavier = (w, kind, leave) => nextWeight({ w, r: 8, rir: 4 }, 5, 'kg', leave, kind)
  it('lets legs go up by 15 percent at most, the upper body by 10, and a small exercise by one step', () => {
    expect(['legs', 'upper', 'small'].map(kind => heavier(100, kind, 1))).toEqual([115, 110, 102.5])
  })
  it('goes up one step at a time where 3 or more should be left', () => {
    expect(['legs', 'upper', 'small'].map(kind => heavier(100, kind, 3))).toEqual([102.5, 102.5, 102.5])
  })
  it('keeps the weight of a small exercise with fixed reps where one step is too much', () => {
    expect([10, 40].map(w => nextWeight({ w, r: 8, rir: 4 }, 8, 'kg', 1, 'small'))).toEqual([10, 42.5])
  })
  // Everybody says "4 or more" after each set.
  const easy = (id, w, target, count = 6) => {
    const entry = { id, target: { sets: count, left: 1, ...target }, plan: { reps: target.repsMin }, sets: Array.from({ length: count }, () => ({ w: 0, r: target.repsMin })) }
    entry.sets[0].w = w
    entry.sets.forEach((set, i) => { Object.assign(set, { rir: 4, done: true }); fillNext(entry, i, 'kg') })
    return entry.sets.map(set => `${set.w}×${set.r}`).join(' ')
  }
  it('gives a small exercise more reps first, then one step', () => {
    expect(easy(CURL, 10, { repsMin: 8, reps: 12 })).toBe('10×8 10×10 10×12 12.5×8 12.5×10 12.5×12')
    expect(easy(CURL, 40, { repsMin: 12, reps: 15 })).toBe('40×12 40×14 40×15 42.5×12 42.5×14 42.5×15')
  })
  it('gives a large one more weight, but more reps first where a step is large', () => {
    expect(easy(SQUAT, 40, { repsMin: 8, reps: 12 }, 4)).toBe('40×8 45×8 50×8 55×8')
    expect(easy(BENCH, 40, { repsMin: 8, reps: 12 }, 4)).toBe('40×8 42.5×8 45×8 47.5×8')
    expect(easy(SQUAT, 10, { repsMin: 8, reps: 12 }, 4)).toBe('10×8 10×10 10×12 12.5×8')
    expect(easy(BENCH, 20, { repsMin: 8, reps: 12 }, 4)).toBe('20×8 20×10 20×12 22.5×8')
  })
  const two = (rir, { r = 10, w = 10, target, ...set } = {}) => ({ id: CURL, plan: { reps: 8 }, target: { sets: 2, repsMin: 8, reps: 12, left: 2, ...target }, sets: [{ w, r, rir, done: true }, { w: 0, r: 8, ...set }] })
  const after = entry => { fillNext(entry, 0, 'kg'); return [entry.sets[1].w, entry.sets[1].r] }
  it('adds only as many reps as were left over, and follows a corrected answer', () => {
    expect([4, 3, 2].map(rir => after(two(rir)))).toEqual([[10, 12], [10, 11], [10, 10]])
    const entry = two(4); after(entry); entry.sets[0].rir = 0
    expect(after(entry)).toEqual([10, 8])
  })
  it('goes up from the top only if the low reps can be done with it, or after "4 or more"', () => {
    const top = (rir, w) => after(two(rir, { r: 12, w }))
    expect([2, 3, 4].map(rir => top(rir, 10))).toEqual([[10, 12], [10, 12], [12.5, 8]])
    expect([2, 3].map(rir => top(rir, 40))).toEqual([[40, 12], [42.5, 8]])
  })
  it('never asks for more in a lighter week, nor without an answer', () => {
    expect(after(two(4, { target: { light: true } }))).toEqual([10, 8])
    expect(after(two(undefined))).toEqual([10, 8])
  })
  it('never changes the reps of a trainer', () => { expect(after(two(4, { target: { sets: [{ reps: 10 }, { reps: 8 }] } }))[1]).toBe(8) })
  it('knows when a set got more reps instead of more weight', () => {
    const [more, same] = [two(4), two(2, { r: 8 })]; after(more); after(same)
    expect([gotReps(more, 1), gotReps(same, 1), gotReps(more, 0)]).toEqual([true, false, false])
  })
  it('never makes a set harder than the last one after an answer that left too little', () => {
    for (const id of [SQUAT, BENCH, CURL]) for (const w of [3, 8, 10, 12, 22.5, 60]) for (let r = 5; r <= 8; r++) for (const left of [1, 2, 3, 4]) for (let rir = 0; rir < left; rir++) {
      const [weight, reps] = after({ ...two(rir, { r, w, target: { left } }), id })
      expect(weight).toBeLessThanOrEqual(w); expect(reps).toBe(8)
    }
  })
})

describe('filling in the sets', () => {
  const sets = () => [{ w: 40, r: 12, rir: 3, done: true }, { w: 0, r: 10, done: false }, { w: 0, r: 8, done: false }]
  it('fills only the next one', () => { const all = sets(); fillNext({ sets: all }, 0, 'kg'); expect(all.map(set => set.w)).toEqual([40, 42.5, 0]) })
  it('follows an answer that was changed', () => { const all = sets(); fillNext({ sets: all }, 0, 'kg'); all[0].rir = 0; fillNext({ sets: all }, 0, 'kg'); expect(all[1].w).toBe(40) })
  it('goes on with the same weight without an answer', () => { const all = sets(); delete all[0].rir; fillNext({ sets: all }, 0, 'kg'); expect(all[1].w).toBe(40) })
  it('leaves sets that are done alone', () => { const all = sets(); all[1] = { w: 50, r: 10, done: true }; fillNext({ sets: all }, 0, 'kg'); expect(all.map(set => set.w)).toEqual([40, 50, 0]) })
  it('follows a corrected weight, also without an answer', () => { const all = sets(); delete all[0].rir; fillNext({ sets: all }, 0, 'kg'); all[0].w = 30; fillNext({ sets: all }, 0, 'kg'); expect(all[1].w).toBe(30) })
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
  it('skips a last time of which nothing is left in the other unit', () => {
    const pound = { d: '2026-12-28', assignedPrescription: { unit: 'lb' }, entries: [{ id: 'x', target: { sets: [{ reps: 10 }] }, sets: [{ w: 1, r: 10, done: true }] }] }
    const before = { d: '2026-12-20', entries: [{ id: 'x', sets: [{ w: 20, r: 10, rir: 2, done: true }] }] }
    for (const left of [undefined, 2]) {
      expect(firstWeight({ unit: 'kg', workouts: [pound] }, 'x', 10, 'kg', '2026-12-29', left).weight).toBe(null)
      expect(firstWeight({ unit: 'kg', workouts: [pound, before] }, 'x', 10, 'kg', '2026-12-29', left).weight).toBe(20)
    }
  })
  it('skips a last time without weight', () => {
    const state = S([done(40, 12, 2)]); state.workouts.push({ d: '2026-12-28', entries: [{ id: 'bench', sets: [{ w: 0, r: 12, done: true }, { w: 99, r: 9, done: false }] }] })
    expect(first(state).weight).toBe(40)
  })
})

/* Random histories, each time the same ones: with trainers and without, half finished, with odd reps. The number at
   the end is from the file as it was before ready-made plans, apart from the step after "4 or more" and the size of an exercise (30 December),
   so nothing else changes a trainer's workouts by accident. */
function trainersWeights(count = 3000) {
  let seed = 7
  const pick = list => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return list[(seed >>> 8) % list.length] }
  const some = (most, make) => Array.from({ length: 1 + pick([...Array(most).keys()]) }, make), reps = [1, 5, 8, 10, 12, 15]
  const set = () => ({ w: pick([0, 6, 12, 20, 42.5, 80, 101.3]), r: pick([0, 4, ...reps]), ...pick([{}, { rir: pick([0, 1, 2, 3, 4]) }, { rpe: pick([6, 8, 9.5]) }]), done: pick([true, true, true, false]) })
  const own = () => pick([null, { sets: 3, reps: pick(reps) }, { sets: pick([1, 2, 3]), reps: 12, repsMin: 8, left: pick([1, 2, 3, 4]), mode: 'reps', autoWeight: true }])
  const out = []
  for (let n = 0; n < count; n++) {
    const workouts = some(4, () => {
      const trainer = pick([true, false])
      return { d: `2026-${pick(['11', '12'])}-${pick(['03', '15', '28'])}`, start: pick([1, 2]), ...(trainer && { assignedPrescription: { unit: pick(['kg', 'lb']) } }),
        entries: [{ id: 'x', sets: some(4, set), target: trainer ? { autoWeight: true, sets: some(4, () => ({ reps: pick(reps) })) } : own() }] }
    })
    const unit = pick(['kg', 'lb']), target = { autoWeight: true, mode: 'reps', sets: some(4, () => ({ reps: pick(reps) })) }
    const [entry] = fillFirst({ unit: pick(['kg', 'lb']), workouts }, [{ id: 'x', target, sets: target.sets.map(goal => ({ w: 0, r: goal.reps, done: false })) }], unit, '2026-12-29')
    entry.sets.forEach((one, i) => { Object.assign(one, { done: true, w: one.w || 20 }, pick([{}, { rir: pick([0, 1, 2, 3, 4]) }])); fillNext(entry, i, unit) })
    out.push([entry.plan.why, entry.sets.map(one => one.w)])
  }
  return fingerprint(JSON.stringify(out))
}
it('finds the same weights for a trainer as before', () => expect(trainersWeights()).toBe('af0af5ceedc7a07e'))

describe('an exercise that says how many reps to leave', () => {
  const target = { mode: 'reps', autoWeight: true, sets: 3, reps: 12, repsMin: 8, left: 2 }
  const last = (sets, changes) => ({ unit: 'kg', workouts: [{ d: '2026-12-27', entries: [{ id: 'x', target: { ...target, ...changes }, sets: sets.map(([w, r, rir]) => ({ w, r, ...(rir != null && { rir }), done: r > 0 })) }] }] })
  const first = (state, reps, left = 2) => firstWeight(state, 'x', reps, 'kg', '2026-12-29', left).weight
  it('leaves that many in the next set', () => {
    const sets = [{ w: 60, r: 10, rir: 3, done: true }, { w: 0, r: 10 }], after = left => { fillNext({ id: SQUAT, sets, target: { left } }, 0, 'kg'); return sets[1].w }
    expect([1, 3, 4].map(after)).toEqual([62.5, 60, 57.5])
    expect(after(undefined)).toBe(after(2))
  })
  it('does not get lighter while the reps climb', () => {
    expect(first(last([[100, 9, 2], [100, 9, 2], [100, 9, 1]]), 10)).toBe(100)
    expect(first(last([[100, 9], [100, 9], [100, 9]]), 10)).toBe(100)
    // A trainer's exercise still finds the old weight after the same workout.
    expect(firstWeight(last([[100, 9, 2], [100, 9, 2], [100, 9, 1]]), 'x', 10, 'kg', '2026-12-29').weight).toBe(97.5)
  })
  it('gets heavier from the top of the range, and after an easy first set', () => {
    expect(first(last([[100, 12, 2], [100, 12, 2], [100, 12, 2]]), 8)).toBe(110)
    expect(first(last([[40, 10, 3], [40, 10, 2], [40, 10, 2]]), 10)).toBe(42.5)
    expect(first(last([[20, 10, 3], [20, 10, 2], [20, 10, 2]]), 10)).toBe(20)          // 22.5 is a large step for the upper body
  })
  it('gets lighter after missed reps, a missed set, or a first set with nearly nothing left', () => {
    expect(first(last([[100, 9, 0], [100, 7, 0], [100, 6, 0]]), 8)).toBeLessThan(100)
    expect(first(last([[100, 9, 1], [100, 9, 1], [100, 0]]), 10)).toBeLessThan(100)
    expect(first(last([[100, 9, 0], [95, 9, 1], [95, 9, 1]]), 10)).toBeLessThan(100)
  })
  it('gets lighter in a lighter week, and back up after it', () => {
    const light = first(last([[100, 10, 2], [100, 10, 2], [100, 10, 2]]), 11, 4)
    expect(light).toBeLessThan(100)
    expect(light).toBeGreaterThan(85)
    expect(first(last([[light, 11, 4], [light, 11, 4]], { sets: 2, left: 4 }), 11)).toBeGreaterThanOrEqual(97.5)
  })
  it('takes a set without an answer as easy as it was meant to be, when its reps were made', () => {
    expect(first(last([[100, 12], [100, 12], [100, 12]]), 8)).toBe(110)
    expect(first(last([[100, 7], [100, 7], [100, 7]]), 8)).toBeLessThan(95)
    const light = first(last([[100, 10], [100, 10], [100, 10]]), 10, 4)
    expect(light).toBeLessThan(97.5)
    expect(first(last([[light, 10], [light, 10]], { sets: 2, left: 4 }), 10)).toBeGreaterThanOrEqual(100)
    // Not for a trainer's exercise, nor after a workout that did not say how many to leave.
    for (const [left, now] of [[2, undefined], [undefined, 2]]) expect(first(last([[100, 12], [100, 12], [100, 12]], { left }), 12, now)).toBeLessThanOrEqual(100)
  })
  it('never starts heavier than last time in a lighter week', () => {
    const light = (sets, changes) => fillFirst(last(sets, changes), [{ id: 'x', target: { ...target, sets: 2, left: 4, light: true }, sets: [{ w: 0, r: 8 }] }], 'kg', '2026-12-29')[0]
    expect(light([[60, 12, 2], [60, 12, 2], [60, 12, 2]]).sets[0].w).toBe(60)
    expect(light([[60, 12, 4], [60, 12, 4]], { sets: 2, left: 4 })).toMatchObject({ sets: [{ w: 60 }], plan: { why: ['Based on your last workout.'] } })
    expect(light([[60, 8, 2], [60, 8, 2], [60, 8, 2]]).sets[0].w).toBeLessThan(60)
  })
  it('waits with a small weight until the next one is not much too heavy', () => {
    const raises = (w, unit) => { const S = last([[w, 15, 2], [w, 15, 1], [w, 14, 0]], { reps: 15, repsMin: 12, left: 1 }); return firstWeight({ ...S, unit }, 'x', 15, unit, '2026-12-29', 1).weight }
    expect([8, 10, 12.5, 15, 17.5].map(w => raises(w, 'kg'))).toEqual([8, 10, 12.5, 15, 17.5])
    expect([15, 20, 35, 60].map(w => raises(w, 'lb'))).toEqual([15, 20, 35, 65])
    expect(first(last([[10, 12, 4], [10, 12, 4], [10, 12, 4]]), 8)).toBe(12.5)
  })
  it('goes back to the low reps only with more weight, and stays at the top while the weight waits', () => {
    const next = (sets, changes, today = '2026-12-29') => {
      const S = last(sets, changes), cfg = { id: '0025', ...target, ...changes }
      S.workouts[0].entries[0].id = cfg.id
      const plan = nextPrescription(S, cfg), [entry] = fillFirst(S, [{ id: cfg.id, target: cfg, plan, sets: applyPrescription([{ w: 0, r: 0 }, { w: 0, r: 0 }], plan) }], 'kg', today)
      expect(Object.keys(entry.plan)).toEqual(['kind', 'why', 'reps'])
      return entry.sets.map(set => [set.w, set.r])
    }
    const raise = { reps: 15, repsMin: 12, left: 1 }
    expect(next([[10, 15, 1], [10, 15, 1], [10, 15, 0]], raise)).toEqual([[10, 15], [0, 15]])
    expect(next([[10, 15], [10, 15], [10, 15]], raise)).toEqual([[10, 15], [0, 15]])
    expect(next([[10, 15, 4], [10, 15, 3], [10, 15, 2]], raise)).toEqual([[12.5, 12], [0, 12]])
    expect(next([[100, 12, 2], [100, 12, 2], [100, 12, 2]])).toEqual([[110, 8], [0, 8]])
    expect(next([[10, 14, 1], [10, 14, 1], [10, 13, 0]], raise)).toEqual([[10, 14], [0, 14]])
    // After a long break it is lighter, for the reps that are asked.
    expect(next([[100, 12, 2], [100, 12, 2], [100, 12, 2]], {}, '2027-03-01')).toEqual([[90, 12], [0, 12]])
  })
  it('is asked for by the target of today', () => {
    const [entry] = fillFirst(last([[100, 9, 2], [100, 9, 2], [100, 9, 2]]), [{ id: 'x', target, sets: [{ w: 0, r: 10 }, { w: 0, r: 10 }] }], 'kg', '2026-12-29')
    expect(entry.sets.map(set => set.w)).toEqual([100, 0])
  })
})
