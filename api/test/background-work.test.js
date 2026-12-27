/* Work nobody is waiting for (timers, alerts, catch-up) must not stop the server when it fails. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { identityAuthority, tempCoachingData, testUsers } from './coaching-helpers.mjs';
import { boot, subscribed, until } from './push-server.mjs';
import { openCoachingDb } from '../coaching/db.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { planService, validateWorkoutContent } from '../coaching/plans.js';

test('a reminder that fails for one member does not stop the server or the next reminder', async t => {
  const [failing, next] = [testUsers.trainerA, testUsers.clientA];       // checked in this order
  const server = await boot(t, [subscribed(failing), subscribed(next)]);
  const save = (user, routines) => fs.writeFileSync(path.join(server.dir, `state-${user.id}.json`), JSON.stringify({
    reminder: { on: true, tz: 'UTC', time: new Date().toISOString().slice(11, 16) }, week: Array(7).fill('r1'), routines
  }));
  await until(() => {
    // Saved again on every look, so the reminder time is still right if the minute changes.
    save(failing, { r1: 'Private name' });
    save(next, [{ id: 'r1', name: 'Legs' }]);
    return server.stopped || (server.pushed.length && server.errors.includes(failing.id));
  }, 'the second reminder');
  await server.healthy();
  assert.deepEqual(server.pushed, [next.id]);
  assert.match(server.errors, /^reminder failed trainer-a TypeError$/m);
  assert.doesNotMatch(server.errors, /Private name/);
});

test('an alert whose result cannot be saved does not stop the server', async t => {
  const user = testUsers.clientA;
  const server = await boot(t, [subscribed(user)], { status: 410 });                  // 410: the subscription is gone, so it is removed
  fs.mkdirSync(path.join(server.dir, 'db.json.tmp'));           // makes saving db.json fail
  assert.equal(await server.call('/api/push/rest-timer', user, { seconds: 1 }), 200);
  await until(() => server.stopped || server.errors.includes('push failed'), 'the failed save');
  await server.healthy();
  assert.deepEqual(server.pushed, [user.id]);
});

test('a calendar that cannot be extended does not hold up the other clients', t => {
  let today = '2026-09-07T06:30:00Z';                           // a Monday
  const now = () => new Date(today);
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities: identityAuthority() });
  t.after(() => store.close());
  const occurrences = occurrenceService(store, { now });
  const plans = planService(store, { now, validateContent: (_, value) => validateWorkoutContent(value), afterPublish: occurrences.reconcile });
  const { trainerA, clientA, clientB } = testUsers;
  const plan = (...weekdays) => ({ name: 'Weekly', unit: 'kg', days: [{ id: 'day', name: 'Day', weekdays, exercises: [{ id: 'plank', name: 'Plank', mode: 'time', sets: [{ seconds: 30 }], restSec: 20 }] }] });
  const publish = (relationshipId, expectedVersion, content) => plans.publish(trainerA.id, { relationshipId, kind: 'workout', expectedVersion, content });
  for (const [id, client] of [['rel-a', clientA], ['rel-b', clientB]]) {
    store.insertRelationship({ id, trainerId: trainerA.id, clientId: client.id, timeZone: 'UTC', consentText: 'yes', now: today });
  }
  // A workout moved to a far-off Tuesday, then a plan that also trains on Tuesdays.
  const first = publish('rel-a', 0, plan(1));
  const moved = occurrences.list(trainerA, 'rel-a')[1];
  occurrences.move(trainerA, moved.id, moved.version, '2026-10-20');
  publish('rel-a', first.version, plan(1, 2));
  publish('rel-b', 0, plan(1));

  today = '2026-09-28T06:30:00Z';
  const errors = t.mock.method(console, 'error', () => {});
  occurrences.catchUpAll();
  assert.equal(occurrences.list(clientB, 'rel-b').at(-1).scheduledDate, '2026-10-26');
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0].arguments.at(-1), 'DATE_OCCUPIED');
});
