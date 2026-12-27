/* Notifications go only to the push services of Apple, Google, Mozilla and Microsoft. */
import test from 'node:test';
import assert from 'node:assert/strict';
import url from 'node:url';
import { testUsers } from './coaching-helpers.mjs';
import { boot, subscribed, subscription, until } from './push-server.mjs';

const KNOWN = [
  'https://web.push.apple.com/QGk3',
  'https://fcm.googleapis.com/fcm/send/abc:def',
  'https://fcm.googleapis.com/wp/abc',
  'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
  'https://push.services.mozilla.com/wpush/v2/gAAA',
  'https://wns2-by3p.notify.windows.com/w/?token=BQYA%2f%3d',
  'https://notify.windows.com/w/?token=BQYA'
];
const SAME_ADDRESS = [                                   // other spellings of a known address
  ['HTTPS://FCM.GoogleAPIs.com/wp/Abc', 'https://fcm.googleapis.com/wp/Abc'],
  ['https://fcm.googleapis.com:443/wp/abc', 'https://fcm.googleapis.com/wp/abc'],
  ['https://fcm.googleapis.com\\@example.com/', 'https://fcm.googleapis.com/@example.com/']
];
const UNKNOWN = [
  // not https, a name or password, another port
  'http://fcm.googleapis.com/wp/abc', 'ftp://fcm.googleapis.com/wp/abc',
  'https://user@fcm.googleapis.com/wp/abc', 'https://:pass@fcm.googleapis.com/wp/abc',
  'https://fcm.googleapis.com:8443/wp/abc', 'https://fcm.googleapis.com:80/wp/abc',
  // the known name is somewhere else in the address
  'https://fcm.googleapis.com@example.com/', 'https://example.com/fcm.googleapis.com', 'https://example.com/?https://fcm.googleapis.com/',
  'https://example.com#.push.apple.com', 'https://example.com\\.push.apple.com',
  // names that look like a known one
  'https://fcm.googleapis.com.example.com/', 'https://web.push.apple.com.example.com/', 'https://notify.windows.com.example.com/',
  'https://otherpush.apple.com/', 'https://webpush.apple.com/', 'https://othernotify.windows.com/', 'https://other-push.services.mozilla.com/',
  'https://otherfcm.googleapis.com/', 'https://fcm-googleapis.com/', 'https://fcmXgoogleapis.com/', 'https://fcm.googleapis.co/',
  'https://fcm.googleаpis.com/',                         // a Cyrillic а
  // other names of the same companies
  'https://storage.googleapis.com/', 'https://googleapis.com/', 'https://a.fcm.googleapis.com/', 'https://push.apple.com/', 'https://apple.com/',
  'https://services.mozilla.com/', 'https://windows.com/',
  // a dot at the end, or an empty part
  'https://fcm.googleapis.com./wp/abc', 'https://web.push.apple.com./abc', 'https://.push.apple.com/', 'https://a..push.apple.com/', 'https://.notify.windows.com/',
  // numbers and short names
  'https://127.0.0.1/', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'https://localhost/',
  // not an address
  '', 'fcm.googleapis.com/wp/abc', '//fcm.googleapis.com/wp/abc', 'https://', 'not an address', 1, true, null, undefined, {}, ['https://fcm.googleapis.com/wp/abc']
];

test('only the addresses of the four push services are known', async () => {
  const { pushAddress } = await import('../push-services.js');
  for (const address of KNOWN) assert.equal(pushAddress(address), address);
  for (const [spelling, address] of SAME_ADDRESS) assert.equal(pushAddress(spelling), address);
  for (const address of UNKNOWN) assert.equal(pushAddress(address), null, `${JSON.stringify(address)} must not be known`);
});

test('the push library reads the same host out of every known address', async () => {
  const { pushAddress } = await import('../push-services.js');
  for (const raw of [...KNOWN, ...SAME_ADDRESS.map(([spelling]) => spelling)]) {
    const address = pushAddress(raw);
    // eslint-disable-next-line n/no-deprecated-api -- web-push uses this older parser
    const { hostname, port } = url.parse(address);
    assert.deepEqual([hostname, port], [new URL(address).hostname, null], raw);
  }
});

test('turning notifications on is refused for an unknown push service', async t => {
  const user = testUsers.clientA;
  const server = await boot(t, []);
  const subscribe = endpoint => server.request('/api/push/subscribe', user, { subscription: subscription(endpoint) });
  for (const endpoint of ['https://127.0.0.1:9/private', 'https://fcm.googleapis.com.example.com/private', 'http://fcm.googleapis.com/private', ['https://fcm.googleapis.com/private']]) {
    const { status, body } = await subscribe(endpoint);
    assert.deepEqual([status, body.code], [422, 'PUSH_SERVICE_NOT_SUPPORTED'], String(endpoint));
  }
  assert.deepEqual(server.db().subs, []);
  assert.doesNotMatch(server.errors, /private/);

  assert.equal((await subscribe('https://web.push.apple.com/mine')).status, 200);
  assert.equal(await server.call('/api/push/test', user, {}), 200);
  assert.deepEqual([server.sentTo, server.pushed], [['web.push.apple.com'], ['mine']]);
});

test('a stored address of an unknown push service is skipped and kept', async t => {
  const user = testUsers.clientA;
  const stored = ['https://127.0.0.1:9/private', 'https://fcm.googleapis.com.example.com/private', 'https://fcm.googleapis.com/x/../known', 'https://web.push.apple.com/known']
    .map(endpoint => subscribed(user, endpoint));
  const server = await boot(t, stored);
  for (let i = 0; i < 2; i++) assert.equal(await server.call('/api/push/test', user, {}), 200);
  assert.deepEqual([...new Set(server.sentTo)].sort(), ['fcm.googleapis.com', 'web.push.apple.com']);
  assert.deepEqual(server.pushed, Array(4).fill('known'));   // the checked address, not the stored spelling
  assert.deepEqual(server.db().subs, stored);
  assert.deepEqual(server.errors.trim().split('\n'), ['push: stored addresses skipped, not of a known push service: 2']);
});

test('a redirect is not followed', async t => {
  const user = testUsers.clientA;
  for (const status of [302, 307, 308]) {
    const server = await boot(t, [subscribed(user)], { status, headers: { location: 'https://web.push.apple.com/second' } });
    assert.equal(await server.call('/api/push/test', user, {}), 200);
    assert.deepEqual(server.pushed, [user.id]);
    assert.match(server.errors, new RegExp(`^push send failed ${user.id} ${status} `, 'm'));
  }
});

test('a push service that does not finish its answer is given up on', async t => {
  const user = testUsers.clientA;
  const started = res => { res.writeHead(201, { 'content-length': 100 }); res.write('x'); };
  const answers = {
    silent: () => {},
    'cut off': res => { started(res); setTimeout(() => res.socket.end(), 20); },
    slow: res => { started(res); const drip = setInterval(() => res.write('x'), 50); res.on('close', () => clearInterval(drip)); }
  };
  await Promise.all(Object.entries(answers).map(async ([name, answer]) => {
    const server = await boot(t, [subscribed(user)], { answer });
    assert.equal(await server.call('/api/push/test', user, {}).catch(e => e.name), 200, name);
    assert.match(server.errors, /^push send failed client-a /m, name);
    if (name === 'silent') await until(() => server.openPushes === 0, 'the connection to close');
    await server.healthy();
  }));
});
