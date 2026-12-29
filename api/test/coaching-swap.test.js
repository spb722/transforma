/* Two days that trade their workouts: who may, what it does, and that everything else still works afterwards. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { tempCoachingData, identityAuthority, testMutationId, testUsers } from './coaching-helpers.mjs';
import { accountService } from '../account.js';
import { openCoachingDb } from '../coaching/db.js';
import { addDays, isoWeekday } from '../coaching/dates.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { planService, validateWorkoutContent } from '../coaching/plans.js';
import { relationshipService } from '../coaching/relationships.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { sessionService } from '../coaching/sessions.js';
import { workspaceService } from '../coaching/workspaces.js';
import { newsText, PHONE_WORDS } from '../phone-words.js';

const { trainerA: trainer, trainerB, clientA: client, clientB, unlinked } = testUsers;
const MON = '2026-12-28', TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31', FRI = '2027-01-01', SAT = '2027-01-02', SUN = '2027-01-03';
const exercise = weight => ({ id: 'squat', name: 'Squat', mode: 'reps', sets: [{ reps: 8, weight }], restSec: 90, notes: '' });
// { 2: 'Legs' }: Legs on every Tuesday.
const planOf = (days, { weight = 40, name = 'Strength plan', prefix = '' } = {}) => ({ name, unit: 'kg', days: Object.entries(days).map(([weekday, day]) => ({ id: prefix + day.toLowerCase(), name: day, weekdays: [Number(weekday)], exercises: [exercise(weight)] })) });
const WEEK = { 1: 'Back', 2: 'Legs', 4: 'Chest', 5: 'Shoulders' };
const code = expected => error => error.code === expected || assert.fail(`${error.code}: ${error.message}`);

function setup(t, week = WEEK, { timeZone = 'UTC' } = {}) {
  let instant = new Date(`${TUE}T09:00:00Z`), mutation = 0;
  const now = () => new Date(instant), identities = identityAuthority(), config = { trainerIds: new Set([trainer.id, trainerB.id]) };
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities });
  t.after(() => store.close());
  store.insertRelationship({ id: 'rel', trainerId: trainer.id, clientId: client.id, timeZone, consentText: 'yes', now: instant.toISOString() });
  store.insertRelationship({ id: 'other-rel', trainerId: trainerB.id, clientId: clientB.id, timeZone, consentText: 'yes', now: instant.toISOString() });
  const occurrences = occurrenceService(store, { now }), sessions = sessionService(store, { now, beforeStart: occurrences.catchUpAll });
  const plans = planService(store, { now, validateContent: (_, value) => validateWorkoutContent(value), beforePublish: occurrences.catchUpRelationship, afterPublish: occurrences.reconcile, afterRemove: occurrences.removeAssignment });
  const workspaces = workspaceService(store, { config, identities, occurrences, now });
  const sent = [], handlers = relationshipHandlers({ store, occurrences, config, notify: (...news) => sent.push(news) });
  const version = () => store.db.prepare("SELECT version FROM plan_assignments WHERE relationship_id='rel'").pluck().get() || 0;
  const publish = (days, options) => plans.publish(trainer.id, { relationshipId: 'rel', kind: 'workout', expectedVersion: version(), content: planOf(days, options) });
  if (week) publish(week);
  const rows = () => occurrences.list(client, 'rel');
  const at = date => rows().find(row => row.scheduledDate === date && row.state !== 'canceled') || null;
  const body = (from, to, change = {}) => {
    const row = at(from), other = at(to);
    return { occurrenceId: row.id, expectedVersion: row.version, scheduledDate: to, other: other && { occurrenceId: other.id, expectedVersion: other.version }, ...change };
  };
  const swap = (user, from, to, change) => occurrences.swap(user, body(from, to, change));
  const f = {
    store, occurrences, sessions, plans, workspaces, sent, publish, rows, at, body, swap, config, identities,
    remove: () => plans.remove(trainer.id, { relationshipId: 'rel', expectedVersion: version() }),
    go: day => { instant = new Date(`${day}T09:00:00Z`); },
    at_: text => { instant = new Date(text); },
    post: (user, request, key) => handlers['POST /api/coaching/occurrences/swap']({ user, body: { mutationId: testMutationId(key || `m${mutation += 1}`), ...request } }),
    // What is on the calendar: "Tue Chest, Thu Legs"
    week: (from = TUE, days = 7) => Array.from({ length: days }, (_, i) => at(addDays(from, i))).filter(Boolean).map(row => `${'Mon Tue Wed Thu Fri Sat Sun'.split(' ')[isoWeekday(row.scheduledDate) - 1]} ${row.prescription.dayName}`).join(', '),
    // Does the workout of this day, as the client would.
    train: (date, state = 'finished') => {
      const row = at(date), sessionId = testMutationId(`session-${date}`);
      sessions.start(client, { sessionId, occurrenceId: row.id, expectedOccurrenceVersion: row.version });
      if (state) sessions.finish(client, { sessionId, state, actualWorkout: { entries: [{ sets: [{ done: true }] }] } });
    }
  };
  // No date ever holds two workouts, and opening the page again changes nothing.
  f.sound = () => {
    const before = JSON.stringify(rows()), dates = rows().filter(row => row.state !== 'canceled').map(row => row.scheduledDate);
    assert.equal(new Set(dates).size, dates.length);
    occurrences.catchUpAll();
    for (const user of [trainer, client]) assert.ok(workspaces.get(user, 'rel'));
    assert.equal(JSON.stringify(rows()), before);
  };
  return f;
}

test('two workouts trade their dates in one step, with who did it and what was there', t => {
  const f = setup(t), legs = f.at(TUE), chest = f.at(THU);
  const saved = f.swap(client, TUE, THU);
  assert.deepEqual(saved.occurrences.map(row => [row.id, row.scheduledDate, row.overrideDate, row.version]), [[legs.id, THU, THU, legs.version + 1], [chest.id, TUE, TUE, chest.version + 1]]);
  assert.deepEqual([saved.id, saved.relationshipId, saved.today], [legs.id, 'rel', TUE]);
  assert.deepEqual(saved.occurrences.map(row => row.swap), [{ by: 'client', with: chest.id, from: TUE }, { by: 'client', with: legs.id, from: THU }]);
  assert.equal(f.week(), 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back');
  assert.equal(f.week(addDays(TUE, 7), 5), 'Tue Legs, Thu Chest, Fri Shoulders', 'the weekly plan is as it was');
  const view = f.workspaces.get(trainer, 'rel');
  assert.deepEqual(view.occurrences.find(row => row.id === legs.id).swap, { by: 'client', with: chest.id, from: TUE });
  assert.equal(view.today.workoutName, 'Chest');
  assert.deepEqual(f.store.db.prepare('SELECT occurrence_id,actor_id,type,from_date,to_date FROM occurrence_events ORDER BY rowid').all(), [
    { occurrence_id: legs.id, actor_id: client.id, type: 'moved', from_date: TUE, to_date: THU }, { occurrence_id: chest.id, actor_id: client.id, type: 'moved', from_date: THU, to_date: TUE }]);
  f.sound();
});

test('swapping back leaves nothing behind: no override, no name', t => {
  for (const [first, second] of [[client, client], [client, trainer], [trainer, trainer]]) {
    const f = setup(t);
    f.swap(first, TUE, THU);
    f.swap(second, TUE, THU);
    assert.deepEqual([f.at(TUE), f.at(THU)].map(row => [row.prescription.dayName, row.overrideDate, row.swap]), [['Legs', null, null], ['Chest', null, null]]);
    f.swap(first, TUE, SAT); f.swap(second, SAT, TUE);
    assert.deepEqual([f.at(TUE).overrideDate, f.at(TUE).swap, f.at(SAT)], [null, null, null]);
  }
  const f = setup(t);
  f.swap(trainer, TUE, THU); f.swap(client, TUE, THU);
  assert.deepEqual([f.at(TUE), f.at(THU)].map(row => [row.overrideDate, row.swap]), [[null, null], [null, null]], 'on its own date there is nothing to say, whoever put it there');
});

// On its first date a workout has neither an override nor a swap. Elsewhere: by whom, with what, and from where.
const story = (f, dates = [TUE, WED, THU, FRI]) => dates.map(date => f.at(date)).map(row => {
  if (!row) return '-';
  assert.equal(row.overrideDate, row.scheduledDate === row.originalDate ? null : row.scheduledDate);
  assert.ok(row.overrideDate || !row.swap, `${row.prescription.dayName} is on its own date`);
  const other = row.swap?.with && f.rows().find(item => item.id === row.swap.with).prescription.dayName;
  return `${row.prescription.dayName}${row.swap ? ` ${row.swap.by} ${other || 'alone'} ${row.swap.from.slice(8)}` : row.overrideDate ? ' moved' : ''}`;
}).join(', ');

test('taking a second swap back restores the first one, whoever takes it back', t => {
  for (const user of [client, trainer]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    const once = story(f);
    assert.equal(once, 'Chest client Legs 31, -, Legs client Chest 29, Shoulders');
    f.swap(client, FRI, TUE);
    assert.equal(story(f), 'Shoulders client Chest 01, -, Legs client Chest 29, Chest client Shoulders 29');
    f.swap(user, TUE, FRI);
    assert.equal(story(f), once, 'and so it can be taken back as well');
    f.swap(user, TUE, THU);
    assert.equal(story(f), 'Legs, -, Chest, Shoulders');
  }
});

test('swaps can be taken back one after the other, and what is kept on a workout does not grow', t => {
  const f = setup(t), days = [TUE, WED, THU, FRI, SAT, SUN], before = [];
  for (const [from, to] of [[TUE, THU], [TUE, FRI], [TUE, SAT], [FRI, TUE], [TUE, WED]]) {
    before.push([story(f, days), to, from]);
    f.swap(client, from, to);
    f.sound();
  }
  for (const [was, from, to] of before.reverse()) {
    f.swap(client, from, to);
    assert.equal(story(f, days), was);
  }
  assert.equal(f.store.db.prepare('SELECT max(length(swap_json)) FROM workout_occurrences').pluck().get(), null);
  for (let i = 0; i < 60; i += 1) f.swap(client, TUE, [THU, FRI][i % 2]);
  assert.ok(f.store.db.prepare('SELECT max(length(swap_json)) FROM workout_occurrences').pluck().get() < 500);
  f.swap(client, TUE, SAT);
  for (let i = 0; i < 60; i += 1) f.swap(client, [SAT, WED][i % 2], TUE) && f.swap(client, TUE, [WED, SAT][i % 2]);
  assert.ok(f.store.db.prepare('SELECT max(length(swap_json)) FROM workout_occurrences').pluck().get() < 500);
  assert.ok(f.rows().every(row => row.scheduledDate === row.originalDate || row.swap?.by === 'client'), 'and it is known who moved it');
});

test('a swap that brings one of the two home is taken back with the other', t => {
  const f = setup(t);
  f.swap(client, TUE, THU); f.swap(client, TUE, FRI);
  const two = story(f);
  f.swap(client, TUE, THU);                                     // Legs is on its own date again
  assert.equal(story(f), 'Legs, -, Shoulders client Legs 29, Chest client Shoulders 29');
  f.swap(client, TUE, THU);
  // Legs came to Thursday from Tuesday once more, this time while Shoulders was there.
  assert.equal(story(f), two.replace('Legs client Chest', 'Legs client Shoulders'));
  f.swap(client, TUE, FRI); f.swap(client, TUE, THU);
  assert.equal(story(f), 'Legs, -, Chest, Shoulders');
});

test('a date the trainer chose is theirs again once the swap after it is taken back', t => {
  const f = setup(t);
  f.occurrences.move(trainer, f.at(FRI).id, f.at(FRI).version, WED);
  f.swap(client, TUE, WED); f.swap(client, TUE, WED);
  assert.equal(story(f), 'Legs, Shoulders moved, Chest, -');
});

test('what a trainer has moved is theirs again when the client takes the next swap back', t => {
  for (const swaps of [true, false]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (swaps) f.swap(trainer, THU, WED); else f.occurrences.move(trainer, f.at(THU).id, f.at(THU).version, WED);
    f.swap(client, WED, TUE);
    assert.equal(f.at(TUE).swap, null);
    f.swap(client, TUE, WED);
    assert.deepEqual([f.at(TUE).swap.by, f.at(WED).swap.by, f.at(WED).overrideDate], ['client', 'trainer', WED]);
  }
});

test('moved by date to where it came from, a workout is no longer moved', t => {
  const f = setup(t);
  f.occurrences.move(trainer, f.at(TUE).id, f.at(TUE).version, SAT);
  const saved = f.occurrences.move(trainer, f.at(SAT).id, f.at(SAT).version, TUE);
  assert.deepEqual([saved.scheduledDate, saved.overrideDate, saved.swap], [TUE, null, null]);
});

test('a plan is not refused for what a client swapped and took back', t => {
  const f = setup(t, { 4: 'Chest', 5: 'Shoulders' });
  f.swap(client, FRI, TUE); f.swap(client, TUE, THU); f.swap(client, TUE, THU);
  assert.equal(story(f), 'Shoulders client alone 01, -, Chest, -');
  f.publish({ 2: 'Legs', 4: 'Chest', 5: 'Shoulders' });
  assert.equal(story(f), 'Shoulders client alone 01, -, Chest, -');
  f.sound();
});

test('a plan is not refused because a workout that went with an earlier plan has no way back', t => {
  const f = setup(t);
  f.occurrences.move(trainer, f.at(FRI).id, f.at(FRI).version, addDays(SAT, 7));
  f.publish({ 3: 'Push' });                                     // without Fridays
  f.go(FRI);
  f.swap(client, addDays(WED, 7), FRI); f.train(FRI);
  f.publish({ 5: 'Shoulders', 6: 'Arms' });
  assert.equal(f.week(SAT, 8), 'Sat Arms, Fri Shoulders, Sat Arms');
  f.sound();
});

test('a free date: the workout moves, also to where the workout of the weekly plan has gone from', t => {
  const f = setup(t);
  const saved = f.swap(client, TUE, SAT);
  assert.deepEqual(saved.occurrences.map(row => [row.scheduledDate, row.swap]), [[SAT, { by: 'client', with: null, from: TUE }]]);
  assert.equal(f.week(), 'Thu Chest, Fri Shoulders, Sat Legs, Mon Back');
  f.swap(client, FRI, TUE);                                   // the plan uses Tuesdays, and Tuesday's own has gone
  assert.equal(f.week(), 'Tue Shoulders, Thu Chest, Sat Legs, Mon Back');
  f.sound();
  f.swap(trainer, THU, FRI);                                  // and Friday's has gone as well
  assert.equal(f.week(), 'Tue Shoulders, Fri Chest, Sat Legs, Mon Back');
  f.sound();
});

test('a date is not free while the workout of the weekly plan is still to be written there', t => {
  const f = setup(t), monday = addDays(TUE, 34);
  assert.throws(() => f.swap(trainer, TUE, monday), code('DATE_OCCUPIED'));
  f.swap(trainer, TUE, addDays(monday, 2));
  assert.equal(f.at(addDays(monday, 2)).prescription.dayName, 'Legs');
  for (const day of [WED, THU, addDays(TUE, 14), addDays(TUE, 30)]) { f.go(day); f.sound(); }
});

test('only workouts that have not begun and are not past can move, and both must be as they were seen', t => {
  const f = setup(t);
  for (const change of [{ expectedVersion: 9 }, { other: null }, { other: { occurrenceId: f.at(FRI).id, expectedVersion: 1 } }, { other: { occurrenceId: f.at(THU).id, expectedVersion: 9 } }]) {
    assert.throws(() => f.swap(client, TUE, THU, change), code('VERSION_CONFLICT'));
  }
  assert.throws(() => f.swap(client, TUE, WED, { other: { occurrenceId: f.at(THU).id, expectedVersion: 1 } }), code('VERSION_CONFLICT'));
  assert.throws(() => f.swap(client, TUE, THU, { other: { occurrenceId: f.at(THU).id } }), code('INVALID_VERSION'));
  for (const date of [TUE, MON, 'today', null, '2027-02-31', undefined]) assert.throws(() => f.swap(trainer, TUE, THU, { scheduledDate: date }), code('VALIDATION_ERROR'));
  const before = f.week();
  f.train(TUE, null);
  assert.throws(() => f.swap(client, TUE, THU), code('OCCURRENCE_LOCKED'), 'started');
  assert.throws(() => f.swap(trainer, THU, TUE), code('OCCURRENCE_LOCKED'), 'onto a started one');
  f.sessions.finish(client, { sessionId: testMutationId(`session-${TUE}`), state: 'finished', actualWorkout: { entries: [] } });
  assert.throws(() => f.swap(trainer, THU, TUE), code('OCCURRENCE_LOCKED'), 'onto a finished one');
  assert.equal(f.week(), before);
  f.go(FRI);
  const missed = f.at(THU);
  assert.throws(() => f.occurrences.swap(client, { occurrenceId: missed.id, expectedVersion: missed.version, scheduledDate: FRI, other: { occurrenceId: f.at(FRI).id, expectedVersion: f.at(FRI).version } }), code('OCCURRENCE_LOCKED'), 'missed');
  const off = f.occurrences.cancel(trainer, f.at(FRI).id, f.at(FRI).version);
  assert.throws(() => f.occurrences.swap(trainer, { occurrenceId: off.id, expectedVersion: off.version, scheduledDate: SAT }), code('OCCURRENCE_LOCKED'), 'canceled');
});

test('a client swaps today with one of the next six days, and nothing else', t => {
  const f = setup(t, { 1: 'Back', 2: 'Legs', 3: 'Arms', 4: 'Chest', 5: 'Shoulders' });
  assert.throws(() => f.swap(client, WED, THU), code('VALIDATION_ERROR'), 'neither is today');
  assert.throws(() => f.swap(client, TUE, addDays(TUE, 7)), code('VALIDATION_ERROR'), 'a week ahead');
  assert.throws(() => f.swap(client, addDays(TUE, 7), TUE), code('VALIDATION_ERROR'));
  f.swap(client, addDays(TUE, 6), TUE);
  assert.equal(f.week(), 'Tue Back, Wed Arms, Thu Chest, Fri Shoulders, Mon Legs');
  f.swap(trainer, WED, addDays(TUE, 7));
  assert.equal(f.at(WED).prescription.dayName, 'Legs', 'a trainer can take any two dates');
});

test('a client never lands on a day off from the trainer, and the trainer can', t => {
  const f = setup(t);
  f.occurrences.cancel(trainer, f.at(THU).id, f.at(THU).version);
  assert.throws(() => f.swap(client, TUE, THU), code('DAY_OFF'));
  f.swap(trainer, TUE, THU);
  assert.equal(f.week(), 'Thu Legs, Fri Shoulders, Mon Back');
  f.sound();
  const today = setup(t);
  today.occurrences.cancel(trainer, today.at(TUE).id, today.at(TUE).version);
  assert.throws(() => today.swap(client, THU, TUE), code('DAY_OFF'), 'nor when today is one');
});

test('today is counted in the time zone of the coaching', t => {
  const f = setup(t, WEEK, { timeZone: 'Asia/Kolkata' });
  f.at_('2026-12-29T19:00:00Z');                                // Wednesday, half past midnight there
  const row = f.rows().find(item => item.scheduledDate === TUE);
  assert.throws(() => f.occurrences.swap(client, { occurrenceId: row.id, expectedVersion: row.version, scheduledDate: SAT }), code('OCCURRENCE_LOCKED'));
  f.swap(client, THU, WED);
  assert.equal(f.week(WED), 'Wed Chest, Fri Shoulders, Mon Back, Tue Legs');
});

test('everybody else gets the same answer as for a workout that does not exist', t => {
  const f = setup(t), body = f.body(TUE, THU);
  for (const user of [trainerB, clientB, unlinked, { ...trainer, trainer: false }]) assert.throws(() => f.occurrences.swap(user, body), error => error.status === 404 && error.code === 'NOT_FOUND');
  assert.throws(() => f.occurrences.swap(client, { ...body, occurrenceId: 'nothing' }), code('NOT_FOUND'));
  assert.throws(() => f.post(null, body), code('NOT_SIGNED_IN'));
  f.store.db.prepare("UPDATE client_relationships SET status='ended',ended_at='x' WHERE id='rel'").run();
  for (const user of [trainer, client]) assert.throws(() => f.occurrences.swap(user, body), code('NOT_FOUND'));
});

test('a workout of another coaching is never touched', t => {
  const f = setup(t);
  f.plans.publish(trainerB.id, { relationshipId: 'other-rel', kind: 'workout', expectedVersion: 0, content: planOf(WEEK) });
  const theirs = f.occurrences.list(clientB, 'other-rel').find(row => row.scheduledDate === THU);
  assert.throws(() => f.swap(client, TUE, THU, { other: { occurrenceId: theirs.id, expectedVersion: theirs.version } }), code('VERSION_CONFLICT'));
  assert.equal(f.occurrences.list(clientB, 'other-rel').find(row => row.id === theirs.id).scheduledDate, THU);
});

test('changed exercises and one-time workouts travel with the workout', t => {
  const f = setup(t);
  const once = f.occurrences.create(trainer, { relationshipId: 'rel', scheduledDate: SAT, prescription: { dayName: 'Mobility', unit: 'kg', exercises: [{ ...exercise(0), notes: 'Slowly' }] } });
  f.occurrences.customize(trainer, f.at(TUE).id, f.at(TUE).version, { dayName: 'Easy legs', unit: 'kg', exercises: [{ ...exercise(20), notes: 'Mind the knee' }] });
  f.swap(client, TUE, SAT);
  const [today, saturday] = [f.at(TUE), f.at(SAT)];
  assert.deepEqual([today.id, today.oneTime, today.prescription.exercises[0].notes], [once.id, true, 'Slowly']);
  assert.deepEqual([saturday.customized, saturday.prescription.dayName, saturday.prescription.exercises[0].notes], [true, 'Easy legs', 'Mind the knee']);
  f.sound();
  f.remove();
  assert.equal(f.week(), 'Tue Mobility', 'a one-time workout outlives the plan, on its new date');
});

test('the days after a swap: nothing twice and nothing gone, whether it was done or missed', t => {
  for (const done of [true, false]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (done) f.train(TUE);
    for (const day of [WED, THU, FRI, SUN, addDays(TUE, 7), addDays(TUE, 28)]) { f.go(day); f.sound(); }
    assert.equal(f.week(TUE, 14), 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back, Tue Legs, Thu Chest, Fri Shoulders, Mon Back');
  }
});

test('a changed weekly plan sent on the day of the swap or after it keeps the swap', t => {
  for (const { day, done } of [{ day: TUE }, { day: TUE, done: true }, { day: WED, done: true }, { day: WED }]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (done) f.train(TUE);
    f.go(day);
    f.publish(WEEK, { weight: 45 });
    assert.equal(f.week(), 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back', `${day} ${done}`);
    assert.equal(f.at(THU).prescription.exercises[0].sets[0].weight, 45, `${day} ${done}`);
    assert.equal(f.at(TUE).prescription.exercises[0].sets[0].weight, day === TUE && !done ? 45 : 40, 'what is past or done stays');
    f.sound();
    f.publish(WEEK, { weight: 50 });
    f.sound();
  }
});

test('another weekly plan after a swap fills its own days, and every day once', t => {
  const next = { 3: 'Push', 4: 'Pull' }, week = 'Wed Push, Thu Pull';
  for (const { day, done } of [{ day: TUE, done: true }, { day: WED, done: true }, { day: WED }]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (done) f.train(TUE);
    f.go(day);
    f.publish(next, { name: 'New plan', prefix: 'new-' });
    assert.equal(f.week(WED, 6), week, `${day} ${done}`);
    assert.equal(f.week(addDays(WED, 7), 6), week);
    assert.equal(f.at(TUE).prescription.dayName, 'Chest', 'what was done or missed stays in the past');
    f.sound();
    f.publish(WEEK);                                            // and back to the old one
    assert.equal(f.week(WED, 6), 'Thu Chest, Fri Shoulders, Mon Back', `${day} ${done}`);
    f.sound();
  }
});

test('a swapped workout whose first date is past makes room for the new plan, or stays when that has nothing on its date', t => {
  const named = { name: 'New plan', prefix: 'new-', weight: 60 };
  // Legs went from Tuesday to Saturday, and Tuesday is past.
  for (const [week, expected] of [
    [{ 3: 'Push', 6: 'Arms' }, 'Wed Push, Sat Arms, Wed Push'],                      // the new plan trains on Saturdays
    [{ 2: 'Pull', 4: 'Push' }, 'Thu Push, Sat Legs, Tue Pull'],                      // it does not, and Legs is still owed
  ]) {
    const f = setup(t);
    f.swap(client, TUE, SAT);
    f.go(WED);
    f.publish(week, named);
    f.sound();
    assert.equal(f.week(WED, 8), expected);
    f.swap(trainer, SAT, SUN);                                   // and what was there does not come a second time
    f.sound();
    assert.equal(f.at(SAT), null);
  }
  const f = setup(t);
  f.swap(client, TUE, THU); f.train(TUE);
  f.go(WED);
  f.swap(client, THU, WED);
  f.publish({ 1: 'Push', 5: 'Pull' }, named);
  assert.equal(f.week(), 'Tue Chest, Wed Legs, Fri Pull, Mon Push');
});

test('a postponed workout stays when the plan of the next week is sent, until it is done, called off or replaced', t => {
  const MON2 = addDays(MON, 7), week1 = { 1: 'Back', 3: 'Chest', 5: 'Legs' }, week2 = [{ 1: 'Back', 3: 'Chest', 5: 'Legs' }, { name: 'Week 2', prefix: 'two-', weight: 50 }];
  const setUp = () => {
    const f = setup(t, week1);
    f.go(FRI); f.swap(client, FRI, SUN);
    f.go(SAT); f.publish(...week2);
    return f;
  };
  const f = setUp(), legs = f.at(SUN);
  assert.deepEqual([legs.prescription.dayName, legs.prescription.planName, legs.prescription.exercises[0].sets[0].weight, legs.swap.by], ['Legs', 'Strength plan', 40, 'client']);
  assert.equal(f.week(SAT, 8), 'Sun Legs, Mon Back, Wed Chest, Fri Legs');
  f.sound();
  sameAgain(f, SAT, ...week2);
  f.go(SUN);
  sameAgain(f, SUN, ...week2);
  f.train(SUN);
  assert.equal(f.at(SUN).state, 'completed');

  const g = setUp();
  g.occurrences.cancel(trainer, g.at(SUN).id, g.at(SUN).version);
  sameAgain(g, SAT, ...week2);
  assert.equal(g.week(SAT, 8), 'Mon Back, Wed Chest, Fri Legs');
  g.publish({ 1: 'Back', 7: 'Run' }, { name: 'Week 3', prefix: 'three-' });
  assert.equal(g.week(SAT, 3), 'Mon Back', 'a day off stays one');

  const h = setUp();
  h.publish({ 1: 'Back', 7: 'Run' }, { name: 'Week 3', prefix: 'three-' });
  assert.equal(h.week(SAT, 3), 'Sun Run, Mon Back');
  const i = setUp();
  i.remove();
  assert.equal(i.week(SAT, 9), '');
  assert.equal(i.at(MON2), null);
});

test('a day off of the old plan stays a day off, as long as the new one has nothing on its date', t => {
  const f = setup(t), offs = () => f.rows().filter(row => row.scheduledDate === SAT).map(row => [row.cancellationReason, row.prescription.exercises[0].sets[0].weight]);
  f.swap(client, TUE, SAT);
  f.occurrences.cancel(trainer, f.at(SAT).id, f.at(SAT).version);
  f.go(WED);
  f.publish(WEEK, { weight: 45 });
  assert.deepEqual(offs(), [['explicit', 45]]);
  f.publish({ 3: 'Push' }, { name: 'New plan', prefix: 'new-' });
  assert.deepEqual(offs(), [['explicit', 45]]);
  f.sound();
});

test('exercises chosen for one date stay with a swapped workout that gets new contents', t => {
  const f = setup(t);
  f.occurrences.customize(trainer, f.at(TUE).id, f.at(TUE).version, { dayName: 'Easy legs', unit: 'kg', exercises: [{ ...exercise(20), notes: 'Mind the knee' }] });
  f.swap(client, TUE, SAT);
  f.go(WED);
  f.publish({ 1: 'Legs' }, { name: 'New plan' });
  assert.deepEqual([f.at(SAT).prescription.dayName, f.at(SAT).prescription.planName, f.at(SAT).customized], ['Easy legs', 'New plan', true]);
  f.publish({ 6: 'Arms' }, { name: 'Another plan', prefix: 'new-' });
  assert.deepEqual([f.at(SAT).prescription.dayName, f.at(SAT).customized], ['Arms', false], 'and go with it');
  f.sound();
});

test('a workout the trainer moved with a plain date stays as it is when a plan is sent after its first date', t => {
  const f = setup(t), legs = f.at(TUE);
  f.occurrences.move(trainer, legs.id, legs.version, SAT);
  f.go(WED);
  f.publish({ 3: 'Push' }, { name: 'New plan', prefix: 'new-' });
  assert.deepEqual([f.at(SAT).id, f.at(SAT).prescription.dayName], [legs.id, 'Legs']);
});

test('another weekly plan with neither of the two days takes away what is still to come, and only that', t => {
  for (const day of [TUE, WED]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (day === TUE) f.train(TUE);
    f.go(day);
    f.publish({ 5: 'Push' }, { prefix: 'new-' });
    assert.equal(f.week(), day === TUE ? 'Tue Chest, Fri Push' : 'Tue Chest, Thu Legs, Fri Push', day);          // on Wednesday, Tuesday's Legs is still owed
    f.sound();
    f.publish(WEEK);
    f.sound();
    assert.equal(f.week(), 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back', day);
  }
});

test('another weekly plan while the swap is still open: every date gets the workout of the plan', t => {
  const f = setup(t);
  f.swap(client, TUE, THU);
  f.publish({ 3: 'Push', 4: 'Pull' }, { name: 'New plan', prefix: 'new-' });
  assert.equal(f.week(), 'Wed Push, Thu Pull');
  assert.equal(story(f), '-, Push, Pull, -');
  assert.equal(f.week(addDays(TUE, 7)), 'Wed Push, Thu Pull');
  f.sound();
});

// What is planned from today on, without versions and revisions.
const plannedOn = (f, today) => f.rows().filter(row => row.scheduledDate >= today && row.cancellationReason !== 'plan_removed')
  .map(row => [row.id, row.scheduledDate, row.originalDate, row.state, row.prescription.dayName, row.swap]).sort((a, b) => (a[1] + a[0] < b[1] + b[0] ? -1 : 1));
function sameAgain(f, today, days, options) {
  const before = plannedOn(f, today);
  f.publish(days, options);
  assert.deepEqual(plannedOn(f, today), before);
  f.sound();
}

test('the same plan sent twice changes nothing, on the same day or the next', t => {
  const f = setup(t, { 2: 'Legs', 5: 'Arms', 7: 'Chest' });
  f.swap(client, TUE, SUN); f.train(TUE);
  f.go(WED);
  const next = { 4: 'Push', 5: 'Pull', 7: 'Core' }, named = { name: 'New plan', prefix: 'new-' };
  f.publish(next, named);
  assert.equal(f.week(), 'Tue Chest, Thu Push, Fri Pull, Sun Core');
  f.swap(client, SUN, WED);
  sameAgain(f, WED, next, named);
  assert.equal(f.at(WED).prescription.dayName, 'Core');
  sameAgain(f, WED, next, named);

  const g = setup(t, { 2: 'Legs', 5: 'Arms' }), later = { 1: 'Push', 5: 'Pull', 6: 'Core' };
  g.swap(client, FRI, TUE); g.train(TUE);
  g.publish(later, named);
  assert.equal(g.week(), 'Tue Arms, Fri Pull, Sat Core, Mon Push');
  g.swap(trainer, FRI, SAT);
  sameAgain(g, TUE, later, named);
  assert.equal(g.week(), 'Tue Arms, Fri Core, Sat Pull, Mon Push');
  g.go(WED);
  sameAgain(g, WED, later, named);
});

test('a workout of an earlier plan does not come back once its date had something else', t => {
  const f = setup(t);
  f.swap(client, TUE, THU); f.train(TUE);
  f.publish({ 1: 'Back' });                                     // Legs goes, and Thursday is free
  f.go(WED);
  const once = f.occurrences.create(trainer, { relationshipId: 'rel', scheduledDate: THU, prescription: { dayName: 'Once', unit: 'kg', exercises: [exercise(1)] } });
  f.publish(WEEK);
  assert.equal(f.at(THU).id, once.id);
  f.occurrences.move(trainer, once.id, once.version, SAT);
  sameAgain(f, WED, WEEK);
});

test('a workout of an earlier plan does not come on a day off', t => {
  const f = setup(t);
  f.swap(client, TUE, THU); f.train(TUE);
  f.publish({ 1: 'Back' });                                     // Legs goes, and Thursday is free
  const once = f.occurrences.create(trainer, { relationshipId: 'rel', scheduledDate: THU, prescription: { dayName: 'Once', unit: 'kg', exercises: [exercise(1)] } });
  f.publish(WEEK);
  f.occurrences.cancel(trainer, once.id, once.version);
  f.sound();
  assert.equal(f.at(THU), null);
  sameAgain(f, TUE, WEEK);
});

test('a swapped workout stays on its date as long as its training day is in the plan', t => {
  const f = setup(t, { 2: 'Legs' }), next = { 2: 'Legs', 4: 'Core' };
  f.swap(client, TUE, THU);
  f.publish(next, { weight: 45 });
  assert.deepEqual([f.week(TUE, 7), f.at(THU).prescription.exercises[0].sets[0].weight], ['Thu Legs', 45]);
  f.go(WED);
  sameAgain(f, WED, next, { weight: 45 });
  assert.equal(f.week(WED, 9), 'Thu Legs, Tue Legs, Thu Core');
  // Also when the plan has it on another weekday now. The date it came from gets what the plan has for it.
  const g = setup(t);
  g.swap(client, TUE, SAT);
  g.publish({ 2: 'Push', 3: 'Legs' });
  assert.equal(g.week(), 'Tue Push, Wed Legs, Sat Legs');
  g.occurrences.move(trainer, g.at(SAT).id, g.at(SAT).version, SUN);
  sameAgain(g, TUE, { 2: 'Push', 3: 'Legs' });
});

test('a plan that wants the day a workout was swapped to is taken, and its own workout comes once that day is free', t => {
  const f = setup(t);
  f.swap(client, TUE, SAT);
  f.publish({ ...WEEK, 6: 'Arms' });
  assert.equal(f.week(), 'Thu Chest, Fri Shoulders, Sat Legs, Mon Back');
  f.sound();
  f.swap(trainer, SAT, TUE);
  assert.equal(f.week(), 'Tue Legs, Thu Chest, Fri Shoulders, Sat Arms, Mon Back');
  f.sound();

  const g = setup(t);
  g.publish({ 4: 'Chest' });                                    // Friday's workout is taken away, so Friday is free
  g.swap(client, THU, TUE); g.swap(client, TUE, FRI);
  assert.equal(g.week(), 'Fri Chest');
  g.publish(WEEK);
  assert.equal(g.week(), 'Tue Legs, Fri Chest, Mon Back');
  g.sound();
  assert.throws(() => g.swap(trainer, TUE, THU, { scheduledDate: FRI }), code('VERSION_CONFLICT'));
  g.occurrences.cancel(trainer, g.at(FRI).id, g.at(FRI).version);
  g.sound();
  assert.equal(g.at(FRI).prescription.dayName, 'Shoulders', 'comes as soon as the day is free');
});

test('a plan without the swapped days and then with them again brings each back once', t => {
  const f = setup(t);
  f.swap(client, TUE, THU);
  f.publish({ 5: 'Shoulders' });
  assert.equal(f.week(), 'Fri Shoulders');
  f.publish(WEEK);
  assert.equal(f.week(), 'Tue Legs, Thu Chest, Fri Shoulders, Mon Back');
  f.swap(client, TUE, THU);
  f.publish({ 4: 'Chest', 5: 'Shoulders' });                    // Legs goes, and Thursday has what the plan says
  assert.equal(f.week(), 'Tue Chest, Thu Chest, Fri Shoulders');
  sameAgain(f, TUE, { 4: 'Chest', 5: 'Shoulders' });
  f.publish({ 5: 'Shoulders' });
  f.publish(WEEK);
  assert.equal(f.week(), 'Tue Legs, Thu Chest, Fri Shoulders, Mon Back');
  f.sound();
});

test('removing the plan after a swap, and sending one again, on the same day or later', t => {
  for (const { day, done, week } of [{ day: TUE, week: 'Tue Legs, Thu Chest, Fri Shoulders, Mon Back' }, { day: TUE, done: true, week: 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back' },
    { day: WED, done: true, week: 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back' }, { day: WED, week: 'Tue Chest, Thu Legs, Fri Shoulders, Mon Back' }]) {
    const f = setup(t);
    f.swap(client, TUE, THU);
    if (done) f.train(TUE);
    f.go(day);
    f.remove();
    assert.equal(f.week(WED), '');
    f.sound();
    f.publish(WEEK);
    assert.equal(f.week(), week, `${day} ${done}`);
    f.sound();
  }
});

test('a day off after a swap, and bringing it back on the same date or on another', t => {
  const f = setup(t);
  f.swap(client, TUE, THU);
  let off = f.occurrences.cancel(trainer, f.at(THU).id, f.at(THU).version);
  assert.equal(f.week(), 'Tue Chest, Fri Shoulders, Mon Back');
  f.sound();
  let back = f.occurrences.restore(trainer, off.id, off.version);
  assert.deepEqual([back.scheduledDate, back.overrideDate, back.swap.by], [THU, THU, 'client']);
  f.swap(client, TUE, THU);
  assert.equal(f.week(), 'Tue Legs, Thu Chest, Fri Shoulders, Mon Back', 'and it can still be swapped back');
  f.swap(client, TUE, THU);
  off = f.occurrences.cancel(trainer, f.at(THU).id, f.at(THU).version);
  back = f.occurrences.restore(trainer, off.id, off.version, SAT);
  assert.deepEqual([back.scheduledDate, back.swap], [SAT, null]);
  assert.equal(f.week(), 'Tue Chest, Fri Shoulders, Sat Legs, Mon Back');
  f.sound();
});

test('putting one back on its date: refused while the other is there, and fine once it has gone', t => {
  const f = setup(t);
  f.swap(client, TUE, THU);
  const legs = f.at(THU);
  assert.throws(() => f.occurrences.reset(trainer, legs.id, legs.version), code('DATE_OCCUPIED'));
  f.occurrences.move(trainer, f.at(TUE).id, f.at(TUE).version, SAT);
  const saved = f.occurrences.reset(trainer, legs.id, legs.version);
  assert.deepEqual([saved.scheduledDate, saved.overrideDate, saved.swap], [TUE, null, null]);
  assert.equal(f.week(), 'Tue Legs, Fri Shoulders, Sat Chest, Mon Back');
  f.sound();
});

test('ending the coaching after a swap takes back what is to come', t => {
  const f = setup(t);
  f.swap(client, TUE, THU);
  relationshipService(f.store, { beforeEnd: f.occurrences.endRelationship }).end(client, 'rel', 1);
  assert.equal(f.week(), '');
  assert.ok(f.rows().every(row => row.state === 'canceled' && row.cancellationReason === 'relationship_ended'));
});

test('deleting the account of either of them after a swap', t => {
  for (const user of [client, trainer]) {
    const f = setup(t);
    f.post(client, f.body(TUE, THU));
    const all = table => f.store.db.prepare(`SELECT * FROM ${table}`).all();
    accountService({ db: { users: [...f.identities.users.values()] }, save: () => {}, store: f.store, states: { purge: () => {} }, endCoaching: relationshipService(f.store, { beforeEnd: f.occurrences.endRelationship }).end }).remove(user.id);
    for (const table of ['workout_occurrences', 'occurrence_events', 'mutation_receipts']) assert.ok(!JSON.stringify(all(table)).includes(`"${user.id}"`), `${table} of ${user.id}`);
    if (user === client) assert.equal(all('workout_occurrences').length + all('occurrence_events').length + all('mutation_receipts').length, 0);
  }
});

test('one message for each swap, to the other one of the two', t => {
  const f = setup(t), about = { name: client.name, client: 'rel' }, request = f.body(TUE, THU);
  const first = f.post(client, request, 'swap'), again = f.post(client, request, 'swap');
  assert.deepEqual(again, first);
  assert.deepEqual(f.sent.splice(0), [[trainer.id, 'swapped', { ...about, today: 'Chest', later: 'Legs', date: THU }]]);
  f.post(trainer, f.body(TUE, THU));
  assert.deepEqual(f.sent.splice(0), [[client.id, 'changed']]);
  assert.throws(() => f.post(client, request, 'swap'), code('VERSION_CONFLICT'), 'changed since, so a repeated request must not look fine');
  f.post(client, f.body(TUE, SAT)); f.post(client, f.body(FRI, TUE));
  assert.deepEqual(f.sent.splice(0).map(([, , details]) => details), [{ ...about, today: null, later: 'Legs', date: SAT }, { ...about, today: 'Shoulders', later: null, date: undefined }]);
  assert.throws(() => f.post(client, { ...request, scheduledDate: WED }));
  assert.deepEqual(f.sent, [], 'a refused swap is not news');
  assert.throws(() => f.post(trainerB, request, 'swap'), code('NOT_FOUND'));
});

test('the message says what is today and what is on which day, in every language', () => {
  const details = { name: 'Asha', client: 'rel', today: 'Chest', later: 'Legs', date: THU };
  assert.deepEqual(newsText('en', 'swapped', details), { title: 'Asha swapped two workouts', body: 'Chest is today. Legs is on Thu, 31 Dec.', tag: 'swapped-rel' });
  assert.deepEqual(newsText('en', 'swapped', { ...details, today: null }), { title: 'Asha moved a workout', body: 'Legs is on Thu, 31 Dec.', tag: 'swapped-rel' });
  assert.equal(newsText('en', 'swapped', { ...details, later: null }).body, 'Chest is today.');
  for (const lang of Object.keys(PHONE_WORDS)) {
    const { title, body } = newsText(lang, 'swapped', details);
    assert.ok(title.includes('Asha') && ['Chest', 'Legs', '31'].every(word => body.includes(word)) && !/[{}]|undefined/.test(title + body), `${lang}: ${title} ${body}`);
  }
});
