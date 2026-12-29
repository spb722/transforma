import { describe, expect, it } from 'vitest'
import foods from '../../../../api/coaching/foods.json'
import { blankAnswers } from './details.js'
import { newDiet, toContent, withRestCut } from './diet-maker.js'
import {
  addFoodTo, addNoteTo, caloriesOf, changePlate, findFoods, markOf, mealsOn, nextMeal, oftenFoods, otherMarks, PLATE_MOST, plateSum, putTap, signText, soFar, tapsToSend, textOf,
  weekOf, withoutTap, withTaps
} from './meals.js'

const TODAY = '2026-12-29', YESTERDAY = '2026-12-28'
const food = (foodId, name, count, calories) => ({ name, portion: `${count}`, notes: '', foodId, count, unit: 'piece', grams: 40 * count, nutrition: { calories, protein: 1, carbs: 1, fat: 1, fibre: 1 } })
const DIET = {
  name: 'Diet', notes: '', targets: { calories: 1000 },
  meals: [
    { id: 'breakfast', name: 'Breakfast', time: '8:00 AM', notes: 'Slowly', items: [food('idli', 'Idli', 3, 168.8), food('egg-boiled', 'Boiled egg', 2, 139.5)] },
    { id: 'after', name: 'After workout', time: '7:00 PM', notes: '', items: [food('banana', 'Banana', 1, 105)] },
    { id: 'dinner', name: 'Dinner', time: '8:30 PM', notes: '', items: [food('chapati', 'Chapati', 3, 300), food('dal-tadka', 'Dal tadka', 1, 142.8)] }
  ],
  rest: { cut: 100, targets: { calories: 900 }, meals: [{ id: 'dinner', items: [food('chapati', 'Chapati', 2, 200), food('dal-tadka', 'Dal tadka', 1, 142.8)] }, { id: 'after', items: [] }] }
}
const TYPED = { name: 'Diet', notes: '', meals: [{ id: 'a1', name: 'Lunch', notes: '', items: [{ name: 'Rice', portion: 'one bowl', notes: '' }] }, { id: 'a2', name: 'Dinner', notes: '', items: [] }] }
const work = { date: TODAY, kind: 'workout', workout: 'Pull Day' }, rest = { date: TODAY, kind: 'rest', workout: null }
const DAYS = [
  ['2026-12-23', 'workout'], ['2026-12-24', 'rest'], ['2026-12-25', 'workout'], ['2026-12-26', 'rest'], ['2026-12-27', 'rest'], [YESTERDAY, 'rest'], [TODAY, 'workout'],
  ['2026-12-30', 'rest'], ['2026-12-31', 'workout'], ['2027-01-01', 'rest'], ['2027-01-02', 'workout'], ['2027-01-03', 'rest'], ['2027-01-04', 'rest'], ['2027-01-05', 'workout']
].map(([date, kind]) => ({ date, kind, workout: kind === 'workout' ? 'Push' : null }))
const at = (time, date = TODAY) => `${date}T${time}:00.000Z`
const mark = (date, mealId, kind, more = {}) => ({
  date, mealId, kind, note: '', items: [], calories: kind === 'skip' ? 0 : kind === 'ate' ? 300 : null, open: kind === 'other',
  planned: { name: mealId, time: '', foods: [], calories: 300 }, at: at('10:00', date), ...more
})
const tap = (mealId, kind, time, more = {}) => ({ date: TODAY, mealId, kind, note: '', items: [], at: at(time), ...more })
const laid = (marks, taps, content = DIET, list = foods) => withTaps(marks, taps, content, DAYS, list)

describe('the meals of a day', () => {
  it('are smaller on rest days, and a meal without food then is left out', () => {
    expect(mealsOn(DIET, 'workout')).toEqual(DIET.meals.map(meal => ({ ...meal, smaller: [] })))
    expect(mealsOn(DIET, null).map(meal => meal.id)).toEqual(['breakfast', 'after', 'dinner'])
    const [breakfast, dinner, ...more] = mealsOn(DIET, 'rest')
    expect(more).toEqual([])
    expect(breakfast).toEqual({ ...DIET.meals[0], smaller: [] })
    expect(dinner).toMatchObject({ id: 'dinner', name: 'Dinner', time: '8:30 PM', items: DIET.rest.meals[0].items, smaller: [{ name: 'Chapati', count: 2, before: 3 }] })
  })
  it('come from a diet that was made page by page', () => {
    const answers = { ...blankAnswers(), sex: 'f', weightKg: 68, heightCm: 162, birthYear: new Date().getFullYear() - 29, activity: 1, goal: 'lose', diet: 'all' }
    const content = toContent(foods, answers, withRestCut(newDiet(answers), 150), 'Diet')
    const less = mealsOn(content, 'rest'), usual = mealsOn(content, 'workout')
    expect(less.map(meal => meal.id)).toEqual(usual.map(meal => meal.id))
    expect(less.flatMap(meal => meal.smaller).length).toBeGreaterThan(0)
    expect(soFar(content, rest, []).planned).toBeLessThan(soFar(content, work, []).planned)
  })
  it('are the same every day without rest-day servings, and none without a diet', () => {
    expect(mealsOn(TYPED, 'rest').map(meal => meal.id)).toEqual(['a1', 'a2'])
    expect(mealsOn(null, 'rest')).toEqual([])
  })
  it('have calories only when every food has them', () => {
    expect(mealsOn(DIET, 'rest').map(caloriesOf)).toEqual([310, 340])
    expect(TYPED.meals.map(caloriesOf)).toEqual([null, null])
    expect(caloriesOf({ items: [food('idli', 'Idli', 1, 56.3), { name: 'Tea', portion: '1 cup' }] })).toBe(null)
  })
})

describe('marks', () => {
  it('are found by day and meal, and an undone one is none', () => {
    const marks = [mark(YESTERDAY, 'dinner', 'skip'), mark(TODAY, 'dinner', 'ate'), mark(TODAY, 'after', null)]
    expect(markOf(marks, TODAY, 'dinner')).toBe(marks[1])
    expect(markOf(marks, TODAY, 'after')).toBe(null)
    expect(markOf(marks, TODAY, 'breakfast')).toBe(null)
    expect(markOf(undefined, TODAY, 'dinner')).toBe(null)
  })
  it('lead to the next meal of that kind of day', () => {
    expect(nextMeal(DIET, work, [])).toMatchObject({ id: 'breakfast' })
    const marks = [mark(TODAY, 'breakfast', 'ate')]
    expect(nextMeal(DIET, work, marks)).toMatchObject({ id: 'after' })
    expect(nextMeal(DIET, rest, marks)).toMatchObject({ id: 'dinner', smaller: [{ count: 2 }] })
    expect(nextMeal(DIET, rest, [...marks, mark(TODAY, 'dinner', 'skip')])).toBe(null)
  })
  it('add up to what was eaten so far', () => {
    expect(soFar(DIET, work, [])).toEqual({ eaten: 0, planned: 860, open: false })
    expect(soFar(DIET, rest, [])).toEqual({ eaten: 0, planned: 650, open: false })
    const marks = [mark(TODAY, 'breakfast', 'ate'), mark(TODAY, 'dinner', 'skip'), mark(YESTERDAY, 'dinner', 'ate')]
    // What was planned when a meal was marked counts, not what the diet says now.
    expect(soFar(DIET, work, marks)).toEqual({ eaten: 300, planned: 710, open: false })
    expect(soFar(DIET, work, [...marks, mark(TODAY, 'after', 'other')])).toEqual({ eaten: 300, planned: 900, open: true })
    expect(soFar(DIET, work, [mark(TODAY, 'after', 'other', { calories: 390, open: false })])).toMatchObject({ eaten: 390, open: false })
  })
  it('of a typed diet leave out calories nobody knows', () => {
    expect(soFar(TYPED, work, [])).toEqual({ eaten: 0, planned: null, open: false })
    expect(soFar(TYPED, work, laid([], [tap('a1', 'ate', '12:00')], TYPED))).toEqual({ eaten: 0, planned: null, open: true })
  })
  it('stay when a new diet at noon has other meals', () => {
    const old = mark(TODAY, 'lunch', 'ate', { planned: { name: 'Lunch', time: '1:30 PM', foods: ['Matta rice'], calories: 300 } })
    expect(soFar(DIET, work, [old])).toEqual({ eaten: 300, planned: 860, open: false })
    expect(nextMeal(DIET, work, [old])).toMatchObject({ id: 'breakfast' })
    expect(otherMarks(DIET, TODAY, [old, mark(TODAY, 'dinner', 'ate'), mark(YESTERDAY, 'lunch', 'ate'), mark(TODAY, 'mid', null)], 'workout')).toEqual([old])
    expect(otherMarks(DIET, TODAY, [])).toEqual([])
  })
  it('stay when a workout is moved away and the day becomes a rest day', () => {
    const drink = mark(TODAY, 'after', 'ate')
    expect(otherMarks(DIET, TODAY, [drink], 'workout')).toEqual([])
    expect(otherMarks(DIET, TODAY, [drink], 'rest')).toEqual([drink])
    expect(soFar(DIET, rest, [drink])).toEqual({ eaten: 300, planned: 650, open: false })
  })
  it('say in one line what was eaten', () => {
    expect(textOf(mark(TODAY, 'dinner', 'other', { items: [{ foodId: 'masala-dosa', name: 'Masala dosa', count: 1.5 }, { note: 'maggi' }] }))).toBe('Masala dosa ×1½, maggi')
    expect(textOf(mark(TODAY, 'dinner', 'other'))).toBe('')
  })
})

describe('kept taps', () => {
  it('hold one for each day and meal, the newest', () => {
    const first = tap('dinner', 'ate', '15:00'), later = tap('dinner', 'skip', '15:01'), other = tap('dinner', 'skip', '14:00', { date: YESTERDAY })
    let taps = putTap(undefined, first)
    taps = putTap(putTap(taps, other), later)
    expect(taps).toHaveLength(2)
    expect(putTap(taps, first)).toEqual(taps)
    expect(tapsToSend(taps)).toEqual([other, later])
    expect(tapsToSend(undefined)).toEqual([])
    expect(JSON.parse(JSON.stringify(taps))).toEqual(taps)
  })
  it('go away when they were sent, but not when they were replaced meanwhile', () => {
    const sent = tap('dinner', 'ate', '15:00'), replaced = tap('dinner', 'skip', '15:01')
    expect(withoutTap([sent], sent)).toEqual([])
    expect(withoutTap(putTap([sent], replaced), sent)).toEqual([replaced])
    expect(withoutTap([sent], { ...sent, date: YESTERDAY })).toEqual([sent])
  })
  it('are laid over the marks as the server will write them', () => {
    const plate = [addFoodTo([], foods, 'masala-dosa')[0], { note: 'maggi' }]
    const marks = laid([], [tap('breakfast', 'ate', '08:10'), tap('after', 'skip', '19:00', { note: 'Not hungry' }), tap('dinner', 'other', '20:30', { items: plate })])
    expect(marks).toEqual([
      { ...tap('breakfast', 'ate', '08:10'), calories: 310, open: false, planned: { name: 'Breakfast', time: '8:00 AM', foods: ['Idli', 'Boiled egg'], calories: 310 } },
      { ...tap('after', 'skip', '19:00'), note: 'Not hungry', calories: 0, open: false, planned: { name: 'After workout', time: '7:00 PM', foods: ['Banana'], calories: 110 } },
      {
        ...tap('dinner', 'other', '20:30'), items: [{ foodId: 'masala-dosa', name: 'Masala dosa', count: 1, unit: 'masala dosa', grams: 150, calories: 260.3 }, { note: 'maggi' }],
        calories: 260, open: true, planned: { name: 'Dinner', time: '8:30 PM', foods: ['Chapati', 'Dal tadka'], calories: 440 }
      }
    ])
    expect(laid([], [tap('dinner', 'other', '20:30')])[0]).toMatchObject({ items: [], calories: null, open: true })
    expect(laid([], [tap('dinner', 'other', '20:30', { items: [{ note: 'maggi' }] })])[0]).toMatchObject({ calories: null, open: true })
  })
  it('can be drawn without the food list', () => {
    const items = changePlate(addFoodTo([], foods, 'masala-dosa'), 0, 1), taps = [tap('dinner', 'other', '20:30', { items })]
    expect(laid([], taps, DIET, null)).toEqual(laid([], taps))
    expect(laid([], taps)[0]).toMatchObject({ calories: 390, open: false })
  })
  it('take the servings of that kind of day, also after a workout was moved', () => {
    const late = tap('dinner', 'ate', '00:10', { date: YESTERDAY })
    // Ten past midnight, for the dinner of the evening before.
    expect(laid([], [late])[0]).toMatchObject({ date: YESTERDAY, calories: 340, planned: { calories: 340 } })
    const swapped = DAYS.map(day => day.date === YESTERDAY ? { ...day, kind: 'workout', workout: 'Push' } : day)
    expect(withTaps([], [late], DIET, swapped, foods)[0]).toMatchObject({ calories: 440 })
    expect(withTaps([], [tap('dinner', 'ate', '20:30')], DIET, [], foods)[0]).toMatchObject({ calories: 440 })
  })
  it('win only when they are newer than the mark of the server', () => {
    const stored = mark(TODAY, 'dinner', 'skip', { at: at('15:00') })
    expect(laid([stored], [tap('dinner', 'ate', '14:59')])).toEqual([stored])
    expect(laid([stored], [tap('dinner', 'ate', '15:00')])).toEqual([stored])
    // The plan of the first mark stays, even when the diet is another one by now.
    expect(laid([stored], [tap('dinner', 'ate', '15:01')])).toEqual([{ ...stored, kind: 'ate', calories: 300, at: at('15:01') }])
    expect(laid([stored], undefined)).toEqual([stored])
    expect(laid(undefined, [])).toEqual([])
  })
  it('of two devices end the same on both, and nothing comes back after Undo', () => {
    const one = tap('dinner', 'ate', '15:00'), two = tap('dinner', 'skip', '15:05'), undo = tap('dinner', null, '15:06')
    expect(laid(laid([], [one]), [two])).toEqual(laid(laid([], [two]), [one]))
    expect(laid(laid([], [two]), [undo])).toEqual([])
    expect(tapsToSend(putTap([two], undo))).toEqual([undo])
    expect(putTap([undo], two)).toEqual([undo])
  })
  it('for a meal of an older diet are still shown', () => {
    const [shown] = laid([], [tap('lunch', 'ate', '13:00')])
    expect(shown).toMatchObject({ mealId: 'lunch', kind: 'ate', calories: null, open: true, planned: { name: '', foods: [], calories: null } })
  })
})

describe('the plate', () => {
  it('finds foods: names that start with it, names with it, other and Malayalam names', () => {
    const find = text => findFoods(foods, text).map(found => found.name)
    expect(find('masala').slice(0, 2).every(name => name.startsWith('Masala'))).toBe(true)
    expect(find('masala').slice(2).every(name => /.masala/i.test(name))).toBe(true)
    expect(find(' DOSA ')[0]).toMatch(/dosa/i)
    expect(find('barotta')).toEqual(['Kerala porotta'])
    expect(find('മസാലദോശ')).toEqual(['Masala dosa'])
    expect(find('maggi')).toEqual([])
    expect([find(''), find('  ')]).toEqual([[], []])
    expect(find('a')).toHaveLength(6)
    expect(findFoods(foods, 'masala dosa')[0]).toEqual({ foodId: 'masala-dosa', name: 'Masala dosa', serving: '1 masala dosa (medium)', calories: 260 })
    expect(findFoods(null, 'dosa')).toEqual([])
  })
  it('offers what the person eats often first', () => {
    const usual = ['masala-dosa', 'malabar-chicken-biryani', 'kerala-porotta', 'banana'], ids = marks => oftenFoods(foods, marks).map(found => found.foodId)
    const ate = (date, ...items) => mark(date, 'dinner', 'other', { items: items.map(foodId => ({ foodId, name: foodId, count: 1 })) })
    expect(ids([])).toEqual(usual)
    expect(ids(undefined)).toEqual(usual)
    expect(ids([ate('2026-12-25', 'poori', 'banana'), ate(YESTERDAY, 'samosa', 'banana'), mark(TODAY, 'dinner', 'other', { items: [{ note: 'maggi' }, { foodId: 'gone', name: 'Gone', count: 1 }] })]))
      .toEqual(['banana', 'samosa', 'poori', 'masala-dosa'])
    expect(oftenFoods(null, [])).toEqual([])
  })
  it('counts in half steps, from a half to nine', () => {
    let plate = addFoodTo([], foods, 'malabar-chicken-biryani')
    expect(plate).toEqual([{ foodId: 'malabar-chicken-biryani', name: 'Malabar chicken biryani', count: 1, unit: 'katori', grams: 120, calories: 207.84 }])
    plate = changePlate(plate, 0, 1)
    expect(plate[0]).toMatchObject({ count: 1.5, grams: 180, calories: 311.76 })
    for (let i = 0; i < 30; i++) plate = changePlate(plate, 0, 1)
    expect(plate[0]).toMatchObject({ count: 9, grams: 1080 })
    for (let i = 0; i < 17; i++) plate = changePlate(plate, 0, -1)
    expect(plate[0]).toMatchObject({ count: .5, grams: 60, calories: 103.92 })
    expect(changePlate(plate, 0, -1)).toEqual([])
  })
  it('keeps the weight of one, however often it is changed', () => {
    let plate = addFoodTo([], foods, 'ghee')
    for (let i = 0; i < 40; i++) plate = changePlate(plate, 0, i % 4 < 2 ? 1 : -1)
    expect(plate).toEqual(addFoodTo([], foods, 'ghee'))
    expect(changePlate(plate, 0, -1)[0].grams).toBeCloseTo(2.15)
  })
  it('adds one more of a food that is there, and notes of up to 60 letters', () => {
    let plate = addFoodTo(addFoodTo([], foods, 'banana'), foods, 'banana')
    expect(plate).toMatchObject([{ count: 2, grams: 236 }])
    plate = addNoteTo(addNoteTo(plate, '  maggi '), '   ')
    expect(plate[1]).toEqual({ note: 'maggi' })
    expect(addNoteTo([], 'x'.repeat(80))[0].note).toHaveLength(60)
    expect(changePlate(plate, 1, 1)).toEqual(plate)
    expect(changePlate(plate, 1, -1)).toHaveLength(1)
    expect(addFoodTo([], foods, 'gone')).toEqual([])
  })
  it('never holds more than the server takes', () => {
    let plate = []
    for (const foodId of Object.keys(foods).slice(0, 20)) plate = addNoteTo(addFoodTo(plate, foods, foodId), foodId)
    expect(plate).toHaveLength(PLATE_MOST)
    expect(addFoodTo(plate, foods, plate[0].foodId)[0].count).toBe(2)
  })
  it('adds up to the same as the saved mark', () => {
    const add = (plate, [foodId, steps]) => { let next = addFoodTo(plate, foods, foodId); for (let i = 0; i < Math.abs(steps); i++) next = changePlate(next, next.length - 1, Math.sign(steps)); return next }
    const ids = Object.keys(foods), plates = [[['egg-boiled', 0], ['chicken-breast-cooked', 0]], ...Array.from({ length: 6000 }, (_, i) => [0, 1, 2].slice(0, 1 + i % 3).map(n => [ids[(i * 7 + n * 31) % ids.length], (i + n) % 6 - 1]))]
    for (const wanted of plates) {
      const plate = wanted.reduce(add, []), items = [tap('dinner', 'other', '20:30', { items: plate })]
      // As the server counts: grams to 0.1, then each food to 0.1.
      const server = plate.map(({ foodId, grams }) => Math.round(foods[foodId].per100.calories * (Math.round(grams * 10) / 10) / 10) / 10)
      for (const list of [foods, null]) expect(laid([], items, DIET, list)[0].items.map(item => item.calories)).toEqual(server)
      expect(plateSum(plate).calories).toBe(Math.round(server.reduce((sum, calories) => sum + calories, 0) / 10) * 10)
    }
  })
  it('adds up, and says when something is missing', () => {
    const plate = addFoodTo(addFoodTo([], foods, 'masala-dosa'), foods, 'banana')
    expect(plateSum(plate)).toEqual({ calories: 370, open: false })
    expect(plateSum(addNoteTo(plate, 'maggi'))).toEqual({ calories: 370, open: true })
    expect(plateSum(addNoteTo([], 'maggi'))).toEqual({ calories: null, open: true })
    expect(plateSum([])).toEqual({ calories: null, open: true })
  })
})

describe('the week of the trainer', () => {
  const marks = [
    mark('2026-12-24', 'dinner', 'skip', { note: 'Came home late' }), mark('2026-12-26', 'dinner', 'other'), mark(YESTERDAY, 'dinner', 'skip'), mark(YESTERDAY, 'breakfast', 'ate'),
    mark(TODAY, 'breakfast', 'other', { items: [{ note: 'maggi' }] }), mark(TODAY, 'after', null)
  ]
  it('has the last seven days, newest first, with every meal', () => {
    const week = weekOf({ days: DAYS, marks, signs: [] }, DIET)
    expect(week.columns).toEqual([{ id: 'breakfast', name: 'Breakfast', hot: false }, { id: 'after', name: 'After workout', hot: false }, { id: 'dinner', name: 'Dinner', hot: true }])
    expect(week.rows.map(row => row.date)).toEqual([TODAY, YESTERDAY, '2026-12-27', '2026-12-26', '2026-12-25', '2026-12-24', '2026-12-23'])
    expect(week.rows[0]).toEqual({ date: TODAY, kind: 'workout', workout: 'Push', cells: [marks[4], null, null], leftOut: [] })
    expect(week.rows[1]).toMatchObject({ kind: 'rest', workout: null, cells: [marks[3], null, marks[2]] })
    expect([week.asPlanned, week.marked]).toEqual([1, 5])
    expect(week.different).toEqual([{ date: TODAY, name: 'breakfast', mark: marks[4] }, { date: '2026-12-24', name: 'dinner', mark: marks[0] }])
  })
  it('tells a meal that is not eaten on rest days from one that was not marked', () => {
    const rows = weekOf({ days: DAYS, marks: [...marks, mark('2026-12-26', 'after', 'ate')] }, DIET).rows
    expect(rows.map(row => row.leftOut)).toEqual([[], ['after'], ['after'], [], [], ['after'], []])
    expect(rows[1].cells[1]).toBe(null)
    expect(weekOf({ days: DAYS, marks }, TYPED).rows.every(row => !row.leftOut.length)).toBe(true)
  })
  it('puts meals of an older diet after those of the diet now', () => {
    const old = mark('2026-12-25', 'lunch', 'skip', { note: 'Busy', planned: { name: 'Lunch', time: '', foods: ['Rice'], calories: null } })
    const week = weekOf({ days: DAYS, marks: [old, ...marks] }, DIET)
    expect(week.columns.at(-1)).toEqual({ id: 'lunch', name: 'Lunch', hot: false })
    expect(week.rows[4].cells).toEqual([null, null, null, old])
    expect(week.different[1]).toEqual({ date: '2026-12-25', name: 'Lunch', mark: old })
  })
  it('names what was different as the meal was called then', () => {
    const gym = mark(TODAY, 'a1', 'skip', { note: 'No time', planned: { name: 'Before gym', time: '', foods: ['Banana'], calories: null } })
    const week = weekOf({ days: DAYS, marks: [gym] }, { meals: [{ ...TYPED.meals[0], name: 'Late supper' }] })
    expect(week.columns[0].name).toBe('Late supper')
    expect(week.different).toEqual([{ date: TODAY, name: 'Before gym', mark: gym }])
  })
  it('works for a typed diet with many meals and for one without marks', () => {
    const content = { meals: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Meal ${i}`, items: [] })) }
    const week = weekOf({ days: DAYS, marks: [] }, content)
    expect([week.columns.length, week.rows.length, week.rows[0].cells.length, week.marked]).toEqual([12, 7, 12, 0])
    expect(weekOf({ days: DAYS, marks }, null).columns.map(column => column.id)).toEqual(['dinner', 'breakfast'])
  })
  it('says what a sign means', () => {
    expect(signText({ id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: true })).toBe('Dinner skipped 3 times')
    expect(signText({ id: 'dinner', type: 'missed', name: 'Dinner', count: 4, skipped: false })).toBe('Dinner not as planned 4 times')
    expect(signText({ id: 'quiet', type: 'quiet', days: 3 })).toBe('No meals marked for 3 days')
  })
})
