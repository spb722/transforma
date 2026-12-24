/* Admin login and trainer management, against the real server process. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempCoachingData, testMutationId, testUsers } from './coaching-helpers.mjs';

const API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'http://localhost:8080';
const LOGIN = { ADMIN_USERNAME: 'Operator', ADMIN_PASSWORD: 'correct horse' };

const freePort = () => new Promise(resolve => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

async function boot(t, env = {}, dir = tempCoachingData()) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: 'ignore',
    env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: dir, ORIGIN, ...env }
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const stop = async () => { child.kill(); await exited; };
  t.after(stop);
  const call = async (route, { cookie, body, method = body ? 'POST' : 'GET' } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'content-type': 'application/json', origin: ORIGIN, ...(cookie ? { cookie } : {}) }
    });
    return { status: res.status, setCookie: res.headers.get('set-cookie') || '', data: await res.json() };
  };
  for (let i = 0; ; i++) {
    try { await call('/api/health'); break; }
    catch (error) { if (i > 100) throw error; await new Promise(r => setTimeout(r, 50)); }
  }
  const login = async (username = LOGIN.ADMIN_USERNAME, password = LOGIN.ADMIN_PASSWORD) => {
    const res = await call('/api/admin/login', { body: { username, password } });
    return { ...res, cookie: res.setCookie.split(';')[0] };
  };
  return { dir, call, login, stop };
}

// The same cookie the server would hand out after a passkey sign-in (secret from the test data dir).
function memberCookie(user) {
  const payload = `${user.id}:${Date.now() + 60_000}:0`;
  return `gymsid=${payload}.${crypto.createHmac('sha256', 'c'.repeat(64)).update(payload).digest('base64url')}`;
}
const isTrainer = async (api, user) => (await api.call('/api/me', { cookie: memberCookie(user) })).data.user.capabilities.trainer;
const setTrainer = (api, cookie, user, trainer) => api.call('/api/admin/user/trainer', { cookie, body: { id: user.id, trainer } });

test('password login is off unless both settings are present', async t => {
  const api = await boot(t, { ADMIN_USERNAME: 'Operator' });
  assert.deepEqual((await api.call('/api/admin/session')).data, { admin: false, passwordLogin: false });
  assert.equal((await api.login('Operator', '')).status, 403);
  assert.equal((await api.call('/api/admin/users')).status, 401);
});

test('the right username and password open the admin API, and only that', async t => {
  const api = await boot(t, LOGIN);
  assert.equal((await api.login('Operator', 'wrong')).status, 401);
  assert.equal((await api.login('someone', LOGIN.ADMIN_PASSWORD)).status, 401);
  assert.equal((await api.call('/api/admin/login', { body: { username: { a: 1 }, password: ['x'] } })).status, 401);
  const admin = await api.login(' operator ');          // username ignores case and stray spaces
  assert.equal(admin.status, 200);
  assert.match(admin.setCookie, /Path=\/api\/admin;.*HttpOnly;.*SameSite=Strict/);
  assert.deepEqual((await api.call('/api/admin/session', { cookie: admin.cookie })).data, { admin: true, passwordLogin: true });
  assert.equal((await api.call('/api/admin/users', { cookie: admin.cookie })).data.users.length, 5);
  assert.equal((await api.call('/api/admin/invites/new', { cookie: admin.cookie, body: {} })).data.invite.createdBy, 'admin');
  // Not a member session, whichever cookie name it is sent under.
  assert.equal((await api.call('/api/me', { cookie: admin.cookie })).status, 401);
  assert.equal((await api.call('/api/me', { cookie: admin.cookie.replace('gymadmin', 'gymsid') })).status, 401);
  assert.match((await api.call('/api/admin/logout', { cookie: admin.cookie, body: {} })).setCookie, /gymadmin=;.*Max-Age=0/);
});

test('member and tampered cookies are never accepted as an admin session', async t => {
  const api = await boot(t, LOGIN);
  const { cookie } = await api.login();
  const member = memberCookie(testUsers.clientA);
  assert.equal((await api.call('/api/admin/users', { cookie: member })).status, 403);
  assert.equal((await api.call('/api/admin/users', { cookie: member.replace('gymsid', 'gymadmin') })).status, 401);
  assert.equal((await api.call('/api/admin/users', { cookie: cookie.slice(0, -3) + 'AAA' })).status, 401);
});

test('changing the password ends existing admin sessions', async t => {
  const first = await boot(t, LOGIN);
  const { cookie } = await first.login();
  await first.stop();
  const second = await boot(t, { ...LOGIN, ADMIN_PASSWORD: 'a new password' }, first.dir);
  assert.equal((await second.call('/api/admin/users', { cookie })).status, 401);
});

test('repeated guesses are cut off, even once the guess is right', async t => {
  const api = await boot(t, LOGIN);
  for (let i = 0; i < 10; i++) assert.equal((await api.login('Operator', 'guess' + i)).status, 401);
  assert.equal((await api.login()).status, 429);
});

test('an admin makes and removes a trainer without a restart, and it is remembered', async t => {
  const api = await boot(t, LOGIN);
  const { cookie } = await api.login();
  const user = testUsers.unlinked;
  assert.equal(await isTrainer(api, user), false);
  assert.equal((await setTrainer(api, memberCookie(user), user, true)).status, 403);
  assert.equal((await setTrainer(api, undefined, user, true)).status, 401);
  assert.equal((await setTrainer(api, cookie, { id: 'nobody' }, true)).status, 404);
  assert.equal((await setTrainer(api, cookie, user, 'yes')).status, 400);

  assert.equal((await setTrainer(api, cookie, user, true)).status, 200);
  assert.equal((await setTrainer(api, cookie, user, true)).status, 200);     // a double tap is harmless
  assert.equal(await isTrainer(api, user), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(api.dir, 'db.json'), 'utf8')).trainers, [user.id]);
  const row = (await api.call('/api/admin/users', { cookie })).data.users.find(u => u.id === user.id);
  assert.equal(row.trainer, true);
  assert.equal(row.clients, 0);

  await api.stop();
  const again = await boot(t, LOGIN, api.dir);
  assert.equal(await isTrainer(again, user), true);
  assert.equal((await setTrainer(again, (await again.login()).cookie, user, false)).status, 200);
  assert.equal(await isTrainer(again, user), false);
});

test('TRAINER_UIDS seeds the list once; afterwards the admin page decides', async t => {
  const env = { ...LOGIN, TRAINER_UIDS: `${testUsers.trainerA.id},${testUsers.trainerB.id}` };
  const first = await boot(t, env);
  assert.equal(await isTrainer(first, testUsers.trainerA), true);
  await setTrainer(first, (await first.login()).cookie, testUsers.trainerA, false);
  await first.stop();
  const second = await boot(t, env, first.dir);
  assert.equal(await isTrainer(second, testUsers.trainerA), false);
  assert.equal(await isTrainer(second, testUsers.trainerB), true);
});

test('a removed trainer loses client data and invitations at once; the client keeps coaching', async t => {
  const api = await boot(t, { ...LOGIN, TRAINER_UIDS: testUsers.trainerA.id });
  const admin = (await api.login()).cookie;
  const trainer = memberCookie(testUsers.trainerA), client = memberCookie(testUsers.clientA);
  const ok = async (route, options) => { const res = await api.call(route, options); assert.ok(res.status < 300, `${route}: ${JSON.stringify(res.data)}`); return res.data.data; };
  const invite = async key => (await ok('/api/coaching/invitations', { cookie: trainer, body: { mutationId: testMutationId(key), clientName: 'Rahul' } })).shareUrl.split('/').pop();
  await ok('/api/coaching/profile', { cookie: trainer, method: 'PUT', body: { mutationId: testMutationId('adm-profile'), expectedVersion: 0, displayName: 'Coach', businessTimeZone: 'UTC' } });
  const accepted = await ok('/api/coaching/invitations/accept', { cookie: client, body: { mutationId: testMutationId('adm-accept'), token: await invite('adm-inv-1'), consentVersion: 1, confirmSharing: true } });
  const pending = await invite('adm-inv-2');
  const list = async () => (await ok('/api/coaching/invitations', { cookie: trainer })).items;
  const open = (await list()).find(item => item.state === 'pending');
  await ok('/api/coaching/invitations/name', { cookie: trainer, body: { mutationId: testMutationId('adm-name'), invitationId: open.id, clientName: 'Priya' } });
  assert.equal((await list()).find(item => item.id === open.id).clientName, 'Priya');
  const workspace = `/api/coaching/workspace?relationshipId=${accepted.id}`;
  const publish = key => ({ cookie: trainer, body: { mutationId: testMutationId(key), relationshipId: accepted.id, kind: 'diet', expectedVersion: 0, content: { name: 'Diet', meals: [] } } });
  await ok(workspace, { cookie: trainer });
  assert.equal((await api.call('/api/admin/users', { cookie: admin })).data.users.find(u => u.id === testUsers.trainerA.id).clients, 1);

  await setTrainer(api, admin, testUsers.trainerA, false);
  for (const route of [workspace, `/api/coaching/history?relationshipId=${accepted.id}&from=2026-01-01&to=2026-02-01`, `/api/coaching/progress?relationshipId=${accepted.id}&weeks=4`, `/api/coaching/fees?relationshipId=${accepted.id}`, `/api/coaching/contact?relationshipId=${accepted.id}`])
    assert.equal((await api.call(route, { cookie: trainer })).status, 404, route);
  assert.equal((await api.call('/api/coaching/plans/publish', publish('adm-pub'))).status, 403);
  assert.equal((await api.call('/api/coaching/plans/remove', publish('adm-rem'))).status, 403);
  assert.equal((await api.call('/api/coaching/invitations/preview', { body: { token: pending } })).status, 404);
  assert.equal((await api.call('/api/coaching/invitations/accept', { cookie: memberCookie(testUsers.clientB), body: { mutationId: testMutationId('adm-late'), token: pending, consentVersion: 1, confirmSharing: true } })).status, 404);
  await ok(workspace, { cookie: client });

  await setTrainer(api, admin, testUsers.trainerA, true);
  await ok(workspace, { cookie: trainer });
});
