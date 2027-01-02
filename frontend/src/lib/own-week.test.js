import { describe, expect, it } from 'vitest'
import { shiftDay } from './coaching/schedule.js'
import { effectiveRoutineId } from './history.js'
import { programRoutineId, startProgram, stopProgram } from './ready-plans.js'
import inside from './ready-plans.json'
import { routineOn, standIn, swapDays, swapOnce } from './own-swap.js'
import { beginPlan, beginToday, choicesFor, deleteRoutine, endPlan, otherDays, setDay, shownWeek, weekRows } from './own-week.js'

const S = more => ({ unit: 'kg', routines: [{ id: 'r', name: 'Mine', ex: [] }, { id: 'p', name: 'Pull', ex: [] }], week: {}, dayPlan: {}, workouts: [], program: null, ...more })

it('without a plan every week is the same', () => {
  const s = S({ week: { 1: 'r', 5: 'gone' } })
  expect(weekRows(s).map(row => row.routine?.id ?? '-').join(' ')).toBe('r - - - - - -')
  setDay(s, 3, 'p'); setDay(s, 1, null); setDay(s, 4, 'unknown')
  expect(s.week).toEqual({ 3: 'p', 5: 'gone' })
  s.dayPlan['2026-12-30'] = 'p'; deleteRoutine(s, 'p')
  expect(s).toMatchObject({ routines: [{ id: 'r' }], week: { 5: 'gone' }, dayPlan: {} })
})

// 28 December 2026 is a Monday, the 30th a Wednesday.
describe('the week with a ready-made plan', () => {
  const noon = iso => new Date(`${iso}T12:00:00`), WED = noon('2026-12-30'), NEXT = noon('2027-01-04')
  const begin = (start, { id = 'beginner-gym-full-body-3', days = [1, 3, 5], ...more } = {}) => {
    const s = S({ week: { 2: 'r', 6: 'p' }, program: null, ...more })
    startProgram(s, inside.plans.find(p => p.id === id), { days, start, ids: Object.fromEntries(inside.plans.find(p => p.id === id).routines.map(r => [r.id, r.id.toUpperCase()])) })
    return s
  }
  const ids = (s, now) => weekRows(s, now).map(row => row.routine?.id ?? '-').join(' ')
  it.each([[null, '-'], ['r', 'r']])('before the start a changed day is one of one’s own week, and stays when the plan is stopped: %s', (id, shown) => {
    const s = begin('2027-01-04'), week = { ...s.week }
    expect(ids(s, WED)).toBe('- r - - - p -')
    setDay(s, 6, id, WED)
    expect(ids(s, WED)).toBe(`- r - - - ${shown} -`)
    expect(s.week).toEqual(week)
    stopProgram(s)
    expect(s.week).toEqual({ 2: 'r', ...(id && { 6: id }) })
  })
  it('before the start every day is one’s own, also one that the plan will have', () => {
    const s = begin('2027-01-04')
    expect(weekRows(s, WED).some(row => row.ofPlan)).toBe(false)
    setDay(s, 3, 'p', WED)
    expect(ids(s, WED)).toBe('- r p - - p -')
    expect(ids(s, NEXT)).toBe('A - B - A - -')
    expect(weekRows(begin('2026-12-31', { days: [2, 5, 6] }), WED).filter(row => row.ofPlan).map(row => row.day)).toEqual([5, 6])
  })
  it('the row says what was chosen, on every day that opens the sheet', () => {
    for (const start of ['2026-12-28', '2026-12-30', '2026-12-31', '2027-01-04']) for (const id of ['p', null]) for (const moved of [undefined, 'rest', 'r']) {
      const s = begin(start)
      for (const { day, ofPlan } of weekRows(s, WED)) {
        if (ofPlan) continue
        const date = `2026-12-${[, 28, 29, 30, 31][day]}`
        if (moved && day && day < 5) s.dayPlan[date] = moved
        const others = weekRows(s, WED).filter(row => row.day !== day), week = shownWeek(s, '2026-12-30')
        setDay(s, day, id, WED)
        expect(weekRows(s, WED).find(row => row.day === day).routine?.id ?? null).toBe(id)
        if (shownWeek(s, '2026-12-30') !== week) break                  // the last own day is gone: now it is the first week of the plan
        expect(weekRows(s, WED).filter(row => row.day !== day)).toEqual(others)
      }
    }
  })
  it('of a plan that runs, whose first workout is next week, a free day changes there and not in this one', () => {
    const s = begin('2026-12-30', { week: {}, days: [1, 2], id: 'beginner-gym-short-2' })
    setDay(s, 5, 'p', WED)
    expect([shownWeek(s, '2026-12-30'), ids(s, WED)]).toEqual(['2027-01-04', 'A B - - p - -'])
    expect(['2027-01-01', '2027-01-08'].map(iso => effectiveRoutineId(s, iso, '2026-12-30'))).toEqual([null, 'p'])
  })
  it('with nothing of one’s own this week it is the first week of the plan, and a free day changes there', () => {
    const s = begin('2027-01-04', { week: {}, days: [2, 4], id: 'beginner-gym-short-2' })
    expect([shownWeek(s, '2026-12-30'), ids(s, WED)]).toEqual(['2027-01-04', '- A - B - - -'])
    for (const id of ['p', null]) { setDay(s, 3, id, WED); expect([shownWeek(s, '2026-12-30'), ids(s, WED)]).toEqual(['2027-01-04', `- A ${id ?? '-'} B - - -`]); expect(effectiveRoutineId(s, '2026-12-30', '2026-12-30')).toBe(null) }
    expect(s.program.before).toEqual({})
    s.dayPlan['2026-12-31'] = 'r'
    expect([shownWeek(s, '2026-12-30'), ids(s, WED)]).toEqual(['2026-12-28', '- - - r - - -'])
  })
  it('before the start also a day whose own workout was put there while another plan ran', () => {
    const s = begin('2027-01-04')
    s.week[4] = 'r'
    for (const id of ['p', null]) { setDay(s, 4, id, WED); expect(ids(s, WED).split(' ')[3]).toBe(id ?? '-') }
    expect(s.week[4]).toBe(undefined)
  })
  it('offers one’s own routines only, so the plan keeps its days', () => {
    expect(choicesFor(begin('2026-12-28'), WED).map(r => r.id)).toEqual(['r', 'p'])
    expect(choicesFor(begin('2027-01-04'), WED).map(r => r.id)).toEqual(['r', 'p'])
    const s = begin('2026-12-28')
    s.week = { 2: 'r' }                                     // replaced by something else, so there is no plan any more
    expect(choicesFor(s, WED).map(r => r.id)).toEqual(['r', 'p', 'A', 'B'])
  })
  it('a deleted workout of the plan leaves rest days, and the others keep theirs', () => {
    const s = begin('2026-12-28')
    s.dayPlan['2026-12-31'] = 'B'
    deleteRoutine(s, 'B', WED)
    expect(s.dayPlan).toEqual({})
    expect(ids(s, WED)).toBe('A - - - A - -')
    s.workouts.push({ id: 'w', d: '2026-12-28', routineId: 'A', entries: [{ id: '0043', sets: [{ done: true }] }] })
    expect(ids(s, NEXT)).toBe('- - A - - - -')
    stopProgram(s)
    expect(s.week).toEqual({ 2: 'r', 6: 'p' })
  })
  it('in all plans only the days of the deleted workout become free, this week and the next', () => {
    const MON = noon('2026-12-28'), dates = Array.from({ length: 14 }, (_, i) => shiftDay('2026-12-28', i)), said = s => dates.map(iso => programRoutineId(s, iso, dates[0]) ?? null)
    for (const { id, days, routines } of inside.plans) for (const { id: key } of routines.length > 1 ? routines : []) {
      const s = begin(dates[0], { id, days: [1, 2, 3, 4, 5, 6, 7].slice(0, days), week: {} }), gone = s.program.routines[key]
      const was = said(s)
      deleteRoutine(s, gone, MON)
      expect(said(s)).toEqual(was.map(it => (it === gone ? null : it)))
    }
  })
  it('days that traded places go back before a workout is deleted, the days change, or the plan ends or makes room for another', () => {
    // A on Monday, B on Wednesday, one's own on Saturday; the last two traded places.
    const week = s => [0, 1, 2, 3, 4, 5, 6].map(n => routineOn(s, shiftDay('2026-12-28', n), '2026-12-28')?.id || '-').join(' '), MON = noon('2026-12-28')
    const traded = (a, b) => { const s = begin('2026-12-28'); s.week[6] = 'p'; swapDays(s, a, b, '2026-12-28'); return s }, own = () => traded('2026-12-30', '2027-01-02')
    expect(week(own())).toBe('A - p - A B -')
    let s = own(); otherDays(s, [1, 3, 5], MON); expect(week(s)).toBe('A - B - A p -')
    s = own(); endPlan(s, MON); expect(week(s)).toBe('- r - - - p -')
    s = own(); beginPlan(s, inside.plans.find(plan => plan.id === 'new-gym-full-body-2'), { days: [2, 5], start: '2027-01-04' }, MON); expect(week(s)).toBe('- r - - - p -')
    s = traded('2026-12-28', '2026-12-30'); expect(week(s)).toBe('B - A - A p -'); deleteRoutine(s, 'B', MON); expect(week(s)).toBe('A - - - A p -')
  })
  it('an exercise that stands in on one date goes along when the plan starts today or has other days', () => {
    const on = (s, iso) => { const r = routineOn(s, iso, '2026-12-28'); return [r?.id, r && standIn(r.ex[0], iso)?.id] }, MON = noon('2026-12-28')
    const planned = () => { const s = begin('2027-01-04', { days: [1, 3, 5] }), { ex } = routineOn(s, '2027-01-04', '2026-12-28'); swapOnce(s, routineOn(s, '2027-01-04', '2026-12-28').id, 0, ex[0].id, { id: '0743' }, '2027-01-04', '2026-12-28'); return s }
    let s = planned(); expect(on(s, '2027-01-04')).toEqual(['A', '0743']); beginToday(s, noon('2027-01-02')); expect([routineOn(s, '2027-01-02', '2027-01-02').id, routineOn(s, '2027-01-04', '2027-01-02')]).toEqual(['A', null]); expect(standIn(routineOn(s, '2027-01-02', '2027-01-02').ex[0], '2027-01-02')?.id).toBe('0743')
    s = planned(); otherDays(s, [2, 4, 6], MON); expect(on(s, '2027-01-05')).toEqual(['A', '0743']); expect(Object.keys(s.routines.find(r => r.id === 'A').ex[0].once)).toEqual(['2027-01-05'])
    s = planned(); otherDays(s, [1, 3, 5], MON); expect(on(s, '2027-01-04')).toEqual(['A', '0743'])
  })
  it('what was swapped in one’s own week before the plan stays', () => {
    const s = begin('2027-01-04'); swapDays(s, '2026-12-29', '2027-01-02', '2026-12-28'); const { dayPlan } = structuredClone(s)
    expect(Object.keys(dayPlan)).toHaveLength(2); otherDays(s, [1, 2, 4], noon('2026-12-28')); expect(s.dayPlan).toEqual(dayPlan)
    endPlan(s, noon('2026-12-28')); expect(s.dayPlan).toEqual(dayPlan)
  })
  it('with the last workout the plan ends and one’s own week is back', () => {
    const s = begin('2026-12-28', { id: 'new-gym-full-body-2', days: [2, 5] }), [only] = Object.values(s.program.routines)
    deleteRoutine(s, only, WED)
    expect(s).toMatchObject({ program: null, week: { 2: 'r', 6: 'p' } })
    expect(s.routines.map(r => r.id)).toEqual(['r', 'p'])
  })
})
