import { describe, expect, it } from 'vitest'
import { moveOnce, onceFor, asOption, backFrom, bringBack, daysToSwap, dropStandIn, keepOnce, mustAsk, onlyTwo, partnerOf, routineOn, standIn, swapAlways, swapDays, swapOnce, takeBack, trade, untrade } from './own-swap.js'
import { exercisesFor, programState, startProgram, stopProgram } from './ready-plans.js'
import { EXIDX } from './exercises.js'
import plans from './ready-plans.json'

const MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', THU = '2027-01-07', FRI = '2027-01-08', SAT = '2027-01-09'
const PRESS = '0739', HACK = '0743', ids = { a: 'A', b: 'B', c: 'C', d: 'D' }
const heavy = (Array.isArray(plans) ? plans : plans.plans).find(plan => plan.name === 'Heavy strength, 4 days')
const bare = () => ({ routines: [], workouts: [], week: {}, dayPlan: {}, program: null, active: null, exWeights: {}, customEx: [] })
// Squat Monday, bench press Tuesday, deadlift Thursday, overhead press Friday.
const state = () => { const s = bare(); startProgram(s, heavy, { days: [1, 2, 4, 5], start: MON, ids }); return s }
const week = (s, today) => [MON, TUE, WED, THU, FRI, SAT].map(iso => routineOn(s, iso, today)?.id || '-').join('')
const at = s => s.routines[0].ex.findIndex(e => e.id === PRESS)

describe('two days trade places', () => {
  it('changes only these two dates, and back leaves nothing behind', () => {
    const s = state()
    swapDays(s, MON, THU, MON)
    expect(week(s, MON)).toBe('CB-AD-')
    expect(routineOn(s, '2027-01-11', MON).id).toBe('A')
    swapDays(s, MON, THU, MON)
    expect(week(s, MON)).toBe('AB-CD-')
    expect(s.dayPlan).toEqual({})
  })
  it('trades with a rest day', () => {
    const s = state()
    swapDays(s, MON, WED, MON)
    expect(week(s, MON)).toBe('-BACD-')
    expect(s.dayPlan).toEqual({ [MON]: 'rest', [WED]: 'A' })
    expect(programState(s, MON, MON)).toMatchObject({ week: 1, planned: 4 })
  })
  it('offers a week from today on, without the past, what is done, and the same workout', () => {
    const s = state(), days = (iso, today) => daysToSwap(s, iso, today).map(day => `${day.iso.slice(8)}${day.routine?.id || '-'}`).join(' ')
    expect(days(FRI, FRI)).toBe('09- 10- 11A 12B 13- 14C')
    expect(days(MON, '2027-01-02')).toBe('05B 06- 07C 08D 09- 10-')             // the plan starts on Monday: nothing before it
    expect(days(MON, TUE)).toBe('')
    expect(days(SAT, SAT)).toBe('11A 12B 14C 15D')
    s.workouts.push({ id: 'w', d: FRI, routineId: 'D', entries: [] })
    expect(days(FRI, FRI)).toBe('')
    expect(days(SAT, FRI)).toBe('11A 12B 14C')
  })
  it('works without a ready-made plan, and with a workout that was deleted', () => {
    const s = { ...bare(), routines: [{ id: 'X', ex: [] }, { id: 'Y', ex: [] }], week: { 1: 'X', 2: 'gone', 4: 'Y' } }
    swapDays(s, MON, THU, MON); expect(week(s, MON)).toBe('Y--X--')
    swapDays(s, TUE, WED, MON); expect(s.dayPlan).toEqual({ [MON]: 'Y', [THU]: 'X' })
  })
  it('knows the other date of a trade, and takes trades back', () => {
    const s = state()
    swapDays(s, MON, THU, MON); swapDays(s, TUE, WED, MON)
    expect([MON, TUE, WED, THU, FRI].map(iso => partnerOf(s, iso, MON)?.slice(8))).toEqual(['07', '06', '05', '04', undefined])
    expect(partnerOf(s, MON, TUE)).toBeNull()
    untrade(s, 'B', MON); expect(week(s, MON)).toBe('CB-AD-')
    untrade(s, null, MON); expect(s.dayPlan).toEqual({})
    swapDays(s, MON, THU, MON); s.workouts.push({ id: 'w', d: MON, routineId: 'C', entries: [] })
    untrade(s, null, MON); expect(week(s, MON)).toBe('CB-AD-')                                                  // one of them is done: it stays
    s.workouts = []; s.dayPlan = {}
    swapDays(s, MON, WED, MON); swapDays(s, WED, FRI, MON); swapDays(s, FRI, '2027-01-09', MON)                // one after another
    expect(partnerOf(s, MON, MON)).toBeNull()
    untrade(s, null, MON); expect(s.dayPlan).toEqual({})
    s.dayPlan[WED] = 'A'; untrade(s, null, MON); expect(s.dayPlan).toEqual({ [WED]: 'A' })                   // put there by hand, not traded
  })
  it('undo is for these dates, and for nothing that was changed again', () => {
    const s = state(), i = at(s)
    swapOnce(s, 'A', i, PRESS, { id: HACK }, MON, MON)
    const before = structuredClone(s), on = iso => ({ iso, routine: routineOn(s, iso, MON) })
    trade(s, on(MON), on(THU), MON)
    const back = backFrom(s, before, [MON, THU]), other = structuredClone(s)
    takeBack(s, back); expect(s).toEqual(before)
    other.dayPlan[THU] = 'rest'; bringBack(other, 'A', i, PRESS, THU); takeBack(other, back)
    expect(other.dayPlan).toEqual({ [THU]: 'rest' })
  })
  it('a workout moved into the last week does not end the plan early', () => {
    const s = state(), weeks = heavy.weeks, day = n => new Date(Date.parse(MON + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), last = (weeks - 1) * 7
    const train = n => s.workouts.push({ id: 'w' + n, d: day(n), routineId: routineOn(s, day(n), day(n)).id, entries: [{ sets: [{ done: true }] }] })
    for (let n = 0; n < last - 3; n++) if (routineOn(s, day(n), day(n))) train(n)
    swapDays(s, day(last - 3), day(last + 2), day(last - 3))                                                // Friday of the week before, and its Wednesday
    for (const n of [0, 1, 2, 3]) train(last + n)
    expect(programState(s, day(last + 4), day(last + 4))).toMatchObject({ state: 'on', done: 4, planned: 5 })
    expect(routineOn(s, day(last + 4), day(last + 4)).id).toBe('D')
  })
  it('with workouts that take turns, a week whose last workout is moved on does not count', () => {
    const s = bare(), turns = { ...heavy, days: 1, routines: heavy.routines.slice(0, 2), alternate: [['a'], ['b']] }
    startProgram(s, turns, { days: [5], start: MON, ids })
    const weeks = () => [0, 1, 2].map(n => [1, 4].map(d => routineOn(s, `2027-01-${String(4 + 7 * n + d).padStart(2, '0')}`, FRI)?.id || '-').join('')).join(' ')
    expect(weeks()).toBe('-A -B -A')
    expect([onlyTwo(s, FRI, [{ iso: '2027-01-12' }], FRI), onlyTwo(s, FRI, [{ iso: '2027-01-09' }], FRI), onlyTwo(state(), MON, daysToSwap(state(), MON, MON), MON)]).toEqual([false, true, true])
    swapDays(s, FRI, '2027-01-12', FRI)
    expect(weeks()).toBe('-- AA -B')
    expect(programState(s, '2027-01-12', '2027-01-12').week).toBe(programState(s, '2027-01-12', FRI).week)      // the same before and after Monday
  })
  it('a workout that was switched in the last week is there besides the others', () => {
    const s = state(), day = n => new Date(Date.parse(MON + 'T12:00:00Z') + ((heavy.weeks - 1) * 7 + n) * 864e5).toISOString().slice(0, 10)
    const train = (d, routineId) => s.workouts.push({ id: 'w' + s.workouts.length, d, routineId, entries: [{ sets: [{ done: true }] }] })
    for (let n = 0; n < heavy.weeks - 1; n++) train(new Date(Date.parse(MON + 'T12:00:00Z') + n * 7 * 864e5).toISOString().slice(0, 10), 'A')
    train(day(0), 'A'); s.dayPlan[day(0)] = 'B'; train(day(0), 'B')
    for (const n of [1, 3]) train(day(n), routineOn(s, day(n), day(n)).id)
    expect(routineOn(s, day(4), day(4))?.id).toBe('D')
  })
  it('cardio without sets becomes an exercise with the usual ones', () => {
    const s = state(), i = at(s)
    const run = Object.keys(EXIDX).find(id => EXIDX[id].bp === 'cardio')
    s.routines[0].ex[i] = { id: run, mode: 'cardio', min: 20 }
    swapAlways(s, 'A', i, run, { id: HACK })
    expect(s.routines[0].ex[i].sets).toBeGreaterThan(0)
  })
  it('asks only about today, and never about a trainer’s workout', () => {
    const s = { ...state(), active: { routineId: 'A' } }
    expect([mustAsk(s, MON, 'B', MON), mustAsk(s, MON, null, MON), mustAsk(s, MON, 'A', MON), mustAsk(s, TUE, 'B', MON)]).toEqual([true, true, false, false])
    expect(mustAsk({ ...s, active: { routineId: null } }, MON, 'A', MON)).toBe(true)
    expect(mustAsk({ ...s, active: { routineId: null, assignedSessionId: 'x' } }, MON, 'A', MON)).toBe(false)
    expect(mustAsk({ ...s, active: null }, MON, 'A', MON)).toBe(false)
  })
})

describe('one exercise', () => {
  const list = (s, iso) => exercisesFor(s, s.routines[0], iso, MON).map(e => e.id)
  it('for one day: that day only, the plan keeps its own', () => {
    const s = state(), i = at(s), before = structuredClone(s.routines[0].ex[i])
    swapOnce(s, 'A', i, PRESS, { id: HACK, autoWeight: true }, MON, MON)
    expect(list(s, MON)[i]).toBe(HACK)
    expect(list(s, '2027-01-11')[i]).toBe(PRESS)
    const today = exercisesFor(s, s.routines[0], MON, MON)[i]
    expect(today).toMatchObject({ sets: before.sets, reps: before.reps, restSec: before.restSec, autoWeight: true })
    expect(JSON.stringify(exercisesFor(s, s.routines[0], '2027-01-11', MON))).not.toContain('once')
    expect(standIn(s.routines[0].ex[i], MON).id).toBe(HACK)
    expect(standIn(s.routines[0].ex[i], TUE)).toBeNull()
    bringBack(s, 'A', i, PRESS, MON)
    expect(s.routines[0].ex[i]).toEqual(before)
  })
  it('for several days, each its own, with the numbers of now', () => {
    const s = state(), i = at(s), ex = () => s.routines[0].ex[i]
    swapOnce(s, 'A', i, PRESS, { id: HACK }, MON, MON); swapOnce(s, 'A', i, PRESS, { id: '0042' }, '2027-01-11', MON)
    expect([list(s, MON)[i], list(s, '2027-01-11')[i], list(s, '2027-01-18')[i]]).toEqual([HACK, '0042', PRESS])
    const { once, ...own } = ex()
    s.routines[0].ex[i] = keepOnce({ ...own, sets: 6 }, ex(), MON)
    expect([standIn(ex(), MON), standIn(ex(), '2027-01-11')]).toMatchObject([{ id: HACK, sets: 6 }, { id: '0042', sets: 6 }])
    bringBack(s, 'A', i, PRESS, MON); expect(Object.keys(ex().once)).toEqual(['2027-01-11'])
    swapOnce(s, 'A', i, PRESS, { id: HACK }, '2027-01-25', '2027-01-20'); expect(Object.keys(ex().once)).toEqual(['2027-01-25'])   // what is over is dropped
    dropStandIn(ex(), HACK); expect(ex()).not.toHaveProperty('once')
  })
  it('goes along when the day is swapped', () => {
    const s = state(), i = at(s)
    swapOnce(s, 'A', i, PRESS, { id: HACK }, MON, MON); swapDays(s, MON, THU, MON)
    expect([list(s, MON)[i], list(s, THU)[i]]).toEqual([PRESS, HACK])
  })
  it('one that stands in is in the same pair, also when the pair is made or ended afterwards', () => {
    const s = state(), i = at(s), ex = s.routines[0].ex, pair = () => exercisesFor(s, s.routines[0], MON, MON)[i].sg
    ex[i].sg = 'p'; swapOnce(s, 'A', i, PRESS, { id: HACK }, MON, MON); expect(pair()).toBe('p')
    delete ex[i].sg; expect(pair()).toBeUndefined()
    ex[i].sg = 'q'; expect(pair()).toBe('q')
  })
  it('for good: every week, without the weight of the old exercise', () => {
    const s = state(), i = at(s)
    Object.assign(s.routines[0].ex[i], { weight: 180, inc: 10, notes: 'Feet high', sg: 'p' })
    swapOnce(s, 'A', i, PRESS, { id: '0042' }, MON, MON); swapAlways(s, 'A', i, PRESS, { id: HACK })
    expect(s.routines[0].ex[i]).toMatchObject({ id: HACK, sets: 3, sg: 'p' })
    for (const key of ['weight', 'inc', 'notes', 'once', 'autoWeight']) expect(s.routines[0].ex[i]).not.toHaveProperty(key)
    expect([list(s, MON)[i], list(s, '2027-01-11')[i]]).toEqual([HACK, HACK])
  })
  it('does nothing when the workout changed meanwhile', () => {
    const s = state(), before = structuredClone(s)
    swapAlways(s, 'A', 0, PRESS, { id: HACK }); swapOnce(s, 'A', 99, PRESS, { id: HACK }, MON, MON); swapAlways(s, 'gone', 1, PRESS, { id: HACK })
    expect(s).toEqual(before)
  })
  it('a cardio exercise gets numbers of its own', () => {
    const s = { ...bare(), routines: [{ id: 'X', ex: [{ id: PRESS, sets: 3, reps: 8, mode: 'reps', restSec: 90 }] }] }, run = '0684'
    swapAlways(s, 'X', 0, PRESS, { id: run })
    expect(s.routines[0].ex[0]).toEqual({ id: run, sets: 3, min: 20, speed: 8, restSec: 90 })
  })
  it('broken data counts as nothing', () => {
    const s = state()
    for (const once of [1, 'x', [], {}, { [MON]: null }, { [MON]: 'x' }, { [MON]: {} }]) { s.routines[0].ex[1].once = once; expect(list(s, MON)[1]).toBe(s.routines[0].ex[1].id) }
  })
  it('stopping the plan leaves nothing of a swap', () => {
    const s = state()
    swapOnce(s, 'A', 1, PRESS, { id: HACK }, MON, MON); swapDays(s, MON, WED, MON); stopProgram(s)
    expect([s.dayPlan, s.routines]).toEqual([{}, []])
  })
  it('knows where the app finds the weight', () => {
    expect(asOption([{ routines: [{ ex: [{ id: HACK, autoWeight: true }] }] }], HACK)).toEqual({ id: HACK, autoWeight: true })
    expect(asOption([], HACK)).toEqual({ id: HACK })
  })
})

// What was typed in for one date only stays there, whatever happens to the workout afterwards.
it('keeps the numbers of its date when the workout gets other ones', () => {
  const was = { id: '0025', sets: 2, reps: 8, mode: 'reps', once: { ['2027-01-08']: { id: '0047', sets: 5, reps: 8, mode: 'reps' } } }, stands = now => keepOnce(now, was, '2027-01-04').once['2027-01-08']
  expect(stands({ ...was, weight: 50, prog: 'linear' })).toEqual({ id: '0047', sets: 5, reps: 8, mode: 'reps', prog: 'linear' })
  expect(stands({ ...was, sets: 3, reps: 10, repsMin: 8 })).toEqual({ id: '0047', sets: 5, reps: 10, repsMin: 8, mode: 'reps' })
  expect(onceFor(was, { id: '0289' }, '2027-01-08', '2027-01-04').once['2027-01-08']).toEqual({ id: '0289', sets: 5, reps: 8, mode: 'reps' })
  // Reps, their range and seconds follow together or not at all.
  was.once['2027-01-08'].reps = 3
  expect(stands({ ...was, reps: 10, repsMin: 6 })).toEqual({ id: '0047', sets: 5, reps: 3, mode: 'reps' })
  expect(stands({ id: '0025', sets: 2, sec: 30, mode: 'time' })).toEqual({ id: '0047', sets: 5, reps: 3, mode: 'reps' })
  const moved = structuredClone(was); moveOnce(moved, '2027-01-08', '2027-01-11')
  expect(moved.once).toEqual({ ['2027-01-11']: was.once['2027-01-08'] })
})
