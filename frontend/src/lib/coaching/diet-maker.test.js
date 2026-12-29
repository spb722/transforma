import { describe, expect, it } from 'vitest'
import foods from '../../../../api/coaching/foods.json'
import { blankAnswers } from './details.js'
import {
  addFood, allowedFood, canChangeTarget, canChooseDiet, canSuggest, careIsNew, changeCount, changeTarget, checkDay, fromContent, limitsOf, lineOf, newDiet, noLongerFits, offersFor, pickOffer,
  planOf, proteinHint, recommend, resetTarget, searchFoods, shareOf, shortName, targetsOf, targetsReady, titleOf, toContent, toggleLeaveOut, toggleMeal, toggleUseOften,
  totalOf, typeTarget, withLatestAnswers
} from './diet-maker.js'

const YEAR = new Date().getFullYear()
const THREE = ['breakfast', 'lunch', 'dinner']
const FOUR = ['breakfast', 'lunch', 'evening', 'dinner']
const SEVEN = ['breakfast', 'mid', 'lunch', 'evening', 'after', 'dinner', 'bed']
const person = (sex, weightKg, heightCm, age, activity) => ({ ...blankAnswers(), sex, weightKg, heightCm, birthYear: YEAR - age, activity, goal: 'lose', diet: 'all', allergies: ['peanut'], meals: FOUR, health: [] })
const asha = (more = {}) => ({ ...person('f', 68, 162, 29, 1), ...more })
const day = answers => planOf(foods, answers, newDiet(answers)).map(meal => lineOf(foods, meal.items))
const counts = items => items.map(item => [item.foodId, item.count])

describe('the numbers of the approved mock-up', () => {
  it('works out the targets', () => {
    const numbers = answers => { const { use, calories, protein, carbs, fat, fibre } = recommend(answers, newDiet(answers)); return [use, calories, protein, carbs, fat, fibre] }
    expect(numbers(asha())).toEqual([1906.4375, 1600, 110, 178, 50, 25])
    expect(numbers({ ...person('f', 55, 162, 29, 1), goal: 'keep' })).toEqual([1727.6875, 1750, 75, 239, 55, 25])
    expect(numbers({ ...person('m', 85, 178, 45, 3), goal: 'gain' })).toEqual([3005.8125, 3300, 135, 454, 105, 50])
    expect(recommend(asha(), newDiet(asha()))).toMatchObject({ rest: 1386.5, goalShare: .85, proteinPerKg: 1.6 })
  })

  it('chooses the same meals', () => {
    expect(day(asha())).toEqual([
      '3 idli, ½ katori sambar, 3 boiled eggs', '1 katori matta rice, 3 pieces fish curry, 1 serving cabbage thoran, 1 ladle moru curry',
      '1 katori Greek yoghurt, 1 katori papaya', '2 medium chapati, 1 serving tofu, ½ katori cherupayar curry'
    ])
    expect(day({ ...person('f', 55, 162, 29, 1), goal: 'keep', meals: THREE })).toEqual([
      '5 idli, 1 katori sambar, 2 boiled eggs', '3 katori matta rice, 1 katori chicken curry, 1 serving beans thoran', '3 medium chapati, 1½ katori dal tadka, 1 katori broccoli'
    ])
    expect(day({ ...person('m', 85, 178, 45, 3), goal: 'gain', meals: SEVEN })).toEqual([
      '5 idli, 2 katori sambar, 2 katori curd', '1 katori boiled chickpeas, 2 glasses sambharam', '3 katori matta rice, 1½ katori chicken curry, 2 servings beans thoran',
      '1 katori Greek yoghurt, 2 katori papaya', '1½ glasses low-fat milk, 1 small banana', '4 medium chapati, 1½ katori dal tadka, 2 katori broccoli', '2 glasses low-fat milk'
    ])
    const [breakfast] = planOf(foods, asha(), newDiet(asha()))
    expect(breakfast).toMatchObject({ slot: 'breakfast', name: 'Breakfast', time: '8:00 AM' })
    expect(breakfast.nutrition.calories).toBeCloseTo(434.934)
    expect(breakfast.nutrition.protein).toBeCloseTo(24.207)
  })

  it('offers the same other meals', () => {
    expect(offersFor(foods, asha(), newDiet(asha()), 'dinner').map(offer => counts(offer.items))).toEqual([
      [['chapati', 1], ['nadan-chicken-curry', 1.5], ['cucumber-raw', 2]],
      [['chapati', 2], ['chicken-breast-cooked', 1], ['cucumber-raita', 1]],
      [['chapati', 1], ['dal-tadka', 2], ['broccoli-cooked', 2]]
    ])
  })
})

describe('days without meat and fish', () => {
  const daysOf = (diet, meals) => ['lose', 'keep', 'gain'].flatMap(goal => [['f', 55], ['f', 68], ['m', 85]].map(([sex, weightKg]) => {
    const answers = { ...person(sex, weightKg, 162, 29, 1), goal, diet, meals }
    const plan = planOf(foods, answers, newDiet(answers))
    return { items: plan.flatMap(meal => meal.items), check: checkDay(targetsOf(answers, newDiet(answers)), totalOf(plan)) }
  }))
  it('have enough protein in at least 8 of 9 usual cases', () => {
    for (const diet of ['veg', 'egg']) {
      for (const meals of [THREE, FOUR, SEVEN]) expect(daysOf(diet, meals).filter(day => day.check.proteinShort).length).toBeLessThanOrEqual(1)
    }
  })
  it('never hold more than 50 g of dry soya', () => {
    const soya = ['veg', 'egg'].flatMap(diet => daysOf(diet, SEVEN)).map(day => day.items.filter(item => item.foodId === 'soya-chunks-dry').reduce((sum, item) => sum + item.grams, 0))
    expect(Math.max(...soya)).toBe(50)
  })
  it('start with Kerala meals', () => {
    expect(day(asha({ diet: 'veg' }))).toEqual([
      '4 idli, ½ katori sambar, 2 katori curd', '1 katori matta rice, 1 katori cherupayar curry, 2 handfuls dry soya chunks',
      '1 katori Greek yoghurt, 1 katori papaya', '1 medium chapati, 1½ katori dal tadka, 1 serving tofu'
    ])
  })
})

describe('starting a diet', () => {
  it('takes over the answers', () => {
    expect(newDiet(asha())).toEqual({ goal: 'lose', set: {}, diet: 'all', leaveOut: [], groups: [], useOften: [], allergies: ['peanut'], meals: FOUR, picks: {} })
    expect(newDiet(blankAnswers())).toMatchObject({ goal: 'keep', diet: 'all', allergies: [], meals: FOUR })
  })
  it('keeps the amount of food the same for fitter and for healthy', () => {
    expect(['fit', 'keep', 'gain'].map(goal => newDiet(asha({ goal })).goal)).toEqual(['keep', 'keep', 'gain'])
  })
  it('remembers what was left out in the diet before', () => {
    const state = toggleMeal(toggleUseOften(toggleLeaveOut(newDiet(asha()), 'idli'), 'puttu'), 'evening')
    expect(newDiet(asha({ diet: 'veg' }), toContent(foods, asha(), state, 'Diet'))).toEqual({ ...newDiet(asha({ diet: 'veg' })), leaveOut: ['idli'], useOften: ['puttu'], meals: THREE })
  })
})

describe('changing the targets', () => {
  const start = newDiet(asha())
  it('moves in steps inside the limits, carbs fill what is left', () => {
    let state = changeTarget(asha(), start, 'protein', 5)
    expect(targetsOf(asha(), state)).toMatchObject({ protein: 115, carbs: 173 })
    expect(limitsOf(asha(), start)).toEqual({ calories: [1400, 2500], protein: [55, 150], fat: [35, 60], fibre: [15, 45] })
    state = start
    for (let i = 0; i < 30; i++) state = changeTarget(asha(), state, 'calories', -50)
    expect(targetsOf(asha(), state).calories).toBe(1400)
    expect(canChangeTarget(asha(), state, 'calories', -50)).toBe(false)
    expect(canChangeTarget(asha(), state, 'calories', 50)).toBe(true)
    expect(targetsOf(asha(), resetTarget(state, 'calories')).calories).toBe(1600)
  })
  it('never goes below what the body needs at rest, also when the weight changed later', () => {
    const state = changeTarget(asha(), changeTarget(asha(), start, 'calories', -50), 'calories', -50)
    expect(targetsOf(asha({ weightKg: 100 }), state).calories).toBe(1750)
  })
  it('suggests nothing with a condition, and takes the typed numbers', () => {
    for (const id of ['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med']) expect(canSuggest(asha({ health: [id] }))).toBe(false)
    expect([canSuggest(asha({ health: ['pain'] })), canSuggest(asha({ health: null })), canSuggest(asha({ heightCm: null }))]).toEqual([true, true, false])
    const care = asha({ health: ['diabetes'] })
    expect(targetsOf(care, start)).toEqual({ calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 })
    expect(targetsReady(care, start)).toBe(false)
    expect(planOf(foods, care, start).every(meal => meal.items.length === 0)).toBe(true)
    const state = [['calories', '1,700 kcal'], ['protein', '85'], ['fat', '50']].reduce((now, [key, text]) => typeTarget(now, key, text), start)
    expect(targetsOf(care, state)).toEqual({ calories: 1700, protein: 85, carbs: 228, fat: 50, fibre: 0 })
    expect(targetsReady(care, state)).toBe(true)
    expect(targetsReady(care, typeTarget(state, 'fat', '180'))).toBe(false)
    expect(typeTarget(state, 'fat', '').set).toEqual({ calories: 1700, protein: 85 })
    expect(planOf(foods, care, state).every(meal => meal.items.length > 0)).toBe(true)
  })
})

describe('foods', () => {
  it('knows what is not allowed', () => {
    const allowed = (state, ...ids) => ids.map(id => allowedFood(foods, { ...newDiet(asha()), ...state }, id))
    expect(allowed({}, 'idli', 'peanuts', 'nothing-like-it')).toEqual([true, false, false])
    expect(allowed({ diet: 'veg' }, 'idli', 'egg-boiled', 'ayala-fry')).toEqual([true, false, false])
    expect(allowed({ diet: 'egg' }, 'idli', 'egg-boiled', 'ayala-fry')).toEqual([true, true, false])
    expect(allowed({ leaveOut: ['idli'] }, 'idli', 'puttu')).toEqual([false, true])
    expect(allowed({ groups: ['beef', 'sea', 'fried'] }, 'kerala-beef-curry', 'chemmeen-roast', 'samosa', 'egg-boiled')).toEqual([false, false, false, true])
    expect(allowed({ groups: ['milk', 'gluten'] }, 'curd-whole-milk', 'chapati', 'puttu')).toEqual([false, false, true])
  })
  it('finds foods by English and Malayalam names', () => {
    const find = (text, options) => searchFoods(foods, newDiet(asha()), text, options).map(food => food.id)
    expect(find('ഇഡ്ഡലി')).toContain('idli')
    expect(find(' IDDALI ')).toEqual(['idli'])
    expect(find('zzz')).toEqual([])
    expect(find('')).toHaveLength(40)
    expect(find('peanut')).toContain('peanuts')
    expect(find('peanut', { onlyAllowed: true })).toEqual([])
    expect(searchFoods(foods, newDiet(asha()), 'peanuts')[0]).toMatchObject({ id: 'peanuts', name: 'Peanuts', allergy: true })
  })
  it('names foods in short', () => {
    expect(['matta-rice-cooked', 'kerala-beef-curry', 'idiyappam'].map(id => shortName(foods, id))).toEqual(['matta rice', 'Kerala beef curry', 'idiyappam'])
    expect(titleOf(foods, [{ foodId: 'idli' }, { foodId: 'egg-boiled' }])).toBe('Idli + boiled egg')
    expect(proteinHint(foods, newDiet(asha()))).toBe('chicken, fish or egg')
    expect(proteinHint(foods, newDiet(asha({ diet: 'veg', allergies: ['milk', 'soy'] })))).toBe('cherupayar')
  })
})

describe('changing a meal', () => {
  const start = newDiet(asha())
  const dinner = state => counts(planOf(foods, asha(), state).find(meal => meal.slot === 'dinner').items)
  it('takes another suggestion', () => {
    const [offer] = offersFor(foods, asha(), start, 'dinner')
    const state = pickOffer(start, 'dinner', offer)
    expect(dinner(state)).toEqual(counts(offer.items))
    expect(offersFor(foods, asha(), state, 'dinner').map(other => other.id)).not.toContain(offer.id)
  })
  it('changes servings by a whole or a half and drops a food at 0', () => {
    expect(dinner(start)).toEqual([['chapati', 2], ['tofu-firm', 1], ['cherupayar-curry', .5]])
    let state = changeCount(foods, asha(), start, 'dinner', 0, 1)
    state = changeCount(foods, asha(), state, 'dinner', 1, 1)
    expect(dinner(state)).toEqual([['chapati', 3], ['tofu-firm', 1.5], ['cherupayar-curry', .5]])
    state = changeCount(foods, asha(), state, 'dinner', 2, -1)
    expect(dinner(state)).toEqual([['chapati', 3], ['tofu-firm', 1.5]])
    for (let i = 0; i < 20; i++) state = changeCount(foods, asha(), state, 'dinner', 0, 1)
    expect(dinner(state)[0]).toEqual(['chapati', 9])
    expect(start.picks).toEqual({})
  })
  it('adds a food, also one the suggestions do not count', () => {
    let state = addFood(foods, asha(), start, 'dinner', 'egg-boiled')
    state = addFood(foods, asha(), state, 'dinner', 'egg-boiled')
    state = addFood(foods, asha(), state, 'dinner', 'kerala-beef-curry')
    const { items } = planOf(foods, asha(), state).find(meal => meal.slot === 'dinner')
    expect(counts(items).slice(3)).toEqual([['egg-boiled', 2], ['kerala-beef-curry', 1]])
    expect(items.at(-1)).toMatchObject({ unit: 'katori', grams: 150, step: .5 })
  })
  it('can empty a meal and fill it again', () => {
    let state = start
    for (let i = 0; i < 5; i++) state = changeCount(foods, asha(), state, 'dinner', 0, -1)
    expect(dinner(state)).toEqual([])
    expect(offersFor(foods, asha(), state, 'dinner')).toHaveLength(4)
    expect(dinner(addFood(foods, asha(), state, 'dinner', 'idli'))).toEqual([['idli', 1]])
  })
  it('suggests again when a picked food is left out later', () => {
    const state = toggleLeaveOut(addFood(foods, asha(), start, 'dinner', 'egg-boiled'), 'egg-boiled')
    expect(dinner(state)).toEqual(dinner(start))
  })
  it('says what is wrong with the day', () => {
    const targets = targetsOf(asha(), start)
    const plan = planOf(foods, asha(), start)
    expect(checkDay(targets, totalOf(plan))).toMatchObject({ caloriesOver: 0, proteinShort: 0, low: { calories: false, protein: false } })
    expect(checkDay(targets, { calories: 1800, protein: 80, carbs: 178, fat: 50, fibre: 25 })).toMatchObject({ caloriesOver: 200, proteinShort: 30, low: { calories: true, protein: true, carbs: false } })
    const calories = calories => { const { caloriesShort, caloriesOver, low } = checkDay(targets, { calories, protein: 110, carbs: 178, fat: 50, fibre: 25 }); return [caloriesShort, caloriesOver, low.calories] }
    expect([832, 1439, 1440, 1600].map(calories)).toEqual([[770, 0, true], [160, 0, true], [0, 0, false], [0, 0, false]])
    expect(checkDay({ calories: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 }, totalOf([])).caloriesShort).toBe(0)
  })
})

describe('the diet that is sent', () => {
  it('has names and portions for every app version', () => {
    const content = toContent(foods, asha(), newDiet(asha()), 'Diet for Asha')
    expect(content).toMatchObject({ name: 'Diet for Asha', notes: '', targets: { calories: 1600, protein: 110, carbs: 178, fat: 50, fibre: 25 } })
    expect(content.setup).toEqual({ goal: 'lose', diet: 'all', leaveOut: [], groups: [], useOften: [], meals: FOUR })
    expect(content.meals[0]).toMatchObject({ id: 'breakfast', slot: 'breakfast', name: 'Breakfast', time: '8:00 AM', notes: '' })
    expect(content.meals[0].items[0]).toEqual({
      name: 'Idli', portion: '3 idli (114 g)', notes: '', foodId: 'idli', count: 3, unit: 'idli', grams: 114,
      nutrition: { calories: 168.8, protein: 5.5, carbs: 34.9, fat: .6, fibre: 2.7 }
    })
    expect(content.meals[0].items.map(item => item.portion).slice(1)).toEqual(['½ katori (75 g)', '3 eggs (135 g)'])
    expect(JSON.parse(JSON.stringify(content))).toEqual(content)
    expect(JSON.stringify(content)).not.toContain('llerg')
  })
  it('opens again as the same day', () => {
    let state = toggleUseOften(toggleLeaveOut(newDiet(asha()), 'puttu'), 'chapati')
    state = changeTarget(asha(), changeCount(foods, asha(), addFood(foods, asha(), state, 'evening', 'butter-salted'), 'evening', 0, 1), 'calories', 50)
    const content = toContent(foods, asha(), state, 'Diet')
    const again = fromContent(JSON.parse(JSON.stringify(content)), asha())
    expect(toContent(foods, asha(), again, 'Diet')).toEqual(content)
    expect(again).toMatchObject({ leaveOut: ['puttu'], useOften: ['chapati'], allergies: ['peanut'] })
  })
  it('keeps an emptied meal empty', () => {
    const state = { ...newDiet(asha()), picks: { evening: [] } }
    const content = toContent(foods, asha(), state, 'Diet')
    expect(content.meals.map(meal => meal.id)).toEqual(THREE)
    expect(toContent(foods, asha(), fromContent(content, asha()), 'Diet')).toEqual(content)
  })
  it('leaves typed diets alone', () => {
    const typed = { name: 'Diet', notes: '', meals: [{ id: '1', name: 'Lunch', items: [{ name: 'Rice', portion: 'one bowl' }] }] }
    expect(fromContent(typed)).toBe(null)
    expect(fromContent(null)).toBe(null)
    expect(noLongerFits(foods, asha(), typed)).toEqual([])
  })
  it('follows answers that changed later', () => {
    const content = toContent(foods, asha(), newDiet(asha()), 'Diet')
    expect(noLongerFits(foods, asha(), content)).toEqual([])
    expect(noLongerFits(foods, asha({ allergies: ['fish', 'egg'] }), content)).toEqual(['boiled egg', 'fish curry'])
    expect(noLongerFits(foods, asha({ diet: 'egg' }), content)).toEqual(['fish curry'])
    expect(withLatestAnswers(newDiet(asha()), asha({ diet: 'veg', allergies: null }))).toMatchObject({ diet: 'veg', allergies: [] })
    expect(withLatestAnswers(newDiet(asha({ diet: 'veg' })), asha()).diet).toBe('veg')
  })
})

describe("a doctor's numbers", () => {
  const kidney = asha({ health: ['kidney'] })
  const typed = { ...newDiet(kidney), set: { calories: 1700, protein: 45, fat: 50 } }

  it('are watched from both sides', () => {
    const targets = targetsOf(kidney, typed), nutrition = { calories: 1700, protein: 99, carbs: 290, fat: 54, fibre: 20 }
    expect(targets.carbs).toBe(268)
    expect(checkDay(targets, nutrition, kidney)).toMatchObject({ over: [{ key: 'protein', grams: 54 }], low: { protein: true, carbs: false, fat: false }, proteinShort: 0 })
    expect(checkDay(targets, { ...nutrition, fat: 56, carbs: 300 }, kidney).over.map(item => item.key)).toEqual(['protein', 'fat', 'carbs'])
    // The app's own numbers are a direction, not a limit.
    expect(checkDay(targets, nutrition, asha())).toMatchObject({ over: [], low: { protein: false } })
  })
  it('get meals that keep nearer to them', () => {
    const grams = answers => totalOf(planOf(foods, answers, typed)).protein
    expect(grams(kidney)).toBeLessThan(grams(asha()))
    expect(grams(kidney)).toBeLessThan(60)
  })
  it('replace the numbers and meals from before the condition was known', () => {
    const before = addFood(foods, asha(), { ...newDiet(asha()), set: { calories: 1500 } }, 'dinner', 'egg-boiled')
    const monday = '2026-12-21T10:00:00.000Z', tuesday = '2026-12-22T10:00:00.000Z'
    const changed = care => ({ care, weight: tuesday, food: tuesday })
    expect(withLatestAnswers(before, kidney, changed(tuesday), monday)).toMatchObject({ set: {}, picks: {} })
    // Nothing was known when the choices were made.
    expect(withLatestAnswers(before, kidney, changed(monday), null)).toMatchObject({ set: {}, picks: {} })
    for (const [care, since] of [[monday, tuesday], [monday, monday], [null, monday], [null, null]]) expect(withLatestAnswers(before, kidney, changed(care), since)).toEqual(before)
    expect(withLatestAnswers(before, kidney)).toEqual(before)
    // The condition was added and taken away again.
    expect(withLatestAnswers(before, asha({ health: ['pain'] }), changed(tuesday), monday)).toEqual(before)
    expect([careIsNew(kidney, changed(tuesday), monday), careIsNew(kidney, changed(monday), tuesday), careIsNew(kidney, undefined, monday)]).toEqual([true, false, false])
  })
})

describe('the kind of food', () => {
  it('is never wider than what the client eats', () => {
    const open = answers => ['veg', 'egg', 'all'].filter(diet => canChooseDiet(answers, diet))
    expect(['veg', 'egg', 'all', null].map(diet => open(asha({ diet })))).toEqual([['veg'], ['veg', 'egg'], ['veg', 'egg', 'all'], ['veg', 'egg', 'all']])
    expect(withLatestAnswers({ ...newDiet(asha()), diet: 'all' }, asha({ diet: null })).diet).toBe('all')
    expect(fromContent(toContent(foods, asha(), newDiet(asha()), 'Diet'), asha({ diet: 'egg' })).diet).toBe('egg')
  })
})

describe('whatever is chosen', () => {
  const people = [person('f', 55, 162, 29, 1), person('f', 68, 162, 29, 1), person('m', 85, 162, 29, 1), person('f', 120, 150, 60, 0), person('m', 45, 190, 80, 3)]
  const cases = []
  for (const diet of ['veg', 'egg', 'all']) {
    for (const allergies of [[], ['peanut'], ['milk'], ['gluten', 'soy'], ['egg', 'fish', 'tree-nut'], ['milk', 'egg', 'peanut', 'tree-nut', 'fish', 'shellfish', 'gluten', 'soy']]) {
      for (const [i, who] of people.entries()) {
        for (const goal of ['lose', 'gain', 'fit', 'keep']) {
          const meals = [THREE, FOUR, SEVEN, ['bed'], []][(cases.length + i) % 5]
          const [leaveOut, groups] = [[[], []], [['idli'], ['fried']], [['matta-rice-cooked', 'chapati'], ['milk', 'sea']], [Object.keys(foods), []]][cases.length % 7 % 4]
          cases.push({ answers: { ...who, goal, diet, allergies, meals }, choices: { leaveOut, groups, meals } })
        }
      }
    }
  }

  it(`never holds a forbidden food, never too few calories, never fails (${cases.length} days)`, () => {
    expect(cases.length).toBeGreaterThan(300)
    for (const { answers, choices } of cases) {
      const state = { ...newDiet(answers), ...choices }
      const { rest } = recommend(answers, state)
      const targets = targetsOf(answers, state)
      expect(targets.calories).toBeGreaterThanOrEqual(rest)
      expect(Math.abs(targets.carbs * 4 + targets.protein * 4 + targets.fat * 9 - targets.calories)).toBeLessThanOrEqual(2)
      const items = planOf(foods, answers, state).flatMap(meal => meal.items)
      if (choices.meals.length) items.push(...offersFor(foods, answers, state, choices.meals[0]).flatMap(offer => offer.items))
      for (const { foodId, nutrition } of items) {
        const food = foods[foodId]
        expect(food.allergens.filter(id => answers.allergies.includes(id))).toEqual([])
        expect(answers.diet === 'all' || food.diet === 'veg' || food.diet === answers.diet).toBe(true)
        expect(choices.leaveOut).not.toContain(foodId)
        if (choices.groups.includes('milk')) expect(food.allergens).not.toContain('milk')
        expect(Object.values(nutrition).every(Number.isFinite)).toBe(true)
      }
      const content = toContent(foods, answers, state, 'Diet')
      expect(toContent(foods, answers, fromContent(JSON.parse(JSON.stringify(content)), answers), 'Diet')).toEqual(content)
      const parts = Object.values(shareOf(state))
      if (parts.length) expect(parts.reduce((sum, part) => sum + part, 0)).toBeCloseTo(1)
    }
  })
})
