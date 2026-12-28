/* End-to-end through the real queue, the real validator and a real child process — the only
   fake is the provider itself. Every outcome the user can be shown is reachable here without
   an AI account, which is the whole reason the fixture CLI exists. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempData, writeState, sampleState } from './helpers.mjs';

const DIR = tempData();
const cfg = await import('../coach/config.js');
const jobs = await import('../coach/jobs.js');
const { startCadence } = await import('../coach/cadence.js');
const { default: adapters } = await import('../coach/adapters/index.js');
const { run } = await import('../coach/adapters/spawn.js');

cfg.save({ enabled: true, provider: 'fixture' });

/** Jobs are async by design; the tests wait the way the client does — by polling status. */
async function settle(uid, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const s = jobs.status(uid);
    if (!s.job) return s;
    await new Promise(r => setTimeout(r, 25));
  }
  throw new Error('job never finished');
}
const lastOutcome = uid => jobs.readUser(uid).history.at(-1);

test('a review job produces a validated, applyable proposal', async () => {
  const uid = 'u-review';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  const s = await settle(uid);
  assert.equal(lastOutcome(uid).outcome, 'ready');
  assert.ok(s.pending, 'a proposal is waiting');
  assert.equal(s.pending.kind, 'review');
  assert.ok(s.pending.changes.length > 0);
  assert.ok(s.pending.changes.every(c => c.why), 'every change carries its rationale');
  assert.ok(s.pending.planHash, 'the plan it was computed against is fingerprinted');
  assert.ok(s.pending.expiresAt > Date.now());
});

test('a creation job produces a plan bundle in the app\'s own share format', async () => {
  const uid = 'u-create';
  writeState(DIR, uid, sampleState({ routines: [], week: {}, workouts: [] }));
  jobs.enqueue(uid, { kind: 'create', intake: { goal: 'muscle', daysPerWeek: 3, equipment: ['dumbbell'] } });
  const s = await settle(uid);
  assert.equal(lastOutcome(uid).outcome, 'ready');
  assert.equal(s.pending.bundle.transforma_plan, 1);
  assert.ok(s.pending.bundle.routines.length > 0);
});

test('no consent, no job — the gate is on the server, not the screen', () => {
  const uid = 'u-noconsent';
  writeState(DIR, uid, sampleState({ coach: {} }));
  assert.throws(() => jobs.enqueue(uid, { kind: 'review' }), e => e.code === 'consent');
});

test('one job per profile at a time', async () => {
  const uid = 'u-single';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  assert.throws(() => jobs.enqueue(uid, { kind: 'review' }), e => e.code === 'busy');
  await settle(uid);
});

test('the daily cap is enforced and reported as its own failure', async () => {
  const uid = 'u-cap';
  writeState(DIR, uid, sampleState());
  cfg.save({ caps: { perProfileDaily: 1, instanceDaily: 0 } });
  jobs.enqueue(uid, { kind: 'review' });
  await settle(uid);
  assert.throws(() => jobs.enqueue(uid, { kind: 'review' }), e => e.code === 'cap');
  assert.equal(jobs.capState(uid).used, 1);
  cfg.save({ caps: { perProfileDaily: 10, instanceDaily: 0 } });
});

test('the same workouts are reviewed once, however often the clock looks', async t => {
  const uid = 'u-cadence', S = sampleState();
  writeState(DIR, uid, { ...S, coach: { ...S.coach, cadence: { everyWorkouts: 1 }, lastReview: null } });
  t.mock.timers.enable({ apis: ['setInterval'] });
  startCadence({ users: () => [{ id: uid }] });
  for (let minute = 0; minute < 3; minute++) { t.mock.timers.tick(60000); await settle(uid); }
  assert.equal(jobs.capState(uid).used, 1);
  assert.equal(lastOutcome(uid).outcome, 'ready');
});

test('a malformed answer is repaired once, then accepted', async () => {
  const uid = 'u-repair';
  writeState(DIR, uid, sampleState());
  process.env.FIXTURE_MODE = 'invalid-then-valid';
  jobs.enqueue(uid, { kind: 'review' });
  const s = await settle(uid);
  delete process.env.FIXTURE_MODE;
  assert.equal(lastOutcome(uid).outcome, 'ready', 'the repair round rescued it');
  assert.ok(s.pending.changes.length > 0);
});

test('an answer that stays unusable fails cleanly and applies nothing', async () => {
  const uid = 'u-unusable';
  writeState(DIR, uid, sampleState());
  process.env.FIXTURE_MODE = 'invalid';
  jobs.enqueue(uid, { kind: 'review' });
  const s = await settle(uid);
  delete process.env.FIXTURE_MODE;
  const last = lastOutcome(uid);
  assert.equal(last.outcome, 'failed');
  assert.equal(last.errorClass, 'unusable');
  assert.equal(s.pending, null, 'nothing partial is ever left behind');
});

test('a provider that crashes is reported, not retried behind the user\'s back', async () => {
  const uid = 'u-crash';
  writeState(DIR, uid, sampleState());
  process.env.FIXTURE_MODE = 'crash';
  jobs.enqueue(uid, { kind: 'review' });
  await settle(uid);
  delete process.env.FIXTURE_MODE;
  assert.equal(lastOutcome(uid).outcome, 'failed');
  assert.equal(jobs.readUser(uid).history.filter(h => h.outcome === 'failed').length, 1, 'exactly one attempt');
});

test('nothing worth changing produces no proposal and nothing to notify about', async () => {
  const uid = 'u-nochange';
  writeState(DIR, uid, sampleState());
  process.env.FIXTURE_MODE = 'nochange';
  jobs.enqueue(uid, { kind: 'review' });
  const s = await settle(uid);
  delete process.env.FIXTURE_MODE;
  assert.equal(lastOutcome(uid).outcome, 'nochange');
  assert.equal(s.pending, null);
});

test('resolving a proposal records the decision and clears it', async () => {
  const uid = 'u-resolve';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  const s = await settle(uid);
  jobs.resolvePending(uid, { accepted: [s.pending.changes[0].id], rejected: [] });
  assert.equal(jobs.status(uid).pending, null);
  assert.equal(lastOutcome(uid).outcome, 'applied');
  assert.equal(lastOutcome(uid).accepted, 1);
});

test('an expired proposal disappears on read rather than lingering forever', async () => {
  const uid = 'u-expire';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  await settle(uid);
  const rec = jobs.readUser(uid);
  rec.pending.expiresAt = Date.now() - 1;
  fs.writeFileSync(`${DIR}/coach/${uid}.json`, JSON.stringify(rec));
  assert.equal(jobs.status(uid).pending, null);
  assert.equal(lastOutcome(uid).outcome, 'expired');
});

test('forgetting a profile leaves no server-side residue', async () => {
  const uid = 'u-forget';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  await settle(uid);
  jobs.clearUser(uid);
  const s = jobs.status(uid);
  assert.equal(s.pending, null);
  assert.deepEqual(jobs.readUser(uid).history, []);
});

/* Withdrawn after the file was written: a restored backup still has the consent in it. */
test('a withdrawal counts before queueing, before running and for the timer, whatever the file says', async () => {
  const uid = 'u-withdrawn', S = sampleState();
  writeState(DIR, uid, S);
  let offAt = Date.now() + 60_000;
  jobs.setCoachOff(id => (id === uid ? offAt : 0));
  assert.equal(jobs.hasConsent(uid, S), false);
  assert.equal(jobs.hasConsent('u-other', S), true);
  assert.throws(() => jobs.enqueue(uid, { kind: 'review' }), e => e.code === 'consent');
  // Two others keep the queue busy, so this one waits while the consent is withdrawn.
  offAt = 0;
  for (const other of ['u-busy1', 'u-busy2']) { writeState(DIR, other, sampleState()); jobs.enqueue(other, { kind: 'review' }); }
  jobs.enqueue(uid, { kind: 'review' });
  offAt = Date.now() + 60_000;
  const { invoke } = adapters.fixture;
  let sent = 0;
  adapters.fixture.invoke = options => { sent += 1; return invoke(options); };
  for (const id of ['u-busy1', 'u-busy2', uid]) await settle(id);
  adapters.fixture.invoke = invoke;
  assert.equal(sent, 2, 'nothing of this person reached the provider');
  assert.equal(lastOutcome(uid).outcome, 'cancelled');
  assert.equal(jobs.status(uid).pending, null);
  jobs.setCoachOff(() => 0);
});

test('forgetting cancels what waits and drops what comes late', async () => {
  const told = [];
  jobs.setProposalHook(uid => told.push(uid));
  const all = ['u-late1', 'u-late2', 'u-queued'];
  for (const uid of all) { writeState(DIR, uid, sampleState()); jobs.enqueue(uid, { kind: 'review' }); }
  jobs.clearUser('u-late1');
  jobs.clearUser('u-queued');
  await settle('u-late2');
  for (let i = 0; i < 200 && jobs.busy('u-late1'); i++) await new Promise(r => setTimeout(r, 25));
  assert.deepEqual(told, ['u-late2']);
  for (const uid of ['u-late1', 'u-queued']) {
    assert.equal(fs.existsSync(`${DIR}/coach/${uid}.json`), false, `${uid} has nothing on the server`);
    assert.equal(jobs.busy(uid), false);
  }
  assert.equal(cfg.load().log.filter(e => e.uid === null && e.outcome === 'cancelled').length, 1, 'counted, without saying whose it was');
  assert.equal(cfg.load().log.filter(e => e.uid === 'u-late1').length, 0);
  assert.equal(cfg.load().log.filter(e => e.uid === 'u-queued').length, 0);
  jobs.enqueue('u-queued', { kind: 'review' });              // and it can start again
  await settle('u-queued');
  jobs.setProposalHook(null);
});

test('a consent withdrawn while the job runs: the result is dropped', async () => {
  const uid = 'u-meanwhile';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  await new Promise(r => setTimeout(r, 5));
  writeState(DIR, uid, sampleState({ coach: { consent: null } }));
  const s = await settle(uid);
  assert.deepEqual([s.pending, lastOutcome(uid).outcome], [null, 'cancelled']);
});

test('agreed again while the job runs: it belongs to the consent from before', async () => {
  const uid = 'u-again', told = [], agreed = at => sampleState({ coach: { consent: { agreedAt: at, version: 1 } } });
  jobs.setProposalHook(id => told.push(id));
  writeState(DIR, uid, agreed('2026-07-01T00:00:00Z'));
  jobs.enqueue(uid, { kind: 'review' });
  await new Promise(r => setTimeout(r, 5));
  writeState(DIR, uid, sampleState({ coach: { consent: null } }));
  writeState(DIR, uid, agreed('2026-07-02T00:00:00Z'));
  assert.deepEqual([(await settle(uid)).pending, lastOutcome(uid).outcome, told], [null, 'cancelled', []]);
  jobs.enqueue(uid, { kind: 'review' });                     // a new one is under the new consent
  assert.ok((await settle(uid)).pending);
  jobs.setProposalHook(null);
});

test('a job interrupted by a restart is reported as failed, not left spinning', () => {
  const uid = 'u-restart';
  fs.mkdirSync(`${DIR}/coach`, { recursive: true });
  fs.writeFileSync(`${DIR}/coach/${uid}.json`, JSON.stringify({
    current: { id: 'j1', kind: 'review', state: 'running', startedAt: Date.now() - 60000 }, history: []
  }));
  jobs.recoverOnBoot();
  assert.equal(jobs.status(uid).job, null);
  assert.equal(lastOutcome(uid).errorClass, 'restart');
});

test('the plan fingerprint moves when the plan does, and only then', async () => {
  const payload = await import('../coach/payload.js');
  const plan = payload.canonicalPlan({ routines: [{ id: 'r1', name: 'A', ex: [{ id: '0001', sets: 3, reps: 10 }] }], week: { 1: 'r1' } });
  const same = payload.canonicalPlan({ routines: [{ id: 'r1', name: 'A', ex: [{ id: '0001', sets: 3, reps: 10, weight: 0 }] }], week: { 1: 'r1' } });
  const moved = payload.canonicalPlan({ routines: [{ id: 'r1', name: 'A', ex: [{ id: '0001', sets: 4, reps: 10 }] }], week: { 1: 'r1' } });
  assert.equal(jobs.hashPlan(plan), jobs.hashPlan(same));
  assert.notEqual(jobs.hashPlan(plan), jobs.hashPlan(moved));
});

test('a job whose result cannot be saved does not stop the server or the next job', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const uid = 'u-unsaved';
  writeState(DIR, uid, sampleState());
  jobs.enqueue(uid, { kind: 'review' });
  const blocked = path.join(DIR, 'coach', uid + '.json.tmp');
  fs.mkdirSync(blocked);                                  // makes saving this member's result fail
  for (const end = Date.now() + 15000; logged.mock.callCount() < 2 && Date.now() < end;) await new Promise(r => setTimeout(r, 25));
  assert.equal(logged.mock.callCount(), 2);
  fs.rmdirSync(blocked);
  jobs.enqueue(uid, { kind: 'review' });                  // not refused as still busy
  await settle(uid);
  assert.equal(lastOutcome(uid).outcome, 'ready');
});

test('a provider that exits without reading its input is an ordinary result', async () => {
  const r = await run(process.execPath, ['-e', 'process.exit(3)'], { stdin: 'x'.repeat(2_000_000), asCoach: false });
  assert.equal(r.code, 3);
});
