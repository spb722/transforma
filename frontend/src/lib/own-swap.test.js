import { describe, expect, it } from 'vitest'
import { bringBack, daysToSwap, mustAsk, routineOn, standIn, swapAlways, swapDays, swapOnce, asOption } from './own-swap.js'
import { exercisesFor, programState, startProgram, stopProgram } from './ready-plans.js'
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
    swapOnce(s, 'A', i, PRESS, { id: HACK, autoWeight: true }, MON)
    expect(list(s, MON)[i]).toBe(HACK)
    expect(list(s, '2027-01-11')[i]).toBe(PRESS)
    const today = exercisesFor(s, s.routines[0], MON, MON)[i]
    expect(today).toMatchObject({ sets: before.sets, reps: before.reps, restSec: before.restSec, autoWeight: true })
    expect(JSON.stringify(exercisesFor(s, s.routines[0], '2027-01-11', MON))).not.toContain('once')
    expect(standIn(s.routines[0].ex[i], MON).id).toBe(HACK)
    expect(standIn(s.routines[0].ex[i], TUE)).toBeNull()
    bringBack(s, 'A', i, PRESS)
    expect(s.routines[0].ex[i]).toEqual(before)
  })
  it('goes along when the day is swapped', () => {
    const s = state(), i = at(s)
    swapOnce(s, 'A', i, PRESS, { id: HACK }, MON); swapDays(s, MON, THU, MON)
    expect([list(s, MON)[i], list(s, THU)[i]]).toEqual([PRESS, HACK])
  })
  it('one that stands in is in the same pair, also when the pair is made or ended afterwards', () => {
    const s = state(), i = at(s), ex = s.routines[0].ex, pair = () => exercisesFor(s, s.routines[0], MON, MON)[i].sg
    ex[i].sg = 'p'; swapOnce(s, 'A', i, PRESS, { id: HACK }, MON); expect(pair()).toBe('p')
    delete ex[i].sg; expect(pair()).toBeUndefined()
    ex[i].sg = 'q'; expect(pair()).toBe('q')
  })
  it('for good: every week, without the weight of the old exercise', () => {
    const s = state(), i = at(s)
    Object.assign(s.routines[0].ex[i], { weight: 180, inc: 10, notes: 'Feet high', sg: 'p' })
    swapOnce(s, 'A', i, PRESS, { id: '0042' }, MON); swapAlways(s, 'A', i, PRESS, { id: HACK })
    expect(s.routines[0].ex[i]).toMatchObject({ id: HACK, sets: 3, sg: 'p' })
    for (const key of ['weight', 'inc', 'notes', 'once', 'autoWeight']) expect(s.routines[0].ex[i]).not.toHaveProperty(key)
    expect([list(s, MON)[i], list(s, '2027-01-11')[i]]).toEqual([HACK, HACK])
  })
  it('does nothing when the workout changed meanwhile', () => {
    const s = state(), before = structuredClone(s)
    swapAlways(s, 'A', 0, PRESS, { id: HACK }); swapOnce(s, 'A', 99, PRESS, { id: HACK }, MON); swapAlways(s, 'gone', 1, PRESS, { id: HACK })
    expect(s).toEqual(before)
  })
  it('a cardio exercise gets numbers of its own', () => {
    const s = { ...bare(), routines: [{ id: 'X', ex: [{ id: PRESS, sets: 3, reps: 8, mode: 'reps', restSec: 90 }] }] }, run = '0684'
    swapAlways(s, 'X', 0, PRESS, { id: run })
    expect(s.routines[0].ex[0]).toEqual({ id: run, sets: 3, min: 20, speed: 8, restSec: 90 })
  })
  it('broken data counts as nothing', () => {
    const s = state()
    for (const once of [1, {}, { d: MON }, { d: MON, ex: 'x' }, { d: MON, ex: {} }]) { s.routines[0].ex[1].once = once; expect(list(s, MON)[1]).toBe(s.routines[0].ex[1].id) }
  })
  it('stopping the plan leaves nothing of a swap', () => {
    const s = state()
    swapOnce(s, 'A', 1, PRESS, { id: HACK }, MON); swapDays(s, MON, WED, MON); stopProgram(s)
    expect([s.dayPlan, s.routines]).toEqual([{}, []])
  })
  it('knows where the app finds the weight', () => {
    expect(asOption([{ routines: [{ ex: [{ id: HACK, autoWeight: true }] }] }], HACK)).toEqual({ id: HACK, autoWeight: true })
    expect(asOption([], HACK)).toEqual({ id: HACK })
  })
})
