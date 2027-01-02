import { describe, expect, it } from 'vitest'
import foods from '../../../../api/coaching/foods.json'
import { blankAnswers } from './details.js'
import {
  addFood, allowedFood, canChangeTarget, canChooseDiet, canSuggest, careIsNew, changeCount, changeTarget, checkDay, fromContent, keepRestDay, limitsOf, lineOf, newDiet, noLongerFits, offersFor, pickOffer,
  planOf, proteinHint, recommend, resetTarget, restCutOf, restDay, restLimits, searchFoods, shareOf, shortName, targetsOf, targetsReady, titleOf, toContent, toggleLeaveOut, toggleMeal, toggleUseOften,
  totalOf, typeTarget, weekAverage, withLatestAnswers, withRestCut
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
    expect(newDiet(asha())).toEqual({ goal: 'lose', set: {}, diet: 'all', leaveOut: [], groups: [], useOften: [], allergies: ['peanut'], meals: FOUR, picks: {}, restCut: 0, restPicks: {} })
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

describe('fewer calories on rest days', () => {
  const pick = (...items) => items.map(([foodId, count, unit, each, step]) => ({ foodId, count, unit, each, step }))
  // The day of the approved mock-up.
  const day = { ...newDiet(asha()), picks: {
    breakfast: pick(['idli', 3, 'idli', 38, 1], ['kerala-sambar', 1, 'katori', 150, .5], ['egg-boiled', 2, 'egg', 45, 1]),
    lunch: pick(['matta-rice-cooked', 1.5, 'katori', 105, .5], ['nadan-chicken-curry', 1, 'katori', 150, .5], ['payar-thoran', 1, 'serving', 60, 1]),
    evening: pick(['greek-yoghurt-plain', 1, 'katori', 155, .5], ['guava', 1, 'medium', 100, 1]),
    dinner: pick(['chapati', 3, 'medium', 40, 1], ['chicken-breast-cooked', 1, 'piece', 86, .5], ['cucumber-raita', 1, 'katori', 150, .5])
  } }
  const on = withRestCut(day, 150)
  const rest = state => restDay(foods, asha(), state)
  const meal = (state, slot) => counts(planOf(foods, asha(), state).find(meal => meal.slot === slot).items)
  const smaller = cut => {
    const before = planOf(foods, asha(), day).flatMap(meal => counts(meal.items))
    return planOf(foods, asha(), rest(withRestCut(day, cut))).flatMap(meal => counts(meal.items)).filter(([, count], i) => count !== before[i][1])
  }
  const sent = state => JSON.parse(JSON.stringify(toContent(foods, asha(), state, 'Diet')))

  it('are offered in steps of 50, never below the calories at rest', () => {
    expect(restLimits(asha(), day)).toEqual({ suggested: 150, least: 50, most: 200 })
    expect(restLimits(asha(), { ...day, set: { calories: 1450 } })).toEqual({ suggested: 50, least: 50, most: 50 })
    expect(restLimits(asha(), { ...day, set: { calories: 1400 } })).toBe(null)
    expect(restLimits(asha({ heightCm: null }), day)).toBe(null)
    for (const id of ['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med']) expect(restLimits(asha({ health: [id] }), day)).toBe(null)
    // Protein and fat stay, so there have to be carbs left to take away.
    const full = { ...newDiet(asha()), set: { calories: 1700, protein: 150, fat: 65 } }
    expect(restLimits(asha(), full).most).toBe(250)
    expect(targetsOf(asha(), rest(withRestCut(full, 250)))).toMatchObject({ calories: 1450, protein: 150, fat: 65, carbs: 66 })
  })
  it('take the carbs away and leave protein, fat and fibre', () => {
    expect(targetsOf(asha(), rest(on))).toEqual({ ...targetsOf(asha(), day), calories: 1450, carbs: 140 })
    expect(weekAverage(asha(), on, 3)).toBe(1540)
    expect(weekAverage(asha(), day, 3)).toBe(1600)
  })
  it('make rice and chapati smaller, as in the approved mock-up', () => {
    expect(smaller(50)).toEqual([['matta-rice-cooked', 1]])
    expect(smaller(100)).toEqual([['chapati', 2]])
    expect(smaller(150)).toEqual([['matta-rice-cooked', 1], ['chapati', 2]])
    expect(smaller(200)).toEqual([['matta-rice-cooked', 1], ['chapati', 2]])
  })
  it('are off at first, and off again at 0', () => {
    expect([newDiet(asha()).restCut, restCutOf(asha(), day), restCutOf(asha(), withRestCut(on, 0))]).toEqual([0, 0, 0])
    expect(sent(day)).not.toHaveProperty('rest')
    expect(sent(withRestCut(on, 0))).toEqual(sent(day))
    expect(planOf(foods, asha(), rest(day))).toEqual(planOf(foods, asha(), day))
  })
  it('are never more than fits, when the calories were lowered or a condition was added afterwards', () => {
    const lower = { ...withRestCut(day, 200), set: { calories: 1500 } }
    expect(restCutOf(asha(), lower)).toBe(100)
    expect(sent(lower).rest).toMatchObject({ cut: 100, targets: { calories: 1400 } })
    const kidney = asha({ health: ['kidney'] }), typed = { ...on, set: { calories: 1700, protein: 45, fat: 50 } }
    expect(restCutOf(kidney, typed)).toBe(0)
    expect(toContent(foods, kidney, typed, 'Diet')).not.toHaveProperty('rest')
    expect(withLatestAnswers(on, kidney, { care: '2026-12-22' }, '2026-12-21')).toMatchObject({ restCut: 0, restPicks: {} })
  })
  it("keep the trainer's own change of one meal, and the others save what it does not", () => {
    const own = keepRestDay(on, changeCount(foods, asha(), rest(on), 'dinner', 0, 1), 'dinner')
    expect(meal(rest(own), 'dinner')).toEqual(meal(day, 'dinner'))
    expect(meal(own, 'dinner')).toEqual(meal(day, 'dinner'))
    const saved = state => totalOf(planOf(foods, asha(), state)).calories - totalOf(planOf(foods, asha(), rest(state))).calories
    expect(Math.abs(saved(own) - 150)).toBeLessThan(40)
    // Saves enough alone, so everything else is as on workout days.
    const less = keepRestDay(on, changeCount(foods, asha(), changeCount(foods, asha(), rest(on), 'dinner', 0, -1), 'dinner', 2, -1), 'dinner')
    expect(meal(rest(less), 'lunch')).toEqual(meal(day, 'lunch'))
    const added = keepRestDay(own, addFood(foods, asha(), rest(own), 'evening', 'egg-boiled'), 'evening')
    expect(meal(rest(added), 'evening')).toEqual([['greek-yoghurt-plain', 1], ['guava', 1], ['egg-boiled', 1]])
    expect(meal(rest(added), 'dinner')).toEqual(meal(day, 'dinner'))
    const [offer] = offersFor(foods, asha(), rest(on), 'dinner')
    expect(meal(rest(keepRestDay(on, pickOffer(rest(on), 'dinner', offer), 'dinner')), 'dinner')).toEqual(counts(offer.items))
  })
  it('are worked out again when a sent diet is opened and changed, but for the own changes', () => {
    // A woman whose rest day was no smaller than her workout day after one dinner was replaced.
    const who = { ...person('f', 61, 154, 58, 3), goal: 'gain', allergies: ['fish'] }, before = newDiet(who)
    const open = state => fromContent(JSON.parse(JSON.stringify(toContent(foods, who, state, 'Diet'))), who)
    const both = state => [state, restDay(foods, who, state)].map(state => totalOf(planOf(foods, who, state)).calories)
    const again = open(withRestCut(before, restLimits(who, before).suggested))
    expect(again.restPicks).toEqual({})
    for (const offer of offersFor(foods, who, again, 'dinner')) {
      const [work, less] = both(pickOffer(again, 'dinner', offer))
      expect(Math.abs(work - less - 200)).toBeLessThan(60)
    }
  })
  it('keep an own change after sending, also one that is the same as on workout days', () => {
    const own = keepRestDay(on, changeCount(foods, asha(), rest(on), 'dinner', 0, 1), 'dinner'), content = sent(own)
    expect(content.rest.meals.filter(meal => meal.own).map(meal => meal.id)).toEqual(['dinner'])
    expect(content.rest.meals.find(meal => meal.id === 'dinner').items).toEqual(content.meals.find(meal => meal.id === 'dinner').items)
    const again = fromContent(content, asha())
    expect(Object.keys(again.restPicks)).toEqual(['dinner'])
    expect(sent(again)).toEqual(content)
    expect(meal(rest(changeCount(foods, asha(), again, 'lunch', 1, 1)), 'dinner')).toEqual(meal(day, 'dinner'))
    expect(sent(on).rest.meals.some(meal => 'own' in meal)).toBe(false)
  })
  it('have servings for the number that is shown, when the calories or the weight changed since', () => {
    const again = fromContent(sent(keepRestDay(withRestCut(day, 200), changeCount(foods, asha(), rest(withRestCut(day, 200)), 'evening', 1, -1), 'evening')), asha())
    const lower = { ...again, set: { ...again.set, calories: 1500 } }
    expect(restCutOf(asha(), lower)).toBe(100)
    expect(planOf(foods, asha(), rest(lower))).toEqual(planOf(foods, asha(), rest(withRestCut(lower, 100))))
    const heavier = asha({ weightKg: 74 }), less = totalOf(planOf(foods, heavier, restDay(foods, heavier, again))).calories
    expect(restCutOf(heavier, again)).toBe(150)
    expect(less).toBeGreaterThanOrEqual(recommend(heavier, again).rest)
  })
  it('drop that change when the same meal changes on workout days, or the number', () => {
    const own = keepRestDay(on, changeCount(foods, asha(), rest(on), 'dinner', 0, -1), 'dinner')
    const lunchChanged = changeCount(foods, asha(), own, 'lunch', 1, 1)
    expect(own.restPicks.dinner.items[0].count).toBe(1)
    expect(meal(rest(lunchChanged), 'dinner')[0]).toEqual(['chapati', 1])
    const dinnerChanged = changeCount(foods, asha(), own, 'dinner', 1, 1)
    expect(rest(dinnerChanged)).toEqual(rest({ ...dinnerChanged, restPicks: {} }))
    expect(withRestCut(own, 100).restPicks).toEqual({})
  })
  it('never keep a food that is not allowed any more', () => {
    const own = keepRestDay(on, addFood(foods, asha(), rest(on), 'dinner', 'omelette'), 'dinner')
    expect(meal(rest(own), 'dinner')).toHaveLength(4)
    expect(meal(rest(toggleLeaveOut(own, 'omelette')), 'dinner')).toEqual(meal(rest(on), 'dinner'))
    expect(noLongerFits(foods, asha({ allergies: ['egg'] }), sent({ ...own, picks: { ...own.picks, breakfast: [] } }))).toEqual(['omelette, plain'])
  })
  it('are sent as the meals that differ, and open again as the same two days', () => {
    const own = keepRestDay(on, changeCount(foods, asha(), rest(on), 'evening', 1, -1), 'evening')
    const content = sent(own)
    expect(content.rest).toMatchObject({ cut: 150, targets: { calories: 1450, protein: 110, carbs: 140, fat: 50, fibre: 25 } })
    expect(content.rest.meals.map(({ id, own }) => [id, own])).toEqual([['lunch', undefined], ['evening', true]])
    expect(content.rest.meals[0].items[0]).toEqual({
      name: 'Matta rice', portion: '1 katori (105 g)', notes: '', foodId: 'matta-rice-cooked', count: 1, unit: 'katori', grams: 105, nutrition: content.rest.meals[0].items[0].nutrition
    })
    expect(content.meals).toEqual(sent(day).meals)
    const again = fromContent(content, asha())
    expect(sent(again)).toEqual(content)
    expect(meal(rest(changeCount(foods, asha(), again, 'lunch', 1, 1)), 'evening')).toEqual([['greek-yoghurt-plain', 1]])
    expect(sent(withRestCut(again, 100)).rest.meals.map(meal => meal.id)).toEqual(['dinner'])
  })
  it('can leave a meal out on rest days, but not add one that workout days do not have', () => {
    let state = keepRestDay(on, changeCount(foods, asha(), rest(on), 'evening', 0, -2), 'evening')
    state = keepRestDay(state, changeCount(foods, asha(), rest(state), 'evening', 0, -1), 'evening')
    expect(sent(state).rest.meals.find(meal => meal.id === 'evening').items).toEqual([])
    const none = { ...on, picks: { ...on.picks, evening: [] } }
    const added = keepRestDay(none, addFood(foods, asha(), rest(none), 'evening', 'idli'), 'evening')
    expect(meal(rest(added), 'evening')).toEqual([])
    expect(sent(added).rest.meals.map(meal => meal.id)).not.toContain('evening')
  })
  it('open a draft from before there were rest days', () => {
    const { restCut, restPicks, ...old } = day
    expect([restCutOf(asha(), old), sent(old)]).toEqual([0, sent(day)])
    expect(meal(rest(withRestCut(old, 150)), 'dinner')[0]).toEqual(['chapati', 2])
    expect(meal(rest({ ...old, restCut: 150 }), 'dinner')[0]).toEqual(['chapati', 2])
  })
})

// Thousands of diets: about five seconds on a slow machine.
describe('the rest day of thousands of people', { timeout: 20000 }, () => {
  // The same people in every run.
  let seed = 7
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const one = list => list[Math.floor(random() * list.length)], between = (low, high) => Math.round(low + random() * (high - low))
  const some = (list, share) => list.filter(() => random() < share)
  const people = Array.from({ length: 3000 }, () => {
    const answers = {
      ...person(one(['f', 'm']), between(40, 130), between(145, 195), between(18, 75), between(0, 3)), goal: one(['lose', 'keep', 'gain', 'fit']), diet: one(['veg', 'egg', 'all']),
      allergies: some(['milk', 'egg', 'peanut', 'tree-nut', 'fish', 'shellfish', 'gluten', 'soy'], .12), meals: one([THREE, FOUR, SEVEN, some(SEVEN, .6)])
    }
    let state = { ...newDiet(answers), meals: answers.meals, leaveOut: some(['idli', 'chapati', 'matta-rice-cooked', 'kerala-sambar'], .1) }
    // Some trainers change servings or add foods of their own.
    if (random() < .4 && state.meals.length) {
      const slot = one(state.meals)
      state = addFood(foods, answers, state, slot, one(Object.keys(foods).filter(id => allowedFood(foods, state, id))))
      state = changeCount(foods, answers, state, slot, 0, one([-1, 1, 1]))
    }
    return { answers, state, limits: restLimits(answers, state) }
  })
  const offered = people.filter(({ limits }) => limits)
  const days = offered.flatMap(({ answers, state, limits }) => [limits.suggested, limits.most, limits.least].map((cut, i) => {
    const on = withRestCut(state, cut), rest = restDay(foods, answers, on)
    const work = planOf(foods, answers, on), less = planOf(foods, answers, rest)
    return { answers, on, rest, cut, work, less, suggested: !i, targets: targetsOf(answers, on), restTargets: targetsOf(answers, rest), total: totalOf(work), restTotal: totalOf(less) }
  }))

  it('has the same foods in servings that are never bigger and never gone', () => {
    expect(offered.length).toBeGreaterThan(2000)
    for (const { work, less } of days) {
      expect(less.map(meal => meal.items.map(item => item.foodId))).toEqual(work.map(meal => meal.items.map(item => item.foodId)))
      less.forEach((meal, m) => meal.items.forEach((item, i) => {
        const before = work[m].items[i]
        expect(item.count > 0 && item.count <= before.count && (before.count - item.count) % before.step === 0).toBe(true)
      }))
    }
  })
  it('has the targets less the cut, never below the calories at rest', () => {
    for (const { answers, on, cut, targets, restTargets, total, restTotal } of days) {
      const { rest } = recommend(answers, on)
      expect(restTargets).toMatchObject({ calories: targets.calories - cut, protein: targets.protein, fat: targets.fat, fibre: targets.fibre })
      expect(restTargets.calories).toBeGreaterThanOrEqual(rest)
      expect(Math.abs(restTargets.carbs * 4 + restTargets.protein * 4 + restTargets.fat * 9 - restTargets.calories)).toBeLessThanOrEqual(2)
      expect(restTotal.calories).toBeGreaterThanOrEqual(Math.min(total.calories, rest) - .001)
    }
  })
  const share = (list, good) => list.filter(good).length / list.length
  const fine = (targets, total) => { const { caloriesOver, caloriesShort } = checkDay(targets, total); return !caloriesOver && !caloriesShort }
  it('is as good a day as the workout day, and keeps the protein', () => {
    const good = days.filter(({ targets, total }) => fine(targets, total))
    // Servings go in whole and half steps, so a few days end just outside.
    const ends = list => share(list, ({ restTargets, restTotal }) => fine(restTargets, restTotal))
    expect(ends(good)).toBeGreaterThan(.95)
    expect(ends(good.filter(day => day.suggested))).toBeGreaterThan(.97)
    for (const { restTargets, restTotal } of good.filter(day => day.suggested)) expect(Math.abs(restTotal.calories / restTargets.calories - 1)).toBeLessThan(.13)
    const suggested = days.filter(day => day.suggested && day.total.calories)
    expect(share(suggested, ({ total, restTotal }) => restTotal.protein >= total.protein * .9)).toBeGreaterThan(.98)
  })
  it('takes from rice, bread and other starchy foods first', () => {
    const changed = days.filter(day => day.suggested).flatMap(({ work, less }) => work.flatMap((meal, m) => meal.items.filter((item, i) => less[m].items[i].count < item.count)))
    expect(changed.length).toBeGreaterThan(2000)
    expect(share(changed, item => ['rice', 'bread', 'grain', 'breakfast'].includes(foods[item.foodId].group))).toBeGreaterThan(.9)
  })
  it('is sent and opened again unchanged', () => {
    for (const { answers, on } of days.filter((_, i) => i % 5 === 0)) {
      const content = toContent(foods, answers, on, 'Diet')
      expect(toContent(foods, answers, fromContent(JSON.parse(JSON.stringify(content)), answers), 'Diet')).toEqual(content)
      expect(content.rest.meals.every(meal => content.meals.some(other => other.id === meal.id))).toBe(true)
    }
  })
})

describe('a sent diet with rest days that is changed later', () => {
  it('still saves the chosen number and never goes below the calories at rest', () => {
    let cases = 0, far = 0
    for (const sex of ['f', 'm']) for (const weightKg of [48, 61, 74, 92]) for (const activity of [0, 1, 2, 3]) for (const goal of ['lose', 'keep', 'gain']) for (const meals of [THREE, FOUR, SEVEN]) {
      const answers = { ...person(sex, weightKg, 165, 40, activity), goal, meals }, limits = restLimits(answers, newDiet(answers))
      if (!limits) continue
      const again = fromContent(toContent(foods, answers, withRestCut(newDiet(answers), limits.suggested), 'Diet'), answers)
      for (const slot of ['breakfast', 'lunch', 'dinner']) {
        const [offer] = offersFor(foods, answers, again, slot)
        if (!offer) continue
        const state = pickOffer(again, slot, offer), work = totalOf(planOf(foods, answers, state)).calories, less = totalOf(planOf(foods, answers, restDay(foods, answers, state))).calories
        const { rest } = recommend(answers, state)
        expect(less).toBeGreaterThanOrEqual(Math.min(work, rest) - .001)
        cases++
        if (work - limits.suggested > rest && Math.abs(work - less - limits.suggested) > 100) far++
      }
    }
    expect(cases).toBeGreaterThan(400)
    expect(far / cases).toBeLessThan(.01)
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
