import test from 'node:test';
import assert from 'node:assert/strict';
import { tempCoachingData, identityAuthority, testUsers, testMutationId } from './coaching-helpers.mjs';
import { openCoachingDb } from '../coaching/db.js';
import { relationshipHandlers } from '../coaching/routes.js';

function fixture(overrides = {}) {
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities: identityAuthority() });
  store.insertRelationship({ id: 'rel', trainerId: testUsers.trainerA.id, clientId: testUsers.clientA.id, timeZone: 'UTC', consentText: 'yes', now: '2026-09-07T00:00:00Z' });
  store.db.prepare("INSERT INTO weekly_check_ins VALUES ('check','rel','2026-09-07','all',NULL,NULL,'',1,'2026-09-07','2026-09-07')").run();
  const sent = [];
  const handlers = relationshipHandlers({
    store, config: { trainerIds: new Set([testUsers.trainerA.id]) }, notify: (userId, news) => sent.push([userId, news]),
    plans: { publish: () => ({ id: 'plan' }) }, checkIns: { respond: () => ({ id: 'reply' }) }, fees: { create: () => ({ id: 'fee' }) }, ...overrides
  });
  const call = (route, body) => handlers[route]({ user: testUsers.trainerA, body: { mutationId: testMutationId(route + JSON.stringify(body)), ...body } });
  return { store, sent, call };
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
