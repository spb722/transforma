import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { phoneService, readPhoneKey } from '../push-phones.js';
import { newsText, PHONE_WORDS, phoneWords } from '../phone-words.js';
import { tempCoachingData, testUsers } from './coaching-helpers.mjs';
import { boot, until } from './push-server.mjs';

const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = { type: 'service_account', project_id: 'gym-1', client_email: 'push@gym-1.example', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const token = name => `${name}:`.padEnd(40, 'x');
const answer = (status, body) => Response.json(body, { status });

function setup({ key = KEY, phones = [], reply = () => answer(200, {}) } = {}) {
  const f = { db: { phones }, saves: 0, asked: [], sent: [], time: Date.parse('2026-12-28T10:00:00Z') };
  f.phones = phoneService({ db: f.db, save: () => { f.saves++; }, key, now: () => f.time, fetch: async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') { f.asked.push(init.body.get('assertion')); return answer(200, { access_token: `pass-${f.asked.length}`, expires_in: 3600 }); }
    const { message } = JSON.parse(init.body);
    f.sent.push({ url, pass: init.headers.authorization, ...message });
    return reply(message);
  } });
  return f;
}

test('the message says that something changed, in the language of the app, and whom it is for', async () => {
  const f = setup();
  f.phones.add('ann', { token: token('a'), lang: 'de' }); f.phones.add('ann', { token: token('b'), lang: 'xx' }); f.phones.add('bob', { token: token('c') });
  await f.phones.send('ann', 'workout');
  assert.deepEqual(f.sent.map(one => [one.token, one.notification.title, one.notification.body]), [
    [token('a'), 'Von deinem Trainer', 'Dein Trainer hat dir ein Training geschickt.'], [token('b'), 'From your trainer', 'Your trainer sent you a workout.']]);
  assert.equal(f.sent[0].url, 'https://fcm.googleapis.com/v1/projects/gym-1/messages:send');
  assert.deepEqual(f.sent[0].data, { news: 'workout', to: 'ann' });
  assert.deepEqual(f.sent[0].android, { priority: 'HIGH', ttl: '259200s', notification: { channel_id: 'trainer', tag: 'workout' } });
});

test('each person who joins gets an alert of their own', async () => {
  const f = setup(); f.phones.add('tina', { token: token('t'), lang: 'es' });
  await f.phones.send('tina', 'joined', 'Ann joined your coaching.'); await f.phones.send('tina', 'joined', 'Bob joined your coaching.');
  assert.deepEqual(f.sent.map(one => [one.notification.title, one.notification.body]), [['Nuevo cliente', 'Ann joined your coaching.'], ['Nuevo cliente', 'Bob joined your coaching.']]);
  assert.notEqual(f.sent[0].android.notification.tag, f.sent[1].android.notification.tag);
});

test('the trainer reads who it is about, in their language, and a tap knows the client', async () => {
  const f = setup(), ann = { name: 'Ann', client: 'rel-1' }; f.phones.add('tina', { token: token('t'), lang: 'de' });
  await f.phones.send('tina', 'finished', { ...ann, workout: 'Push $& {done}', done: 11, target: 12 });
  await f.phones.send('tina', 'checkin', ann); await f.phones.send('tina', 'missed', { names: 'Ann (2), Ben (1)' });
  assert.deepEqual(f.sent.map(one => [one.notification.title, one.notification.body, one.android.notification.tag]), [
    ['Ann', 'Push $& {done} beendet, 11 von 12 Sätzen.', 'finished-rel-1'], ['Ann', 'Der Wochenbericht ist da.', 'checkin-rel-1'], ['Verpasste Trainings', 'Ann (2), Ben (1)', 'missed']]);
  assert.deepEqual(f.sent.map(one => one.data), [{ news: 'finished', to: 'tina', client: 'rel-1' }, { news: 'checkin', to: 'tina', client: 'rel-1' }, { news: 'missed', to: 'tina' }]);
});

test('every place in a text is filled, in every language', () => {
  for (const lang of Object.keys(PHONE_WORDS)) { const { body } = newsText(lang, 'finished', { name: 'Ann', client: 'r', workout: 'Push', done: 11, target: 12 }); for (const part of ['Push', '11', '12']) assert.ok(body.includes(part), lang); assert.ok(!/[{}]/.test(body), lang); }
});

test('every language has every text', () => {
  for (const [lang, words] of Object.entries(PHONE_WORDS)) { assert.deepEqual(Object.keys(words), Object.keys(PHONE_WORDS.en), lang); assert.ok(Object.values(words).every(Boolean), lang); }
});

test('the key signs for one hour, and one permission serves everybody until it runs out', async () => {
  const f = setup(); f.phones.add('ann', { token: token('a') }); f.phones.add('bob', { token: token('b') });
  await Promise.all([f.phones.send('ann', 'fee'), f.phones.send('bob', 'fee')]); await f.phones.send('ann', 'plan');
  assert.equal(f.asked.length, 1);
  const [head, claim, signature] = f.asked[0].split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(`${head}.${claim}`), pair.publicKey, Buffer.from(signature, 'base64url')));
  const said = JSON.parse(Buffer.from(claim, 'base64url'));
  assert.deepEqual([said.iss, said.scope, said.exp - said.iat], [KEY.client_email, 'https://www.googleapis.com/auth/firebase.messaging', 3600]);
  f.time += 56 * 60_000; await f.phones.send('ann', 'diet');
  assert.deepEqual([f.asked.length, f.sent.at(-1).pass], [2, 'Bearer pass-2']);
});

test('a phone belongs to the last person who signed in, and at most ten to one person', () => {
  const f = setup(); f.phones.add('ann', { token: token('a') }); f.phones.add('bob', { token: token('a') });
  assert.deepEqual(f.db.phones.map(phone => phone.userId), ['bob']);
  f.phones.remove('ann', token('a')); assert.equal(f.db.phones.length, 1, 'only the owner removes it');
  for (let i = 0; i < 12; i++) f.phones.add('ann', { token: token(`n${i}`) });
  assert.deepEqual(f.db.phones.filter(phone => phone.userId === 'ann').map(phone => phone.token), Array.from({ length: 10 }, (_, i) => token(`n${i + 2}`)));
  const { saves } = f; f.phones.add('ann', { token: token('n11') }); assert.equal(f.saves, saves, 'the same again writes nothing');
  f.phones.removeAll('ann'); assert.deepEqual(f.db.phones.map(phone => phone.userId), ['bob']);
});

test('what is not a token is refused', () => {
  const f = setup();
  for (const bad of [undefined, null, 7, {}, 'short', 'x'.repeat(4097), `${token('a')} b`, `${token('a')}\n`]) assert.equal(f.phones.add('ann', { token: bad }), false);
  assert.deepEqual(f.db.phones, []);
});

test('a phone that is gone is forgotten; any other trouble keeps it, and never throws', async () => {
  const replies = { [token('gone')]: answer(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), [token('busy')]: answer(503, { error: { status: 'UNAVAILABLE' } }), [token('wrong')]: answer(404, {}) };
  const f = setup({ reply: message => replies[message.token] ?? Promise.reject(new TypeError('fetch failed')) });
  for (const name of ['gone', 'busy', 'wrong', 'cut']) f.phones.add('ann', { token: token(name) });
  await f.phones.send('ann', 'plan');
  assert.deepEqual(f.db.phones.map(phone => phone.token), ['busy', 'wrong', 'cut'].map(token));
});

test('without a key nothing is sent; one that does not work is said, not printed, and changes nothing else', async t => {
  const f = setup({ key: null }); f.phones.add('ann', { token: token('a') }); await f.phones.send('ann', 'plan');
  assert.deepEqual([f.phones.on, f.asked, f.sent], [false, [], []]);
  assert.equal(readPhoneKey(''), null);
  const file = path.join(tempCoachingData(), 'key.json');
  const said = t.mock.method(console, 'error', () => {});
  assert.equal(readPhoneKey(file), null);
  fs.writeFileSync(file, JSON.stringify({ ...KEY, private_key: 'SECRET' })); assert.equal(readPhoneKey(file), null);
  assert.equal(said.mock.callCount(), 2); assert.ok(!JSON.stringify(said.mock.calls.map(call => call.arguments)).includes('SECRET'));
  fs.writeFileSync(file, JSON.stringify(KEY)); assert.equal(readPhoneKey(file).project_id, 'gym-1');
});

test('the real server: a phone is added, kept over sign-in of another person, and removed', async t => {
  const file = path.join(tempCoachingData(), 'key.json'); fs.writeFileSync(file, JSON.stringify(KEY));
  const server = await boot(t, [], { env: { FIREBASE_KEY_FILE: file } }), { clientA, clientB } = testUsers;
  assert.equal((await server.request('/api/config')).body.phoneNews, true);
  assert.equal(await server.call('/api/push/phone', null, { token: token('a') }), 401);
  assert.equal(await server.call('/api/push/phone', clientA, { token: 'no' }), 400);
  assert.equal(await server.call('/api/push/phone', clientA, { token: token('a'), lang: 'hi' }), 200);
  assert.deepEqual(server.db().phones.map(({ userId, lang }) => [userId, lang]), [[clientA.id, 'hi']]);
  assert.equal(await server.call('/api/push/phone', clientB, { token: token('a') }), 200);
  assert.equal(await server.call('/api/push/phone/remove', clientA, { token: token('a') }), 200);
  assert.deepEqual(server.db().phones.map(phone => phone.userId), [clientB.id]);
  assert.equal(await server.call('/api/logout/all', clientB, {}), 200);
  await until(() => !server.db().phones.length, 'the phones to go');
  await server.healthy();
});

test('the real server without a key is as before', async t => {
  const server = await boot(t, []);
  assert.equal('phoneNews' in (await server.request('/api/config')).body, false);
});

test('the reminders speak the language of the app, and English when they do not know it', () => {
  for (const [lang, words] of Object.entries(PHONE_WORDS)) { assert.equal(phoneWords(lang), words); for (const key of ['training', 'planned', 'restOver', 'nextSet']) assert.ok(words[key], `${lang}: ${key}`); }
  for (const lang of [undefined, null, 5, 'xx', 'constructor', ['de'], { toString: null }]) assert.equal(phoneWords(lang), PHONE_WORDS.en);
});
