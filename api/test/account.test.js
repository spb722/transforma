/* Deleting an account: nothing of the person stays, and nothing of anybody else is touched. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { accountService } from '../account.js';
import { openCoachingDb } from '../coaching/db.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { relationshipService } from '../coaching/relationships.js';
import { stateStore } from '../state/store.js';
import { identityAuthority, signedSession, tempCoachingData, testUsers } from './coaching-helpers.mjs';
import { boot, login, ORIGIN, phone, register } from './server-helpers.mjs';

const { trainerA, clientA, clientB } = testUsers;
const AT = '2026-09-01T00:00:00.000Z';
// Everything typed by or about somebody holds their word, so that a search finds what was left behind.
const word = id => `word-of-${id}`;

/* A trainer with two clients, and something in every table for each of them. */
function filled(t) {
  const dir = tempCoachingData(), db = JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));
  const people = [trainerA, clientA, clientB].map(user => user.id);
  Object.assign(db, {
    creds: people.map(userId => ({ id: `cred-${userId}`, userId })), subs: people.map(userId => ({ userId, endpoint: `https://push.example/${userId}` })),
    phones: people.map(userId => ({ userId, token: `token-${userId}` })), trainers: [trainerA.id], missedTold: { [trainerA.id]: '2026-09-01' },
    invites: people.map(usedBy => ({ code: `CODE-${people.indexOf(usedBy)}`, usedBy })),
    coachingAdmissions: people.map(createdUserId => ({ tokenHash: `hash-${people.indexOf(createdUserId)}`, createdUserId }))
  });
  const dbFile = path.join(dir, 'db.json'), save = () => fs.writeFileSync(dbFile, JSON.stringify(db));
  save();
  const store = openCoachingDb({ dataDir: dir, identities: identityAuthority() }), states = stateStore({ db: store.db, dataDir: dir });
  t.after(() => { states.close(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const put = (table, row) => store.db.prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row));
  const times = { created_at: AT, updated_at: AT }, T = trainerA.id;

  put('trainer_profiles', { user_id: T, display_name: word(T), business_time_zone: 'UTC', whatsapp_number: word(T), ...times });
  put('plan_templates', { id: 'template', trainer_id: T, kind: 'workout', name: word(T), content_json: '{}', ...times });
  put('invitations', { id: 'open', trainer_id: T, token_hash: 'open', created_at: AT, expires_at: AT, client_name: word(T) });
  for (const C of [clientA.id, clientB.id]) {
    const of = name => `${name}-of-${C === clientA.id ? 'one' : 'two'}`, rel = { relationship_id: of('rel') };
    put('client_relationships', { id: of('rel'), trainer_id: T, client_id: C, status: 'active', time_zone: 'UTC', consent_version: 1, consent_text_snapshot: 'I agree', consented_at: AT, started_at: AT });
    put('invitations', { id: of('invitation'), trainer_id: T, token_hash: of('hash'), created_at: AT, expires_at: AT, accepted_by: C, accepted_at: AT, client_name: word(C), ...rel });
    put('plan_assignments', { id: of('assignment'), kind: 'workout', source_template_id: 'template', current_revision_id: of('revision'), ...times, ...rel });
    put('plan_revisions', { id: of('revision'), assignment_id: of('assignment'), revision_number: 1, content_json: JSON.stringify({ name: word(C), days: [] }), published_by: T, published_at: AT });
    put('workout_occurrences', { id: of('occurrence'), assignment_id: of('assignment'), revision_id: of('revision'), recurrence_key: 'a', scheduled_date: '2026-09-02', original_date: '2026-09-02', prescription_json: JSON.stringify({ dayName: word(C) }), state: 'completed', ...times, ...rel });
    put('occurrence_events', { id: of('event'), occurrence_id: of('occurrence'), actor_id: T, type: 'moved', created_at: AT });
    put('assigned_sessions', { id: of('session'), occurrence_id: of('occurrence'), client_id: C, revision_id: of('revision'), state: 'finished', started_at: AT, client_finished_at: AT, received_at: AT, scheduled_date: '2026-09-02', time_zone: 'UTC', unit: 'kg',
      prescription_json: JSON.stringify({ dayName: word(C) }), actual_json: '{"entries":[]}', feedback_json: JSON.stringify({ note: word(C) }), ...rel });
    put('weekly_check_ins', { id: of('checkin'), week_start: '2026-08-31', adherence: 'all', notes: word(C), ...times, ...rel });
    put('check_in_responses', { id: of('response'), check_in_id: of('checkin'), text: `well done ${word(C)}`, reviewed_check_in_version: 1, ...times });
    put('fees', { id: of('fee'), amount_minor: 5000, currency: 'EUR', exponent: 2, period_start: '2026-09-01', period_end: '2026-09-30', due_date: '2026-09-05', time_zone: 'UTC', payment_url: `https://pay.example.com/${word(C)}`, payment_host: 'pay.example.com', created_by: T, ...times, ...rel });
    put('fee_events', { id: of('paid'), fee_id: of('fee'), type: 'corrected', actor_id: T, reason: word(C), created_at: AT });
    put('client_contact_preferences', { enabled: 1, whatsapp_number: word(C), updated_at: AT, ...rel });
    put('client_contact_confirmations', { id: of('contact'), trainer_id: T, scheduled_date: '2026-09-02', occurrence_id: of('occurrence'), workout_name: word(C), confirmed_at: AT, ...rel });
    put('own_details', { user_id: C, content_json: JSON.stringify({ injury: word(C) }), updated_at: AT });
    put('client_details', { content_json: JSON.stringify({ injury: word(C) }), filled_by: 'client', version: 1, updated_at: AT, ...rel });
    put('meal_marks', { date: '2026-09-01', meal_id: 'dinner', kind: 'other', note: word(C), items_json: JSON.stringify([{ note: word(C) }]), planned_json: '{}', at: AT, ...rel });
    put('meal_settings', { reminder: 1, ...rel });
    put('sync_receipts', { client_id: C, personal_state_received_at: AT });
    // What the trainer got back when they wrote to this client.
    put('mutation_receipts', { actor_id: T, mutation_id: of('reply'), operation: 'reply', request_hash: 'x', response_json: JSON.stringify({ id: of('response'), checkInId: of('checkin'), text: word(C) }), created_at: AT });
  }
  for (const id of people) {
    put('mutation_receipts', { actor_id: id, mutation_id: 'own', operation: 'x', request_hash: 'x', response_json: JSON.stringify({ text: word(id) }), created_at: AT });
    for (const n of [1, 2]) states.save(id, { state: { workouts: [{ id: `${id}-${n}`, d: '2026-09-01', start: n, end: n, name: word(id), entries: [] }], routines: [] }, base: states.load(id).rev, replace: true, op: `${id}-operation-${n}`, bodyHash: `${n}` });
    put('state_old_versions', { user_id: id, rev: `old-${id}` });
  }
  const accounts = accountService({ db, save, store, states, endCoaching: relationshipService(store, { beforeEnd: occurrenceService(store).endRelationship }).end });
  const rows = table => store.db.prepare(`SELECT * FROM ${table}`).all();
  const tables = store.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").pluck().all().filter(name => name !== 'schema_migrations');
  /* Where a text is still found: tables, the member file, and the bytes of every other file. */
  const where = text => [
    ...tables.filter(name => rows(name).some(row => Object.values(row).some(value => (Buffer.isBuffer(value) ? value.toString('latin1') : String(value)).includes(text)))),
    ...fs.readdirSync(dir, { recursive: true }).filter(name => fs.statSync(path.join(dir, name)).isFile()
      && (name.includes(text) || fs.readFileSync(path.join(dir, name)).includes(text)))
  ];
  return { dir, db, store, states, accounts, rows, tables, where };
}

test('every table is known here: a new one needs a decision about deleted accounts', t => {
  const { tables, rows } = filled(t);
  assert.deepEqual(tables, ['assigned_sessions', 'check_in_responses', 'client_contact_confirmations', 'client_contact_preferences', 'client_details', 'client_relationships', 'fee_events', 'fees',
    'invitations', 'meal_marks', 'meal_settings', 'mutation_receipts', 'occurrence_events', 'own_details', 'plan_assignments', 'plan_revisions', 'plan_templates', 'state_displaced', 'state_files', 'state_old_versions', 'state_ops',
    'state_versions', 'sync_receipts', 'trainer_profiles', 'weekly_check_ins', 'workout_occurrences'],
  'A table was added or removed. Decide in api/account.js what happens with it, fill it above, and correct this list and legal.js.');
  for (const table of tables) assert.ok(rows(table).length, `${table} is empty, so this test would not notice what stays in it`);
});

test('a client who deletes the account leaves nothing, payments included', t => {
  const { db, accounts, where, rows } = filled(t);
  accounts.remove(clientA.id);
  assert.deepEqual(where(word(clientA.id)), []);
  assert.deepEqual(where(clientA.id), []);
  assert.deepEqual(where(clientA.name), []);
  assert.deepEqual(where('-of-one').filter(name => !name.includes('sqlite')), []);
  for (const table of ['fees', 'fee_events', 'client_relationships']) assert.equal(rows(table).length, 1, `${table}: only the other client's`);
  assert.equal(db.invites.find(invite => invite.code === 'CODE-1').usedBy, 'deleted', 'the code cannot be used again');
});

test('the others keep everything when a client deletes the account', t => {
  const { db, accounts, rows, states } = filled(t);
  const others = () => ({
    rows: ['assigned_sessions', 'plan_revisions', 'weekly_check_ins', 'meal_marks', 'meal_settings', 'check_in_responses', 'fees', 'client_contact_preferences', 'plan_templates', 'trainer_profiles']
      .map(table => rows(table).filter(row => !JSON.stringify(row).includes('-of-one'))),
    states: [trainerA.id, clientB.id].map(id => states.load(id)), users: db.users.filter(user => user.id !== clientA.id), creds: db.creds.filter(cred => cred.userId !== clientA.id)
  });
  const before = others();
  accounts.remove(clientA.id);
  assert.deepEqual(others(), before);
  assert.deepEqual(db.trainers, [trainerA.id]);
  assert.equal(rows('client_relationships').find(row => row.id === 'rel-of-two').status, 'active');
});

test('a trainer who deletes the account is gone, and the clients keep what is theirs', t => {
  const { db, accounts, where, rows, states } = filled(t);
  accounts.remove(trainerA.id);
  assert.deepEqual(where(word(trainerA.id)), []);
  assert.deepEqual(where(trainerA.id), []);
  assert.deepEqual(where(trainerA.name), []);
  assert.deepEqual(db.trainers, []);
  assert.deepEqual(db.missedTold, {});
  for (const row of rows('client_relationships')) assert.equal(row.status, 'ended');
  for (const table of ['assigned_sessions', 'plan_revisions', 'weekly_check_ins', 'check_in_responses', 'fees', 'meal_marks']) assert.equal(rows(table).length, 2, table);
  assert.ok(states.load(clientA.id).state.workouts.some(workout => workout.id === 'session-of-one'), 'the workout from the trainer is still in the history');
});

test('nothing of the coaching is left when all of them are gone, whoever goes first', t => {
  for (const order of [[clientA.id, clientB.id, trainerA.id], [trainerA.id, clientA.id, clientB.id]]) {
    const { accounts, rows } = filled(t);
    for (const id of order) accounts.remove(id);
    for (const table of ['fees', 'fee_events', 'client_relationships', 'mutation_receipts', 'state_files', 'state_versions']) assert.equal(rows(table).length, 0, table);
  }
});

test('deleting that stopped halfway can be repeated', t => {
  const { db, accounts, where, states } = filled(t);
  const { purge } = states;
  states.purge = () => { throw new Error('busy'); };
  assert.throws(() => accounts.remove(clientA.id), /busy/);
  assert.ok(db.users.some(user => user.id === clientA.id), 'still able to sign in');
  states.purge = purge;
  accounts.remove(clientA.id);
  assert.deepEqual(where(clientA.id), []);
});

test('notes about missed workouts go on in the same object, which their service holds', t => {
  const { db, accounts } = filled(t), held = db.missedTold;
  accounts.remove(trainerA.id);
  assert.equal(db.missedTold, held);
  assert.deepEqual(held, {});
});

test('when the member file cannot be saved, they are still a member and can try again', t => {
  const { db, dir, accounts, where } = filled(t), before = structuredClone(db);
  fs.renameSync(path.join(dir, 'db.json'), path.join(dir, 'aside')); fs.mkdirSync(path.join(dir, 'db.json'));      // cannot be written now
  assert.throws(() => accounts.remove(trainerA.id), /EISDIR/);
  assert.equal(db.missedTold[trainerA.id], before.missedTold[trainerA.id]);
  assert.throws(() => accounts.remove(clientA.id), /EISDIR/);
  assert.deepEqual(db, before);
  fs.rmdirSync(path.join(dir, 'db.json')); fs.rmSync(path.join(dir, 'aside'));
  accounts.remove(clientA.id);
  assert.deepEqual(where(clientA.id), []);
});

test('unsent workouts of somebody else who used the same browser are not deleted', t => {
  const { states, accounts } = filled(t), [A, B] = [clientA.id, clientB.id];
  const w = id => ({ id, d: '2026-09-03', start: 1, end: 2, name: id, entries: [{ id: 'bench', sets: [{ w: 60, r: 5, done: true }] }] });
  // Sent while the client was signed in, but its version shows that it is of the other.
  states.keepOldPage(A, 'cookie', { workouts: [w('unsent-1')], routines: [], _rev: states.load(B).rev });
  // Kept for the other, with one workout of the client and one that is in no profile.
  states.keepOldPage(B, 'cookie2', { workouts: [states.load(A).state.workouts[0], w('unsent-2')], routines: [] });
  states.keepOldPage(A, 'cookie3', { workouts: [w('own-unsent')], routines: [], _rev: states.load(A).rev });
  assert.equal(states.oldPages().length, 3);
  accounts.remove(A);
  const left = states.oldPages().map(copy => [copy.user, copy.content.workouts.at(-1).id]).sort();
  assert.deepEqual(left, [[B, 'unsent-1'], [B, 'unsent-2']]);
});

/* ---------- from the outside ---------- */
test('nothing of a client is left in answers that were kept for their trainer', async t => {
  const dir = tempCoachingData(), expiresAt = Date.now() + 3600e3, admin = testUsers.unlinked;
  fs.writeFileSync(path.join(dir, 'coach.json'), JSON.stringify({ log: [{ at: AT, uid: clientA.id, kind: 'review', outcome: 'failed', detail: 'SECRET-detail' }, { at: AT, uid: clientB.id, kind: 'review', outcome: 'ready' }] }));
  const file = path.join(dir, 'db.json'), people = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...people, invites: [{ code: 'ABC', usedBy: clientA.id, note: 'SECRET-note' }] }));
  const call = await boot(t, { DATA_DIR: dir, TRAINER_UIDS: trainerA.id, ADMIN_UIDS: admin.id, COACHING_CURRENCIES: '{"INR":2}', COACHING_PAYMENT_HOSTS: 'pay.example.com' });
  const as = async (user, route, body, method) => {
    const { status, data } = await call(`/api/${route}`, { cookie: signedSession(user, { expiresAt }), method, body: { mutationId: crypto.randomUUID(), ...body } });
    assert.ok(status < 300, `${route}: ${status} ${JSON.stringify(data)}`);
    return data.data ?? data;
  };
  await as(trainerA, 'coaching/profile', { expectedVersion: 0, displayName: 'Coach', businessTimeZone: 'UTC', whatsAppNumber: '+4915100000001' }, 'PUT');
  const invitation = await as(trainerA, 'coaching/invitations', { clientName: 'SECRET-first' });
  const { id: relationshipId } = await as(clientA, 'coaching/invitations/accept', { token: invitation.token, consentVersion: 1, confirmSharing: true });
  await as(trainerA, 'coaching/invitations/name', { invitationId: invitation.id, clientName: 'SECRET-name' });
  await as(clientA, 'coaching/contact/preference', { relationshipId, expectedVersion: 0, enabled: true, whatsAppNumber: '+4915112345678' });
  await as(trainerA, 'coaching/contact/confirm', { relationshipId, expectedVersion: 1, confirmedSent: true, scheduledDate: '2026-12-28' });
  const checkIn = await as(clientA, 'coaching/check-ins', { relationshipId, expectedVersion: 0, weekStart: '2026-09-07', adherence: 'all', notes: 'SECRET-notes' }, 'PUT');
  await as(trainerA, 'coaching/check-ins/response', { checkInId: checkIn.id, expectedVersion: 0, reviewedCheckInVersion: 1, text: 'SECRET-reply' }, 'PUT');
  const everything = () => fs.readdirSync(dir, { recursive: true }).filter(name => fs.statSync(path.join(dir, name)).isFile())
    .map(name => fs.readFileSync(path.join(dir, name), 'latin1')).join('\n');
  assert.match(everything(), /4915112345678/);
  await as(admin, 'admin/user/delete', { id: clientA.id, name: clientA.name });
  assert.deepEqual([...new Set(everything().match(/SECRET-\w+|4915112345678/g) || [])], []);
  assert.ok(!everything().includes(clientA.id));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'coach.json'), 'utf8')).log.length, 2, 'the daily limit still counts the job');
});

const OPERATOR = { OPERATOR_NAME: 'Test <Operator>', OPERATOR_EMAIL: 'help@example.com' };
const confirm = async (call, cookie, device) => {
  const { data } = await call('/api/account/delete/options', { cookie, body: {} });
  return call('/api/account/delete', { cookie, body: { cid: data.cid, credential: device.get(data.options.challenge, ORIGIN) } });
};
const cookieOf = answer => answer.setCookie.split(';')[0];

test('a member deletes the account with their passkey, and is gone', async t => {
  const call = await boot(t), device = phone(), created = await register(call, device), cookie = cookieOf(created);
  const { status, setCookie } = await confirm(call, cookie, device);
  assert.equal(status, 200);
  assert.match(setCookie, /Max-Age=0/);
  assert.equal((await call('/api/me', { cookie })).status, 401);
  assert.equal((await call('/api/data', { cookie })).status, 401);
  assert.equal((await login(call, device)).status, 404);
});

test('nothing is deleted without the right passkey, or with an answer meant for signing in', async t => {
  const call = await boot(t), mine = phone(), other = phone(), cookie = cookieOf(await register(call, mine));
  await register(call, other);
  assert.equal((await call('/api/account/delete/options', { body: {} })).status, 401);
  assert.equal((await confirm(call, cookie, other)).status, 400);
  const { data } = await call('/api/login/options', { body: {} });
  assert.equal((await call('/api/account/delete', { cookie, body: { cid: data.cid, credential: mine.get(data.options.challenge, ORIGIN) } })).status, 400);
  // The other way round as well: a question about deleting signs nobody in.
  const { data: asked } = await call('/api/account/delete/options', { cookie, body: {} });
  assert.equal((await call('/api/login/verify', { body: { cid: asked.cid, credential: mine.get(asked.options.challenge, ORIGIN) } })).status, 400);
  assert.equal((await call('/api/me', { cookie })).status, 200);
  assert.equal((await login(call, mine)).status, 200);
});

test('what was on its way when the account was deleted is refused, and stores nothing', async t => {
  const dir = tempCoachingData(), call = await boot(t, { DATA_DIR: dir }), device = phone(), created = await register(call, device), cookie = cookieOf(created);
  const body = JSON.stringify({ token: 'late-token-of-a-phone-1234567890', lang: 'en' });
  const late = http.request({ port: call.port, host: '127.0.0.1', path: '/api/push/phone', method: 'POST', headers: { cookie, 'content-type': 'application/json', 'content-length': body.length } });
  const answer = new Promise((resolve, reject) => { late.on('response', res => { res.resume(); resolve(res.statusCode); }); late.on('error', reject); });
  await new Promise(sent => late.write(body.slice(0, 10), sent));
  await new Promise(done => setTimeout(done, 100));
  assert.equal((await confirm(call, cookie, device)).status, 200);
  late.end(body.slice(10));
  assert.equal(await answer, 401);
  const file = fs.readFileSync(path.join(dir, 'db.json'), 'utf8');
  assert.ok(!file.includes('late-token') && !file.includes(created.data.user.id));
});

test('an account that manages the server is not deleted', async t => {
  const call = await boot(t, { ADMIN_UIDS: clientA.id }), cookie = signedSession(clientA, { expiresAt: Date.now() + 60_000 });
  const { status, data } = await call('/api/account/delete/options', { cookie, body: {} });
  assert.deepEqual([status, data.code], [403, 'ADMIN_ACCOUNT']);
});

test('the admin page deletes an account for somebody without a passkey, only with the right name', async t => {
  const call = await boot(t, { ADMIN_UIDS: trainerA.id }), of = user => signedSession(user, { expiresAt: Date.now() + 60_000 }), cookie = of(trainerA);
  const ask = body => call('/api/admin/user/delete', { cookie, body });
  assert.equal((await call('/api/admin/user/delete', { cookie: of(clientB), body: { id: clientA.id, name: clientA.name } })).status, 403);
  assert.equal((await ask({ id: clientA.id, name: 'client a' })).status, 400);
  assert.equal((await ask({ id: trainerA.id, name: trainerA.name })).status, 400);
  assert.equal((await ask({ id: clientA.id, name: clientA.name })).status, 200);
  assert.equal((await call('/api/me', { cookie: of(clientA) })).status, 401);
  assert.equal((await call('/api/me', { cookie: of(clientB) })).status, 200);
});

test('without the name of whoever runs the server there are no terms, and the pages say so', async t => {
  const call = await boot(t), device = phone();
  assert.equal((await call('/api/config')).data.terms, undefined);
  assert.equal((await register(call, device, ORIGIN, { agreed: '2026-12-28' })).data.user.agreed, null);
  assert.match((await call('/privacy', { text: true })).data, /has not published this page/);
  assert.match((await call('/delete-account', { text: true })).data, /Delete my account/);
});

test('members agree at sign-up or later, and only to the version of now', async t => {
  const call = await boot(t, OPERATOR), version = (await call('/api/config')).data.terms;
  assert.match(version, /^\d{4}-\d\d-\d\d$/);
  assert.equal((await register(call, phone(), ORIGIN, { agreed: version })).data.user.agreed, version);
  // An app from before the terms sends nothing and still gets in.
  const old = await register(call, phone()), cookie = cookieOf(old);
  assert.deepEqual([old.status, old.data.user.agreed], [200, null]);
  assert.equal((await call('/api/agree', { cookie, body: { version: '2020-01-01' } })).data.code, 'TERMS_CHANGED');
  assert.equal((await call('/api/agree', { body: { version } })).status, 401);
  assert.equal((await call('/api/agree', { cookie, body: { version } })).data.user.agreed, version);
  assert.equal((await call('/api/me', { cookie })).data.user.agreed, version);
});

test('the pages name whoever runs the server, as text', async t => {
  const call = await boot(t, OPERATOR);
  for (const page of ['/privacy', '/terms']) {
    const { status, type, data } = await call(page, { text: true });
    assert.deepEqual([status, type], [200, 'text/html; charset=utf-8']);
    assert.match(data, /Test &#60;Operator&#62;/);
    assert.match(data, /mailto:help@example\.com/);
    assert.doesNotMatch(data, /<Operator>|undefined|\$\{/);
  }
  assert.match((await call('/privacy', { text: true })).data, /Your details[^<]*<\/b> stay with you until you press Send/);
  // Every page that names what is kept or shown also names the marked meals.
  for (const page of ['/privacy', '/terms', '/delete-account']) assert.match((await call(page, { text: true })).data, /meals you mark/, page);
  assert.ok((await call('/api/config')).data.terms > '2026-12-30', 'members are asked again');
});
