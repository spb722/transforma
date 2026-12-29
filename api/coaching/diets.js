import fs from 'node:fs';
import { MEALS, numberIn, oneOf, someOf } from './details.js';
import { HttpError } from './validation.js';

/** The food list by id, made from food-database/. Values are for 100 g. */
export const FOODS = JSON.parse(fs.readFileSync(new URL('./foods.json', import.meta.url), 'utf8'));
const FOOD_IDS = Object.keys(FOODS), GROUPS = ['beef', 'sea', 'milk', 'gluten', 'fried'];
const MOST = { calories: 10_000, protein: 1000, carbs: 2000, fat: 1000, fibre: 300 };

const refuse = message => { throw new HttpError(422, 'VALIDATION_ERROR', message); };
const object = (value, name) => (value && typeof value === 'object' && !Array.isArray(value) ? value : refuse(`The ${name} of this diet are invalid`));

function targetsOf(value) {
  object(value, 'targets');
  return Object.fromEntries(Object.entries(MOST).map(([key, most]) => [key, numberIn(value[key], 0, most, `targets.${key}`)]).filter(([, number]) => number != null));
}
// What the trainer chose, to open the diet again. Allergies and health are not among it: they stay with the client's details.
function setupOf(value) {
  object(value, 'choices');
  const some = (key, choices) => someOf(value[key] ?? [], choices, `setup.${key}`);
  return { goal: oneOf(value.goal, ['lose', 'gain', 'fit', 'keep'], 'setup.goal'), diet: oneOf(value.diet, ['veg', 'egg', 'all'], 'setup.diet'),
    leaveOut: some('leaveOut', FOOD_IDS), groups: some('groups', GROUPS), useOften: some('useOften', FOOD_IDS), meals: some('meals', MEALS) };
}
// A food of the list: what is in it comes from the list, never from the request.
export function foodOf(item) {
  if (!Object.hasOwn(FOODS, String(item.foodId))) refuse('This food is not in the food list');
  const count = numberIn(item.count, 0.1, 100, 'count'), grams = numberIn(item.grams, 0.1, 5000, 'grams');
  if (grams == null) refuse('Each food of the list needs its weight in grams');
  const nutrition = Object.fromEntries(Object.entries(FOODS[item.foodId].per100).map(([key, value]) => [key, Math.round(value * grams / 10) / 10]));
  return { foodId: item.foodId, ...(count != null && { count }), ...(item.unit != null && { unit: String(item.unit).trim().slice(0, 40) }), grams, nutrition };
}

function itemOf(item) {
  if (!String(item?.name || '').trim() || !String(item?.portion || '').trim()) refuse('Each food needs a name and portion');
  return { name: String(item.name).trim().slice(0, 100), portion: String(item.portion).trim().slice(0, 100), notes: String(item.notes || '').slice(0, 300),
    ...(item.foodId != null && foodOf(item)) };
}
// Smaller servings on rest days. A meal that is not in it stays as it is. own: the trainer changed it by hand.
function restOf(value, ids) {
  object(value, 'rest days');
  const cut = numberIn(value.cut, 1, MOST.calories, 'rest.cut'), seen = new Set();
  if (cut == null || !Array.isArray(value.meals)) refuse('The rest days of this diet are invalid');
  return { cut, targets: targetsOf(value.targets), meals: value.meals.map(meal => {
    const id = String(meal?.id);
    if (!ids.has(id) || seen.has(id) || !Array.isArray(meal.items)) refuse('The rest days of this diet are invalid');
    seen.add(id);
    return { id, ...(meal.own === true && { own: true }), items: meal.items.map(itemOf) };
  }) };
}

export function validateDietContent(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.meals) || value.meals.length < 1 || value.meals.length > 20) refuse('Add at least one meal');
  const ids = new Set();
  return {
    name: String(value.name || 'Diet plan').trim().slice(0, 100),
    notes: String(value.notes || '').slice(0, 1000),
    ...(value.targets != null && { targets: targetsOf(value.targets) }),
    ...(value.setup != null && { setup: setupOf(value.setup) }),
    meals: value.meals.map((meal, index) => {
      if (!meal?.id || ids.has(meal.id) || !String(meal.name || '').trim() || !Array.isArray(meal.items)) refuse(`Meal ${index + 1} is invalid`);
      ids.add(meal.id);
      return {
        id: String(meal.id), name: String(meal.name).trim().slice(0, 100), notes: String(meal.notes || '').slice(0, 500),
        ...(meal.time != null && { time: String(meal.time).trim().slice(0, 20) }),
        ...(meal.slot != null && { slot: oneOf(meal.slot, MEALS, 'slot') }),
        items: meal.items.map(itemOf)
      };
    }),
    ...(value.rest != null && { rest: restOf(value.rest, new Set(value.meals.map(meal => String(meal.id)))) })
  };
}
