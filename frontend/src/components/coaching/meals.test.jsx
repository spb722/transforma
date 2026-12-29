import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LANGS } from '../../lib/i18n.js'
import { useUI } from '../../store/useUI.js'
import MyDiet from '../../views/coaching/MyDiet.jsx'
import MealCard, { useMyMeals } from './Meals.jsx'

const state = vi.hoisted(() => ({}))
vi.mock('../../store/useCoachingStore.js', () => ({ useCoachingStore: Object.assign(selector => (selector ? selector(state) : state), { getState: () => state }) }))
vi.mock('../../store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ user: { id: 'u1', name: 'Asha' }, S: {} }), { getState: () => ({ S: {}, update: () => {} }) }) }))
vi.mock('../../lib/coaching/use-seen.js', () => ({ useSeen: () => {} }))
vi.mock('../../lib/focus.js', () => ({ keepFocus: () => {} }))
vi.stubGlobal('CSS', { escape: text => text })

const food = (name, calories, more) => ({ name, portion: '1 katori (100 g)', notes: '', ...(calories != null && { foodId: name.toLowerCase(), count: 1, unit: 'katori', grams: 100, nutrition: { calories } }), ...more })
const meal = (id, name, time, ...items) => ({ id, name, slot: id, time, notes: '', items })
const content = {
  name: 'Diet', notes: 'Drink water', targets: { calories: 1600, protein: 105 },
  meals: [meal('breakfast', 'Breakfast', '8:00 AM', food('Idli', 300)), meal('lunch', 'Lunch', '1:30 PM', food('Rice', 500, { count: 2 })), meal('dinner', 'Dinner', '8:30 PM', food('Chapati', 400))],
  rest: { cut: 150, targets: { calories: 1450, protein: 105 }, meals: [{ id: 'lunch', items: [food('Rice', 250)] }] }
}
const shift = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const days = (today, kinds = {}) => Array.from({ length: 14 }, (_, i) => shift(today, i - 6)).map(date => ({ date, kind: kinds[date] || 'workout', workout: null }))
const mark = (date, mealId, kind, more) => ({ date, mealId, kind, note: '', items: [], calories: kind === 'ate' ? 300 : kind === 'skip' ? 0 : null, open: kind === 'other', planned: { name: mealId, time: '', foods: [], calories: 300 }, at: `${date}T09:00:00.000Z`, ...more })
const space = ({ today = '2026-12-29', timeZone = 'UTC', kinds, marks = [], meals, ...more } = {}) => ({
  relationship: { id: 'rel', status: 'active', timeZone }, trainer: {}, diet: { publishedAt: '2026-12-01T06:00:00Z', content },
  meals: { showCalories: true, reminder: false, days: days(today, kinds), marks, signs: [], ...meals }, ...more
})
const words = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', '’').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ')
const card = workspace => words(renderToStaticMarkup(<MemoryRouter><MealCard workspace={workspace} /></MemoryRouter>))
const page = (workspace, search = '') => {
  Object.assign(state, { ownViewedWorkspace: workspace, ownWorkspace: null })
  return words(renderToStaticMarkup(<MemoryRouter initialEntries={[`/c/rel${search}`]}><Routes><Route path="/c/:relationshipId" element={<MyDiet />} /></Routes></MemoryRouter>))
}
const mine = workspace => { let my; const Look = () => { my = useMyMeals(workspace); return null }; renderToStaticMarkup(<MemoryRouter><Look /></MemoryRouter>); return my }
const at = instant => vi.setSystemTime(new Date(instant))

beforeEach(() => { vi.useFakeTimers(); at('2026-12-29T14:10:00Z'); Object.keys(state).forEach(key => delete state[key]); Object.assign(state, { mealTaps: {}, mealTrouble: null, tapMeal: vi.fn(), loadOwnWorkspace: async () => {} }) })
afterEach(() => vi.useRealTimers())

describe('the card on Home', () => {
  it('asks about the next meal, and says what is open from yesterday', () => {
    const text = card(space({ marks: [mark('2026-12-29', 'breakfast', 'ate'), mark('2026-12-28', 'breakfast', 'ate'), mark('2026-12-28', 'lunch', 'skip')] }))
    for (const part of ['1 of 3 marked', 'Lunch', 'Rice', 'Ate it', 'Something else', 'Skipped', 'Open my diet', 'Yesterday’s dinner is not marked']) expect(text).toContain(part)
    expect(card(space())).toContain('3 meals of yesterday are not marked')
    expect(card(space({ marks: ['breakfast', 'lunch', 'dinner'].map(id => mark('2026-12-29', id, 'ate')) }))).toContain('All meals are marked')
  })
  it('does not ask about a day before the diet came', () => {
    const workspace = space(); workspace.diet = { ...workspace.diet, publishedAt: '2026-12-29T06:00:00Z' }
    expect(card(workspace)).not.toContain('yesterday')
  })
  it('is not there with an older server, without a diet, and after the end of coaching', () => {
    expect(card({ ...space(), meals: undefined })).toBe(''); expect(card({ ...space(), meals: null })).toBe(''); expect(card({ ...space(), diet: null })).toBe(''); expect(card(null)).toBe('')
    expect(card({ ...space(), relationship: { id: 'rel', status: 'ended', timeZone: 'UTC' } })).toBe('')
  })
  it('counts a tap that still waits here', () => {
    state.mealTaps = { rel: [{ date: '2026-12-29', mealId: 'breakfast', kind: 'ate', note: '', items: [], at: '2026-12-29T14:00:00.000Z' }] }
    state.mealTrouble = 'offline'
    const text = card(space()); expect(text).toContain('1 of 3 marked'); expect(text).toContain('No internet. Your taps are kept and sent later.')
  })
})

describe('the right day', () => {
  const evening = space({ today: '2026-12-29', timeZone: 'Asia/Kolkata' })
  it('at 00:10 yesterday’s dinner is still there, and is marked for yesterday', () => {
    at('2026-12-28T18:40:00Z')                                                                  // 00:10 on the 29th in Kolkata, still the 28th in UTC
    const my = mine(evening); expect([my.today, my.yesterday]).toEqual(['2026-12-29', '2026-12-28'])
    my.tap(my.yesterday, content.meals[2], 'ate')
    expect(state.tapMeal).toHaveBeenCalledWith('rel', { date: '2026-12-28', mealId: 'dinner', kind: 'ate' })
  })
  it('is that of the coaching, wherever the phone is', () => {
    at('2026-12-29T19:00:00Z')
    for (const [timeZone, today] of [['Asia/Kolkata', '2026-12-30'], ['America/Los_Angeles', '2026-12-29'], ['Pacific/Kiritimati', '2026-12-30'], ['Pacific/Pago_Pago', '2026-12-29']]) expect([timeZone, mine(space({ timeZone })).today]).toEqual([timeZone, today])
  })
  it('is found by its date in a workspace that was kept since yesterday', () => {
    at('2026-12-30T08:00:00Z')
    const my = mine(space({ today: '2026-12-29', kinds: { '2026-12-30': 'rest' } }))
    expect(my.on(my.today)).toMatchObject({ date: '2026-12-30', kind: 'rest' })
    at('2027-02-01T08:00:00Z'); expect(mine(space()).on('2027-02-01').kind).toBeNull()          // nothing is known about that day: normal servings
  })
  it('Undo gives back what was there before', () => {
    const before = mark('2026-12-29', 'lunch', 'other', { note: 'late', items: [{ note: 'maggi' }] })
    const my = mine(space({ marks: [before] })); my.tap('2026-12-29', content.meals[1], 'ate')
    useUI.getState().toastAction.run()
    expect(state.tapMeal).toHaveBeenLastCalledWith('rel', { date: '2026-12-29', mealId: 'lunch', kind: 'other', note: 'late', items: [{ note: 'maggi' }] })
    my.tap('2026-12-29', content.meals[0], 'skip'); useUI.getState().toastAction.at(-1).run()
    expect(state.tapMeal).toHaveBeenLastCalledWith('rel', { date: '2026-12-29', mealId: 'breakfast', kind: null })
  })
})

describe('the diet page', () => {
  it('says how the day goes, and shows what is marked in one line', () => {
    const text = page(space({ marks: [mark('2026-12-29', 'breakfast', 'ate'), mark('2026-12-29', 'lunch', 'other', { items: [{ foodId: 'x', name: 'Masala dosa', count: 1.5, calories: 390 }, { note: 'maggi' }], calories: 390, open: true, note: 'at work', planned: { name: 'Lunch', time: '', foods: ['Rice'], calories: 500 } })] }))
    for (const part of ['About 690 of 1,200 kcal', 'Workout day', 'Some food is not counted, because we have no calories for it.', 'Masala dosa ×1½, maggi · 390 kcal', '“at work”', 'about 400 kcal', 'Daily targets', '1,600 kcal', 'Drink water', 'Remind me at 9 PM']) expect(text).toContain(part)
    expect(text).not.toContain('does not tell your trainer')
  })
  it('has smaller servings and targets on a rest day, and follows a workout that is swapped onto it', () => {
    const rest = page(space({ kinds: { '2026-12-29': 'rest' } }))
    for (const part of ['Rest day', 'a little less: Rice.', 'About 0 of 950 kcal', '1,450 kcal']) expect(rest).toContain(part)
    const swapped = page(space()); for (const part of ['Workout day', 'About 0 of 1,200 kcal', '1,600 kcal']) expect(swapped).toContain(part)
    expect(swapped).not.toContain('a little less')
  })
  it('shows yesterday on demand', () => {
    const text = page(space({ marks: [mark('2026-12-28', 'dinner', 'skip')] }), '?day=yesterday')
    expect(text).toContain('Dinner Skipped'); expect(page(space({ marks: [mark('2026-12-28', 'dinner', 'skip')] }))).not.toContain('Dinner Skipped')
  })
  it('keeps the marks of today after another diet came, only to read', () => {
    const old = mark('2026-12-29', 'old-1', 'ate', { planned: { name: 'Morning shake', time: '', foods: ['Whey'], calories: 200 }, calories: 200 })
    const text = page(space({ marks: [old] }))
    expect(text).toContain('Morning shake Ate it · 200 kcal'); expect(text).toContain('Whey'); expect(text).toContain('About 200 of'); expect(card(space({ marks: [old] }))).toContain('0 of 3 marked')
  })
  it('shows no calories to somebody with an eating disorder, neither here nor on Home', () => {
    const workspace = space({ marks: [mark('2026-12-29', 'breakfast', 'ate')], meals: { showCalories: false } })
    for (const text of [page(workspace), card(workspace), page({ ...workspace, relationship: { ...workspace.relationship, status: 'ended' } })]) expect(text).not.toMatch(/kcal|calorie/i)
    expect(page(workspace)).toContain('105 g')
  })
  it('stays as it was with an older server and after the end of coaching', () => {
    for (const workspace of [{ ...space(), meals: undefined }, { ...space(), relationship: { id: 'rel', status: 'ended', timeZone: 'UTC' } }]) {
      const text = page(workspace); expect(text).toContain('about 300 kcal'); expect(text).not.toMatch(/Ate it|Remind me|trainer sees/)
    }
  })
  it('marks a typed diet of 12 meals without calories', () => {
    const typed = { name: 'Typed', notes: '', meals: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Meal number ${i + 1}`, notes: '', items: [food('Curd rice')] })) }
    const text = page({ ...space({ marks: [mark('2026-12-29', 'm0', 'ate', { calories: null, open: true, planned: { name: 'Meal number 1', time: '', foods: [], calories: null } })] }), diet: { publishedAt: '2026-12-01T06:00:00Z', content: typed } })
    expect(text).toContain('Meal number 12'); expect(text).not.toMatch(/NaN|null|undefined|\d kcal/); expect(text).not.toContain('Some food is not counted, because we have no calories for it.')
  })
})

it('has its words in every language', async () => {
  const source = ['./Meals.jsx', '../../views/coaching/MyDiet.jsx', '../../views/coaching/WhatDidYouEat.jsx'].map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n')
  const said = [...source.matchAll(/'((?:[A-Z“{])[^'\n]*[a-z][^'\n]*)'/g)].map(([, word]) => word).filter(word => word !== 'Enter')
  expect(said.length).toBeGreaterThan(60)
  for (const lang of Object.keys(LANGS).filter(lang => lang !== 'en')) {
    const pack = (await import(`../../locales/${lang}.js`)).default
    expect([lang, said.filter(word => !pack[word])]).toEqual([lang, []])
  }
})
