import test from 'node:test';
import assert from 'node:assert/strict';
import { tempCoachingData, identityAuthority, testUsers, testMutationId } from './coaching-helpers.mjs';
import { openCoachingDb } from '../coaching/db.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { profileService } from '../coaching/profiles.js';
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
