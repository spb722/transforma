/* Marked meals: which day a tap belongs to, which tap wins, and what the trainer is told. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openCoachingDb } from '../coaching/db.js';
import { detailsService } from '../coaching/details.js';
import { FOODS, validateDietContent } from '../coaching/diets.js';
import { mealService } from '../coaching/meals.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { planService, validateWorkoutContent } from '../coaching/plans.js';
import { relationshipService } from '../coaching/relationships.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { workspaceService } from '../coaching/workspaces.js';
import { newsPage, newsText, PHONE_WORDS } from '../phone-words.js';
import { identityAuthority, tempCoachingData, testMutationId, testUsers } from './coaching-helpers.mjs';
import { boot, phone, register } from './server-helpers.mjs';

const { trainerA: trainer, trainerB, clientA: client, clientB } = testUsers;
const NOW = '2026-12-29T12:00:00.000Z', HOUR = 3_600_000, DAY = 24 * HOUR;      // a Tuesday, 17:30 in Kolkata
const TODAY = '2026-12-29', YESTERDAY = '2026-12-28';
const code = expected => error => error.code === expected || assert.fail(`${error.code}: ${error.message}`);
const food = (foodId, count, grams, unit = 'piece') => ({ name: foodId, portion: `${count} ${unit}`, notes: '', foodId, count, unit, grams });
const meal = (id, name, time, items) => ({ id, name, notes: '', time, items });
const DIET = { name: 'Diet', notes: '', meals: [
  meal('breakfast', 'Breakfast', '8:00 AM', [food('idli', 3, 114, 'idli'), food('kerala-sambar', 1, 150, 'katori')]), meal('lunch', 'Lunch', '1:30 PM', [food('matta-rice-cooked', 1.5, 157.5, 'katori')]),
  meal('snack', 'Snack', '5:00 PM', [food('banana', 1, 100)]), meal('dinner', 'Dinner', '8:30 PM', [food('chapati', 3, 120, 'chapati')])] };
const WITH_REST = { ...DIET, rest: { cut: 150, targets: { calories: 1450 }, meals: [{ id: 'dinner', items: [food('chapati', 2, 80, 'chapati')] }] } };
const TYPED = { name: 'Typed', notes: '', meals: [{ id: 'm1', name: 'Morning', notes: '', items: [{ name: 'Oats', portion: 'a bowl', notes: '' }, { name: 'Milk', portion: '1 glass', notes: '' }] }] };
const kcal = (...foods) => Math.round(foods.reduce((sum, [id, grams]) => sum + FOODS[id].per100.calories * grams / 100, 0) / 10) * 10;
const day = (name, ...weekdays) => ({ id: name, name, weekdays, exercises: [{ entryId: 'e', exerciseId: 'squat', name: 'Squat', mode: 'reps', sets: [{ reps: 5, weight: 20 }], restSec: 60 }] });

function setup(t, { diet = DIET, timeZone = 'Asia/Kolkata' } = {}) {
  let instant = new Date(NOW), count = 0;
  const now = () => new Date(instant), identities = identityAuthority(), config = { trainerIds: new Set([trainer.id, trainerB.id]) }, sent = [], notify = (...news) => sent.push(news);
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities });
  t.after(() => store.close());
  for (const [id, trainerId, clientId] of [['rel', trainer.id, client.id], ['other-rel', trainerB.id, clientB.id]]) store.insertRelationship({ id, trainerId, clientId, timeZone, consentText: 'yes', now: NOW });
  const occurrences = occurrenceService(store, { now }), relationships = relationshipService(store, { now, beforeEnd: occurrences.endRelationship });
  const plans = planService(store, { now, validateContent: (kind, value) => (kind === 'diet' ? validateDietContent(value) : validateWorkoutContent(value)), afterPublish: occurrences.reconcile, afterRemove: occurrences.removeAssignment });
  const workspaces = workspaceService(store, { config, identities, occurrences, now }), meals = mealService(store, { now, notify }), details = detailsService(store, { now });
  const handlers = relationshipHandlers({ store, workspaces, meals, details, plans, occurrences, config });
  const call = (user, route, body = {}) => handlers[route]({ user: user && { ...user, trainer: config.trainerIds.has(user.id) }, url: new URL(`http://x/?relationshipId=${body.relationshipId || 'rel'}`), body: { relationshipId: 'rel', mutationId: testMutationId(`m${count += 1}`), ...body } });
  const version = kind => store.db.prepare("SELECT version FROM plan_assignments WHERE relationship_id='rel' AND kind=?").pluck().get(kind) || 0;
  const f = {
    store, sent, call, meals, identities, relationships, now,
    at: iso => { instant = new Date(iso); }, later: ms => { instant = new Date(instant.getTime() + ms); },
    publish: (kind, content) => call(trainer, 'POST /api/coaching/plans/publish', { kind, content, expectedVersion: version(kind) }),
    train: (...days) => f.publish('workout', { name: 'Plan', unit: 'kg', days }),
    mark: (kind, more = {}) => call(client, 'PUT /api/coaching/meal-marks', { date: TODAY, mealId: 'dinner', kind, at: now().toISOString(), ...more }).mark,
    see: (user = client, relationshipId = 'rel') => call(user, 'GET /api/coaching/workspace', { relationshipId }).meals,
    list: () => call(trainer, 'GET /api/coaching/overview').items[0].meals,
    seen: signs => call(trainer, 'POST /api/coaching/meal-signs/seen', { signs })
  };
  if (diet) f.publish('diet', diet);
  return f;
}
const kindOn = (meals, date) => meals.days.find(item => item.date === date);

test('without a diet there are no meals, for both and in the list', t => {
  const f = setup(t, { diet: null });
  assert.deepEqual([f.see(), f.see(trainer), f.list()], [null, null, null]);
  assert.throws(() => f.mark('ate'), code('VALIDATION_ERROR'));
});

test('one tap: the mark holds what was planned, and both see it', t => {
  const f = setup(t), planned = { name: 'Dinner', time: '8:30 PM', foods: ['chapati'], calories: kcal(['chapati', 120]) };
  const mark = f.mark('ate');
  assert.deepEqual(mark, { date: TODAY, mealId: 'dinner', kind: 'ate', note: '', items: [], calories: planned.calories, open: false, planned, at: NOW });
  assert.deepEqual([f.see().marks, f.see(trainer).marks], [[mark], [mark]]);
  assert.deepEqual([f.see().showCalories, f.see().reminder, f.see().signs, f.see(trainer).signs], [true, false, [], []]);
  assert.ok(!('reminder' in f.see(trainer)), 'the reminder is only the client’s');
  assert.deepEqual(f.list(), { marked: 1, planned: 4, kind: null, signs: [] });
});

test('something else: the server works out the calories, and says when something is missing', t => {
  const f = setup(t), sum = (kind, items, note) => { f.later(1); const { calories, open } = f.mark(kind, { items, note }); return [calories, open]; };
  assert.deepEqual(sum('other'), [null, true]);
  assert.deepEqual(sum('other', [{ note: 'maggi' }]), [null, true]);
  const dosa = { foodId: 'masala-dosa', count: 1.5, unit: 'dosa', grams: 300 }, each = Math.round(FOODS['masala-dosa'].per100.calories * 30) / 10;
  assert.deepEqual(sum('other', [dosa]), [kcal(['masala-dosa', 300]), false]);
  assert.deepEqual(sum('other', [{ ...dosa, calories: 1, name: 'Water' }, { note: ' maggi ', calories: 5 }]), [kcal(['masala-dosa', 300]), true]);
  assert.deepEqual(f.see(trainer).marks[0].items, [{ foodId: 'masala-dosa', name: 'Masala dosa', count: 1.5, unit: 'dosa', grams: 300, calories: each }, { note: 'maggi' }]);
  assert.deepEqual(sum('skip', [], ' Not hungry '), [0, false]);
  assert.deepEqual([f.see(trainer).marks[0].items, f.see(trainer).marks[0].note], [[], 'Not hungry']);
});

test('a typed diet can be marked, and its calories stay unknown', t => {
  const f = setup(t, { diet: TYPED }), mark = f.mark('ate', { mealId: 'm1' });
  assert.deepEqual([mark.calories, mark.open, mark.planned], [null, true, { name: 'Morning', time: null, foods: ['Oats', 'Milk'], calories: null }]);
  assert.throws(() => f.mark('ate'), code('VALIDATION_ERROR'), 'dinner is not in this diet');
});

test('the day is the one of the coaching: 00:10 is still time for yesterday’s dinner, on any phone', t => {
  const f = setup(t);
  f.at('2026-12-29T18:40:00.000Z');                       // 00:10 on 30 December in Kolkata, and still the 29th in Europe
  assert.equal(f.mark('ate').date, TODAY);
  assert.equal(f.mark('ate', { mealId: 'breakfast', date: '2026-12-30' }).date, '2026-12-30');
  for (const date of [YESTERDAY, '2026-12-31']) assert.throws(() => f.mark('ate', { date }), code('VALIDATION_ERROR'), date);
  assert.equal(f.mark('ate', { at: '2026-12-30T00:10:00.000+05:30' }).at, NOW.replace('12:00', '18:40'), 'the same moment, written by a phone in India');
  f.at('2026-12-30T18:29:59.000Z'); assert.equal(f.mark('skip').kind, 'skip');
  f.at('2026-12-30T18:30:00.000Z'); assert.throws(() => f.mark('ate'), code('VALIDATION_ERROR'), 'two days later');
});

test('a tap without internet arrives up to seven days later, and a phone whose clock is ahead gets the time of the server', t => {
  const f = setup(t), tapped = NOW;
  f.later(7 * DAY); assert.equal(f.mark('ate', { at: tapped }).at, tapped);
  f.later(1000); assert.throws(() => f.mark('ate', { at: tapped, mealId: 'lunch' }), code('VALIDATION_ERROR'));
  f.at(NOW);
  assert.equal(f.mark('ate', { mealId: 'lunch', at: '2027-03-01T12:00:00.000Z' }).at, NOW);
  f.later(1); assert.equal(f.mark('skip', { mealId: 'lunch' }).kind, 'skip', 'the next tap wins again');
  assert.throws(() => f.mark('ate', { date: '2026-12-30', at: '2026-12-30T12:00:00.000Z' }), code('VALIDATION_ERROR'), 'tomorrow has not begun');
});

test('two devices: the later tap wins, whichever arrives first, and nothing comes back after Undo', t => {
  const f = setup(t), at = minutes => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();
  const later = f.mark('skip', { at: at(10), note: 'Not hungry' });
  assert.deepEqual(f.mark('ate', { at: at(20) }), later, 'the stored one is the answer');
  assert.deepEqual(f.mark('ate', { at: at(10) }), later, 'the same tap again');
  assert.equal(f.mark(null, { at: at(5) }), null);
  assert.equal(f.mark('ate', { at: at(6) }), null);
  assert.deepEqual([f.see().marks, f.list().marked], [[], 0]);
  assert.ok(!JSON.stringify(f.store.db.prepare('SELECT * FROM meal_marks').all()).includes('Not hungry'), 'the note went with it');
  assert.equal(f.mark('ate', { at: at(1) }).kind, 'ate');
  // Taken back before it was ever sent.
  assert.equal(f.mark(null, { at: at(5), mealId: 'lunch' }), null);
  assert.equal(f.mark('ate', { at: at(6), mealId: 'lunch' }), null);
});

test('a new diet at noon: what was marked stays, with what was planned then', t => {
  const f = setup(t), breakfast = f.mark('ate', { mealId: 'breakfast' }), dinner = f.mark('ate');
  f.later(HOUR); f.publish('diet', { ...DIET, meals: [DIET.meals[0], meal('dinner', 'Late dinner', '9:00 PM', [food('chapati', 1, 40, 'chapati')])] }); f.later(HOUR);
  assert.deepEqual(f.see().marks.map(mark => mark.planned), [breakfast.planned, dinner.planned]);
  f.mark('ate', { mealId: 'lunch' });                     // a phone that has not loaded the new diet yet
  assert.deepEqual([f.see().marks.length, f.list()], [3, { marked: 2, planned: 2, kind: null, signs: [] }], 'the list counts the meals of today’s diet');
  assert.deepEqual(f.mark('skip').planned, dinner.planned, 'a change keeps the first copy');
  f.later(1); f.mark(null); f.later(1);
  assert.equal(f.mark('ate').planned.name, 'Late dinner', 'marked anew');
  assert.throws(() => f.mark('ate', { mealId: 'supper' }), code('VALIDATION_ERROR'));
});

test('a tap from before the new diet that arrives after it is about the old one', t => {
  const f = setup(t); f.later(HOUR);
  const at = f.now().toISOString(); f.later(HOUR);
  f.publish('diet', { ...DIET, meals: [meal('dinner', 'Late dinner', '9:00 PM', [food('chapati', 1, 40, 'chapati')])] });
  assert.equal(f.mark('ate', { at }).planned.name, 'Dinner');
});

test('workout days and rest days: from one week back to one week ahead', t => {
  const f = setup(t, { diet: WITH_REST });
  assert.deepEqual([f.see().days.length, f.see().days[0], f.see().days.at(-1).date], [14, { date: '2026-12-23', kind: null, workout: null }, '2027-01-05']);
  f.train(day('Pull Day', 3), day('Leg Day', 5));         // Wednesday and Friday, first on the 30th
  const kinds = user => f.see(user).days.slice(6).map(item => item.workout || item.kind);
  assert.deepEqual(kinds(), [null, 'Pull Day', 'rest', 'Leg Day', 'rest', 'rest', 'rest', 'rest'], 'not a rest day before the plan has begun');
  assert.deepEqual(kinds(trainer), kinds());
  f.later(2 * DAY);
  assert.deepEqual([f.list().kind, kindOn(f.see(), '2026-12-30').kind], ['rest', 'workout']);
  f.call(trainer, 'POST /api/coaching/plans/remove', { expectedVersion: 1 });
  assert.equal(f.list().kind, null, 'without a plan there are no rest days');
});

test('a plan after a time without one begins with its own first workout', t => {
  const f = setup(t, { diet: WITH_REST }), rests = () => f.see().days.filter(item => item.kind === 'rest').map(item => item.date);
  const remove = () => f.call(trainer, 'POST /api/coaching/plans/remove', { expectedVersion: f.store.db.prepare("SELECT version FROM plan_assignments WHERE kind='workout'").pluck().get() });
  f.at('2026-12-14T12:00:00.000Z'); f.train(day('Old', 1, 3));
  f.at('2026-12-26T12:00:00.000Z'); remove(); assert.deepEqual(rests(), []);
  f.at(NOW); f.train(day('New', 5));
  assert.deepEqual([rests(), f.list().kind], [['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'], null], 'the first workout is on 1 January');
  f.later(HOUR); f.train(day('New', 6));
  assert.equal(rests()[0], '2027-01-03', 'a correction before it has begun');
});

test('a plan that replaces another one goes on without a gap, also when that was taken away first', t => {
  const replaced = change => {
    const f = setup(t, { diet: WITH_REST }); f.at('2026-12-14T12:00:00.000Z'); f.train(day('Old', 1, 3)); f.at(YESTERDAY + 'T12:00:00.000Z'); change(f); f.at(NOW); f.train(day('New', 5));
    return f.see().days.slice(0, 8).map(item => item.workout || item.kind);
  };
  const week = ['Old', 'rest', 'rest', 'rest', 'rest'];
  assert.deepEqual(replaced(() => {}), [...week, 'Old', 'rest', 'rest']);
  assert.deepEqual(replaced(f => f.call(trainer, 'POST /api/coaching/plans/remove', { expectedVersion: 1 })), [...week, 'rest', 'rest', 'rest'], 'no whole day without a plan');
});

test('a day off is a rest day, and so is the day a workout was swapped away from: the servings follow', t => {
  const f = setup(t, { diet: WITH_REST });
  f.train(day('Push Day', 2), day('Pull Day', 4));        // today and Thursday
  const planned = date => { f.later(1); const { planned: { calories } } = f.mark('ate', { date }); f.later(1); f.mark(null, { date }); return calories; };
  const smaller = kcal(['chapati', 80]), normal = kcal(['chapati', 120]);
  assert.deepEqual([kindOn(f.see(), TODAY).kind, planned(TODAY)], ['workout', normal]);
  const today = f.call(client, 'GET /api/coaching/workspace').occurrences.find(item => item.scheduledDate === TODAY);
  f.call(client, 'POST /api/coaching/occurrences/swap', { occurrenceId: today.id, expectedVersion: today.version, scheduledDate: '2026-12-30', other: null });
  for (const user of [client, trainer]) assert.deepEqual(f.see(user).days.slice(6, 9).map(item => item.workout), [null, 'Push Day', 'Pull Day']);
  assert.deepEqual([kindOn(f.see(), TODAY).kind, f.list().kind, planned(TODAY)], ['rest', 'rest', smaller], 'also when it was the first workout of the plan');
  f.later(DAY); assert.equal(planned('2026-12-30'), normal);
  const moved = f.call(trainer, 'GET /api/coaching/workspace').occurrences.find(item => item.scheduledDate === '2026-12-30');
  f.call(trainer, 'POST /api/coaching/occurrences/cancel', { occurrenceId: moved.id, expectedVersion: moved.version });
  assert.deepEqual([kindOn(f.see(), '2026-12-30'), planned('2026-12-30')], [{ date: '2026-12-30', kind: 'rest', workout: null }, smaller]);
});

test('only the client marks, only while coaching goes on, and nobody else sees it', t => {
  const f = setup(t); f.mark('skip', { note: 'secret' });
  const body = { date: TODAY, mealId: 'lunch', kind: 'ate', at: NOW };
  for (const user of [trainer, trainerB, clientB]) assert.throws(() => f.call(user, 'PUT /api/coaching/meal-marks', body), code('NOT_FOUND'));
  assert.throws(() => f.call(null, 'PUT /api/coaching/meal-marks', body), code('NOT_SIGNED_IN'));
  assert.throws(() => f.call(client, 'PUT /api/coaching/meal-marks', { ...body, relationshipId: 'other-rel' }), code('NOT_FOUND'));
  for (const user of [trainerB, clientB]) assert.throws(() => f.see(user), code('NOT_FOUND'));
  f.relationships.end(client, 'rel', 1);
  assert.throws(() => f.mark('ate'), code('NOT_FOUND'));
  assert.throws(() => f.see(trainer), code('NOT_FOUND'));
  assert.equal(f.see().marks[0].note, 'secret', 'the client keeps it');
  f.store.db.pragma('foreign_keys = ON'); for (const table of ['workout_occurrences', 'plan_revisions', 'plan_assignments']) f.store.db.prepare(`DELETE FROM ${table}`).run();
  f.store.db.prepare("DELETE FROM client_relationships WHERE id='rel'").run();
  assert.deepEqual(f.store.db.prepare('SELECT * FROM meal_marks').all(), [], 'also for a server from before they existed');
});

test('what does not fit is refused', t => {
  const f = setup(t), wrong = (kind, more) => assert.throws(() => f.mark(kind, more), error => error.status === 422, JSON.stringify(more));
  for (const kind of ['eaten', '', undefined, 1]) wrong(kind);
  for (const date of [undefined, null, 'today', '2026-12-32']) wrong('ate', { date });
  for (const at of [undefined, null, 'now', 5, '2026-12-29']) wrong('ate', { at });
  for (const mealId of [undefined, null, 'supper', '__proto__', ['dinner']]) wrong('ate', { mealId });
  for (const note of ['x'.repeat(201), 5, {}]) wrong('skip', { note });
  for (const kind of ['ate', 'skip']) wrong(kind, { items: [{ note: 'maggi' }] });
  for (const items of ['maggi', {}, [null], [{}], [{ note: ' ' }], [{ note: 'x'.repeat(61) }], [{ note: 5 }], Array(13).fill({ note: 'x' })]) wrong('other', { items });
  for (const change of [{ foodId: 'pizza-of-mars' }, { grams: 0 }, { grams: undefined }, { count: undefined }, { count: -1 }]) wrong('other', { items: [{ foodId: 'idli', count: 1, unit: 'idli', grams: 38, ...change }] });
  assert.deepEqual(f.see().marks, []);
  assert.equal(f.mark('other', { note: 'x'.repeat(200), items: Array(12).fill({ note: 'x'.repeat(60) }) }).items.length, 12);
});

test('no calories for a client with an eating disorder in the shared details; the trainer sees them', t => {
  const f = setup(t), details = health => f.call(client, 'PUT /api/coaching/client-details', { expectedVersion: f.call(client, 'GET /api/coaching/client-details').details?.version || 0, answers: { health } });
  details(['diabetes']); assert.equal(f.see().showCalories, true);
  details(['eating']); assert.deepEqual([f.see().showCalories, f.see(trainer).showCalories], [false, true]);
  details([]); assert.equal(f.see().showCalories, true);
  details(['eating']); f.relationships.end(client, 'rel', 1);
  assert.equal(f.see().showCalories, false, 'the shared details are gone, the own ones stay');
});

test('a meal that is left out on rest days does not count there', t => {
  const f = setup(t, { diet: { ...DIET, rest: { ...WITH_REST.rest, meals: [{ id: 'snack', items: [] }] } } });
  assert.equal(f.list().planned, 4);
  f.train(day('Pull Day', 2), day('Leg Day', 4)); f.later(DAY);
  assert.deepEqual(f.list(), { marked: 0, planned: 3, kind: 'rest', signs: [] });
  assert.equal(f.mark('ate', { mealId: 'snack', date: '2026-12-30' }).planned.name, 'Snack', 'a phone that did not know of the rest day');
  assert.equal(f.list().marked, 0);
});

/* Marks on several days: { '2026-12-24': 'skip', ... }, each tapped at 17:30 of its day. The clock ends where it was. */
function past(f, marks, mealId = 'dinner') {
  const back = f.now().toISOString();
  for (const [date, kind] of Object.entries(marks)) { f.at(`${date}T12:00:00.000Z`); f.mark(kind, { date, mealId }); }
  f.at(back);
}
function longAgo(t, diet = DIET) {
  const f = setup(t, { diet: null });
  f.at('2026-12-01T12:00:00.000Z'); f.publish('diet', diet); f.at(NOW);
  return f;
}

test('a meal that went wrong three times in seven days is a sign for the trainer, not for the client', t => {
  const f = longAgo(t);
  past(f, { '2026-12-22': 'skip', '2026-12-24': 'skip', '2026-12-26': 'ate', '2026-12-27': 'skip' });
  assert.deepEqual(f.see(trainer).signs, [], 'the first is eight days ago');
  past(f, { [YESTERDAY]: 'skip' }); past(f, { [TODAY]: 'ate' }, 'breakfast');
  const dinner = { id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: true };
  assert.deepEqual([f.see(trainer).signs, f.list().signs, f.see().signs], [[dinner], [dinner], []]);
  f.mark('other');
  assert.deepEqual(f.see(trainer).signs, [{ ...dinner, count: 4, skipped: false }]);
  past(f, { '2026-12-25': 'other', '2026-12-26': 'other', '2026-12-27': 'other' }, 'breakfast');
  assert.deepEqual(f.see(trainer).signs.map(sign => sign.id), ['breakfast', 'dinner'], 'in the order of the day');
  f.publish('diet', { ...DIET, meals: DIET.meals.slice(1) });
  assert.deepEqual(f.see(trainer).signs.map(sign => sign.id), ['dinner'], 'breakfast is not in the diet any more');
});

test('"Seen" hides a sign until the meal goes wrong on one more day, also when an older day falls out of the week', t => {
  const f = longAgo(t), ids = () => f.see(trainer).signs.map(sign => sign.id);
  past(f, { '2026-12-23': 'skip', '2026-12-27': 'skip', [YESTERDAY]: 'other', [TODAY]: 'ate' });
  assert.deepEqual(ids(), ['dinner']);
  assert.deepEqual(f.seen(), { signs: [] });
  assert.deepEqual([ids(), f.list().signs], [[], []]);
  f.later(1); f.mark('ate'); assert.deepEqual(ids(), []);
  f.later(DAY); past(f, { '2026-12-30': 'ate' }); assert.deepEqual(ids(), []);
  f.later(1); f.mark('skip', { date: '2026-12-30' });
  assert.deepEqual([ids(), f.see(trainer).signs[0].count], [['dinner'], 3], 'the 23rd is gone and the 30th came');
  f.seen(); assert.deepEqual(ids(), []);
});

test('"Seen" with a list hides only the signs that were on the page', t => {
  const f = longAgo(t), days = { '2026-12-26': 'skip', '2026-12-27': 'skip', [YESTERDAY]: 'skip' }, ids = () => f.see(trainer).signs.map(sign => sign.id);
  past(f, days, 'lunch'); past(f, days);
  assert.deepEqual(f.seen(['dinner']).signs.map(sign => sign.id), ['lunch'], 'the answer is what is left');
  assert.deepEqual([ids(), f.list().signs.map(sign => sign.id)], [['lunch'], ['lunch']]);
  assert.deepEqual(f.seen([]).signs.length, 1);
  past(f, { [TODAY]: 'skip' }, 'breakfast');
  assert.deepEqual([f.seen(['lunch', 'supper']), ids()], [{ signs: [] }, []], 'dinner stays hidden');
  f.later(1); f.mark('skip'); assert.deepEqual(ids(), ['dinner'], 'one more such day');
  f.later(4 * DAY); assert.deepEqual(ids(), ['dinner', 'quiet']);
  f.seen(['quiet']); assert.deepEqual(ids(), ['dinner']);
  for (const signs of ['dinner', {}, 1]) assert.throws(() => f.seen(signs), code('VALIDATION_ERROR'));
});

test('no marks for three days is a sign, for a diet that is older than that and was marked before', t => {
  const f = longAgo(t), quiet = days => [{ id: 'quiet', type: 'quiet', days }];
  assert.deepEqual(f.see(trainer).signs, [], 'nothing was ever marked');
  past(f, { '2026-12-25': 'ate' });
  assert.deepEqual([f.see(trainer).signs, f.list().signs, f.see().signs], [quiet(3), quiet(3), []], 'the 26th, 27th and 28th, and not yet today');
  f.at('2026-12-28T12:00:00.000Z'); assert.deepEqual(f.see(trainer).signs, []);
  f.at(NOW); f.seen(); f.later(DAY); assert.deepEqual(f.see(trainer).signs, [], 'seen, and still quiet');
  f.mark('ate', { date: '2026-12-30' }); f.later(3 * DAY); assert.deepEqual(f.see(trainer).signs, []);
  f.later(DAY); assert.deepEqual(f.see(trainer).signs, quiet(3), 'a new mark, and three more quiet days');
  f.publish('diet', DIET); assert.deepEqual(f.see(trainer).signs, [], 'the diet is new');
  f.later(3 * DAY + 1); assert.deepEqual(f.see(trainer).signs.map(sign => sign.type), ['quiet']);
});

test('only the trainer says "Seen"', t => {
  const f = longAgo(t); past(f, { '2026-12-26': 'skip', '2026-12-27': 'skip', [YESTERDAY]: 'skip' });
  for (const user of [client, trainerB, clientB]) assert.throws(() => f.call(user, 'POST /api/coaching/meal-signs/seen'), code('NOT_FOUND'));
  assert.equal(f.see(trainer).signs.length, 1);
});

test('the reminder: off at first, and only the client switches it', t => {
  const f = setup(t), put = (user, on) => f.call(user, 'PUT /api/coaching/meal-reminder', { on });
  assert.equal(f.see().reminder, false);
  assert.deepEqual([put(client, true), f.see().reminder], [{ reminder: true }, true]);
  assert.deepEqual([put(client, false), f.see().reminder], [{ reminder: false }, false]);
  for (const user of [trainer, clientB]) assert.throws(() => put(user, true), code('NOT_FOUND'));
  for (const on of [undefined, null, 'yes', 1]) assert.throws(() => put(client, on), code('VALIDATION_ERROR'));
});

test('the reminder comes once, at 21:00 where the client lives, and only when a meal of today is not marked', t => {
  const f = setup(t), news = [client.id, 'mealsOpen', { client: 'rel' }], at = iso => { f.at(iso); f.meals.remind(); return f.sent.length; }, remind = on => f.call(client, 'PUT /api/coaching/meal-reminder', { on });
  assert.equal(at('2026-12-29T15:30:00.000Z'), 0, 'it is off');
  f.at(NOW); remind(true);
  assert.equal(at('2026-12-29T15:29:59.000Z'), 0);
  assert.equal(at('2026-12-29T15:30:00.000Z'), 1); assert.deepEqual(f.sent, [news]);
  assert.equal(at('2026-12-29T15:31:00.000Z'), 1);
  f.at('2026-12-30T12:00:00.000Z'); for (const { id } of DIET.meals) f.mark('ate', { date: '2026-12-30', mealId: id });
  assert.equal(at('2026-12-30T15:30:00.000Z'), 1, 'all are marked');
  f.later(60_000); f.mark(null, { date: '2026-12-30' }); assert.equal(at('2026-12-30T15:40:00.000Z'), 1, 'one look a day');
  assert.equal(at('2026-12-31T16:30:00.000Z'), 1, 'too late at 22:00');
  f.at('2027-01-01T15:45:00.000Z'); remind(false); remind(true); assert.equal(at('2027-01-01T15:46:00.000Z'), 1, 'switched on after nine');
  assert.equal(at('2027-01-02T15:30:00.000Z'), 2);
  f.identities.users.get(client.id).disabled = true; assert.equal(at('2027-01-03T15:30:00.000Z'), 2);
  f.identities.users.get(client.id).disabled = false; f.relationships.end(client, 'rel', 1); assert.equal(at('2027-01-04T15:30:00.000Z'), 2, 'coaching has ended');
});

test('the reminder without a diet, and for a rest day with a meal less', t => {
  const f = setup(t, { diet: null }); f.call(client, 'PUT /api/coaching/meal-reminder', { on: true });
  f.at('2026-12-29T15:30:00.000Z'); f.meals.remind(); assert.deepEqual(f.sent, []);
  f.publish('diet', { ...DIET, rest: { ...WITH_REST.rest, meals: [{ id: 'snack', items: [] }] } }); f.train(day('Pull Day', 2));
  f.at('2026-12-30T12:00:00.000Z'); for (const mealId of ['breakfast', 'lunch', 'dinner']) f.mark('ate', { date: '2026-12-30', mealId });
  f.at('2026-12-30T15:30:00.000Z'); f.meals.remind(); assert.deepEqual(f.sent, []);
});

test('the words of the reminder say nothing about the food, and it opens the diet page', () => {
  const details = { client: 'rel' };
  assert.deepEqual(newsText('en', 'mealsOpen', details), { title: 'From your trainer', body: 'Some meals of today are not marked yet.', tag: 'mealsOpen-rel' });
  for (const lang of Object.keys(PHONE_WORDS)) { const { title, body } = newsText(lang, 'mealsOpen', details); assert.ok(title === PHONE_WORDS[lang].title && body && !/[{}]/.test(body), lang); }
  assert.equal(newsPage('mealsOpen', details), './#/coaching/rel/diet');
});

test('the server serves these routes, to who is signed in', async t => {
  const call = await boot(t), routes = [['PUT', 'meal-marks'], ['PUT', 'meal-reminder'], ['POST', 'meal-signs/seen']];
  for (const [method, route] of routes) assert.equal((await call(`/api/coaching/${route}`, { method, body: {} })).status, 401, route);
  const cookie = (await register(call, phone())).setCookie.split(';')[0];
  for (const [method, route] of routes) assert.equal((await call(`/api/coaching/${route}`, { method, cookie, body: { relationshipId: 'x' } })).status, 404, route);
});
