/* A diet that was made from the food list, beside the typed ones. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOODS, validateDietContent } from '../coaching/diets.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { testUsers } from './coaching-helpers.mjs';

const typed = () => ({ name: 'Simple', notes: '', meals: [{ id: 'a', name: 'Breakfast', notes: '', items: [{ name: 'Oats', portion: '60 g', notes: '' }] }] });
const made = () => ({
  name: 'Diet for Asha', notes: '', targets: { calories: 1550, protein: 110, carbs: 169, fat: 48, fibre: 23 },
  setup: { goal: 'lose', diet: 'all', leaveOut: ['bitter-gourd-cooked'], groups: ['beef'], useOften: ['idli'], meals: ['breakfast'] },
  meals: [{ id: 'breakfast', name: 'Breakfast', notes: '', time: '8:00 AM', slot: 'breakfast', items: [{ name: 'Idli', portion: '3 idli (114 g)', notes: '', foodId: 'idli', count: 3, unit: 'idli', grams: 114 }] }]
});
const refused = change => { const diet = made(); change(diet, diet.meals[0], diet.meals[0].items[0]); assert.throws(() => validateDietContent(diet), error => error.status === 422, String(change)); };

test('a typed diet stays exactly as it was, without new fields', () => {
  assert.deepEqual(validateDietContent(typed()), typed());
  for (const change of [d => { d.meals = []; }, d => { d.meals[0].name = ' '; }, d => { d.meals.push(d.meals[0]); }, d => { d.meals[0].items[0].portion = ''; }]) {
    const diet = typed(); change(diet); assert.throws(() => validateDietContent(diet), error => error.status === 422);
  }
});

test('a diet made here keeps its choices, and the server works out what is in a food', () => {
  const diet = made(), wrong = made(), { per100 } = FOODS.idli;
  const nutrition = Object.fromEntries(Object.entries(per100).map(([key, value]) => [key, Math.round(value * 1.14 * 10) / 10]));
  diet.meals[0].items[0].nutrition = nutrition;
  wrong.meals[0].items[0].nutrition = { calories: 1, protein: 999 };
  assert.deepEqual(validateDietContent(wrong), diet);
  assert.deepEqual(validateDietContent(validateDietContent(diet)), diet);
});

test('health and allergies never get into a diet', () => {
  const diet = made();
  Object.assign(diet, { answers: { health: ['diabetes'] }, health: ['diabetes'] });
  Object.assign(diet.setup, { allergies: ['peanut'], health: ['diabetes'], otherAllergy: 'diabetes' });
  Object.assign(diet.targets, { why: 'diabetes' }); diet.meals[0].health = 'diabetes'; diet.meals[0].items[0].health = 'diabetes';
  assert.doesNotMatch(JSON.stringify(validateDietContent(diet)), /diabetes|peanut|allerg/);
});

test('unknown foods and wrong numbers are refused', () => {
  for (const id of ['pizza-of-mars', '__proto__', 'constructor', '', 5]) refused((d, m, item) => { item.foodId = id; });
  for (const grams of [undefined, null, 0, -5, '114', NaN, 6000]) refused((d, m, item) => { item.grams = grams; });
  for (const count of [0, -1, '3', 101]) refused((d, m, item) => { item.count = count; });
  for (const value of [-1, '1550', NaN, Infinity, 20_000]) refused(d => { d.targets.calories = value; });
  refused(d => { d.targets = 'many'; }); refused(d => { d.setup = []; });
  refused(d => { d.setup.goal = 'slim'; }); refused(d => { d.setup.diet = 'vegan'; }); refused(d => { d.setup.leaveOut = ['x']; });
  refused(d => { d.setup.groups = ['diabetes']; }); refused(d => { d.setup.useOften = 'idli'; }); refused(d => { d.setup.meals = ['brunch']; }); refused((d, m) => { m.slot = 'brunch'; });
});

test('every new field can be left out, and a typed food can stand beside one of the list', () => {
  const diet = made();
  delete diet.targets.fibre; delete diet.setup; delete diet.meals[0].time; delete diet.meals[0].items[0].count; delete diet.meals[0].items[0].unit;
  diet.meals[0].items.push({ name: 'Payasam', portion: 'a little', notes: '' });
  const kept = validateDietContent(diet);
  assert.deepEqual([Object.keys(kept), Object.keys(kept.targets), Object.keys(kept.meals[0])], [['name', 'notes', 'targets', 'meals'], ['calories', 'protein', 'carbs', 'fat'], ['id', 'name', 'notes', 'slot', 'items']]);
  assert.deepEqual(kept.meals[0].items[1], { name: 'Payasam', portion: 'a little', notes: '' });
});

const withRest = () => ({ ...made(), rest: { cut: 150, targets: { calories: 1400, protein: 110, carbs: 131, fat: 48 }, meals: [{ id: 'breakfast', items: [{ name: 'Idli', portion: '2 idli (76 g)', notes: '', foodId: 'idli', count: 2, unit: 'idli', grams: 76 }] }] } });

test('rest days: smaller servings of the same meals, and the server works out what is in them', () => {
  const diet = withRest(); Object.assign(diet.rest, { why: 'diabetes' }); Object.assign(diet.rest.meals[0], { name: 'Other', health: 'diabetes' });
  const kept = validateDietContent(diet);
  assert.deepEqual(Object.keys(kept.rest), ['cut', 'targets', 'meals']);
  assert.deepEqual([kept.rest.cut, kept.rest.targets], [150, diet.rest.targets]);
  assert.deepEqual(kept.rest.meals, [{ id: 'breakfast', items: [{ ...diet.rest.meals[0].items[0], nutrition: validateDietContent({ ...made(), meals: [{ ...made().meals[0], items: diet.rest.meals[0].items }] }).meals[0].items[0].nutrition }] }]);
  assert.deepEqual(validateDietContent(kept), kept);
  assert.deepEqual(validateDietContent({ ...withRest(), rest: { ...withRest().rest, meals: [] } }).rest.meals, [], 'a meal that is not in it stays as it is');
  assert.ok(!('rest' in validateDietContent({ ...made(), rest: null })));
});

test('a rest-day meal that the trainer changed by hand says so, and only with true', () => {
  const ownOf = own => { const diet = withRest(); diet.rest.meals[0].own = own; return validateDietContent(diet).rest.meals[0]; };
  assert.equal(ownOf(true).own, true);
  for (const own of [undefined, null, false, 1, 'true', {}]) assert.ok(!('own' in ownOf(own)), String(own));
});

test('rest days that do not fit the diet are refused', () => {
  const wrong = change => { const diet = withRest(); change(diet.rest, diet); assert.throws(() => validateDietContent(diet), error => error.status === 422, String(change)); };
  for (const cut of [undefined, null, 0, -50, '150', 20_000]) wrong(rest => { rest.cut = cut; });
  wrong(rest => { rest.targets = null; }); wrong(rest => { rest.meals = null; }); wrong((rest, diet) => { diet.rest = 'less'; }); wrong((rest, diet) => { diet.rest = []; });
  wrong(rest => { rest.meals[0].id = 'dinner'; }); wrong(rest => { rest.meals.push(rest.meals[0]); }); wrong(rest => { rest.meals = [null]; });
  wrong(rest => { rest.meals[0].items = null; }); wrong(rest => { rest.meals[0].items[0].foodId = 'pizza-of-mars'; }); wrong(rest => { rest.meals[0].items[0].portion = ''; });
});

test('the food list is for everybody who is signed in', () => {
  const get = relationshipHandlers({ config: { trainerIds: new Set([testUsers.trainerA.id]) } })['GET /api/coaching/foods'];
  assert.equal(Object.keys(get({ user: testUsers.trainerA }).foods).length, 218);
  assert.equal(Object.keys(get({ user: testUsers.clientA }).foods).length, 218);
  assert.throws(() => get({ user: null }), error => error.status === 401);
});
