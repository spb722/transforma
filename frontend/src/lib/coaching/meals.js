// What was eaten: the meals of a day, their marks, taps that still wait on this device, the plate and the trainer's week.
// The website and the phone app use this same file. foods is the list of api/coaching/foods.json by food id, or null while it is not loaded.
// Words are English; screens put them through t(). day is one of workspace.meals.days, marks is workspace.meals.marks.
import { half, unitOf } from './diet-maker.js'

const r10 = value => Math.round(value / 10) * 10
const tenths = value => Math.round(value * 10) / 10
// Takes only the noise of computing away, so that changing a serving back and forth never moves the weight of one.
const fine = value => Math.round(value * 1e6) / 1e6
// As the server counts: the weight to 0.1 g, then the calories of each food to 0.1.
const caloriesIn = (per100, grams) => Math.round(per100 * tenths(grams) / 10) / 10

/* ---------- the day ---------- */

// kind is that of the day. On rest days some servings are smaller, and a meal without food then is not eaten at all.
export function mealsOn(content, kind) {
  const rest = kind === 'rest' && content?.rest?.meals || []
  return (content?.meals || []).map(meal => {
    const items = rest.find(other => other.id === meal.id)?.items
    if (!items) return { ...meal, smaller: [] }
    const smaller = items.flatMap(({ foodId, name, count }) => {
      const before = meal.items.find(item => item.foodId && item.foodId === foodId)?.count
      return count < before ? [{ name, count, before }] : []
    })
    return items.length ? { ...meal, items, smaller } : null
  }).filter(Boolean)
}

export function caloriesOf(meal) {
  const all = meal.items.map(item => item.nutrition?.calories)
  return all.length && all.every(Number.isFinite) ? r10(all.reduce((sum, calories) => sum + calories, 0)) : null
}

export const markOf = (marks, date, mealId) => marks?.find(mark => mark.date === date && mark.mealId === mealId && mark.kind) || null

// Marks of that day whose meal is not among its meals: the diet is a new one, or the meal is left out now that it is a rest day.
export function otherMarks(content, date, marks, kind) {
  const ids = mealsOn(content, kind).map(meal => meal.id)
  return (marks || []).filter(mark => mark.date === date && mark.kind && !ids.includes(mark.mealId))
}

// eaten counts every mark of the day, planned the day's meals: as they were when they were marked, or as they are now.
export function soFar(content, day, marks) {
  const meals = mealsOn(content, day.kind)
  const planned = meals.map(meal => { const mark = markOf(marks, day.date, meal.id); return mark ? mark.planned.calories : caloriesOf(meal) })
  const marked = (marks || []).filter(mark => mark.date === day.date && mark.kind)
  return {
    eaten: r10(marked.reduce((sum, mark) => sum + (mark.calories || 0), 0)),
    planned: meals.length && planned.every(Number.isFinite) ? planned.reduce((sum, calories) => sum + calories, 0) : null,
    open: marked.some(mark => mark.open)
  }
}

export const nextMeal = (content, day, marks) => mealsOn(content, day.kind).find(meal => !markOf(marks, day.date, meal.id)) || null

/* ---------- taps that were not sent yet ---------- */

// A tap is what PUT /meal-marks takes: { date, mealId, kind, note, items, at }. kind null takes a mark away.
const sameMeal = (a, b) => a.date === b.date && a.mealId === b.mealId

export function putTap(taps = [], tap) {
  if (taps.some(kept => sameMeal(kept, tap) && kept.at > tap.at)) return taps
  return [...taps.filter(kept => !sameMeal(kept, tap)), tap]
}
// Oldest first.
export const tapsToSend = taps => [...taps || []].sort((a, b) => a.at.localeCompare(b.at))
// A tap that was replaced while it was being sent stays.
export const withoutTap = (taps, sent) => (taps || []).filter(tap => !(sameMeal(tap, sent) && tap.at === sent.at))

const caloriesNow = ({ calories, grams }) => Number.isFinite(calories) ? caloriesIn(fine(calories / grams * 100), grams) : null
// The calories the foods add up to; open: something in it has none.
export function plateSum(items) {
  const known = items.map(caloriesNow).filter(calories => calories != null)
  return { calories: known.length ? r10(known.reduce((sum, calories) => sum + calories, 0)) : null, open: !known.length || known.length < items.length }
}

const plainName = food => food.name.replace(/ \(.*?\)/g, '')
function eatenItem(foods, item) {
  if (item.note) return { note: item.note }
  const food = foods?.[item.foodId]
  return {
    foodId: item.foodId, name: food ? plainName(food) : item.name || '', count: item.count, unit: item.unit, grams: tenths(item.grams),
    calories: food ? caloriesIn(food.per100.calories, item.grams) : caloriesNow(item)
  }
}
function plannedOn(content, days, { date, mealId }) {
  const meal = mealsOn(content, days?.find(day => day.date === date)?.kind).find(meal => meal.id === mealId) || content?.meals.find(meal => meal.id === mealId)
  return meal ? { name: meal.name, time: meal.time || '', foods: meal.items.map(item => item.name), calories: caloriesOf(meal) } : { name: '', time: '', foods: [], calories: null }
}

// The marks as they will be when the kept taps have arrived. The later tap of a meal wins.
export function withTaps(marks = [], taps, content, days, foods) {
  return tapsToSend(taps).reduce((now, { date, mealId, kind, note, items, at }) => {
    const stored = now.find(mark => sameMeal(mark, { date, mealId }))
    if (stored && stored.at >= at) return now
    const others = now.filter(mark => mark !== stored)
    if (!kind) return others
    const planned = stored?.kind ? stored.planned : plannedOn(content, days, { date, mealId })
    const eaten = kind === 'other' ? (items || []).map(item => eatenItem(foods, item)) : []
    const sum = kind === 'other' ? plateSum(eaten) : kind === 'ate' ? { calories: planned.calories, open: planned.calories == null } : { calories: 0, open: false }
    return [...others, { date, mealId, kind, note: note || '', items: eaten, ...sum, planned, at }]
  }, marks)
}

/* ---------- what did you eat? ---------- */

// The plate is a list of { foodId, name, count, unit, grams, calories } and { note }, as in a mark.
export const PLATE_MOST = 12
const NOTE_LETTERS = 60
const USUAL = ['masala-dosa', 'malabar-chicken-biryani', 'kerala-porotta', 'banana']

const hit = (foods, foodId) => {
  const { name, serving, per100 } = foods[foodId]
  return { foodId, name, serving: serving.name, calories: r10(per100.calories * serving.grams / 100) }
}

export function findFoods(foods, text) {
  const wanted = text.trim().toLowerCase()
  if (!wanted || !foods) return []
  const rank = ({ name, words, malayalam }) => {
    const place = name.toLowerCase().indexOf(wanted)
    return place === 0 ? 0 : place > 0 ? 1 : `${words} ${malayalam}`.toLowerCase().includes(wanted) ? 2 : 3
  }
  return Object.keys(foods).map(id => ({ id, rank: rank(foods[id]) })).filter(found => found.rank < 3)
    .sort((a, b) => a.rank - b.rank).slice(0, 6).map(({ id }) => hit(foods, id))
}

// What the person ate most often in these marks comes first, of the same number the latest.
export function oftenFoods(foods, marks) {
  if (!foods) return []
  const times = {}
  const own = [...marks || []].sort((a, b) => b.date.localeCompare(a.date)).flatMap(mark => mark.items).filter(item => foods[item.foodId]).map(item => item.foodId)
  for (const id of own) times[id] = (times[id] || 0) + 1
  return [...new Set([...Object.keys(times).sort((a, b) => times[b] - times[a]), ...USUAL])].slice(0, 4).map(id => hit(foods, id))
}

const counted = (item, count) => ({ ...item, count, grams: fine(item.grams / item.count * count), calories: Number.isFinite(item.calories) ? fine(item.calories / item.count * count) : null })
const changeItem = (plate, index, by) => plate.flatMap((item, i) => {
  if (i !== index) return [item]
  if (item.note) return by < 0 ? [] : [item]
  const count = Math.min(9, item.count + by)
  return count > 0 ? [counted(item, count)] : []
})

// direction is 1 or -1, for half a serving more or less. At 0 the food is gone; a note goes with the first -1.
export const changePlate = (plate, index, direction) => changeItem(plate, index, direction / 2)

// A food that is on the plate already gets one more.
export function addFoodTo(plate, foods, foodId) {
  const index = plate.findIndex(item => item.foodId === foodId), food = foods?.[foodId]
  if (index >= 0) return changeItem(plate, index, 1)
  if (!food || plate.length >= PLATE_MOST) return plate
  const { grams } = food.serving
  return [...plate, { foodId, name: plainName(food), count: 1, unit: unitOf(food), grams, calories: fine(food.per100.calories * grams / 100) }]
}
export function addNoteTo(plate, text) {
  const note = text.trim().slice(0, NOTE_LETTERS)
  return note && plate.length < PLATE_MOST ? [...plate, { note }] : plate
}

// 'Masala dosa ×1½, maggi', empty when nothing was written down.
export const textOf = mark => mark.items.map(item => item.note || `${item.name} ×${half(item.count)}`).join(', ')

/* ---------- the trainer's week ---------- */

// meals is workspace.meals: its first seven days are the past ones and today. hot: the meal went wrong three times, also after "Seen".
// leftOut of a row: ids of meals that are not eaten on that rest day, so an empty cell there does not mean "Not marked".
// different names a meal as it was called when it was marked.
export function weekOf(meals, content) {
  const days = meals.days.slice(0, 7), marks = meals.marks.filter(mark => mark.kind && days.some(day => day.date === mark.date))
  const columns = [...content?.meals || [], ...marks.map(mark => ({ id: mark.mealId, name: mark.planned.name }))]
    .filter(({ id }, i, all) => all.findIndex(other => other.id === id) === i)
    .map(({ id, name }) => ({ id, name, hot: marks.filter(mark => mark.mealId === id && mark.kind !== 'ate').length >= 3 }))
  const rows = days.map(day => {
    const eaten = mealsOn(content, day.kind).map(meal => meal.id)
    const leftOut = (content?.meals || []).map(meal => meal.id).filter(id => !eaten.includes(id) && !markOf(marks, day.date, id))
    return { ...day, cells: columns.map(({ id }) => markOf(marks, day.date, id)), leftOut }
  }).reverse()
  return {
    columns, rows, asPlanned: marks.filter(mark => mark.kind === 'ate').length, marked: marks.length,
    different: rows.flatMap(({ date, cells }) => cells.flatMap(mark => mark && (mark.note || mark.items.length) ? [{ date, name: mark.planned.name, mark }] : []))
  }
}

export const signText = ({ type, name, count, skipped, days }) => type === 'quiet' ? `No meals marked for ${days} days` : `${name} ${skipped ? 'skipped' : 'not as planned'} ${count} times`
