import { describe, expect, it } from 'vitest'
import { exerciseSummary, planProblem, resizeSets, freeWeekday, sameSets, targetFields } from './plan-edit.js'

const weights = (...values) => values.map(weight => ({ reps: 8, weight }))
const bench = (changes = {}) => ({ entryId: 'e1', name: 'Bench', mode: 'reps', sets: weights(50), ...changes })
const plan = (...days) => ({ name: 'Plan', unit: 'kg', days: days.map((day, index) => ({ id: `d${index + 1}`, name: `Day ${index + 1}`, weekdays: [index + 1], exercises: [bench()], ...day })) })

describe('resizeSets', () => {
  it('keeps every existing set and copies the last one when growing', () => {
    expect(resizeSets([50, 55, 60], 4)).toEqual([50, 55, 60, 60])
    expect(resizeSets(weights(50, 55, 60), 4)).toEqual(weights(50, 55, 60, 60))
  })
  it('gives the added set its own object', () => {
    const sets = resizeSets(weights(50), 2)
    expect(sets[1]).not.toBe(sets[0])
  })
  it('drops from the end when shrinking', () => {
    expect(resizeSets(weights(50, 55, 60), 2)).toEqual(weights(50, 55))
  })
  it('stays between 1 and 20 sets', () => {
    expect(resizeSets(weights(50, 55), 0)).toEqual(weights(50))
    expect(resizeSets(weights(50), 34)).toHaveLength(20)
    expect(resizeSets(weights(50), NaN)).toHaveLength(1)
  })
  it('starts from the fallback when there is no set to copy', () => {
    expect(resizeSets([], 2, { reps: 8, weight: 0 })).toEqual(weights(0, 0))
  })
  it('does not change the list it was given', () => {
    const sets = weights(50, 55)
    resizeSets(sets, 1)
    expect(sets).toEqual(weights(50, 55))
  })
})

describe('sameSets', () => {
  const same = (sets, mode = 'reps') => sameSets(sets, targetFields(mode, 'kg'))
  it('is true when one line of numbers can stand for every set', () => {
    expect([same(weights(50)), same(weights(50, 50)), same(weights(50, 55)), same([{ reps: 8, weight: 50 }, { reps: 10, weight: 50 }])]).toEqual([true, true, false, false])
  })
  it('takes a missing number for 0, and looks only at what the exercise asks for', () => {
    expect([same([{ reps: 8 }, { reps: 8, weight: 0 }]), same([{ seconds: 45 }, { seconds: 45, reps: 3 }], 'time'), same([{ minutes: 20, speed: 5 }, { minutes: 20, speed: 6 }], 'cardio')]).toEqual([true, true, false])
  })
})

describe('exerciseSummary', () => {
  it('says one number when sets match and a range when they differ', () => {
    expect(exerciseSummary({ mode: 'reps', sets: weights(50, 50, 50) }, 'kg')).toBe('3 sets · 8 reps · 50 kg')
    expect(exerciseSummary({ mode: 'reps', sets: weights(50, 60, 55) }, 'kg')).toBe('3 sets · 8 reps · 50–60 kg')
    expect(exerciseSummary({ mode: 'reps', sets: [{ reps: 12, weight: 20 }, { reps: 8, weight: 22.5 }] }, 'lb')).toBe('2 sets · 8–12 reps · 20–22.5 lb')
  })
  it('leaves out a weight or speed nobody set', () => {
    expect(exerciseSummary({ mode: 'reps', sets: [{ reps: 1 }] }, 'kg')).toBe('1 set · 1 rep')
    expect(exerciseSummary({ mode: 'cardio', sets: [{ minutes: 20, speed: 0 }] }, 'kg')).toBe('1 set · 20 min')
  })
  it('covers time and cardio', () => {
    expect(exerciseSummary({ mode: 'time', sets: [{ seconds: 45, weight: 10 }, { seconds: 60, weight: 10 }] }, 'kg')).toBe('2 sets · 45–60 sec · 10 kg')
    expect(exerciseSummary({ mode: 'cardio', sets: [{ minutes: 20, speed: 8 }] }, 'lb')).toBe('1 set · 20 min · 8 km/h')
  })
})

describe('planProblem', () => {
  it('accepts a complete plan', () => {
    expect(planProblem(plan({}, {}))).toBe(null)
  })
  it('points at the exercise without a name', () => {
    expect(planProblem(plan({}, { exercises: [bench(), bench({ entryId: 'e2', name: '  ' })] }))).toEqual({ dayId: 'd2', entryId: 'e2', message: 'Exercise 2 in Day 2 needs a name.' })
  })
  it('points at the day that cannot be sent', () => {
    expect(planProblem(plan({ name: '' }))).toEqual({ dayId: 'd1', message: 'Workout 1 needs a name.' })
    expect(planProblem(plan({ name: 'x'.repeat(101) }))).toEqual({ dayId: 'd1', message: 'The name of workout 1 is too long. Use up to 100 characters.' })
    expect(planProblem(plan({ weekdays: [] }))).toEqual({ dayId: 'd1', message: 'Pick a weekday for Day 1.' })
    expect(planProblem(plan({}, { weekdays: [1, 2] }))).toEqual({ dayId: 'd2', message: 'Day 2 shares a weekday with another workout. Each weekday can have one workout.' })
    expect(planProblem(plan({}, { exercises: [] }))).toEqual({ dayId: 'd2', message: 'Add at least one exercise to Day 2.' })
  })
  it('needs a plan name', () => {
    expect(planProblem({ ...plan({}), name: ' ' })).toEqual({ message: 'The plan needs a name.' })
    expect(planProblem({ ...plan({}), name: 'x'.repeat(101) })).toEqual({ message: 'The plan name is too long. Use up to 100 characters.' })
  })
})

describe('freeWeekday', () => {
  const day = (...weekdays) => ({ weekdays })
  it('gives a new training day the first weekday no other workout uses', () => {
    expect(freeWeekday([])).toEqual([1])
    expect(freeWeekday([day(1, 3), day(2)])).toEqual([4])
  })
  it('gives none when the week is full', () => expect(freeWeekday([day(1, 2, 3, 4, 5, 6, 7)])).toEqual([]))
})
