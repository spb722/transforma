import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TrainerHome from './TrainerHome.jsx'
import ClientWorkspace from './ClientWorkspace.jsx'
import ClientMeals, { DaySheet } from './ClientMeals.jsx'

const state = vi.hoisted(() => ({}))
vi.mock('../../store/useCoachingStore.js', () => ({ useCoachingStore: Object.assign(selector => (selector ? selector(state) : state), { getState: () => state }) }))
vi.mock('../../store/useStore.js', () => ({ useStore: selector => selector({ user: { id: 't1', name: 'Tara' }, S: { workouts: [] } }) }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: vi.fn(), beginAssignedWorkout: vi.fn() }))
vi.mock('../../components/coaching/TodayWorkoutCard.jsx', () => ({ default: () => null }))
vi.mock('../../components/coaching/ContactClient.jsx', () => ({ default: () => null }))
vi.mock('../../components/coaching/OneTimeWorkout.jsx', () => ({ default: () => null }))
vi.mock('../../components/coaching/DietMisfit.jsx', () => ({ useDietDoubt: () => null }))

// 19:30 UTC on the 28th is 01:00 on the 29th for this client.
const zone = 'Asia/Kolkata', NOW = '2026-12-28T19:30:00Z'
const item = (name, more) => ({
  relationship: { id: name, timeZone: zone, status: 'active' }, client: { id: name, name }, missedWorkouts: [], checkIn: null, checkInMissing: false, fees: [], feeTotals: [],
  weekly: { scheduled: 4, completed: 1, partial: 0, zero: 0 }, today: { date: '2026-12-29', timeZone: zone, state: 'no_workout', label: 'No workout', reason: 'planned_rest_day', workoutName: null }, ...more
})
const food = (name, calories) => ({ foodId: name, name, portion: '1', notes: '', count: 1, unit: 'katori', grams: 100, nutrition: { calories, protein: 5, carbs: 5, fat: 5, fibre: 1 } })
const meal = (id, name, time, ...items) => ({ id, slot: id, name, time, notes: '', items })
const content = { name: 'Diet', notes: '', targets: { calories: 900 }, meals: [meal('breakfast', 'Breakfast', '8:00 AM', food('Idli', 300)), meal('dinner', 'Dinner', '8:30 PM', food('Chapati', 400), food('Dal', 200))] }
const DATES = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30']
const days = DATES.map((date, i) => ({ date, kind: i % 2 ? 'workout' : 'rest', workout: i % 2 ? 'Pull Day' : null }))
const PLANNED = { breakfast: { name: 'Breakfast', time: '8:00 AM', foods: ['Idli'], calories: 300 }, dinner: { name: 'Dinner', time: '8:30 PM', foods: ['Chapati', 'Dal'], calories: 600 } }
const mark = (date, mealId, kind, more) => ({ date, mealId, kind, note: '', items: [], calories: kind === 'ate' ? PLANNED[mealId].calories : kind === 'skip' ? 0 : null, open: kind === 'other', planned: PLANNED[mealId], at: `${date}T15:00:00Z`, ...more })
const marks = [
  mark('2026-12-29', 'breakfast', 'ate'), mark('2026-12-28', 'dinner', 'skip', { note: 'Came home late' }), mark('2026-12-27', 'dinner', 'skip'),
  mark('2026-12-26', 'dinner', 'other', { items: [{ foodId: 'masala-dosa', name: 'Masala dosa', count: 1.5, unit: 'dosa', grams: 225, calories: 390 }, { note: 'maggi' }], calories: 390, open: true })
]
const signs = [{ id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: false }]
const workspace = {
  relationship: { id: 'r1', timeZone: zone, status: 'active' }, client: { id: 'u1', name: 'Asha Rao' }, trainer: { userId: 't1', displayName: 'Tara' },
  workout: null, occurrences: [], diet: { publishedAt: '2026-12-01T06:00:00Z', version: 1, content }, checkIn: null, fees: [], personalSummary: {},
  meals: { showCalories: true, days, marks, signs }
}

const visible = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', '\'').replace(/\s+/g, ' ')
const html = element => renderToStaticMarkup(<MemoryRouter initialEntries={['/x/r1']}><Routes><Route path="/x/:relationshipId" element={element} /></Routes></MemoryRouter>)
const page = more => { state.trainerWorkspace = { ...workspace, ...more }; return visible(html(<ClientMeals />)) }
const list = (...items) => { state.trainerOverview = { items, feeTotals: [] }; return html(<TrainerHome />) }

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(NOW)); Object.assign(state, { userId: 't1', trainerWorkspace: workspace, bootstrap: null }) })
afterEach(() => vi.useRealTimers())

describe('the list of clients', () => {
  it('shows a client on a rest day with their meals', () => {
    const out = list(item('Asha', { meals: { marked: 1, planned: 4, kind: 'rest', signs: [] } }))
    expect(visible(out)).toContain('Meals today: 1 of 4 marked')
    expect(out).toMatch(/aria-label="Open Asha’s day: Rest day, Meals today: 1 of 4 marked"/)
  })
  it('names the meal that goes wrong and puts that client first, under a heading', () => {
    const text = visible(list(item('Dev', { meals: { marked: 2, planned: 4, kind: 'workout', signs: [] } }), item('Asha', { meals: { marked: 1, planned: 4, kind: 'rest', signs } })))
    const at = ['Dinner not as planned 3 times', 'Everyone else', 'Dev'].map(part => text.lastIndexOf(part))
    expect(at.every(place => place > 0)).toBe(true); expect(at).toEqual([...at].sort((a, b) => a - b))
  })
  it('has the search of this visit to the list, and none in a new one', () => {
    const found = key => { state.trainerList = { key, search: 'ash', filter: 'all' }; return list(item('Asha'), item('Dev')) }
    expect(found('default')).toMatch(/value="ash"/); expect(visible(found('default'))).not.toContain('Dev')
    expect(found('another')).toMatch(/value=""/); expect(visible(found('another'))).toContain('Dev')
    state.trainerList = null
  })
  it('tells who trains today from the rest, and shows the reason in orange before the day', () => {
    const today = { date: '2026-12-29', timeZone: zone, state: 'scheduled', label: 'Scheduled', workoutName: 'Push' }
    const text = visible(list(item('Dev'), item('Esha', { today }), item('Chitra', { today, missedWorkouts: [{}, {}] })))
    const parts = ['Needs attention C Chitra Missed 2 workouts Push · scheduled today', 'Training today E Esha Push · scheduled', 'Everyone else D Dev Planned rest day'], at = parts.map(part => text.lastIndexOf(part))
    expect(at.every(place => place > 0), text).toBe(true); expect(at).toEqual([...at].sort((a, b) => a - b))
  })
  it('shows neither search nor filters nor fees before there is a client', () => {
    const text = visible(list())
    expect(text).toContain('No clients yet'); expect(text).not.toMatch(/All clients|Outstanding fees/)
    state.bootstrap = { trainerProfile: null }; expect(visible(list())).toContain('Set up and invite'); expect(visible(list())).not.toContain('No clients yet')
  })
  it('has no headings when nobody needs anything', () => expect(visible(list(item('Dev', { meals: null })))).not.toContain('Everyone else'))
  it('says when there is no diet, and nothing with an older server', () => {
    expect(visible(list(item('Meera', { meals: null })))).toContain('No diet yet')
    expect(visible(list(item('Meera')))).not.toMatch(/diet|Meals today/)
  })
})

describe('the page of one client', () => {
  it('leads to the meals and names what goes wrong', () => {
    const text = visible(html(<ClientWorkspace mode="trainer" />))
    for (const part of ['Needs attention', 'Dinner not as planned 3 times', 'See the last 7 days', 'Meals Today: 1 of 2 marked', 'the plans you gave them, the meals they mark, check-ins and fees']) expect(text).toContain(part)
  })
  it('says nothing about meals with an older server', () => {
    state.trainerWorkspace = { ...workspace, meals: undefined }
    expect(visible(html(<ClientWorkspace mode="trainer" />))).not.toMatch(/Meals|Needs attention/)
  })
})

describe('the week of meals', () => {
  it('says what goes wrong and what can be done', () => {
    for (const part of ['Asha’s meals', 'Dinner not as planned 3 times', 'Maybe this meal doesn’t fit Asha’s day.', 'Change the diet', 'Message Asha', 'You choose Asha there.', 'Seen', '1 of 4 marked meals were eaten as planned.']) expect(page()).toContain(part)
  })
  it('lists seven days in the client’s time zone, newest first, with every rest day', () => {
    const out = html(<ClientMeals />), rows = [...out.matchAll(/<button[^>]*class="mw-row"[^>]*aria-label="([^"]*)"/g)].map(found => found[1])
    expect(rows).toHaveLength(7)
    expect(rows[0]).toBe('Today, 29 Dec, rest day: Breakfast Ate it, Dinner Not marked')
    expect(rows[1]).toBe('Yesterday, 28 Dec, Pull Day: Breakfast Not marked, Dinner Skipped')
    expect(rows[6]).toBe('Wed, 23 Dec, rest day: Breakfast Not marked, Dinner Not marked')
  })
  const rowOf = (day, more) => { state.trainerWorkspace = { ...workspace, ...more }; const found = html(<ClientMeals />).split('<button').find(part => part.includes(`aria-label="${day}`)); return { words: found.match(/aria-label="([^"]*)"/)[1], signs: found.split('mw-mark').length - 1 } }
  it('claims nothing about a meal that is not eaten on rest days', () => {
    const rest = { cut: 100, targets: {}, meals: [{ id: 'dinner', items: [] }] }, more = { diet: { ...workspace.diet, content: { ...content, rest } } }
    expect(rowOf('Today', more)).toEqual({ words: 'Today, 29 Dec, rest day: Breakfast Ate it', signs: 1 })
    expect(rowOf('Yesterday', more).words).toContain('Dinner Skipped')
  })
  it('claims nothing about the days before the first diet', () => {
    const more = { diet: { ...workspace.diet, publishedAt: '2026-12-26T06:30:00Z' } }
    expect(rowOf('Thu, 24 Dec', more)).toEqual({ words: 'Thu, 24 Dec, Pull Day: no diet yet', signs: 0 })
    expect(rowOf('Sat, 26 Dec', more).words).toContain('Breakfast Not marked')
    // Before a later diet there was another one, so there were meals to mark.
    expect(rowOf('Thu, 24 Dec', { diet: { ...more.diet, version: 2 } }).words).toContain('Breakfast Not marked')
  })
  it('claims nothing about a meal of an older diet on the days of the new one', () => {
    const breakfast = { ...content, meals: content.meals.slice(0, 1) }, more = { diet: { ...workspace.diet, version: 2, publishedAt: '2026-12-28T06:30:00Z', content: breakfast }, meals: { ...workspace.meals, marks: [mark('2026-12-28', 'dinner', 'skip')] } }
    expect(rowOf('Today, 29 Dec', more).words).toBe('Today, 29 Dec, rest day: Breakfast Not marked')
    expect(rowOf('Yesterday, 28 Dec', more).words).toMatch(/: Breakfast Not marked, Dinner Skipped$/)
    expect(rowOf('Sun, 27 Dec', more).words).toMatch(/: Breakfast Not marked, Dinner Not marked$/)
  })
  it('writes down what was different, with the gaps', () => {
    const text = page()
    for (const part of ['What was different', 'Yesterday, dinner · Skipped', '“Came home late”', 'Sat 26, dinner · Something else', 'Masala dosa ×1½, maggi', 'about 390 kcal, not everything is known, planned 600']) expect(text).toContain(part)
  })
  it('asks how it goes when nothing is marked for days', () => {
    const text = page({ meals: { ...workspace.meals, marks: [], signs: [{ id: 'quiet', type: 'quiet', days: 3 }] } })
    expect(text).toContain('No meals marked for 3 days'); expect(text).not.toContain('this meal'); expect(text).toContain('Nothing is marked in these 7 days.'); expect(text).not.toContain('What was different')
  })
  it('still leads to the diet when all is well', () => { const text = page({ meals: { ...workspace.meals, signs: [] } }); expect(text).toContain('Change the diet'); expect(text).not.toContain('Seen') })
  it('has a way to a first diet', () => { for (const part of ['No diet yet', 'Send Asha a diet, then you see here what was eaten.', 'Make a diet']) expect(page({ diet: null, meals: null })).toContain(part) })
  it('is not there with an older server', () => expect(page({ meals: undefined })).toBe(''))
})

describe('one day', () => {
  const day = (date, more) => visible(renderToStaticMarkup(<DaySheet workspace={{ ...workspace, ...more }} date={date} today="2026-12-29" close={() => {}} />))
  it('shows each meal beside what was planned', () => {
    const text = day('2026-12-28')
    for (const part of ['Yesterday, 28 Dec', 'Workout: Pull Day', 'about 0 of 900 kcal', 'not everything is known', 'Breakfast', 'Not marked', 'Planned: Idli', 'Dinner', 'Skipped', 'Planned: Chapati, Dal', '“Came home late”']) expect(text).toContain(part)
    expect(day('2026-12-29')).toContain('Rest day · about 300 of 900 kcal')
    expect(day('2026-12-26')).toContain('Ate: Masala dosa ×1½, maggi')
  })
  it('keeps the meals of an older diet beside the new ones', () => {
    // A new diet at noon: breakfast was marked in the old one, the new one has lunch.
    const next = { ...content, meals: [meal('lunch', 'Lunch', '1:30 PM', food('Rice', 500))] }
    const text = day('2026-12-29', { diet: { ...workspace.diet, publishedAt: '2026-12-29T06:30:00Z', content: next } })
    for (const part of ['Breakfast', 'Ate it', 'Planned: Idli', 'Lunch', 'Planned: Rice']) expect(text).toContain(part)
    expect(text).not.toContain('Dinner')
  })
  it('does not say that today’s diet was planned before it was sent', () => {
    const text = day('2026-12-24', { diet: { ...workspace.diet, version: 2, publishedAt: '2026-12-26T06:30:00Z' } })
    expect(text).toContain('Not marked'); expect(text).not.toContain('Planned'); expect(text).not.toContain('kcal')
  })
  it('says that there was no diet yet', () => {
    const text = day('2026-12-24', { diet: { ...workspace.diet, publishedAt: '2026-12-26T06:30:00Z' } })
    expect(text).toContain('There was no diet yet.'); expect(text).not.toMatch(/Not marked|Breakfast/)
  })
  it('leaves calories out where a typed diet has none', () => {
    const typed = { name: 'Typed', notes: '', meals: [{ id: 'm1', name: 'Dosa time', notes: '', items: [{ name: 'Dosa', portion: '2', notes: '' }] }] }
    const planned = { name: 'Dosa time', time: '', foods: ['Dosa'], calories: null }
    const text = day('2026-12-29', { diet: { ...workspace.diet, content: typed }, meals: { ...workspace.meals, signs: [], marks: [{ ...mark('2026-12-29', 'breakfast', 'ate'), mealId: 'm1', planned, calories: null, open: true }] } })
    expect(text).toContain('Dosa time'); expect(text).toContain('Planned: Dosa'); expect(text).not.toMatch(/NaN|null|kcal/)
  })
})
