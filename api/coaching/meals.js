/* The meals of a diet, day by day: what the client marked, and which days are rest days. Only the client marks.
   There is no version and no receipt: the later tap of a meal wins, so a tap can be sent as often as it takes. */
import { authorizeRelationship } from './access.js';
import { addDays, dateInZone, validIsoDate } from './dates.js';
import { FOODS, foodOf } from './diets.js';
import { HttpError } from './validation.js';

const KINDS = ['ate', 'other', 'skip'], LATEST_MS = 7 * 86_400_000;
const refuse = message => { throw new HttpError(422, 'VALIDATION_ERROR', message); };

// Rounded to 10, or null when something in it has no calories. frontend/src/lib/coaching/meals.js counts the same way.
const caloriesOf = items => (items.length && items.every(item => item.nutrition) ? tens(items.map(item => item.nutrition.calories)) : null);
const tens = numbers => Math.round(numbers.reduce((sum, number) => sum + number, 0) / 10) * 10;

// The meals of a day. On a rest day some have smaller servings, and one without food is left out.
const mealsOn = (content, kind) => (kind !== 'rest' || !content.rest ? content.meals : content.meals.flatMap(meal => {
  const items = content.rest.meals.find(rest => rest.id === meal.id)?.items;
  return !items ? [meal] : items.length ? [{ ...meal, items }] : [];
}));

function dietOf(store, relationshipId) {
  const row = store.db.prepare(`SELECT r.content_json FROM plan_assignments a JOIN plan_revisions r ON r.id=a.current_revision_id
    WHERE a.relationship_id=? AND a.kind='diet'`).get(relationshipId);
  return row ? JSON.parse(row.content_json) : null;
}

/** [{ date, kind: 'workout' | 'rest' | null, workout }]. A date before the plan has begun is not a rest day, and without a plan there is none. */
function daysOf(store, relationshipId, from, to) {
  const workouts = new Map(store.db.prepare(`SELECT scheduled_date, coalesce(prescription_override_json,prescription_json) AS json FROM workout_occurrences
    WHERE relationship_id=? AND state<>'canceled' AND scheduled_date BETWEEN ? AND ?`).all(relationshipId, from, to).map(row => [row.scheduled_date, JSON.parse(row.json)]));
  // The first workout may have been swapped to a later date: the plan has begun on its own one.
  const begun = store.db.prepare(`SELECT min(min(o.scheduled_date,o.original_date)) FROM workout_occurrences o JOIN plan_assignments a ON a.id=o.assignment_id
    WHERE o.relationship_id=? AND a.current_revision_id IS NOT NULL AND o.is_one_time=0 AND o.cancellation_reason IS NOT 'plan_removed'`).pluck().get(relationshipId);
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const workout = workouts.get(date);
    days.push({ date, kind: workout ? 'workout' : begun && date >= begun ? 'rest' : null, workout: workout ? workout.dayName || workout.planName || 'Workout' : null });
  }
  return days;
}

function markOf(row) {
  if (!row?.kind) return null;
  const items = JSON.parse(row.items_json), planned = JSON.parse(row.planned_json), foods = items.filter(item => item.foodId);
  const calories = row.kind === 'skip' ? 0 : row.kind === 'ate' ? planned.calories : foods.length ? tens(foods.map(item => item.calories)) : null;
  return { date: row.date, mealId: row.meal_id, kind: row.kind, note: row.note, items, calories,
    open: calories === null || foods.length < items.length, planned, at: row.at };
}
const marksOf = (store, relationshipId, from, to) => store.db.prepare('SELECT * FROM meal_marks WHERE relationship_id=? AND kind IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date,at')
  .all(relationshipId, from, to).map(markOf);

// The client sees no calories with an eating disorder in the shared details. These end with the coaching, and then the own ones count.
function showCalories(store, relationship) {
  const json = relationship.status === 'active' ? store.db.prepare('SELECT content_json FROM client_details WHERE relationship_id=?').pluck().get(relationship.id)
    : store.db.prepare('SELECT content_json FROM own_details WHERE user_id=?').pluck().get(relationship.client_id);
  return !(json && JSON.parse(json).health?.includes('eating'));
}

/** `workspace.meals`, for the client or for the trainer. Null without a diet, and a meal can only be marked with one. */
export function mealsFor(store, relationship, instant, { client }) {
  if (!dietOf(store, relationship.id)) return null;
  const today = dateInZone(instant, relationship.time_zone), from = addDays(today, -6);
  return { showCalories: !client || showCalories(store, relationship), ...(client && { reminder: false }),
    days: daysOf(store, relationship.id, from, addDays(today, 7)), marks: marksOf(store, relationship.id, from, today), signs: [] };
}

/** Today in the trainer's list. */
export function mealsToday(store, relationship, instant) {
  const content = dietOf(store, relationship.id);
  if (!content) return null;
  const today = dateInZone(instant, relationship.time_zone), [{ kind }] = daysOf(store, relationship.id, today, today);
  const meals = mealsOn(content, kind), marks = marksOf(store, relationship.id, today, today);
  return { marked: meals.filter(meal => marks.some(mark => mark.mealId === meal.id)).length, planned: meals.length, kind, signs: [] };
}

const noteOf = (value, most) => (value == null ? '' : typeof value === 'string' && value.trim().length <= most ? value.trim() : refuse(`A note has up to ${most} characters`));
function eatenOf(item) {
  if (item?.foodId == null) return { note: noteOf(item?.note, 60) || refuse('Choose a food or write a note') };
  const { nutrition, ...food } = foodOf(item), name = FOODS[food.foodId].name.replace(/ \(.*?\)/g, '');
  if (food.count == null) refuse('Each food needs a number of servings');
  return { ...food, name, calories: nutrition.calories };
}

export function mealService(store, { now = () => new Date() } = {}) {
  const access = (user, id, permission) => authorizeRelationship(user, store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(String(id ?? '')), permission);

  // The diet at the time of the tap. An older one when the phone had not loaded the new one yet.
  function plannedFor(relationshipId, date, mealId, at) {
    const withMeal = store.db.prepare(`SELECT r.content_json,r.published_at FROM plan_revisions r JOIN plan_assignments a ON a.id=r.assignment_id
      WHERE a.relationship_id=? AND a.kind='diet' ORDER BY r.revision_number DESC`).all(relationshipId)
      .map(row => ({ content: JSON.parse(row.content_json), from: row.published_at })).filter(({ content }) => content.meals.some(meal => meal.id === mealId));
    if (!withMeal.length) refuse('This meal is not in the diet');
    const { content } = withMeal.find(({ from }) => from <= at) || withMeal.at(-1), [{ kind }] = daysOf(store, relationshipId, date, date);
    const { name, time = null, items } = [...mealsOn(content, kind), ...content.meals].find(meal => meal.id === mealId);
    return { name, time, foods: items.map(item => item.name), calories: caloriesOf(items) };
  }

  return {
    mark(user, { relationshipId, date, mealId, kind, note, items, at: tapped }) {
      const relationship = access(user, relationshipId, 'write-client'), instant = now();
      if (kind !== null && !KINDS.includes(kind)) refuse('Choose what happened with this meal');
      if (typeof mealId !== 'string') refuse('This meal is not in the diet');
      const time = typeof tapped === 'string' && /T.+(Z|[+-]\d\d:\d\d)$/.test(tapped) ? Date.parse(tapped) : NaN;
      // A clock that is ahead must not win over every later tap, and must not lose its own.
      const moment = Number.isNaN(time) ? refuse('The time of this mark is missing') : new Date(Math.min(time, instant.getTime()));
      if (!validIsoDate(date) || instant - moment > LATEST_MS || ![date, addDays(date, 1)].includes(dateInZone(moment, relationship.time_zone))) refuse('Meals can be marked for today and yesterday');
      if (items != null && (!Array.isArray(items) || items.length > 12 || (items.length && kind !== 'other'))) refuse('These foods cannot be saved');
      const words = kind ? noteOf(note, 200) : '', eaten = (kind && items ? items : []).map(eatenOf), at = moment.toISOString();

      const row = () => store.db.prepare('SELECT * FROM meal_marks WHERE relationship_id=? AND date=? AND meal_id=?').get(relationship.id, date, mealId), stored = row();
      if (stored && at <= stored.at) return { mark: markOf(stored) };
      const planned = stored?.kind ? stored.planned_json : JSON.stringify(plannedFor(relationship.id, date, mealId, at));
      store.db.prepare(`INSERT INTO meal_marks(relationship_id,date,meal_id,kind,note,items_json,planned_json,at) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(relationship_id,date,meal_id) DO UPDATE SET kind=excluded.kind,note=excluded.note,items_json=excluded.items_json,planned_json=excluded.planned_json,at=excluded.at`)
        .run(relationship.id, date, mealId, kind, words, JSON.stringify(eaten), kind && planned, at);
      return { mark: markOf(row()) };
    }
  };
}
