/* X-Transforma-Person: a request says whose page it comes from; the server answers 409 when somebody
   else is signed in. docs/SYNC.md. Every route is asked, from the table of the running server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sampleState } from './helpers.mjs';
import { newOp, startServer, workout } from './state-helpers.mjs';

// The server prints its own route table, so a new route is in these tests without anybody adding it.
const PRINT = 'data:text/javascript,' + encodeURIComponent(`import { registerHooks } from 'node:module';
  registerHooks({ load(url, context, next) {
    const file = next(url, context);
    return url.endsWith('/api/server.js') ? { ...file, source: file.source + '\\nconsole.log("ROUTES " + JSON.stringify(Object.keys(routes)));' } : file;
  } });`);
// Nothing here may reach a real AI provider.
const env = { NODE_OPTIONS: `--import=${PRINT}`, COACH_CODEX_BIN: '/nonexistent/codex' };
// They do not use the sign-in. A new route does not belong here unless it is for signing in, or the same for everybody.
const OPEN = ['GET /api/health', 'GET /api/config', 'GET /api/ready-plans', 'POST /api/register/options', 'POST /api/register/verify',
  'POST /api/login/options', 'POST /api/login/verify', 'POST /api/admin/login'];
// These send or store something for the Coach, and need the header.
const COACH = ['POST /api/coach/plan', 'POST /api/coach/review', 'POST /api/coach/pending/resolve'];
const ORIGIN = { origin: 'http://localhost:8080' };
const REFUSED = { error: 'this belongs to another account', code: 'OTHER_ACCOUNT' };

const person = id => ({ ...ORIGIN, 'X-Transforma-Person': id });
const routesOf = s => JSON.parse(s.log.match(/^ROUTES (.*)$/m)[1]);
const ask = (s, key, cookie, headers, body) => {
  const [method, route] = key.split(' ');
  return s.call(null, method, method === 'GET' ? undefined : body, route, cookie, headers);
};
// Fields that make as many routes as possible do something.
const eager = () => ({
  op: newOp(), owner: 'ben', base: null, state: { workouts: [workout('sent')] }, mutationId: crypto.randomUUID(),
  id: 'ana', disabled: true, trainer: true, note: 'x', enabled: false, active: true, name: 'Leg day', seconds: 600,
  subscription: { endpoint: 'https://127.0.0.1:1/x', keys: { p256dh: 'x', auth: 'x' } }, endpoint: 'https://127.0.0.1:1/x'
});
// All that is kept: every file but the one SQLite shares between processes.
const kept = s => Object.fromEntries(fs.readdirSync(s.dir, { recursive: true }).map(String).sort()
  .filter(name => !name.endsWith('-shm') && fs.statSync(path.join(s.dir, name)).isFile())
  .map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(s.dir, name))).digest('hex')]));

test('409 on every route when the header names somebody else, and nothing is read, stored or started', async t => {
  const s = await startServer(t, { env });
  fs.writeFileSync(path.join(s.dir, 'coach.json'), JSON.stringify({ enabled: true, provider: 'fixture' }));
  await s.restart();
  assert.equal((await s.save('ben', null, sampleState())).status, 200);
  const routes = routesOf(s), checked = routes.filter(key => !OPEN.includes(key));
  assert.deepEqual(OPEN.filter(key => !routes.includes(key)), []);
  for (const key of ['GET /api/me', 'POST /api/logout', 'PUT /api/data', 'POST /api/coach/plan', 'GET /api/admin/users', 'GET /api/coaching/bootstrap']) assert.ok(checked.includes(key), key);

  const before = kept(s), log = s.log;
  // `boss` may do everything an admin may, `ben` has a profile and a Coach.
  for (const key of checked) for (const user of ['ben', 'boss']) {
    const { status, headers, ...body } = await ask(s, key, s.cookie(user), person('ana'), eager());
    assert.deepEqual([key, user, status, body, headers.get('set-cookie')], [key, user, 409, REFUSED, null]);
    assert.ok(![...headers].flat().some(text => /\b(ben|boss)\b/.test(text)), `${key} names somebody`);
  }
  assert.deepEqual(kept(s), before);
  assert.equal(s.log, log);

  // Nor in memory: nobody is seen training, no Coach job runs, and both are still signed in.
  const { users } = await s.call('boss', 'GET', undefined, '/api/admin/users');
  assert.deepEqual(users.map(u => [u.id, u.live, u.disabled]), [['ana', null, false], ['ben', null, false], ['boss', null, false]]);
  assert.equal((await s.call('ben', 'GET', undefined, '/api/coach/status')).job, null);
  assert.equal((await s.call('ben', 'GET', undefined, '/api/me')).user.id, 'ben');

  // The same requests with the header of ben do all that.
  const own = key => ask(s, key, s.cookie('ben'), person('ben'), eager());
  assert.equal((await own('POST /api/activity')).status, 200);
  assert.ok((await s.call('boss', 'GET', undefined, '/api/admin/users')).users[1].live);
  assert.equal((await own('POST /api/coach/plan')).status, 202);
  assert.notDeepEqual(kept(s), before);
});

test('what is refused does not count towards a limit', async t => {
  const s = await startServer(t, { env });
  const limited = ['GET /api/data', 'PUT /api/data', 'PUT /api/data/merge', 'POST /api/coaching/invitations/preview'];
  for (const key of limited) for (let i = 0; i < 125; i++) assert.equal((await ask(s, key, s.cookie('ben'), person('ana'), eager())).status, 409);
  for (const key of limited) assert.notEqual((await ask(s, key, s.cookie('ben'), person('ben'), eager())).status, 429, key);
});

test('signing out needs the header of the person who is signed in, if there is one', async t => {
  const s = await startServer(t, { env });
  const cookie = s.cookie('ben'), out = (route, id) => s.call('ben', 'POST', {}, route, cookie, person(id));
  for (const route of ['/api/logout', '/api/logout/all']) {
    const refused = await out(route, 'ana');
    assert.deepEqual([refused.status, refused.headers.get('set-cookie')], [409, null]);
    assert.equal((await s.call('ben', 'GET', undefined, '/api/me')).status, 200);
  }
  for (const route of ['/api/logout', '/api/logout/all']) assert.match((await out(route, 'ben')).headers.get('set-cookie'), /^gymsid=;/);
  assert.equal((await s.call('ben', 'GET', undefined, '/api/me')).status, 401);
});

test('what sends or stores something for the Coach needs the header, reading and switching off do not', async t => {
  const s = await startServer(t, { env });
  fs.writeFileSync(path.join(s.dir, 'coach.json'), JSON.stringify({ enabled: true, provider: 'fixture' }));
  fs.mkdirSync(path.join(s.dir, 'coach'));
  const file = path.join(s.dir, 'coach', 'ben.json');
  fs.writeFileSync(file, JSON.stringify({ pending: { id: 'p', kind: 'create', bundle: { routines: [] }, expiresAt: Date.now() + 1e9 }, history: [] }));
  await s.restart();
  assert.equal((await s.save('ben', null, sampleState())).status, 200);
  // Every address of the Coach that changes something, so a new one is in here as well.
  const sending = routesOf(s).filter(key => /^(?!GET)\w+ \/api\/coach\//.test(key) && key !== 'POST /api/coach/forget');
  for (const key of COACH) assert.ok(sending.includes(key), key);
  assert.equal(sending.length, COACH.length);

  const before = kept(s), log = s.log;
  for (const key of COACH) for (const body of [{ intake: { goal: 'x' } }, { refine: 'x' }, { note: 'x' }, { accepted: ['plan'] }, { dismissed: true }, {}]) {
    const { status, headers, ...answer } = await ask(s, key, s.cookie('ben'), ORIGIN, body);
    assert.deepEqual([key, status, answer.code, Object.keys(answer).sort()], [key, 426, 'RELOAD', ['code', 'error']]);
  }
  assert.deepEqual(kept(s), before);
  assert.equal(s.log, log);
  const status = await ask(s, 'GET /api/coach/status', s.cookie('ben'), ORIGIN);
  assert.deepEqual([status.status, status.job, status.pending.id, status.cap.used], [200, null, 'p', 0]);
  assert.equal((await ask(s, 'GET /api/coach/disclosure', s.cookie('ben'), ORIGIN)).status, 200);
  // Signed out stays signed out.
  for (const key of COACH) assert.equal((await ask(s, key, null, ORIGIN, {})).status, 401);

  assert.equal((await ask(s, 'POST /api/coach/pending/resolve', s.cookie('ben'), person('ben'), { dismissed: true })).status, 200);
  assert.equal((await ask(s, 'POST /api/coach/review', s.cookie('ben'), person('ben'), {})).status, 202);
  assert.equal((await ask(s, 'POST /api/coach/forget', s.cookie('ben'), ORIGIN, {})).status, 200);
  assert.equal(fs.existsSync(file), false);
});

test('without the header, with the own one, and signed out, every other route answers as before', async t => {
  // One server each, because the requests change things. Signing out everywhere comes last.
  const run = async (user, headers) => {
    const s = await startServer(t, { env }), last = 'POST /api/logout/all', answers = {};
    const cookie = user && s.cookie(user);
    for (const key of [...routesOf(s).filter(key => key !== last), last]) {
      const { status, headers: sent, error, code } = await ask(s, key, cookie, headers, eager());
      answers[key] = { status, error, code, signsOut: /^gymsid=;/.test(sent.get('set-cookie')) };
    }
    return answers;
  };
  const [plain, own, out, outWith, expired] = await Promise.all([
    run('ben', ORIGIN), run('ben', person('ben')), run(null, ORIGIN), run(null, person('ana')), run('nobody', person('ana'))
  ]);
  for (const key of COACH) {
    assert.deepEqual([key, plain[key].status, plain[key].code, own[key].status], [key, 426, 'RELOAD', 503]);
    delete plain[key]; delete own[key];
  }
  assert.deepEqual(own, plain);
  assert.deepEqual(outWith, out);
  assert.deepEqual(expired, out);
  assert.equal(plain['GET /api/me'].status, 200);
  assert.equal(out['GET /api/me'].status, 401);
  assert.ok(![...Object.values(plain), ...Object.values(out)].some(answer => answer.error === REFUSED.error && answer.status === 409));
});

test('signing in ignores the header', async t => {
  const s = await startServer(t, { env });
  for (const key of OPEN) {
    const plain = await ask(s, key, s.cookie('ben'), ORIGIN, eager()), other = await ask(s, key, s.cookie('ben'), person('ana'), eager());
    assert.deepEqual([key, other.status, other.error], [key, plain.status, plain.error]);
    assert.notEqual(other.status, 409, key);
  }
});

test('an odd header is another person and never a failure', async t => {
  const s = await startServer(t, { env }), log = s.log;
  for (const odd of ['', ' ', 'BEN', 'ben, ben', 'ben;', '"ben"', 'b\u00e9n', '\u00ff\u00fe', '__proto__', 'ben%00', '../ben', 'x'.repeat(10_000)]) {
    const { status, code } = await s.call('ben', 'GET', undefined, '/api/me', s.cookie('ben'), person(odd));
    assert.deepEqual([odd.slice(0, 20), status, code], [odd.slice(0, 20), 409, 'OTHER_ACCOUNT']);
    assert.equal((await s.call(null, 'GET', undefined, '/api/me', null, person(odd))).status, 401);
  }
  assert.equal(s.log, log);
});

test('a large save is refused with an answer, not with a broken connection', async t => {
  const s = await startServer(t, { env });
  const state = { workouts: [workout('w', 60, { note: 'x'.repeat(5_500_000) })] };
  for (let i = 0; i < 5; i++) {
    const answer = await s.call('ben', 'PUT', { op: newOp(), owner: 'ben', base: null, state }, '/api/data/merge', s.cookie('ben'), person('ana'));
    assert.deepEqual([answer.status, answer.code], [409, 'OTHER_ACCOUNT']);
    assert.equal((await s.get('ben')).status, 200);
  }
});

test('the password sign-in of the admin page is not checked, a personal one beside it is', async t => {
  const s = await startServer(t, { env: { ...env, ADMIN_USERNAME: 'operator', ADMIN_PASSWORD: 'correct horse' } });
  const login = await s.call(null, 'POST', { username: 'operator', password: 'correct horse' }, '/api/admin/login', null, person('ana'));
  const admin = login.headers.get('set-cookie').split(';')[0];
  const users = cookie => s.call(null, 'GET', undefined, '/api/admin/users', cookie, person('ana'));
  assert.equal((await users(admin)).status, 200);
  assert.equal((await users(`${admin}; ${s.cookie('ana')}`)).status, 200);
  assert.equal((await users(`${admin}; ${s.cookie('ben')}`)).status, 409);
});
