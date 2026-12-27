/* Work nobody is waiting for (timers, alerts, catch-up) must not stop the server when it fails. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { identityAuthority, signedSession, tempCoachingData, testUsers } from './coaching-helpers.mjs';
import { openCoachingDb } from '../coaching/db.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { planService, validateWorkoutContent } from '../coaching/plans.js';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Loaded before server.js: listen on loopback only, run the 10 s reminder check every 50 ms, and
// deliver pushes over plain HTTP so a local server can stand in for the push service.
const PRELOAD = 'data:text/javascript,' + encodeURIComponent(`import net from 'node:net'; import http from 'node:http'; import https from 'node:https';
  const { listen } = net.Server.prototype, every = setInterval;
  net.Server.prototype.listen = function (port, ready) { return listen.call(this, port, '127.0.0.1', ready); };
  globalThis.setInterval = (fn, ms) => every(fn, ms === 10000 ? 50 : ms);
  https.request = (options, done) => http.request(options, done);`);

const listening = async server => { await once(server.listen(0, '127.0.0.1'), 'listening'); return server.address().port; };
const until = async (check, what) => {
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise(r => setTimeout(r, 25))) if (await check()) return;
  assert.fail(`timed out waiting for ${what}`);
};

/** The real server, with every listed member subscribed to a local push service. */
async function boot(t, members, pushStatus = 201) {
  const dir = tempCoachingData();
  const pushed = [];
  const pushService = http.createServer((req, res) => { pushed.push(req.url.slice(1)); req.resume(); res.writeHead(pushStatus).end(); });
  const pushPort = await listening(pushService);
  const db = JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));
  db.subs = members.map(({ id }) => {
    const ecdh = crypto.createECDH('prime256v1');
    return { userId: id, endpoint: `https://127.0.0.1:${pushPort}/${id}`, keys: { p256dh: ecdh.generateKeys('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
  });
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(db));

  const probe = http.createServer();
  const port = await listening(probe);
  await new Promise(r => probe.close(r));
  const child = spawn(process.execPath, ['--import', PRELOAD, 'server.js'], {
    cwd: API, stdio: ['ignore', 'ignore', 'pipe'], env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: dir }
  });
  const server = { dir, pushed, errors: '', stopped: false };
  child.stderr.setEncoding('utf8').on('data', text => { server.errors += text; });
  const closed = once(child, 'close').then(() => { server.stopped = true; });
  t.after(async () => { child.kill(); await closed; pushService.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  server.call = async (route, user, body) => (await fetch(`http://127.0.0.1:${port}${route}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: user ? { cookie: signedSession(user, { expiresAt: Date.now() + 60_000 }) } : {}
  })).status;
  server.healthy = async () => {
    assert.equal(server.stopped, false, `the server stopped: ${server.errors}`);
    assert.equal(await server.call('/api/health'), 200);
  };
  await until(() => server.call('/api/health').catch(() => server.stopped), 'the server to start');
  return server;
}

test('a reminder that fails for one member does not stop the server or the next reminder', async t => {
  const [failing, next] = [testUsers.trainerA, testUsers.clientA];       // checked in this order
  const server = await boot(t, [failing, next]);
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
  const server = await boot(t, [user], 410);                    // 410: the subscription is gone, so it is removed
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
