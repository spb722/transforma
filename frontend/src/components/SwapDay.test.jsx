import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { beginWorkout, dayOverrideSheet } from '../sheets.jsx'
import { routineOn } from '../lib/own-swap.js'
import file from '../lib/ready-plans.json'
import { startProgram } from '../lib/ready-plans.js'
import { openSwapDay } from './SwapDay.jsx'

// The sheet that swaps two days, and the question while a workout is open. `update` works on a copy, as in the store.
const now = vi.hoisted(() => ({ S: {}, user: null, sheets: [], toast: null, stopped: 0, locked: false }))
vi.mock('../store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: now.S }), { getState: () => ({ S: now.S, user: now.user, update(change) { if (now.locked) return; const copy = structuredClone(now.S); change(copy); now.S = copy } }) }) }))
vi.mock('../store/useUI.js', () => ({ useUI: Object.assign(() => null, { setState() {}, getState: () => ({ stopRest() { now.stopped++ }, stopWork() {}, toast(words, action) { now.toast = { words: words.replaceAll('\u00a0', ' '), action } }, openSheet(render) { now.sheets.push(render) } }) }) }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: Object.assign(() => null, { getState: () => ({}) }) }))
vi.stubGlobal('requestAnimationFrame', () => {})

const MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', THU = '2027-01-07'
const words = element => renderToStaticMarkup(element).replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const top = () => now.sheets.at(-1)(() => now.sheets.pop()), sheet = () => words(top())
// Presses the button, or row, with these words in the sheet that is open.
const press = text => {
  const all = [], walk = node => { if (Array.isArray(node)) return node.forEach(walk); if (!node?.props) return; if (typeof node.type === 'function') return walk(node.type(node.props)); if (node.props.onClick) all.push(node); walk(node.props.children) }
  walk(top()); all.find(node => words(node).includes(text)).props.onClick()
}
const week = () => [MON, TUE, WED, THU].map(iso => routineOn(now.S, iso)?.name || '-').join(' ')
const begin = (...done) => { beginWorkout('a', null); now.S.active.entries[0].sets.forEach((set, i) => { set.done = done.includes(i) }) }

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 0, 4, 12))
  const workout = (id, name) => ({ id, name, ex: [{ id: '0025', sets: 3, reps: 8, weight: 60 }] })
  Object.assign(now, { user: null, sheets: [], toast: null, stopped: 0, locked: false, S: { unit: 'kg', restSec: 90, routines: [workout('a', 'Squat'), workout('b', 'Bench')], week: { 1: 'a', 2: 'b' }, dayPlan: {}, workouts: [], exWeights: {}, bodyweight: [], customEx: [], active: null, program: null } })
})

describe('the sheet that swaps two days', () => {
  it('says what each day gives, and trades with one tap', () => {
    openSwapDay(MON)
    expect(sheet()).toMatch(/^Swap Squat Close It is on Mon 4 Jan now\. Which day should it trade places with\? Tue 5 Bench Squat moves to Tue 5 Jan Wed 6 Rest Mon 4 Jan is then a rest day Thu 7 .*Only these two days change\. Choose another workout$/)
    press('Bench'); expect(week()).toBe('Bench Squat - -'); expect(now.sheets).toEqual([])
    expect(now.toast.words).toBe('Bench planned for Mon 4 Jan · Squat planned for Tue 5 Jan')
    now.S.dayPlan[WED] = 'b'; now.toast.action.run()
    expect(now.S.dayPlan).toEqual({ [WED]: 'b' }); expect(now.toast).toMatchObject({ words: 'Squat planned for Mon 4 Jan · Bench planned for Tue 5 Jan', action: undefined })
  })
  it('takes along what stands in on that day only, and Undo brings it back', () => {
    now.S.routines[0].ex[0].once = { d: MON, ex: { id: '0027', sets: 3 } }
    openSwapDay(MON); press('Wed'); expect(now.S.routines[0].ex[0].once.d).toBe(WED)
    now.toast.action.run(); expect(now.S.routines[0].ex[0].once).toEqual({ d: MON, ex: { id: '0027', sets: 3 } }); expect(week()).toBe('Squat Bench - -')
  })
  it('on a rest day offers the workouts, and on the page Plan also the day of every week', () => {
    openSwapDay(WED, { everyWeek: true })
    expect(sheet()).toMatch(/^Wed 6 Jan Close Choose the workout you want to do on this day\. Mon 4 Squat Mon 4 Jan is then a rest day Tue 5 Bench .*Choose another workout Choose a workout for every week Wednesday$/)
    press('Bench'); expect(week()).toBe('Squat - Bench -')
  })
  it('with nothing to swap is the sheet of the day, and says nothing about a day that is over', () => {
    openSwapDay('2027-01-02'); expect(sheet()).toContain('Rest / skip this day'); now.sheets = []
    openSwapDay('2027-01-02', { everyWeek: true }); expect(sheet()).toBe('Sat 2 Jan Close Choose another workout Choose a workout for every week Saturday')
  })
  it('leaves somebody else alone who signed in before Undo', () => {
    openSwapDay(MON); press('Bench'); now.user = { id: 'other' }; now.toast.action.run(); expect(week()).toBe('Bench Squat - -')
  })
})

describe('another workout for today while one is open', () => {
  it('can be saved first: history, records and the next weight, and its rest timer stops', () => {
    begin(0, 1); now.stopped = 0; openSwapDay(MON); press('Bench')
    expect(sheet()).toBe('Squat is already started The sets you did are saved in your history. Keep going with Squat Save and switch to Bench'); expect(week()).toBe('Squat Bench - -')
    press('Save and switch to Bench')
    expect(week()).toBe('Bench Squat - -'); expect(now.S.active).toBe(null); expect(now.sheets).toEqual([]); expect(now.stopped).toBe(1)
    expect(now.S.workouts).toMatchObject([{ name: 'Squat', routineId: 'a', d: MON, prs: ['0025'], total: 3, vol: 960 }]); expect(now.S.exWeights['0025'].w).toBe(60)
    now.toast.action.run(); expect(week()).toBe('Squat Bench - -'); expect(now.S.workouts).toHaveLength(1)
  })
  it('without a set there is nothing to save, and "Keep going" changes nothing', () => {
    begin(); openSwapDay(MON); press('Wed')
    expect(sheet()).toBe('Squat is already started You did no sets yet, so nothing gets lost. Keep going with Squat Rest today')
    press('Keep going'); expect(now.S.active.name).toBe('Squat'); expect(week()).toBe('Squat Bench - -')
    openSwapDay(MON); press('Wed'); press('Rest today'); expect([now.S.active, now.S.workouts, week()]).toEqual([null, [], '- Bench Squat -'])
  })
  it('the sheet of the day and Undo ask as well, another day does not', () => {
    begin(0); dayOverrideSheet(MON); press('Rest / skip'); expect(sheet()).toContain('Save and rest today'); press('Save and rest today')
    expect([week(), now.toast.words]).toEqual(['- Bench - -', '4 Jan set to rest'])
    openSwapDay(MON); press('Bench'); const undo = now.toast.action.run; beginWorkout('b', null)
    undo(); expect(sheet()).toContain('Bench is already started'); press('Rest today'); expect(week()).toBe('- Bench - -')
    beginWorkout('a', null); dayOverrideSheet(THU); press('Bench'); expect([now.sheets.length, week()]).toEqual([0, '- Bench - Bench'])
  })
  it('that ended or changed elsewhere meanwhile is not saved twice, and a new one is asked about', () => {
    begin(0); openSwapDay(MON); press('Bench'); const question = now.sheets[0]
    now.S = { ...now.S, active: null, workouts: [{ id: now.S.active.id, d: MON, routineId: 'a', entries: [] }] }
    press('Save and switch'); expect([now.S.workouts.length, week()]).toEqual([1, 'Bench Squat - -'])
    now.sheets = [question]; beginWorkout('a', null); now.S.active.id = 'new'; press('Save and switch'); expect(sheet()).toContain('You did no sets yet'); expect(now.S.active.id).toBe('new')
  })
  it('trades what the person saw, also when saving it gives the days to come other workouts', () => {
    startProgram(now.S, file.plans.find(plan => plan.id === 'beginner-gym-full-body-3'), { days: [1, 3, 5], start: MON })
    const { a } = now.S.program.routines; vi.setSystemTime(new Date(2027, 0, 10, 12)); now.S.dayPlan['2027-01-10'] = a; now.S.dayPlan['2027-01-08'] = 'rest'
    beginWorkout(a, null); now.S.active.entries[0].sets[0].done = true
    openSwapDay('2027-01-10'); press('Wed 13'); press('Save and switch to Full body B')
    expect(['2027-01-10', '2027-01-13'].map(iso => routineOn(now.S, iso).name)).toEqual(['Full body B', 'Full body A'])
  })
  it('that cannot be saved keeps today as it is', () => {
    begin(0); openSwapDay(MON); press('Bench'); now.locked = true; press('Save and switch'); expect(now.S.active.name).toBe('Squat'); expect([now.toast, week()]).toEqual([null, 'Squat Bench - -'])
  })
  it('of a trainer stays as it is', () => {
    begin(0); now.S.active.assignedSessionId = 'x'; openSwapDay(MON); press('Bench'); expect(now.S.active.name).toBe('Squat'); expect(week()).toBe('Bench Squat - -')
  })
})
