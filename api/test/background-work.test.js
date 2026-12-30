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

/* Everybody has a ready-made plan with a workout on every day, one kind in odd weeks and one in even ones. The
   members are checked in this order, so when the last one is reminded, the others were looked at. */
test('the reminder of a ready-made plan names the workout of this week, and is silent before, after and beside a trainer', async t => {
  const people = [testUsers.trainerA, testUsers.trainerB, testUsers.clientA, testUsers.clientB], [soon, done, coached, running] = people;
  const server = await boot(t, people.map(person => subscribed(person)));
  const day = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), everyDay = id => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(n => [n, id]));
  const state = ({ start = day(-14), weeks = 8 } = {}) => ({
    reminder: { on: true, tz: 'UTC', time: new Date().toISOString().slice(11, 16) }, routines: [{ id: 'odd', name: 'A', ex: [] }, { id: 'even', name: 'B', ex: [] }],
    week: everyDay('odd'), dayPlan: {}, workouts: [{ d: day(-7), routineId: 'odd', entries: [{ sets: [{ done: true }] }] }],
    program: { id: 'plan', name: 'Plan', days: 7, weeks, start, alternate: [Array(7).fill('a'), Array(7).fill('b')], row: Array(7).fill('a'), lighter: [], phases: [], next: [], routines: { a: 'odd', b: 'even' }, before: {} }
  });
  const store = openCoachingDb({ dataDir: server.dir, identities: identityAuthority() }), at = new Date().toISOString();
  store.insertRelationship({ id: 'rel', trainerId: testUsers.trainerA.id, clientId: coached.id, timeZone: 'UTC', consentText: 'yes', now: at });
  store.db.prepare("INSERT INTO plan_assignments (id,relationship_id,kind,created_at,updated_at) VALUES ('p','rel','workout',?,?)").run(at, at);
  store.db.prepare("INSERT INTO plan_revisions (id,assignment_id,revision_number,content_json,published_by,published_at) VALUES ('v','p',1,'{}','trainer',?)").run(at);
  store.db.prepare(`INSERT INTO workout_occurrences (id,assignment_id,relationship_id,revision_id,recurrence_key,scheduled_date,original_date,prescription_json,created_at,updated_at)
    VALUES ('o','p','rel','v','k',?,?,'{}',?,?)`).run(day(2), day(2), at, at);
  store.close();
  await until(() => {
    for (const [person, value] of [[soon, state({ start: day(1) })], [done, state({ weeks: 1 })], [coached, state()], [running, state()]]) {
      fs.writeFileSync(path.join(server.dir, `state-${person.id}.json`), JSON.stringify(value));
    }
    return server.stopped || server.pushed.length;
  }, 'the reminder');
  await server.healthy();
  assert.deepEqual(server.pushed, [running.id]);
  assert.match(server.log, new RegExp(`^reminder firing ${running.id} even$`, 'm'));
});

test('everybody can read the ready-made plans, and only fetches them again when they changed', async t => {
  const server = await boot(t, []), ask = headers => fetch(`${server.address}/api/ready-plans`, { headers });
  const first = await ask({}), tag = first.headers.get('etag'), file = JSON.parse(fs.readFileSync(new URL('../state/ready-plans.json', import.meta.url), 'utf8'));
  assert.deepEqual([first.status, await first.json()], [200, file]);
  // nginx compresses the answer and marks the tag as weak.
  for (const sent of [tag, `W/${tag}`, `"other", W/${tag}`]) { const again = await ask({ 'if-none-match': sent }); assert.deepEqual([again.status, await again.text(), again.headers.get('etag')], [304, '', tag]); }
  assert.equal((await ask({ 'if-none-match': '"other"' })).status, 200);
  assert.equal((await ask({ 'x-transforma-person': 'somebody', cookie: 'gymsid=x' })).status, 200);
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
  // The saved plan of one client cannot be read any more.
  const damaged = publish('rel-a', 0, plan(1));
  publish('rel-b', 0, plan(1));
  store.db.prepare("UPDATE plan_revisions SET content_json='{' WHERE id=?").run(damaged.revisionId);

  today = '2026-09-28T06:30:00Z';
  const errors = t.mock.method(console, 'error', () => {});
  occurrences.catchUpAll();
  assert.equal(occurrences.list(clientB, 'rel-b').at(-1).scheduledDate, '2026-10-26');
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(errors.mock.calls[0].arguments.at(-1), 'SyntaxError');
});
