/* What the phone app needs from the server, against the real server process. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signedSession, testMutationId, testUsers } from './coaching-helpers.mjs';
import { boot, freePort, launch, login, ORIGIN, phone, register } from './server-helpers.mjs';

const keyHash = label => `android:apk-key-hash:${crypto.createHash('sha256').update(label).digest('base64url')}`;
const ANDROID = keyHash('release key');
const ANDROID_2 = keyHash('debug key');
const FINGERPRINT = Array(32).fill('AB').join(':');
const FINGERPRINT_2 = Array(32).fill('0F').join(':');
const APPLE_FILE = '/.well-known/apple-app-site-association';
const ANDROID_FILE = '/.well-known/assetlinks.json';

async function refusesToStart(t, env) {
  const { child, exited } = launch(await freePort(), env);
  const timer = setTimeout(() => child.kill(), 10_000);
  t.after(() => { clearTimeout(timer); child.kill(); });
  const { code, output } = await exited;
  assert.equal(code, 1, `the server should have refused to start\n${output}`);
  return output;
}

test('a listed Android app can create a passkey and sign in, next to the website', async t => {
  const call = await boot(t, { APP_ORIGINS: `${ANDROID}, ${ANDROID_2}` });
  for (const origin of [ANDROID, ANDROID_2, ORIGIN]) {
    const device = phone();
    const created = await register(call, device, origin);
    assert.equal(created.status, 200, JSON.stringify(created.data));
    assert.match(created.setCookie, /^gymsid=/);
    const signedIn = await login(call, device, origin);
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.data));
    assert.equal(signedIn.data.user.id, created.data.user.id);
  }
});

test('an app that is not listed is refused for both creating a passkey and signing in', async t => {
  const call = await boot(t, { APP_ORIGINS: ANDROID });
  const device = phone();
  for (const origin of [ANDROID_2, 'https://evil.example']) {
    const refused = await register(call, device, origin);
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /origin/);
    assert.equal(refused.setCookie, '');
  }
  assert.equal((await register(call, device, ANDROID)).status, 200);
  for (const origin of [ANDROID_2, 'https://evil.example']) {
    const refused = await login(call, device, origin);
    assert.equal(refused.status, 400);
    assert.match(refused.data.error, /origin/);
    assert.equal(refused.setCookie, '');
  }
});

test('without APP_ORIGINS only the website can use passkeys', async t => {
  const call = await boot(t);
  const device = phone();
  assert.equal((await register(call, device, ANDROID)).status, 400);
  assert.equal((await register(call, device, ORIGIN)).status, 200);
  assert.equal((await login(call, device, ANDROID)).status, 400);
  assert.equal((await login(call, device, ORIGIN)).status, 200);
});

test('APP_ORIGINS never loosens the origin check on coaching changes', async t => {
  const call = await boot(t, { APP_ORIGINS: ANDROID, TRAINER_UIDS: testUsers.trainerA.id });
  const cookie = signedSession(testUsers.trainerA, { expiresAt: Date.now() + 60_000 });
  const save = origin => call('/api/coaching/profile', { method: 'PUT', origin, cookie, body: {
    mutationId: testMutationId('native profile'), expectedVersion: 0, displayName: 'Coach', businessTimeZone: 'UTC'
  } });
  const refused = await save(ANDROID);
  assert.equal(refused.status, 403);
  assert.equal(refused.data.error.code, 'ORIGIN_FORBIDDEN');
  assert.equal((await save(ORIGIN)).status, 200);
});

test('the server refuses to start with a malformed APP_ORIGINS entry and names it', async t => {
  const hash = ANDROID.split(':').at(-1);
  for (const bad of ['https://evil.example', '*', hash, `android:apk-key-hash:${hash}=`, `android:apk-key-hash:${hash.slice(1)}`, `ios:bundle-id:${hash}`]) {
    const output = await refusesToStart(t, { APP_ORIGINS: `${ANDROID},${bad}` });
    assert.ok(output.includes(`Invalid APP_ORIGINS entry: ${bad}`), output);
  }
});

test('the app association files do not exist until they are set up', async t => {
  const call = await boot(t);
  assert.equal((await call(APPLE_FILE)).status, 404);
  assert.equal((await call(ANDROID_FILE)).status, 404);
});

test('half an Android setup serves nothing', async t => {
  const packageOnly = await boot(t, { ANDROID_PACKAGE: 'com.transforma.mobile' });
  assert.equal((await packageOnly(ANDROID_FILE)).status, 404);
  const certificateOnly = await boot(t, { ANDROID_CERT_SHA256: FINGERPRINT });
  assert.equal((await certificateOnly(ANDROID_FILE)).status, 404);
});

test('the association files name exactly the configured apps', async t => {
  const call = await boot(t, {
    IOS_APP_IDS: 'ABCDE12345.com.transforma.mobile, ABCDE12345.com.transforma.mobile.dev',
    ANDROID_PACKAGE: 'com.transforma.mobile',
    ANDROID_CERT_SHA256: `${FINGERPRINT}, ${FINGERPRINT_2.toLowerCase()}`
  });
  const apple = await call(APPLE_FILE);
  assert.equal(apple.status, 200);
  assert.equal(apple.type, 'application/json');
  assert.deepEqual(apple.data, { webcredentials: { apps: ['ABCDE12345.com.transforma.mobile', 'ABCDE12345.com.transforma.mobile.dev'] } });
  const android = await call(ANDROID_FILE);
  assert.equal(android.status, 200);
  assert.equal(android.type, 'application/json');
  assert.deepEqual(android.data, [{
    relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
    target: { namespace: 'android_app', package_name: 'com.transforma.mobile', sha256_cert_fingerprints: [FINGERPRINT, FINGERPRINT_2] }
  }]);
});

test('the server refuses to start with malformed app association settings', async t => {
  for (const [name, bad] of [
    ['IOS_APP_IDS', 'com.transforma.mobile'],
    ['ANDROID_PACKAGE', 'transforma'],
    ['ANDROID_CERT_SHA256', FINGERPRINT.replaceAll(':', '')]
  ]) {
    const output = await refusesToStart(t, { [name]: bad });
    assert.ok(output.includes(`Invalid ${name} entry: ${bad}`), output);
  }
});
