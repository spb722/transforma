import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { exercisesFor, startProgram } from '../lib/ready-plans.js'
import file from '../lib/ready-plans.json'
import { swapDays } from '../lib/own-swap.js'
import { standInSheet, swapSheet } from '../components/SwapExercise.jsx'
import PlanDay from './PlanDay.jsx'

// Every sheet that was opened, as the element it shows, and every message.
const at = vi.hoisted(() => ({ S: {}, sheets: [], said: [], config: [], pick: null }))
vi.mock('../store/useStore.js', () => { const store = () => ({ S: at.S, update: fn => fn(at.S) }); return { useStore: Object.assign(pick => pick(store()), { getState: store }) } })
vi.mock('../store/useUI.js', () => ({ useUI: { getState: () => ({ sheets: [], closeSheet() {}, openSheet: render => at.sheets.push(render(() => {})), toast: (words, action) => at.said.push({ words, ...action }) }) } }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: () => null }))
vi.mock('../lib/plans-file.js', () => ({ usePlans: () => ({ plans: file.plans }), loadPlans() {} }))
vi.mock('../sheets.jsx', () => new Proxy({ __esModule: true }, { get: (_, name) => name === 'then' ? undefined : name === 'exConfigSheet' ? (...all) => at.config.push(all) : name === 'exercisePicker' ? pick => { at.pick = pick; return { close() {} } } : () => {}, has: () => true }))

const MON = '2027-01-04', NEXT = '2027-01-11', PRESS = '0739', HACK = '0743'
const heavy = file.plans.find(plan => plan.name === 'Heavy strength, 4 days')
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
const html = iso => renderToStaticMarkup(<MemoryRouter initialEntries={['/plan/day/' + iso]}><Routes><Route path="/plan/day/:iso" element={<PlanDay />} /></Routes></MemoryRouter>)
const day = iso => text(html(iso))
const squat = () => at.S.routines.find(one => one.id === at.S.program.routines.a), press = () => squat().ex.findIndex(ex => ex.id === PRESS)
const ids = iso => exercisesFor(at.S, squat(), iso).map(ex => ex.id)

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2027, 0, 4, 12) })
  at.S = { unit: 'kg', routines: [], week: {}, dayPlan: {}, workouts: [], exWeights: {}, bodyweight: [], customEx: [], active: null, program: null }
  startProgram(at.S, heavy, { days: [1, 2, 4, 5], start: MON, ids: { a: 'a', b: 'b', c: 'c', d: 'd' } })
  at.sheets.length = at.said.length = at.config.length = 0
})

describe('the page of one date', () => {
  it('shows its workout, with what can be done', () => {
    expect(day(MON)).toMatch(/Monday 4 January · Today .* exercises, about \d+ minutes Swap day Exercises in this workout .*sled 45° leg press \d × \d+–\d+ .*Tap an exercise to swap it, or to change its sets and reps. Add exercise Edit workout $/)
    expect(day(NEXT)).not.toContain('Today')
  })
  it('is empty for a rest day, a deleted workout and an address that is no date', () => {
    for (const iso of ['2027-01-06', '2027-02-31', 'x', '2027-1-4']) expect(html(iso)).toBe('')
    at.S.routines = at.S.routines.filter(one => one !== squat()); expect(html(MON)).toBe('')
  })
  it('swaps nothing that is done, and nothing while it is open', () => {
    at.S.active = { id: 'x', d: MON, routineId: 'a', entries: [] }
    expect(day(MON)).toMatch(/Continue workout/); expect(day(MON)).not.toMatch(/Tap an exercise|Add exercise/); expect(day('2027-01-05')).toContain('Tap an exercise')
    at.S.active = null; at.S.workouts.push({ id: 'w', d: MON, routineId: 'a', entries: [] })
    expect(day(MON)).toMatch(/Done See what you did Edit workout $/); expect(day(NEXT)).toContain('Tap an exercise')
  })
  // Opens the sheet of the exercise at `i`, or the one that adds another, and gives what the page handed over to it.
  const open = (iso, i) => {
    const all = [], walk = node => { if (Array.isArray(node)) return node.forEach(walk); if (!node?.props) return; if (node.props.onClick) all.push(node); walk(node.props.children) }
    let page; const Look = () => (page = PlanDay()); renderToStaticMarkup(<MemoryRouter initialEntries={['/plan/day/' + iso]}><Routes><Route path="/plan/day/:iso" element={<Look />} /></Routes></MemoryRouter>); walk(page)
    if (i == null) { all.find(one => one.props.icon === 'plus').props.onClick(); at.pick({ id: '0025' }) } else all.filter(one => one.props.className === 'item')[i].props.onClick()
    const [, was, save, remove, , , , note] = at.config.at(-1); return { was, save, remove, note }
  }
  it('says that numbers count for every week, and how many sets this week has', () => {
    const { was, note } = open(MON, 0); expect(note(was)).toBe('This changes every week of the plan.')
    for (let n = 0; n < 5; n++) at.S.workouts.push({ id: 'w' + n, d: new Date(Date.UTC(2027, 0, 4 + 7 * n)).toISOString().slice(0, 10), routineId: 'a', entries: [{ id: '0043', sets: [{ done: true }] }] })
    vi.setSystemTime(new Date(2027, 1, 8, 12)); const light = open('2027-02-08', 0), half = Math.ceil(light.was.sets / 2)
    expect(light.note(light.was)).toBe(`This changes every week of the plan. Sets this week: ${half}`); expect(light.note({ ...light.was, sets: 6 })).toMatch(/Sets this week: 3$/)
    expect(open('2027-02-08').note({ sets: 4, mode: 'reps', reps: 8 })).toMatch(/Sets this week: 2$/)
    at.S.routines.push({ id: 'own', name: 'Swimming', ex: [{ id: '0025', sets: 3, reps: 8 }] }); at.S.dayPlan['2027-02-10'] = 'own'; const mine = open('2027-02-10', 0); expect(mine.note(mine.was)).toBe('This changes every week.')
  })
  it('does not overwrite what another device changed meanwhile, and finds the right one of two', () => {
    const { save } = open(MON, 0); at.S = structuredClone(at.S); squat().ex[0] = { ...squat().ex[0], sets: 9 }; save({ sets: 2, mode: 'reps', reps: 5 }); expect(squat().ex[0].sets).toBe(9); expect(at.said.at(-1).words).toMatch(/changed somewhere else/)
    squat().ex.push({ ...squat().ex[0], sets: 1 }); const last = open(MON, squat().ex.length - 1); at.S = structuredClone(at.S); squat().ex.splice(1, 1); last.remove(); expect(squat().ex.filter(ex => ex.id === '0043').map(ex => ex.sets)).toEqual([9])
  })
  it('of one’s own workout on a free day of a plan leads to what it is for every week', () => {
    at.S.routines.push({ id: 'own', name: 'Swimming', ex: [] }); at.S.week[3] = 'own'
    expect(day('2027-01-06')).toMatch(/Swimming 0 exercises .*Edit workout Choose a workout for every week Wednesday $/)
  })
})

describe('another exercise', () => {
  const choose = (option, iso) => { swapSheet({ routine: squat(), at: press(), iso }); at.sheets.at(-1).props.choose(option) }
  it('only today: the label is there, next week it is the old one, and Undo takes it back', () => {
    const before = structuredClone(squat()), i = press()
    choose({ id: HACK }, MON); expect(at.sheets).toHaveLength(2); expect(ids(MON)[i]).toBe(PRESS)
    at.sheets.at(-1).props.once()
    expect([ids(MON)[i], ids(NEXT)[i]]).toEqual([HACK, PRESS]); expect(day(MON)).toContain('Only today'); expect(day(NEXT)).not.toMatch(/Only/); expect(at.said.at(-1).words).toMatch(/^Only today · Sled/)
    at.said.at(-1).run(); expect(squat()).toEqual(before)
  })
  it('every week, and Undo', () => {
    const before = structuredClone(squat()), i = press()
    choose({ id: HACK }, MON); at.sheets.at(-1).props.always()
    expect([ids(MON)[i], ids(NEXT)[i]]).toEqual([HACK, HACK])
    at.said.at(-1).run(); expect(squat()).toEqual(before)
  })
  it('on a past date and in the editor it is for good, without a question', () => {
    for (const iso of ['2027-01-03', undefined]) { at.sheets.length = 0; const i = press(); choose({ id: HACK }, iso); expect(at.sheets).toHaveLength(1); expect(ids(NEXT)[i]).toBe(HACK); at.said.at(-1).run() }
  })
  it('the plan’s own one again ends the day’s exchange, and the same one changes nothing', () => {
    choose({ id: PRESS }, MON); expect(at.said).toHaveLength(0)
    choose({ id: HACK }, MON); at.sheets.at(-1).props.once(); choose({ id: PRESS }, MON)
    expect(squat().ex.some(ex => ex.once)).toBe(false)
  })
  it('two dates can each have their own', () => {
    const i = press(), [other] = squat().ex.map(ex => ex.id).filter(id => id !== PRESS)
    choose({ id: HACK }, MON); at.sheets.at(-1).props.once(); choose({ id: other }, NEXT); at.sheets.at(-1).props.once(); expect([ids(MON)[i], ids(NEXT)[i]]).toEqual([HACK, other])
    choose({ id: PRESS }, MON); expect([ids(MON)[i], ids(NEXT)[i]]).toEqual([PRESS, other])
  })
  it('a choice that was left open over midnight changes nothing, and never every week by itself', () => {
    const before = structuredClone(squat()), i = press(); choose({ id: HACK }, MON); const { once, always } = at.sheets.at(-1).props, { choose: pick } = at.sheets.at(-2).props
    vi.setSystemTime(new Date(2027, 0, 5, 0, 1)); once(); pick({ id: HACK }); swapSheet({ routine: squat(), at: i, iso: MON, day: MON })
    expect(squat()).toEqual(before); expect([at.sheets.length, at.said.length]).toEqual([2, 0]); always(); expect(ids(NEXT)[i]).toBe(HACK)
  })
  it('numbers that were typed before the swap count', () => {
    const i = press(); swapSheet({ routine: squat(), at: i, cfg: { mode: 'reps', sets: 7, reps: 5, weight: 90 } }); at.sheets.at(-1).props.choose({ id: HACK })
    expect(squat().ex[i]).toMatchObject({ id: HACK, sets: 7, reps: 5 }); expect(squat().ex[i]).not.toHaveProperty('weight')
  })
  it('Undo leaves alone what was changed since, and a workout changed elsewhere stays', () => {
    const i = press(); choose({ id: HACK }); squat().ex[i].sets = 9; at.said.at(-1).run(); expect(squat().ex[i]).toMatchObject({ id: HACK, sets: 9 })
    swapSheet({ routine: structuredClone(squat()), at: i }); squat().ex.splice(i, 1); const left = structuredClone(squat())
    at.sheets.at(-1).props.choose({ id: PRESS }); expect(squat()).toEqual(left); expect(at.said.at(-1).words).toMatch(/changed somewhere else/)
  })
  it('numbers that were typed before "Only today" are for that day only, and Undo gives everything back', () => {
    const i = press(), cfg = { mode: 'reps', sets: 7, reps: 5 }, own = structuredClone(squat().ex[i]); choose({ id: HACK }, NEXT); at.sheets.at(-1).props.once(); const before = structuredClone(squat()), other = before.ex[i].once[NEXT]
    const pick = how => { swapSheet({ routine: squat(), at: i, iso: MON, cfg }); at.sheets.at(-1).props.choose({ id: HACK }); at.sheets.at(-1).props[how]() }
    pick('once'); const { once, ...rest } = squat().ex[i]; expect(rest).toEqual(own); expect(once[NEXT]).toEqual(other); expect(once[MON]).toMatchObject({ id: HACK, sets: 7, reps: 5 }); at.said.at(-1).run(); expect(squat()).toEqual(before)
    pick('always'); expect(squat().ex[i]).toMatchObject({ id: HACK, sets: 7, reps: 5 }); at.said.at(-1).run(); expect(squat()).toEqual(before)
  })
  it('numbers that were typed before the swap do not overwrite those of another device', () => {
    const i = press(); swapSheet({ routine: structuredClone(squat()), at: i, cfg: { mode: 'reps', sets: 7, reps: 5 } }); squat().ex[i].reps = 20; at.sheets.at(-1).props.choose({ id: HACK })
    expect(squat().ex[i]).toMatchObject({ id: PRESS, reps: 20 }); expect(at.said.at(-1).words).toMatch(/changed somewhere else/)
  })
  it('for one day changes nothing when that day has another workout by now', () => {
    const before = structuredClone(squat()); choose({ id: HACK }, MON); swapDays(at.S, MON, '2027-01-06'); at.sheets.at(-1).props.once()
    expect(squat()).toEqual(before); expect(at.said.at(-1).words).toMatch(/changed somewhere else/)
  })
  it('the sheet of one that stands in says until when', () => {
    choose({ id: HACK }, MON); at.sheets.at(-1).props.once(); standInSheet({ routine: squat(), at: press(), iso: MON })
    expect(text(renderToStaticMarkup(at.sheets.at(-1)))).toMatch(/Only today After that it is sled 45° leg press again Swap exercise Bring back sled 45° leg press/)
  })
})
