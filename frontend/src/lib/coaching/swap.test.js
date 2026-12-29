import { describe, expect, it } from 'vitest'
import { bringToToday, clientSwapsOf, inThisWeek, movedByTrainer, swapBack, swapBody, swapTo, todaySwaps, undoOf, weeksOf, withSwapped } from './swap.js'
import { shiftDay } from './schedule.js'

const TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', MON = '2027-01-04'
const row = (id, date, more) => ({ id, version: 1, scheduledDate: date, originalDate: date, overrideDate: null, state: 'scheduled', swap: null, prescription: { dayName: id, exercises: [] }, ...more })
const WEEKDAYS = { Back: 1, Legs: 2, Chest: 4, Shoulders: 5 }
const space = (rows = [row('Legs', TUE), row('Chest', THU), row('Shoulders', FRI), row('Back', MON)]) => ({
  relationship: { id: 'rel', status: 'active', timeZone: 'UTC' }, occurrences: rows, today: { date: TUE },
  workout: { content: { days: Object.entries(WEEKDAYS).map(([id, day]) => ({ id, weekdays: [day] })) }, occurrences: rows }
})
const change = (workspace, id, more) => space(workspace.occurrences.map(item => (item.id === id ? { ...item, ...more } : item)))
const names = swaps => swaps.map(({ date, other }) => `${date.slice(8)} ${other?.id || 'free'}`)
// As the server answers.
const placed = (item, date, swap) => ({ ...item, scheduledDate: date, version: item.version + 1, overrideDate: date === item.originalDate ? null : date, swap: date === item.originalDate ? null : swap })
const answer = ({ row: a, date, other }, by = 'client') => ({ relationshipId: 'rel', occurrences: [placed(a, date, { by, with: other?.id || null, from: a.scheduledDate }),
  ...(other ? [placed(other, a.scheduledDate, { by, with: a.id, from: date })] : [])] })
const after = (workspace, swap, by) => withSwapped(workspace, answer(swap, by))

describe('what a client can do about today', () => {
  it('offers the workouts and the free days of the next six days', () => {
    const { row: legs, choices, back, moved } = todaySwaps(space(), TUE, false)
    expect([legs.id, names(choices), back, moved]).toEqual(['Legs', ['30 free', '31 Chest', '01 Shoulders', '02 free', '03 free', '04 Back'], null, null])
  })
  it('leaves out what cannot take part: days off, workouts that have begun, a date whose own workout is still to come', () => {
    const at = workspace => names(todaySwaps(workspace, TUE, false).choices)
    expect(at(change(space(), 'Chest', { state: 'canceled', cancellationReason: 'explicit' }))).not.toContain('31 free')
    expect(at(change(space(), 'Chest', { state: 'canceled', cancellationReason: 'plan_removed' }))).not.toContain('31 free')
    expect(at(change(space(), 'Chest', { state: 'started' })).join()).not.toContain('31')
    expect(at(change(space(), 'Chest', { scheduledDate: WED, overrideDate: WED }))).toEqual(['30 Chest', '31 free', '01 Shoulders', '02 free', '03 free', '04 Back'])
  })
  it('offers nothing once today has begun, is finished here, coaching has ended, or the server is older', () => {
    const nothing = { row: null, choices: [], back: null, moved: null }, old = space([row('Legs', TUE), row('Chest', THU)].map(({ swap, ...rest }) => rest))
    expect(todaySwaps(space(), TUE, true)).toEqual(nothing)
    for (const state of ['started', 'completed']) expect(todaySwaps(change(space(), 'Legs', { state }), TUE, false)).toEqual(nothing)
    expect(todaySwaps({ ...space(), relationship: { id: 'rel', status: 'ended' } }, TUE, false)).toEqual(nothing)
    for (const workspace of [null, old]) expect(todaySwaps(workspace, TUE, false).choices).toEqual([])
    expect(bringToToday(space(), space().occurrences[1], TUE, true)).toBe(null)
  })
  it('after a swap: what is where, and the way back while both days can still change', () => {
    const swapped = after(space(), swapTo(space(), space().occurrences[0], THU, TUE)), { row: chest, back, moved } = todaySwaps(swapped, TUE, false)
    expect([chest.id, moved.id, moved.scheduledDate, back.row.id, back.date, back.other.id]).toEqual(['Chest', 'Legs', THU, 'Chest', THU, 'Legs'])
    expect(todaySwaps(change(swapped, 'Legs', { state: 'canceled', cancellationReason: 'explicit' }), TUE, false).back).toBe(null)
    expect(todaySwaps(change(swapped, 'Legs', { scheduledDate: FRI }), TUE, false)).toMatchObject({ back: null, moved: null })
    expect(todaySwaps(change(swapped, 'Legs', { swap: null }), TUE, false).back).toBe(null)
    expect(todaySwaps(swapped, WED, false)).toMatchObject({ row: null, back: null })
    expect(todaySwaps(after(space(), swapTo(space(), space().occurrences[0], THU, TUE), 'trainer'), TUE, false)).toMatchObject({ back: null, moved: null })
  })
  it('after resting today: the way back, and coming days can be done today', () => {
    const rested = after(space(), swapTo(space(), space().occurrences[0], SAT, TUE)), { row: current, back, moved } = todaySwaps(rested, TUE, false)
    expect([current, moved.id, back.row.id, back.date, back.other]).toEqual([null, 'Legs', 'Legs', TUE, null])
    const chest = rested.occurrences[1], swap = bringToToday(rested, chest, TUE, false)
    expect([swap.date, swap.other]).toEqual([TUE, null])
    expect(todaySwaps(after(rested, swap), TUE, false)).toMatchObject({ row: { id: 'Chest' }, moved: null, back: { date: THU, other: null } })
    expect(bringToToday(space(), row('Later', shiftDay(TUE, 7)), TUE, false)).toBe(null)
    expect(bringToToday(change(space(), 'Legs', { state: 'canceled', cancellationReason: 'explicit' }), chest, TUE, false)).toBe(null)
  })
  it('after a second swap was taken back: the first one, also with a workout that is on its own date and has no swap', () => {
    const at = (id, date, original, swap) => row(id, date, { originalDate: original, overrideDate: date === original ? null : date, swap })
    // Legs came home by the last swap; Shoulders went to Thursday with it.
    const home = space([at('Legs', TUE, TUE, null), at('Shoulders', THU, FRI, { by: 'client', with: 'Legs', from: TUE }), at('Chest', FRI, THU, { by: 'client', with: 'Shoulders', from: TUE })])
    expect(todaySwaps(home, TUE, false)).toMatchObject({ row: { id: 'Legs' }, moved: { id: 'Shoulders' }, back: { date: TUE, other: { id: 'Legs' } } })
    expect(clientSwapsOf(home, TUE).map(swap => [swap.row.id, swap.date])).toEqual([['Shoulders', TUE]])
    // Legs went out again, and says it was with Shoulders; Chest is back from its second swap.
    const first = space([at('Chest', TUE, THU, { by: 'client', with: 'Legs', from: THU }), at('Legs', THU, TUE, { by: 'client', with: 'Shoulders', from: TUE })])
    expect(todaySwaps(first, TUE, false)).toMatchObject({ moved: { id: 'Legs' }, back: { date: THU, other: { id: 'Legs' } } })
    expect(clientSwapsOf(first, TUE)).toHaveLength(1)
    // What the trainer has moved is not the client's to take back.
    const theirs = space([at('Chest', TUE, THU, { by: 'client', with: 'Legs', from: THU }), at('Legs', THU, TUE, { by: 'trainer', with: 'Chest', from: TUE })])
    expect(todaySwaps(theirs, TUE, false).back).toBe(null)
    expect(todaySwaps(space([at('Chest', TUE, THU, { by: 'client', with: 'Legs', from: THU }), at('Legs', THU, FRI, null)]), TUE, false).back).toBe(null)
  })
  it('names the trainer only for what the trainer has moved', () => {
    expect([{ overrideDate: null }, { overrideDate: THU }, { overrideDate: THU, swap: { by: 'trainer' } }, { overrideDate: THU, swap: { by: 'client' } }].map(movedByTrainer)).toEqual([false, true, true, false])
  })
})

describe('the trainer', () => {
  it('sees every day of this week and the next, and later weeks with rest days', () => {
    const weeks = weeksOf(space([...space().occurrences, row('Once', '2027-01-26'), row('Far', '2027-03-10', { oneTime: true })]), TUE)
    expect(weeks.map(week => [week.start, week.days.length])).toEqual([['2026-12-28', 6], ['2027-01-04', 7], ['2027-01-11', 7], ['2027-01-18', 7], ['2027-01-25', 2], ['2027-03-08', 1]])
    expect([weeks[4].days[1].date, weeks[5].days[0].date]).toEqual(['2027-01-26', '2027-03-10'])          // 28 days are written, and one is further away
    expect(weeks[0].days.map(day => day.row?.id || 'Rest')).toEqual(['Legs', 'Rest', 'Chest', 'Shoulders', 'Rest', 'Rest'])
    expect(['2027-01-03', '2027-01-04'].map(date => inThisWeek(date, TUE))).toEqual([true, false])
    expect(weeksOf(space([]), '2027-01-03').map(week => week.days.length)).toEqual([1, 7])
    expect(weeksOf(change(space(), 'Chest', { state: 'canceled', cancellationReason: 'explicit' }), TUE)[0].days[2]).toEqual({ date: THU, row: null, dayOff: true })
  })
  it('can move onto a day off, and put a swap of the client back once', () => {
    const off = change(space(), 'Chest', { state: 'canceled', cancellationReason: 'explicit' })
    expect(swapTo(off, off.occurrences[0], THU, TUE)).toMatchObject({ date: THU, other: null })
    const swapped = after(space(), swapTo(space(), space().occurrences[0], THU, TUE))
    expect(clientSwapsOf(swapped, TUE).map(swap => [swap.row.id, swap.date, swap.other.id])).toEqual([['Chest', THU, 'Legs']])
    expect(clientSwapsOf(swapped, WED)).toEqual([])
    expect(clientSwapsOf(after(space(), swapTo(space(), space().occurrences[0], SAT, TUE)), TUE)).toHaveLength(1)
    expect(clientSwapsOf(after(space(), swapTo(space(), space().occurrences[0], THU, TUE), 'trainer'), TUE)).toEqual([])
  })
})

it('sends both versions, and undoes with the ones the server gave', () => {
  const swap = swapTo(space(), space().occurrences[0], THU, TUE), saved = answer(swap)
  expect(swapBody(swap)).toEqual({ occurrenceId: 'Legs', expectedVersion: 1, scheduledDate: THU, other: { occurrenceId: 'Chest', expectedVersion: 1 } })
  expect(swapBody(undoOf(swap, saved))).toEqual({ occurrenceId: 'Legs', expectedVersion: 2, scheduledDate: TUE, other: { occurrenceId: 'Chest', expectedVersion: 2 } })
  const free = swapTo(space(), space().occurrences[0], SAT, TUE)
  expect([swapBody(free).other, swapBody(undoOf(free, answer(free)))]).toEqual([null, { occurrenceId: 'Legs', expectedVersion: 2, scheduledDate: TUE, other: null }])
  expect(withSwapped(space(), saved)).toMatchObject({ today: undefined, occurrences: [{ id: 'Legs', scheduledDate: THU }, { id: 'Chest', scheduledDate: TUE }, {}, {}] })
  const other = { relationship: { id: 'someone' } }
  expect(withSwapped(other, saved)).toBe(other)
  expect(swapBack(space(), space().occurrences[0], TUE)).toBe(null)
})
