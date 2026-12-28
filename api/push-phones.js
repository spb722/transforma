/* Notifications for the phone app, through Firebase (docs/NATIVE_APP.md). Without a key nothing is sent. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PHONE_WORDS } from './phone-words.js';

const SIGN_IN = 'https://oauth2.googleapis.com/token', SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const LIMIT_MS = 10_000, MOST = 10, HOUR = 3600;
const b64 = value => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

/** The key file from Firebase. One that cannot be used is said in the log; everything else goes on without it. */
export function readPhoneKey(file) {
  if (!file) return null;
  let key;
  try { key = JSON.parse(fs.readFileSync(file, 'utf8')); crypto.createPrivateKey(key.private_key); } catch { key = null; }
  if (!key?.client_email || !/^[a-z0-9-]+$/.test(key.project_id || '')) {
    console.error('phone push is off: FIREBASE_KEY_FILE is not a readable Firebase key file');
    return null;
  }
  return key;
}

/** db.phones: [{ userId, token, lang, created }]. One phone belongs to one person, the last who signed in there. */
export function phoneService({ db, save, key, fetch = globalThis.fetch, now = Date.now }) {
  db.phones ||= [];
  let access = null, asking = null;

  async function ask(url, init) {
    const res = await fetch(url, { method: 'POST', redirect: 'error', ...init, signal: AbortSignal.timeout(LIMIT_MS) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  // Google's permission to send lasts an hour, and one is enough for everybody.
  async function permission() {
    if (access && access.until > now()) return access.token;
    asking ||= (async () => {
      const at = Math.floor(now() / 1000);
      const claim = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: key.client_email, scope: SCOPE, aud: SIGN_IN, iat: at, exp: at + HOUR })}`;
      const assertion = `${claim}.${crypto.sign('sha256', Buffer.from(claim), key.private_key).toString('base64url')}`;
      const { status, body } = await ask(SIGN_IN, { body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
      if (status !== 200 || !body.access_token) throw new Error(`Google refused the key (${status})`);
      access = { token: body.access_token, until: now() + (Math.min(body.expires_in || 0, HOUR) - 300) * 1000 };
      return access.token;
    })().finally(() => { asking = null; });
    return asking;
  }
  const drop = gone => {
    const left = db.phones.filter(phone => !gone(phone));
    if (left.length === db.phones.length) return;
    db.phones = left; save();
  };

  return {
    on: !!key,
    add(userId, { token, lang } = {}) {
      if (typeof token !== 'string' || !/^[\w:.-]{20,4096}$/.test(token)) return false;
      const known = db.phones.find(phone => phone.token === token), language = Object.hasOwn(PHONE_WORDS, String(lang)) ? lang : 'en';
      if (known?.userId === userId && known.lang === language) return true;
      const others = db.phones.filter(phone => phone.token !== token), mine = others.filter(phone => phone.userId === userId);
      const oldest = mine.slice(0, Math.max(0, mine.length + 1 - MOST));
      db.phones = [...others.filter(phone => !oldest.includes(phone)), { userId, token, lang: language, created: new Date(now()).toISOString() }];
      save();
      return true;
    },
    remove: (userId, token) => drop(phone => phone.userId === userId && phone.token === token),
    removeAll: userId => drop(phone => phone.userId === userId),
    has: userId => db.phones.some(phone => phone.userId === userId),
    /** message: a text that is ready, for the trainer. `to` lets the app see that a tap is meant for somebody else. */
    async send(userId, news, message) {
      const phones = db.phones.filter(phone => phone.userId === userId);
      if (!key || !phones.length) return;
      const bearer = await permission();
      await Promise.all(phones.map(async ({ token, lang }) => {
        const words = PHONE_WORDS[lang], tag = message ? `${news}-${crypto.randomUUID()}` : news;
        try {
          const { status, body } = await ask(`https://fcm.googleapis.com/v1/projects/${key.project_id}/messages:send`, {
            headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
            body: JSON.stringify({ message: {
              token, notification: { title: message ? words.client : words.title, body: message || words[news] }, data: { news, to: userId },
              android: { priority: 'HIGH', ttl: '259200s', notification: { channel_id: 'trainer', tag } }
            } })
          });
          if (status === 200) return;
          if (status === 401) access = null;
          const gone = status === 404 && body.error?.details?.some(detail => detail.errorCode === 'UNREGISTERED');
          if (gone) drop(phone => phone.token === token);
          else console.error('phone push failed', status, body.error?.status || '');
        } catch (error) { console.error('phone push failed', error.name); }
      }));
    }
  };
}
