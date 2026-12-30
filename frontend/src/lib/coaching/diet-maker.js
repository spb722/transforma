// Makes a day of food from a person's answers: the numbers, the suggested meals and the diet to send.
// The website and the phone app use this same file. foods is the list of api/coaching/foods.json, by food id.
// state is plain JSON, so it can be kept as a draft; every change gives a new one. A draft from before there were rest days has no restCut and restPicks.
import { careIds, missingForDiet } from './details.js'

const nearest = (value, step) => Math.round(value / step) * step
const within = (value, low, high) => Math.min(high, Math.max(low, value))
const flip = (list, id) => list.includes(id) ? list.filter(other => other !== id) : [...list, id]

export const DIET_GOALS = [
  { id: 'lose', label: 'Lose fat', share: .85, proteinPerKg: 1.6 },
  { id: 'keep', label: 'Stay the same', share: 1, proteinPerKg: 1.4 },
  { id: 'gain', label: 'Gain muscle', share: 1.1, proteinPerKg: 1.6 }
]
// By the activity answer, 0 to 3.
const ACTIVITY_FACTORS = [1.2, 1.375, 1.55, 1.725]
// part: how much of the day's food this meal gets, compared with the others that are switched on.
export const DIET_MEALS = [
  { id: 'breakfast', name: 'Breakfast', time: '8:00 AM', part: 25 },
  { id: 'mid', name: 'Mid-morning', time: '11:00 AM', part: 10 },
  { id: 'lunch', name: 'Lunch', time: '1:30 PM', part: 30 },
  { id: 'evening', name: 'Evening snack', time: '5:00 PM', part: 10 },
  { id: 'after', name: 'After workout', time: '7:00 PM', part: 10 },
  { id: 'dinner', name: 'Dinner', time: '8:30 PM', part: 25 },
  { id: 'bed', name: 'Before bed', time: '10:00 PM', part: 8 }
]
const USUAL_MEALS = ['breakfast', 'lunch', 'evening', 'dinner']
// Groups that can be left out with one tap.
export const FOOD_GROUPS = [
  { id: 'beef', label: 'Beef', has: food => /beef/i.test(food.name) },
  { id: 'sea', label: 'Seafood', has: food => food.allergens.includes('fish') || food.allergens.includes('shellfish') },
  { id: 'milk', label: 'Milk products', has: food => food.allergens.includes('milk') },
  { id: 'gluten', label: 'Wheat and gluten', has: food => food.allergens.includes('gluten') },
  { id: 'fried', label: 'Fried snacks', has: food => food.group === 'snack' }
]
// Offered under "Use often".
export const OFTEN_FOODS = ['idli', 'puttu', 'matta-rice-cooked', 'cherupayar-curry', 'nadan-chicken-curry', 'chapati']

// How a food is counted in a suggestion: what one is called, its grams, the least and most, and the step.
const COUNTED = Object.fromEntries([
  ['idli', 'idli', 38, 2, 5, 1], ['kerala-sambar', 'katori', 150, .5, 2, .5], ['egg-boiled', 'egg', 45, 1, 3, 1], ['egg-white', 'egg white', 30, 1, 5, 1],
  ['puttu', 'piece', 101, 1, 2, .5], ['kadala-curry', 'katori', 150, .5, 2, .5], ['appam', 'appam', 50, 2, 4, 1], ['kerala-egg-curry', 'serving', 195, 1, 2, 1],
  ['plain-dosa', 'dosa', 50, 1, 4, 1], ['coconut-chutney', 'spoon', 15.4, 1, 2, 1], ['oats-dry', 'cup', 80, .5, 1, .5], ['milk-low-fat', 'glass', 207, 1, 2, .5],
  ['banana', 'small', 101, 1, 1, 1], ['wheat-puttu', 'piece', 110, 1, 2, .5], ['cherupayar-curry', 'katori', 150, .5, 2, .5], ['curd-whole-milk', 'katori', 153, .5, 2, .5],
  ['greek-yoghurt-plain', 'katori', 155, 1, 2, .5], ['apple', 'small', 149, 1, 1, 1], ['guava', 'medium', 100, 1, 2, 1], ['almonds', 'small handful', 12, 1, 2, 1],
  ['chickpeas-cooked', 'katori', 102, 1, 2, .5], ['whey-protein-powder', 'scoop', 30, 1, 1, 1], ['salted-buttermilk', 'glass', 202, 1, 2, 1], ['peanuts', 'handful', 28.35, 1, 1, 1],
  ['papaya', 'katori', 91, 1, 2, 1], ['matta-rice-cooked', 'katori', 105, 1, 3, .5], ['meen-curry-kudampuli', 'piece', 90, 1, 3, 1], ['cabbage-thoran', 'serving', 60, 1, 2, 1],
  ['payar-thoran', 'serving', 60, 1, 2, 1], ['cheera-thoran', 'serving', 60, 1, 2, 1], ['moru-curry', 'ladle', 60, 1, 2, 1], ['nadan-chicken-curry', 'katori', 150, 1, 2, .5],
  ['rajma-curry', 'katori', 150, 1, 2, .5], ['chapati', 'medium', 40, 1, 4, 1], ['dal-tadka', 'katori', 150, 1, 2, .5], ['cucumber-raita', 'katori', 150, .5, 1, .5],
  ['rice-kanji', 'bowl', 300, 1, 2, .5], ['palak-paneer', 'katori', 150, 1, 2, .5], ['chicken-breast-cooked', 'piece', 86, 1, 2, .5], ['broccoli-cooked', 'katori', 98, 1, 2, 1],
  ['cucumber-raw', 'katori', 65, 1, 2, 1], ['ayala-fry', 'small fish', 60, 1, 2, 1], ['tofu-firm', 'serving', 100, 1, 2, .5],
  ['soya-chunks-dry', 'handful', 25, 1, 2, .5], ['paneer', 'serving', 50, 1, 2, .5]
].map(([foodId, unit, each, least, most, step]) => [foodId, { foodId, unit, each, least, most, step }]))

const SNACKS = [
  ['chickpeas-cooked', 'guava'], ['greek-yoghurt-plain', 'papaya'], ['egg-white', 'apple'], ['salted-buttermilk', 'peanuts'], ['whey-protein-powder', 'milk-low-fat'],
  ['curd-whole-milk', 'banana'], ['guava', 'almonds'], ['chickpeas-cooked', 'salted-buttermilk'], ['tofu-firm', 'cucumber-raw']
]
// Foods that go together. Every one of a set has to be allowed.
const SETS = {
  breakfast: [
    ['idli', 'kerala-sambar', 'egg-boiled'], ['puttu', 'kadala-curry'], ['appam', 'kerala-egg-curry'], ['plain-dosa', 'kerala-sambar', 'coconut-chutney'],
    ['oats-dry', 'milk-low-fat', 'banana'], ['wheat-puttu', 'cherupayar-curry'], ['idli', 'kerala-sambar', 'curd-whole-milk'],
    ['wheat-puttu', 'cherupayar-curry', 'egg-boiled'], ['oats-dry', 'greek-yoghurt-plain', 'papaya']
  ],
  mid: SNACKS,
  lunch: [
    ['matta-rice-cooked', 'meen-curry-kudampuli', 'cabbage-thoran', 'moru-curry'], ['matta-rice-cooked', 'nadan-chicken-curry', 'payar-thoran'],
    ['matta-rice-cooked', 'cherupayar-curry', 'cheera-thoran', 'curd-whole-milk'], ['chapati', 'rajma-curry', 'cucumber-raita'],
    ['matta-rice-cooked', 'kerala-sambar', 'ayala-fry', 'cabbage-thoran'], ['matta-rice-cooked', 'kadala-curry', 'payar-thoran', 'curd-whole-milk'],
    ['chapati', 'palak-paneer', 'cucumber-raw'], ['matta-rice-cooked', 'cherupayar-curry', 'payar-thoran']
  ],
  evening: SNACKS,
  after: [
    ['whey-protein-powder', 'banana'], ['egg-white', 'banana'], ['greek-yoghurt-plain', 'banana'], ['milk-low-fat', 'banana'], ['curd-whole-milk', 'banana'],
    ['chickpeas-cooked', 'apple'], ['tofu-firm', 'apple']
  ],
  dinner: [
    ['chapati', 'nadan-chicken-curry', 'cucumber-raw'], ['chapati', 'dal-tadka', 'broccoli-cooked'], ['chapati', 'chicken-breast-cooked', 'cucumber-raita'],
    ['rice-kanji', 'cherupayar-curry', 'cabbage-thoran'], ['chapati', 'palak-paneer', 'cucumber-raw'], ['matta-rice-cooked', 'meen-curry-kudampuli', 'payar-thoran'],
    ['chapati', 'tofu-firm', 'cherupayar-curry'], ['chapati', 'kadala-curry', 'broccoli-cooked']
  ],
  bed: [['milk-low-fat'], ['greek-yoghurt-plain'], ['curd-whole-milk'], ['almonds'], ['guava']]
}
// More protein without meat and fish, for "Veg" and "Veg + egg" only.
const MEATLESS = {
  breakfast: [['plain-dosa', 'kerala-sambar', 'egg-boiled'], ['plain-dosa', 'kerala-sambar', 'paneer'], ['puttu', 'kadala-curry', 'milk-low-fat']],
  lunch: [
    ['matta-rice-cooked', 'cherupayar-curry', 'soya-chunks-dry'], ['matta-rice-cooked', 'kerala-sambar', 'soya-chunks-dry', 'curd-whole-milk'],
    ['matta-rice-cooked', 'kadala-curry', 'soya-chunks-dry']
  ],
  dinner: [
    ['chapati', 'dal-tadka', 'paneer'], ['chapati', 'paneer', 'broccoli-cooked'], ['chapati', 'dal-tadka', 'tofu-firm'], ['rice-kanji', 'cherupayar-curry', 'tofu-firm']
  ]
}
// Sets with one of these come first, before all at breakfast.
const KERALA = ['idli', 'puttu', 'wheat-puttu', 'appam', 'plain-dosa', 'matta-rice-cooked', 'rice-kanji']
// These may come twice a day without counting as a repeat.
const DAILY = ['chapati', 'matta-rice-cooked']

/* ---------- the choices ---------- */

// previousContent: a diet made here before. What was left out or used often stays.
export function newDiet(answers, previousContent) {
  const before = previousContent?.setup
  return {
    goal: DIET_GOALS.some(goal => goal.id === answers.goal) ? answers.goal : 'keep',
    set: {},
    diet: answers.diet || 'all',
    leaveOut: before?.leaveOut || [], groups: before?.groups || [], useOften: before?.useOften || [],
    allergies: answers.allergies || [],
    meals: before?.meals?.length ? before.meals : answers.meals?.length ? answers.meals : USUAL_MEALS,
    picks: {},
    restCut: 0, restPicks: {}
  }
}

// The trainer can choose a narrower kind of food than the client eats, never a wider one.
const KINDS = ['veg', 'egg', 'all']
export const canChooseDiet = (answers, diet) => !answers.diet || KINDS.indexOf(diet) <= KINDS.indexOf(answers.diet)

// Was a condition added after `since`? changed comes with the shared answers from the server. since is the time a diet
// was sent; for a draft it is the changed.care that was known when it was last kept, null when there was none.
export const careIsNew = (answers, changed, since) => careIds(answers).length > 0 && !!changed?.care && changed.care > (since || '')

// Call this when a draft or a sent diet is opened: allergies, the kind of food and health may have changed since.
// With a new condition the numbers and the kept meals go, because they were not made for the doctor's numbers.
export function withLatestAnswers(state, answers, changed, since) {
  const diet = canChooseDiet(answers, state.diet) ? state.diet : answers.diet
  const next = { ...state, diet, allergies: answers.allergies || [] }
  return careIsNew(answers, changed, since) ? { ...next, set: {}, picks: {}, restCut: 0, restPicks: {} } : next
}

export const toggleMeal = (state, slot) => ({ ...state, meals: flip(state.meals, slot) })
export const toggleGroup = (state, groupId) => ({ ...state, groups: flip(state.groups, groupId) })
export const toggleLeaveOut = (state, foodId) => ({ ...state, leaveOut: flip(state.leaveOut, foodId), useOften: state.useOften.filter(id => id !== foodId) })
export const toggleUseOften = (state, foodId) => ({ ...state, useOften: flip(state.useOften, foodId), leaveOut: state.leaveOut.filter(id => id !== foodId) })

/* ---------- the numbers ---------- */

export const canSuggest = answers => !missingForDiet(answers).length && !careIds(answers).length

const atRest = answers => 10 * answers.weightKg + 6.25 * answers.heightCm - 5 * (new Date().getFullYear() - answers.birthYear) + (answers.sex === 'm' ? 5 : -161)
// Never fewer calories than the body needs at rest.
const lowestCalories = answers => Math.ceil(atRest(answers) / 50) * 50
const carbsLeft = ({ calories, protein, fat }) => Math.max(0, Math.round((calories - 4 * protein - 9 * fat) / 4))

// Only when canSuggest(answers). rest and use are the calories at rest and with the daily activity.
export function recommend(answers, state) {
  const goal = DIET_GOALS.find(goal => goal.id === state.goal) || DIET_GOALS[1]
  const rest = atRest(answers)
  const use = rest * ACTIVITY_FACTORS[answers.activity]
  const lowest = lowestCalories(answers)
  const calories = Math.max(nearest(use * goal.share, 50), lowest)
  // Fat and fibre go with the calories the trainer has chosen.
  const chosen = Math.max(state.set.calories ?? calories, lowest)
  const protein = nearest(answers.weightKg * goal.proteinPerKg, 5)
  const fat = nearest(chosen * .28 / 9, 5)
  return {
    rest, use, goalShare: goal.share, proteinPerKg: goal.proteinPerKg,
    calories, protein, fat, fibre: nearest(chosen * .015, 5), carbs: carbsLeft({ calories: chosen, protein, fat })
  }
}

// Carbs fill what is left. Without suggestions these are only the numbers the trainer typed, 0 when open.
export function targetsOf(answers, state) {
  const suggested = canSuggest(answers) ? recommend(answers, state) : {}
  const value = key => state.set[key] ?? suggested[key] ?? 0
  const calories = canSuggest(answers) ? Math.max(value('calories'), lowestCalories(answers)) : value('calories')
  const protein = value('protein'), fat = value('fat')
  return { calories, protein, carbs: carbsLeft({ calories, protein, fat }), fat, fibre: value('fibre') }
}

export function targetsReady(answers, state) {
  const { calories, protein, carbs, fat } = targetsOf(answers, state)
  return canSuggest(answers) || (calories > 0 && protein > 0 && fat > 0 && carbs > 0)
}

const LEAST_CARBS = 60
// [least, most] of each number. Like the plus and minus below, only when canSuggest(answers).
export function limitsOf(answers, state) {
  const { calories } = targetsOf(answers, state)
  return {
    calories: [lowestCalories(answers), nearest(recommend(answers, state).use * 1.3, 50)],
    protein: [nearest(answers.weightKg * .8, 5), nearest(answers.weightKg * 2.2, 5)],
    fat: [nearest(calories * .2 / 9, 5), nearest(calories * .35 / 9, 5)],
    fibre: [15, 45]
  }
}

// step is 50 or -50 for calories and 5 or -5 for the others.
export function canChangeTarget(answers, state, key, step) {
  const targets = targetsOf(answers, state)
  const [least, most] = limitsOf(answers, state)[key]
  if (step < 0) return targets[key] > least
  return targets[key] < most && (key === 'calories' || key === 'fibre' || targets.carbs >= LEAST_CARBS)
}
export function changeTarget(answers, state, key, step) {
  const [least, most] = limitsOf(answers, state)[key]
  return { ...state, set: { ...state.set, [key]: within(targetsOf(answers, state)[key] + step, least, most) } }
}
export function resetTarget(state, key) {
  const set = { ...state.set }
  delete set[key]
  return { ...state, set }
}
export function typeTarget(state, key, text) {
  const digits = String(text).replace(/\D/g, '').slice(0, 4)
  return digits ? { ...state, set: { ...state.set, [key]: Number(digits) } } : resetTarget(state, key)
}

/* ---------- the foods ---------- */

const allergic = (food, allergies) => food.allergens.some(id => allergies.includes(id))
const ofKind = (food, diet) => diet === 'veg' ? food.diet === 'veg' : diet === 'egg' ? food.diet !== 'non-veg' : true

export function allowedFood(foods, state, foodId) {
  const food = foods[foodId]
  return !!food && !state.leaveOut.includes(foodId) && !allergic(food, state.allergies) && ofKind(food, state.diet)
    && !FOOD_GROUPS.some(group => state.groups.includes(group.id) && group.has(food))
}

// At most 40 foods, each with its id. allergy: this one cannot be allowed by hand.
export function searchFoods(foods, state, text, { onlyAllowed = false } = {}) {
  const wanted = text.trim().toLowerCase()
  return Object.entries(foods)
    .filter(([id, food]) => (!onlyAllowed || allowedFood(foods, state, id)) && `${food.name} ${food.words} ${food.malayalam}`.toLowerCase().includes(wanted))
    .slice(0, 40)
    .map(([id, food]) => ({ id, ...food, allergy: allergic(food, state.allergies) }))
}

const SHORT_NAMES = {
  'kerala-sambar': 'sambar', 'egg-boiled': 'boiled egg', 'matta-rice-cooked': 'matta rice', 'meen-curry-kudampuli': 'fish curry',
  'nadan-chicken-curry': 'chicken curry', 'chicken-breast-cooked': 'chicken breast', 'whey-protein-powder': 'whey protein', 'greek-yoghurt-plain': 'Greek yoghurt',
  'curd-whole-milk': 'curd', 'milk-low-fat': 'low-fat milk', 'oats-dry': 'oats', 'salted-buttermilk': 'sambharam', 'chickpeas-cooked': 'boiled chickpeas',
  'ayala-fry': 'fried ayala', 'tofu-firm': 'tofu', 'payar-thoran': 'beans thoran', 'plain-dosa': 'dosa', 'cucumber-raw': 'cucumber', 'broccoli-cooked': 'broccoli',
  'bitter-gourd-cooked': 'bitter gourd', chapati: 'chapati', 'cheera-thoran': 'cheera thoran', 'kerala-egg-curry': 'egg curry', appam: 'appam', papaya: 'papaya',
  'soya-chunks-dry': 'dry soya chunks'
}
// 'fish curry'
export const shortName = (foods, foodId) => SHORT_NAMES[foodId] || (foods[foodId]?.name || foodId).replace(/ \(.*/, '').toLowerCase().replace('kerala', 'Kerala')
export const capital = text => text[0].toUpperCase() + text.slice(1)
// 1.5 -> '1½'
export const half = count => count % 1 ? `${Math.floor(count) || ''}½` : `${count}`
// 'katori', 'servings'
export const unitName = ({ unit, count }) => count <= 1 ? unit : unit === 'glass' ? 'glasses'
  : /^(serving|piece|ladle|spoon|small handful|handful|scoop|cup|bowl|egg|egg white)$/.test(unit) ? `${unit}s` : unit
// '3 idli, 1 katori sambar, 2 boiled eggs'
export const lineOf = (foods, items) => items.map(item => {
  const name = shortName(foods, item.foodId)
  // An idli is counted in idli, sambar in katori.
  if (!name.includes(item.unit.split(' ').at(-1))) return `${half(item.count)} ${unitName(item)} ${name}`
  return `${half(item.count)} ${name}${/^egg/.test(item.unit) && item.count > 1 ? 's' : ''}`
}).join(', ')
// 'Idli + sambar + boiled egg'
export const titleOf = (foods, items) => items.length ? capital(items.map(item => shortName(foods, item.foodId)).join(' + ')) : ''

/* ---------- the day ---------- */

const NUTRIENTS = ['calories', 'protein', 'carbs', 'fat', 'fibre']
const nutrients = value => Object.fromEntries(NUTRIENTS.map(key => [key, value(key)]))
// The nutrition of some items or meals together.
export const totalOf = parts => nutrients(key => parts.reduce((sum, part) => sum + part.nutrition[key], 0))
const tenths = value => Math.round(value * 10) / 10

// each: grams of one. grams (kept to 0.1, as on the server) and nutrition are for all of them together.
function portion(foods, { foodId, unit, each, step }, count) {
  const grams = tenths(each * count)
  return { foodId, count, unit, grams, each, step, nutrition: nutrients(key => foods[foodId].per100[key] * grams / 100) }
}
const mealOf = items => ({ items, nutrition: totalOf(items) })

// Tries every serving of the foods; the one nearest to the calories and the protein wins.
// With a doctor's numbers (want.strict) too much protein, carbs or fat counts as much as too little protein.
function bestServings(foods, foodIds, want) {
  const choices = foodIds.map(id => {
    const { least, most, step } = COUNTED[id]
    return Array.from({ length: (most - least) / step + 1 }, (_, i) => portion(foods, COUNTED[id], least + i * step))
  })
  let best = null
  const tryFrom = (index, items) => {
    if (index < choices.length) return choices[index].forEach(item => tryFrom(index + 1, [...items, item]))
    const sum = key => items.reduce((total, item) => total + item.nutrition[key], 0)
    const over = key => Math.max(0, sum(key) - want[key]) / want[key]
    const calories = sum('calories'), protein = sum('protein')
    const score = Math.abs(calories - want.calories) / want.calories
      + 1.3 * Math.max(0, want.protein - protein) / want.protein + (want.strict ? 1.3 : .25) * over('protein')
      + (want.strict ? 1.3 : .3) * over('fat') + (want.strict ? 1.3 * over('carbs') : 0) + .02 * items.reduce((total, item) => total + item.count, 0) / items.length
    if (!best || score < best.score) best = { items, score }
  }
  tryFrom(0, [])
  return best
}

// Which part of the day's calories each chosen meal gets, { breakfast: .28, ... }.
export function shareOf(state) {
  const chosen = DIET_MEALS.filter(meal => state.meals.includes(meal.id))
  const all = chosen.reduce((sum, meal) => sum + meal.part, 0)
  return Object.fromEntries(chosen.map(meal => [meal.id, meal.part / all]))
}

// Best first. used: foods of the day's other meals.
function suggestions(foods, answers, state, slot, used) {
  const targets = targetsOf(answers, state)
  if (!targets.calories || !targets.protein) return []
  const share = shareOf(state)[slot] || .1
  const want = {
    calories: targets.calories * share, protein: targets.protein * share, fat: (targets.fat || 50) * share, carbs: (targets.carbs || 1) * share, strict: !canSuggest(answers)
  }
  const sets = state.diet === 'all' ? SETS[slot] : [...SETS[slot], ...(MEATLESS[slot] || [])]
  return sets.filter(foodIds => foodIds.every(id => allowedFood(foods, state, id))).map(foodIds => {
    const { items, score } = bestServings(foods, foodIds, want)
    const often = foodIds.filter(id => state.useOften.includes(id)).length
    const again = foodIds.filter(id => used.includes(id) && !DAILY.includes(id)).length
    const kerala = foodIds.some(id => KERALA.includes(id)) ? slot === 'breakfast' ? .35 : .1 : 0
    return { items, score: score - .12 * often + .35 * again - kerala }
  }).sort((a, b) => a.score - b.score).map(({ items }) => mealOf(items))
}

const idsOf = items => items.map(item => item.foodId)

// The day's meals in order: what the trainer picked, else the best suggestion. items is empty when nothing fits.
export function planOf(foods, answers, state) {
  const used = []
  return DIET_MEALS.filter(meal => state.meals.includes(meal.id)).map(({ id: slot, name, time }) => {
    const picked = state.picks[slot]
    const { items, nutrition } = picked?.every(item => allowedFood(foods, state, item.foodId))
      ? mealOf(picked.map(item => portion(foods, item, item.count)))
      : suggestions(foods, answers, state, slot, used)[0] || mealOf([])
    used.push(...idsOf(items))
    return { slot, name, time, items, nutrition }
  })
}

// Up to three other meals for this place in the day, four when it is empty: [{ id, items, nutrition }].
export function offersFor(foods, answers, state, slot) {
  const plan = planOf(foods, answers, state)
  const now = idsOf(plan.find(meal => meal.slot === slot)?.items || []).join()
  const used = plan.filter(meal => meal.slot !== slot).flatMap(meal => idsOf(meal.items))
  return suggestions(foods, answers, state, slot, used).map(meal => ({ id: idsOf(meal.items).join(), ...meal }))
    .filter(offer => offer.id !== now).slice(0, now ? 3 : 4)
}

const pickOf = items => items.map(({ foodId, count, unit, each, step }) => ({ foodId, count, unit, each, step }))
const withPick = (state, slot, items) => ({ ...state, picks: { ...state.picks, [slot]: pickOf(items) } })
const itemsNow = (foods, answers, state, slot) => planOf(foods, answers, state).find(meal => meal.slot === slot)?.items || []

export const pickOffer = (state, slot, offer) => withPick(state, slot, offer.items)

// direction is 1 or -1; one step is a whole or a half, as the food is counted. At 0 the food is gone.
export function changeCount(foods, answers, state, slot, index, direction) {
  const items = itemsNow(foods, answers, state, slot).map((item, i) => i === index ? { ...item, count: Math.min(9, item.count + item.step * direction) } : item)
  return withPick(state, slot, items.filter(item => item.count > 0))
}

// What one serving in the food list is called: 'katori'.
export const unitOf = food => food.serving.name.replace(/^1 /, '').replace(/( \/ |, | from | \().*/, '')

export function addFood(foods, answers, state, slot, foodId) {
  const items = itemsNow(foods, answers, state, slot)
  const index = items.findIndex(item => item.foodId === foodId)
  if (index >= 0) return changeCount(foods, answers, state, slot, index, 1)
  const counted = COUNTED[foodId] || { foodId, unit: unitOf(foods[foodId]), each: foods[foodId].serving.grams, step: .5 }
  return withPick(state, slot, [...items, { ...counted, count: 1 }])
}

// What to say about the day. low: the numbers to mark, { protein: true }; caloriesOver, caloriesShort and proteinShort are 0 when it is fine.
// Give the answers too: with a doctor's numbers, over is [{ key: 'protein', grams: 54 }], what is more than 10 % too much.
export function checkDay(targets, nutrition, answers) {
  const over = nutrition.calories > targets.calories * 1.08
  const short = key => targets[key] > 0 && nutrition[key] < targets[key] * .9
  const tooMuch = !answers || canSuggest(answers) ? [] : ['protein', 'fat', 'carbs'].filter(key => targets[key] > 0 && nutrition[key] > targets[key] * 1.1)
  return {
    low: nutrients(key => short(key) || (key === 'calories' && over) || tooMuch.includes(key)),
    over: tooMuch.map(key => ({ key, grams: Math.round(nutrition[key] - targets[key]) })),
    caloriesOver: over ? nearest(nutrition.calories - targets.calories, 10) : 0,
    caloriesShort: short('calories') ? nearest(targets.calories - nutrition.calories, 10) : 0,
    proteinShort: short('protein') ? Math.round(targets.protein - nutrition.protein) : 0
  }
}

const PROTEIN_FOODS = [
  ['chicken-breast-cooked', 'chicken'], ['meen-curry-kudampuli', 'fish'], ['egg-boiled', 'egg'], ['curd-whole-milk', 'curd'],
  ['tofu-firm', 'tofu'], ['dal-tadka', 'dal'], ['cherupayar-curry', 'cherupayar']
]
// 'chicken, fish or egg', for a day that is short of protein.
export function proteinHint(foods, state) {
  const names = PROTEIN_FOODS.filter(([id]) => allowedFood(foods, state, id)).map(([, name]) => name).slice(0, 3)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] || 'a food with protein'
}

/* ---------- rest days ---------- */

// How much less the client can eat on rest days, in steps of 50. null: not offered, as with a condition, or because the calories are as low as they may be.
// Protein and fat stay, so enough carbs have to be left as well.
export function restLimits(answers, state) {
  if (!canSuggest(answers)) return null
  const { calories, carbs } = targetsOf(answers, state)
  const most = Math.floor(Math.min(calories - lowestCalories(answers), 4 * (carbs - LEAST_CARBS)) / 50) * 50
  return most < 50 ? null : { suggested: within(nearest(calories * .1, 50), 50, most), least: 50, most }
}
// The cut that counts, 0 when it is off: the calories may have been lowered after it was chosen.
export function restCutOf(answers, state) {
  const limits = state.restCut ? restLimits(answers, state) : null
  return limits ? within(state.restCut, limits.least, limits.most) : 0
}
// 0 switches it off. With another number the rest day is worked out again, without the trainer's own changes.
export const withRestCut = (state, cut) => ({ ...state, restCut: cut, restPicks: {} })

// kcal a day over the whole week.
export const weekAverage = (answers, state, restDays) => nearest(targetsOf(answers, state).calories - restCutOf(answers, state) * restDays / 7, 10)

// What it costs to make a food smaller, against 1 for each kcal the day is away from what is wanted: rice and bread first, then other
// starchy foods, then the rest; as little protein as possible, and rather a little of two foods than a lot of one.
const STARCHY = ['potato-boiled', 'sweet-potato-boiled', 'boiled-kappa', 'kappa-puzhukku', 'chakka-puzhukku']
function costOf(food, item, count) {
  if (count === item.count) return 0
  const kind = ['rice', 'bread'].includes(food.group) ? 0 : ['grain', 'breakfast'].includes(food.group) || STARCHY.includes(item.foodId) ? 10 : 40
  const part = (item.count - count) / item.count
  return kind + 200 * part ** 2 + 4 * item.nutrition.protein * part
}
// The new counts of the items, about `want` kcal less together and never more than `room`. Of the ways that save the same (to 5 kcal) only the best is followed.
function smallerCounts(foods, items, want, room) {
  let ways = [{ saved: 0, cost: 0, counts: [] }]
  for (const item of items) {
    const best = new Map()
    for (const way of ways) {
      for (let count = item.count; count > 0; count -= item.step) {
        const saved = way.saved + item.nutrition.calories * (item.count - count) / item.count
        if (saved > Math.max(0, room)) break
        const cost = way.cost + costOf(foods[item.foodId], item, count), near = nearest(saved, 5)
        if (!(best.get(near)?.cost <= cost)) best.set(near, { saved, cost, counts: [...way.counts, count] })
      }
    }
    ways = [...best.values()]
  }
  const score = way => Math.abs(way.saved - want) + (way.saved - want) ** 2 / 100 + way.cost
  return ways.reduce((a, b) => score(b) < score(a) ? b : a).counts
}

const sameAs = items => items.map(item => `${item.foodId} ${item.count}`).join()

// The rest day as a state of its own: every function for a day works on it. A meal the trainer changed by hand (restPicks) stays, as long as that
// meal is still the same on workout days and the cut is the one it was made for. The other meals have the same foods in smaller servings, and save
// what those do not. workMeals and ownMeals are for keepRestDay and toContent.
export function restDay(foods, answers, state) {
  const cut = restCutOf(answers, state)
  if (!cut) return state
  const { calories, protein, fat, fibre } = targetsOf(answers, state)
  const plan = planOf(foods, answers, state), eaten = totalOf(plan).calories
  const workMeals = Object.fromEntries(plan.map(({ slot, items }) => [slot, sameAs(items)]))
  const own = Object.fromEntries(plan.flatMap(({ slot, items }) => {
    const kept = cut === state.restCut && items.length ? state.restPicks?.[slot] : null
    return kept?.of === workMeals[slot] && kept.items.every(item => allowedFood(foods, state, item.foodId)) ? [[slot, kept.items]] : []
  }))
  const others = plan.filter(meal => !own[meal.slot])
  const saved = eaten - totalOf([...others, ...Object.values(own).flat().map(item => portion(foods, item, item.count))]).calories
  const counts = smallerCounts(foods, others.flatMap(meal => meal.items), eaten * cut / calories - saved, eaten - atRest(answers) - saved)
  const smaller = Object.fromEntries(others.map(({ slot, items }) => [slot, pickOf(items.map(item => ({ ...item, count: counts.shift() })))]))
  return { ...state, set: { calories: calories - cut, protein, fat, fibre }, picks: { ...smaller, ...own }, restCut: 0, restPicks: {}, workMeals, ownMeals: Object.keys(own) }
}

// changed: the rest day after the trainer changed one of its meals. The other meals are worked out again around it.
export const keepRestDay = (state, changed, slot) => ({ ...state, restPicks: { ...state.restPicks, [slot]: { of: changed.workMeals[slot], items: changed.picks[slot] } } })

/* ---------- the diet that is sent ---------- */

// name and portion are what every app version and the old diet page show. A meal without food is not sent. rest holds only the meals that are
// different on rest days, or that the trainer changed by hand (own); one without food is not eaten then.
export function toContent(foods, answers, state, name) {
  const { goal, diet, leaveOut, groups, useOften } = state
  const plan = planOf(foods, answers, state), filled = plan.filter(meal => meal.items.length)
  const itemsOf = meal => meal.items.map(item => ({
    name: capital(shortName(foods, item.foodId)), portion: `${half(item.count)} ${unitName(item)} (${Math.round(item.grams)} g)`, notes: '',
    foodId: item.foodId, count: item.count, unit: item.unit, grams: item.grams, nutrition: nutrients(key => tenths(item.nutrition[key]))
  }))
  const cut = restCutOf(answers, state), rest = cut ? restDay(foods, answers, state) : null
  const isOwn = meal => rest.ownMeals.includes(meal.slot)
  const other = rest ? planOf(foods, answers, rest).filter(meal => isOwn(meal) || sameAs(meal.items) !== rest.workMeals[meal.slot]) : []
  return {
    name, notes: '',
    targets: targetsOf(answers, state),
    setup: { goal, diet, leaveOut, groups, useOften, meals: plan.map(meal => meal.slot) },
    meals: filled.map(meal => ({ id: meal.slot, slot: meal.slot, name: meal.name, time: meal.time, notes: '', items: itemsOf(meal) })),
    ...(rest && { rest: { cut, targets: targetsOf(answers, rest), meals: other.map(meal => ({ id: meal.slot, ...(isOwn(meal) && { own: true }), items: itemsOf(meal) })) } })
  }
}

// The choices behind a diet that was made here, null for a typed one. A diet holds no allergies, so give the answers too.
export function fromContent(content, answers) {
  if (!content?.setup || !content.targets) return null
  const { goal, diet, leaveOut = [], groups = [], useOften = [], meals = [] } = content.setup
  const { calories, protein, fat, fibre } = content.targets
  const picksOf = items => items.filter(item => item.foodId).map(({ foodId, count, unit, grams }) => ({ foodId, count, unit, each: grams / count, step: COUNTED[foodId]?.step || .5 }))
  const picks = Object.fromEntries(meals.map(slot => [slot, picksOf(content.meals.find(meal => meal.slot === slot)?.items || [])]))
  // The other rest-day meals are worked out again from the diet as it is then.
  const own = (content.rest?.meals || []).filter(meal => meal.own && picks[meal.id])
  const state = {
    goal: goal || 'keep', set: { calories, protein, fat, ...(fibre && { fibre }) }, diet: diet || 'all', leaveOut, groups, useOften, allergies: [], meals, picks,
    restCut: content.rest?.cut || 0, restPicks: Object.fromEntries(own.map(({ id, items }) => [id, { of: sameAs(picks[id]), items: picksOf(items) }]))
  }
  return answers ? withLatestAnswers(state, answers) : state
}

// Foods in a sent diet that today's answers do not allow any more, as short names.
export function noLongerFits(foods, answers, content) {
  const ids = [...content?.meals || [], ...content?.rest?.meals || []].flatMap(meal => idsOf(meal.items)).filter(id => foods[id])
  return [...new Set(ids)].filter(id => allergic(foods[id], answers.allergies || []) || !ofKind(foods[id], answers.diet)).map(id => shortName(foods, id))
}
