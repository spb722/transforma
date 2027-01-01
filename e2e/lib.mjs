/* Shared Playwright helpers for the coaching end-to-end flows.
 *
 * The app authenticates with WebAuthn only, so each identity gets its own browser context
 * *and* its own CDP virtual authenticator. That is what makes a real passkey registration and
 * a real discoverable-credential sign-in possible without a human touching a sensor — and it
 * keeps the two identities in genuinely separate cookie jars, so trainer and client can be
 * driven side by side rather than by swapping a cookie.
 */
import { chromium } from 'playwright';

export const BASE = process.env.E2E_BASE || 'http://localhost:8080';

export async function launch(engine = chromium) {
  const browser = await engine.launch({ headless: process.env.E2E_HEADED ? false : true });
  await asAPerson(browser);
  return browser;
}
/* The app takes a second tap in the same place within 0.4 s for a slip (frontend/src/lib/one-tap.js). No person is faster, but a test
   is: "Next" and "Next" again. So click and tap wait until that long after the one before. What tests two quick taps uses the mouse. */
async function asAPerson(browser) {
  const context = await browser.newContext(), locator = Object.getPrototypeOf((await context.newPage()).locator('body')), last = new WeakMap();
  await context.close();
  if (locator.asAPerson) return;
  locator.asAPerson = true;
  for (const how of ['click', 'tap']) {
    const run = locator[how];
    locator[how] = async function (...options) {
      const page = this.page(), rest = (last.get(page) || 0) + 420 - Date.now();
      if (rest > 0) await page.waitForTimeout(rest);
      const done = await run.apply(this, options);
      last.set(page, Date.now());
      return done;
    };
  }
}

/** A browser context with a virtual authenticator already attached. */
export async function newIdentity(browser, label, options) {
  const context = await browser.newContext({ baseURL: BASE, ...options });
  const page = await context.newPage();
  page.on('console', m => { if (m.type() === 'error') console.log(`   [${label} console] ${m.text()}`); });
  await page.goto('/');
  return { label, context, page, ...await passkeys(page) };
}

/** Every tab needs an authenticator of its own. */
export async function passkeys(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });
  return { cdp, authenticatorId };
}

/** Who is signed in on this page, now or on a page from before everybody had keys of their own. */
const signedIn = async page => {
  const who = () => JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user || JSON.parse(localStorage.getItem('gym_user') || 'null');
  await page.waitForFunction(who, null, { timeout: 20000 });
  return page.evaluate(who);
};
/** What this device has stored for whoever uses it. */
export const stored = page => page.evaluate(() => {
  const person = JSON.parse(localStorage.getItem('transforma_person') || 'null'), data = localStorage.getItem('transforma_data_' + (person?.user?.id || 'guest'));
  return data ? JSON.parse(data).state : JSON.parse(localStorage.getItem('gym_state_v1') || 'null');
});

/** Puts a whole state on the device of a guest; the page has to be reloaded then. */
export const seedGuest = (page, state) => page.evaluate(state => localStorage.setItem('transforma_data_guest', JSON.stringify({
  state: { workouts: [], routines: [], bodyweight: [], customEx: [], week: {}, dayPlan: {}, exWeights: {}, ...state }
})), state);

/* The first page. A page from before the new look has other words on it, and some tests open one. */
export const signInButton = page => page.getByRole('button', { name: /^(I have a profile|Sign in|Sign in with passkey)$/ }).first();
/** In without a profile, past the three questions. */
export async function asGuest(page) {
  const old = page.getByRole('button', { name: 'Continue without account' }), start = page.getByRole('button', { name: /^(Get started|I am new here)$/ });
  await old.or(start).first().waitFor();
  if (await old.isVisible()) return old.click();
  await start.click(); await page.getByRole('button', { name: 'Skip the questions' }).click(); await page.locator('#tabbar').waitFor();
}
/** The sheet for a new profile. */
export async function openProfile(page) {
  const old = page.getByRole('button', { name: 'Create new profile' }), start = page.getByRole('button', { name: /^(Get started|I am new here)$/ });
  await old.or(start).first().waitFor();
  if (await old.isVisible()) return old.click();
  await asGuest(page); await page.evaluate(() => { location.hash = '#/settings'; }); await page.getByRole('button', { name: /^Create passkey profile/ }).click();
}

/** Drive the real sheet: name -> Create passkey. */
export async function register(identity, name, { old } = {}) {
  const { page } = identity;
  await page.goto('/');
  await openProfile(page);
  await page.getByPlaceholder('Your name').fill(name);
  if (!old) await page.getByLabel(/I am 18 or older/).check();                     // a page from before the terms has no such box
  await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
  return signedIn(page);
}

/** Drive the real sign-in button (discoverable credential, no allowCredentials). */
export async function signIn(identity) {
  const { page } = identity;
  await page.goto('/');
  await signInButton(page).click();
  return signedIn(page);
}

/** Call the app's own API from inside the page, so it carries that context's real cookie, and says whose page it is as the app does. */
export function apiCall(identity, path, { method = 'GET', body } = {}) {
  return identity.page.evaluate(async ({ path, method, body }) => {
    const whose = JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user?.id;
    const r = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { ...(whose ? { 'X-Transforma-Person': whose } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let payload = null;
    try { payload = await r.json(); } catch { /* non-JSON */ }
    return { status: r.status, payload };
  }, { path, method, body });
}

export const uuid = () => crypto.randomUUID();

export function ok(label, condition, detail = '') {
  const mark = condition ? 'PASS' : 'FAIL';
  console.log(`   ${mark}  ${label}${detail ? ' — ' + detail : ''}`);
  if (!condition) process.exitCode = 1;
  return condition;
}

/* ---------- credential persistence ----------
 * A virtual authenticator dies with its browser context, which would make every phase script
 * re-register a new account. CDP can export and re-import the private key, so a passkey created
 * once is reusable across runs — the same property a real device gives you.
 */
export async function exportCredentials(identity) {
  const { credentials } = await identity.cdp.send('WebAuthn.getCredentials', { authenticatorId: identity.authenticatorId });
  return credentials;
}

export async function importCredentials(identity, credentials, signCount) {
  for (const credential of credentials) {
    await identity.cdp.send('WebAuthn.addCredential', {
      authenticatorId: identity.authenticatorId,
      credential: signCount === undefined ? credential : { ...credential, signCount }
    });
  }
  return credentials.length;
}

/**
 * WebAuthn refuses a sign-count that does not advance, and the server keeps the highest count
 * it has seen. A credential restored from disk therefore has to come back with a count above
 * whatever the last run left behind — so the base only ever moves forward, and a run that
 * crashes half way through cannot strand the passkey below the server's counter.
 */
export function nextSignCount(state) {
  state.signCountBase = (state.signCountBase || 0) + 100;
  return state.signCountBase;
}
