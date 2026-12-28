import test from 'node:test';
import assert from 'node:assert/strict';
import { tempCoachingData, identityAuthority, testUsers, testMutationId } from './coaching-helpers.mjs';
import { openCoachingDb } from '../coaching/db.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { profileService } from '../coaching/profiles.js';
import { sessionService } from '../coaching/sessions.js';
import { sessionFeedbackService } from '../coaching/session-feedback.js';
import { checkInService } from '../coaching/check-ins.js';
import { missedService } from '../coaching/missed.js';
import { invitationService, CONSENT_VERSION } from '../coaching/invitations.js';

function fixture(overrides = {}) {
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities: identityAuthority() });
  store.insertRelationship({ id: 'rel', trainerId: testUsers.trainerA.id, clientId: testUsers.clientA.id, timeZone: 'UTC', consentText: 'yes', now: '2026-09-07T00:00:00Z' });
  store.db.prepare("INSERT INTO weekly_check_ins VALUES ('check','rel','2026-09-07','all',NULL,NULL,'',1,'2026-09-07','2026-09-07')").run();
  const sent = [];
  const handlers = relationshipHandlers({
    store, config: { trainerIds: new Set([testUsers.trainerA.id]) }, notify: (...news) => sent.push(news),
    plans: { publish: () => ({ id: 'plan' }) }, occurrences: Object.fromEntries(['create', 'move', 'reset', 'customize', 'cancel', 'restore'].map(name => [name, () => ({ id: 'day', version: 2 })])), checkIns: { respond: () => ({ id: 'reply' }) }, fees: { create: () => ({ id: 'fee' }) }, ...overrides
  });
  const call = (route, body) => handlers[route]({ user: testUsers.trainerA, body: { mutationId: testMutationId(route + JSON.stringify(body)), ...body } });
  return { store, sent, call, handlers };
}

test('the client hears about a new plan, diet, reply and fee', () => {
  const { store, sent, call } = fixture();
  call('POST /api/coaching/plans/publish', { relationshipId: 'rel', kind: 'workout' });
  call('POST /api/coaching/plans/publish', { relationshipId: 'rel', kind: 'diet' });
  call('PUT /api/coaching/check-ins/response', { checkInId: 'check' });
  call('POST /api/coaching/fees', { relationshipId: 'rel' });
  assert.deepEqual(sent, ['plan', 'diet', 'reply', 'fee'].map(news => [testUsers.clientA.id, news]));
  store.close();
});

test('the client hears about a workout for one day, and about every change of the calendar', () => {
  const { store, sent, call } = fixture();
  store.db.prepare("INSERT INTO plan_assignments (id,relationship_id,kind,created_at,updated_at) VALUES ('plan','rel','workout','2026-09-07','2026-09-07')").run();
  store.db.prepare("INSERT INTO plan_revisions (id,assignment_id,revision_number,content_json,published_by,published_at) VALUES ('rev','plan',1,'{}','trainer','2026-09-07')").run();
  store.db.prepare(`INSERT INTO workout_occurrences (id,assignment_id,relationship_id,revision_id,recurrence_key,scheduled_date,original_date,prescription_json,is_one_time,created_at,updated_at)
    VALUES ('day','plan','rel','rev','one-time:day','2026-09-08','2026-09-08','{}',1,'2026-09-07','2026-09-07')`).run();
  call('POST /api/coaching/occurrences/create', { relationshipId: 'rel' });
  for (const change of ['move', 'reset', 'customize', 'cancel', 'restore']) call(`POST /api/coaching/occurrences/${change}`, { occurrenceId: 'day' });
  assert.deepEqual(sent, ['workout', ...Array(5).fill('changed')].map(news => [testUsers.clientA.id, news]));
  store.close();
});

test('a repeated request does not alert twice', () => {
  const { store, sent, call } = fixture();
  call('POST /api/coaching/fees', { relationshipId: 'rel' });
  call('POST /api/coaching/fees', { relationshipId: 'rel' });
  assert.equal(sent.length, 1);
  store.close();
});

test('nothing is sent when saving fails', () => {
  const { store, sent, call } = fixture({ fees: { create: () => { throw new Error('no'); } } });
  assert.throws(() => call('POST /api/coaching/fees', { relationshipId: 'rel' }));
  assert.deepEqual(sent, []);
  store.close();
});

test('the trainer hears once when a client joins, by the name they typed and the account that joined', () => {
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities: identityAuthority() });
  const config = { trainerIds: new Set([testUsers.trainerA.id]) };
  profileService(store, { config }).save(testUsers.trainerA.id, { expectedVersion: 0, displayName: 'Coach', businessTimeZone: 'UTC' });
  const invitations = invitationService(store, { config });
  const { sent, handlers } = fixture({ store, config, invitations });
  const accept = (user, token, key, confirmSharing = true) => handlers['POST /api/coaching/invitations/accept']({ user, body: { mutationId: testMutationId(key), token, consentVersion: CONSENT_VERSION, confirmSharing } });
  const { token } = invitations.create(testUsers.trainerA.id, { clientName: 'Rahul' });
  assert.throws(() => accept(testUsers.clientA, token, 'no-consent', false));
  assert.deepEqual(sent, [], 'a refused join is not news');
  accept(testUsers.clientA, token, 'join');
  const expected = [[testUsers.trainerA.id, 'joined', 'Rahul joined your coaching as Client A.']];
  assert.deepEqual(sent, expected);
  accept(testUsers.clientA, token, 'join');        // the same request again
  accept(testUsers.clientA, token, 'opened-again'); // the same person reopening the link
  assert.throws(() => accept(testUsers.clientB, token, 'someone-else'));
  assert.deepEqual(sent, expected);

  const same = invitations.create(testUsers.trainerA.id, { clientName: 'client b' });
  accept(testUsers.clientB, same.token, 'join-b');
  assert.equal(sent[1][2], 'client b joined your coaching.');
  store.close();
});

/* A client with a workout of three sets on 7 September, and the real services. */
const NOW = new Date('2026-09-07T18:00:00Z');
function training() {
  const base = fixture(), { store } = base, now = () => NOW;
  store.db.prepare("INSERT INTO plan_assignments (id,relationship_id,kind,created_at,updated_at) VALUES ('plan','rel','workout','x','x')").run();
  store.db.prepare("INSERT INTO plan_revisions (id,assignment_id,revision_number,content_json,published_by,published_at) VALUES ('rev','plan',1,'{}','trainer','x')").run();
  const workout = (id, date, rel = 'rel', plan = 'plan') => store.db.prepare(`INSERT INTO workout_occurrences (id,assignment_id,relationship_id,revision_id,recurrence_key,scheduled_date,original_date,prescription_json,created_at,updated_at)
    VALUES (?,?,?,'rev',?,?,?,?,'x','x')`).run(id, plan, rel, id, date, date, JSON.stringify({ dayName: 'Push $& {done}', unit: 'kg', exercises: [{ entryId: 'e', sets: [{ reps: 8 }, { reps: 8 }, { reps: 8 }] }] }));
  const sent = [], handlers = relationshipHandlers({ store, config: { trainerIds: new Set([testUsers.trainerA.id]) }, notify: (...news) => sent.push(news),
    sessions: sessionService(store, { now }), sessionFeedback: sessionFeedbackService(store, { now }), checkIns: checkInService(store, { now }) });
  const as = user => (route, body) => handlers[route]({ user, body });
  return { store, sent, workout, client: as(testUsers.clientA), trainer: as(testUsers.trainerA) };
}
const about = { name: testUsers.clientA.name, client: 'rel' };
const result = (sessionId, done, state = 'finished') => ({ sessionId, state, actualWorkout: { entries: [{ sets: Array.from({ length: done }, () => ({ done: true })) }] } });

test('the trainer hears once when a client finishes a workout, with the sets that were done', () => {
  const { store, sent, workout, client } = training(), id = testMutationId('one'), other = testMutationId('two');
  workout('day', '2026-09-07'); workout('late', '2026-09-06');
  client('POST /api/coaching/sessions/start', { sessionId: id, occurrenceId: 'day', expectedOccurrenceVersion: 1 });
  assert.deepEqual(sent, [], 'starting is not news');
  client('PUT /api/coaching/sessions/result', result(id, 2)); client('PUT /api/coaching/sessions/result', result(id, 2));
  assert.deepEqual(sent, [[testUsers.trainerA.id, 'finished', { ...about, workout: 'Push $& {done}', done: 2, target: 3 }]]);
  assert.throws(() => client('PUT /api/coaching/sessions/result', result(id, 3)));
  assert.throws(() => client('PUT /api/coaching/sessions/result', result(undefined, 3)));
  client('POST /api/coaching/sessions/start', { sessionId: other, occurrenceId: 'late', expectedOccurrenceVersion: 1 });
  store.db.prepare("UPDATE client_relationships SET status='ended',ended_at='x'").run();
  client('PUT /api/coaching/sessions/result', result(other, 3));
  assert.equal(sent.length, 1, 'nothing after coaching has ended');
  store.close();
});

test('giving up a workout is not news', () => {
  const { store, sent, workout, client } = training(), id = testMutationId('one'); workout('day', '2026-09-07');
  client('POST /api/coaching/sessions/start', { sessionId: id, occurrenceId: 'day', expectedOccurrenceVersion: 1 });
  client('PUT /api/coaching/sessions/result', result(id, 0, 'abandoned'));
  assert.deepEqual(sent, []); store.close();
});

test('the trainer hears about a check-in once for each week, not about corrections', () => {
  const { store, sent, client } = training(); store.db.prepare('DELETE FROM weekly_check_ins').run();
  const send = (key, expectedVersion, notes) => client('PUT /api/coaching/check-ins', { mutationId: testMutationId(key), relationshipId: 'rel', weekStart: '2026-09-07', adherence: 'all', notes, expectedVersion });
  send('a', 0, 'Fine'); send('a', 0, 'Fine'); send('b', 1, 'Better');
  assert.deepEqual(sent, [[testUsers.trainerA.id, 'checkin', about]]); store.close();
});

test('the client hears about a written reply to workout feedback, and not that it was only marked as read', () => {
  const { store, sent, workout, client, trainer } = training(), sessionId = testMutationId('one'); workout('day', '2026-09-07');
  client('POST /api/coaching/sessions/start', { sessionId, occurrenceId: 'day', expectedOccurrenceVersion: 1 }); client('PUT /api/coaching/sessions/result', result(sessionId, 3)); sent.length = 0;
  const note = (key, expectedVersion) => client('PUT /api/coaching/sessions/feedback', { sessionId, mutationId: testMutationId(key), expectedVersion, note: 'Knee hurts' });
  const review = (key, expectedVersion, response) => trainer('POST /api/coaching/sessions/feedback/review', { sessionId, mutationId: testMutationId(key), expectedVersion, response });
  note('a', 0); review('r', 1, ''); assert.deepEqual(sent, []);
  note('b', 2); review('s', 3, 'Try box squats'); review('s', 3, 'Try box squats');
  assert.throws(() => review('t', 1, 'Late'));
  assert.deepEqual(sent, [[testUsers.clientA.id, 'feedback']]); store.close();
});

test('missed workouts: one message a day for the trainer, in the daytime there, and only when yesterday was missed', () => {
  const { store, workout } = training(), sent = [], told = {}; let at = new Date('2026-09-08T03:00:00Z'), saves = 0;
  store.db.prepare("INSERT INTO trainer_profiles (user_id,display_name,business_time_zone,created_at,updated_at) VALUES (?,'Coach','Asia/Kolkata','x','x')").run(testUsers.trainerA.id);
  const { check } = missedService(store, { trainerIds: new Set([testUsers.trainerA.id, 'nobody']), told, save: () => { saves++; }, notify: (...news) => sent.push(news), now: () => at });
  workout('old', '2026-08-20'); workout('fri', '2026-09-04'); workout('mon', '2026-09-07'); workout('next', '2026-09-09');
  check(); assert.deepEqual(sent, [], '8:30 in India');
  at = new Date('2026-09-08T04:00:00Z'); check(); check();
  const news = [testUsers.trainerA.id, 'missed', { names: `${testUsers.clientA.name} (2)`, client: 'rel' }];
  assert.deepEqual([sent, saves, told], [[news], 1, { [testUsers.trainerA.id]: '2026-09-08' }]);
  at = new Date('2026-09-09T04:00:00Z'); check(); assert.equal(sent.length, 1, 'nothing new was missed');
  at = new Date('2026-09-10T16:00:00Z'); check(); assert.equal(sent.length, 1, '21:30 in India');
  at = new Date('2026-09-10T05:00:00Z'); store.db.prepare("UPDATE client_relationships SET status='ended',ended_at='x'").run(); check(); assert.equal(sent.length, 1, 'coaching has ended');
  store.db.prepare("UPDATE client_relationships SET status='active',ended_at=NULL").run(); check(); assert.deepEqual(sent[1][2].names, `${testUsers.clientA.name} (3)`);
  store.close();
});
