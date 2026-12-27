/* A session that ends must not take unsent workouts with it, and nobody else may see or upload them.
 * Needs a throwaway server that can end a session (POST /test/expire), such as
 * transforma_native/scripts/test-server.mjs, and the site served somewhere (vite or vite preview):
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 node 08-unsent-work.mjs
 *
 * Passkeys only work on the server's own address, so the site's files are passed through to it. */
import { launch, newIdentity, register, signIn, apiCall, ok, exportCredentials, importCredentials, BASE } from './lib.mjs';

const APP = process.env.E2E_APP || 'http://localhost:5173';
const SHOTS = process.env.E2E_SHOTS;
const browser = await launch();
const throughApp = { newContext: async options => {
  const context = await browser.newContext({ ...options, viewport: { width: 390, height: 844 } });
  await context.route(url => url.href.startsWith(BASE) && !/^\/(api|test)\//.test(url.pathname), async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await fetchFile(APP + url.pathname + url.search) });
  });
  const files = await browser.newContext();
  const fetchFile = url => files.request.get(url);
  return context;
} };

const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('gym_state_v1') || 'null'));
const weights = state => (state?.workouts || []).map(w => w.entries[0].sets.filter(s => s.done).map(s => s.w).join('+')).sort().join(' ');
const onServer = async who => weights((await apiCall(who, '/api/data')).payload?.state);
const until = async (label, read, wanted) => {
  let got;
  for (let i = 0; i < 40; i++) { got = await read().catch(error => error.message); if (got === wanted) break; await new Promise(done => setTimeout(done, 200)); }
  return ok(label, got === wanted, got === wanted ? String(got) : `wanted ${wanted}, got ${got}`);
};
const shows = (locator, timeout = 8000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
};
const addBench = async (page, confirm) => {
  const dialog = page.getByRole('dialog').last();
  await page.getByRole('button', { name: 'Add exercise', exact: true }).click();
  await dialog.getByLabel('Search exercises').fill('barbell bench press');
  await dialog.locator('.item', { hasText: 'Barbell Bench Press' }).first().click();
  await dialog.getByRole('button', { name: confirm }).click();
};
const setWeight = async (page, weight) => {
  const field = page.getByRole('textbox', { name: /weight/i }).first();
  await field.fill(String(weight));
  await field.blur();
};
const logPast = async (page, weight) => {
  await page.goto('/#/history/new');
  await addBench(page, /^Add/);
  await setWeight(page, weight);
  await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
  await page.getByRole('button', { name: 'Save workout' }).click();
  await page.getByText('Workout saved').waitFor();
};
const editPast = async (page, from, to) => {
  const id = (await saved(page)).workouts.find(w => w.entries[0].sets[0].w === from).id;
  await page.goto('/#/history/edit/' + id);
  await setWeight(page, to);
  await page.getByRole('button', { name: 'Save workout' }).click();
  await page.getByText('Workout saved').waitFor();
};
const signOut = async page => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Sign out', exact: true }).click();
};

try {
  const phone = await newIdentity(throughApp, 'phone');
  const laptop = await newIdentity(throughApp, 'laptop');
  for (const one of [phone, laptop]) one.page.setDefaultTimeout(10000);
  await register(phone, 'Anna');
  const anna = await exportCredentials(phone);
  await importCredentials(laptop, anna, 1000);
  await signIn(laptop);

  console.log('\n== an edit, then a reload at once ==');
  await logPast(phone.page, 60);
  await phone.page.reload();
  await until('it reaches the server', () => onServer(phone), '60');
  await until('and the other device', async () => { await laptop.page.reload(); await laptop.page.waitForTimeout(600); return weights(await saved(laptop.page)); }, '60');

  console.log('\n== the session ends while work is unsent ==');
  await phone.page.goto('/#/workout');
  await phone.page.getByRole('button', { name: /^Start without a plan/ }).click();
  await phone.page.getByRole('button', { name: 'Start without weighing in' }).click();
  await addBench(phone.page, 'Add to workout');
  await phone.page.waitForTimeout(2500);
  await phone.context.setOffline(true);
  await logPast(phone.page, 72.5);
  await phone.page.waitForTimeout(2000);
  ok('the session was ended', (await laptop.context.request.post(BASE + '/test/expire')).status() === 200);
  await laptop.page.reload();
  await laptop.page.getByRole('button', { name: 'Sign in with passkey' }).waitFor();
  await signIn(laptop);
  await logPast(laptop.page, 100);
  await until('another device uploads meanwhile', () => onServer(laptop), '100 60');
  await phone.context.setOffline(false);
  ok('the phone asks for sign in', await shows(phone.page.getByRole('button', { name: 'Sign in with passkey' })));
  ok('and says the work is kept', await shows(phone.page.getByText('Work that has not been sent yet is kept'), 2000));
  await shot(phone.page, 'login-kept');
  await phone.page.reload();
  await phone.page.getByRole('button', { name: 'Sign in with passkey' }).waitFor();

  console.log('\n== somebody else on the same phone ==');
  await register(phone, 'Ben');
  await phone.page.waitForTimeout(1500);
  ok('Ben sees none of it', weights(await saved(phone.page)) === '' && !(await saved(phone.page))?.active);
  await logPast(phone.page, 40);
  await until('Ben uploads only his own', () => onServer(phone), '40');
  await signOut(phone.page);
  await phone.page.getByRole('button', { name: 'Sign in with passkey' }).waitFor();

  console.log('\n== the owner is back ==');
  await phone.cdp.send('WebAuthn.clearCredentials', { authenticatorId: phone.authenticatorId });
  await importCredentials(phone, anna, 2000);
  await signIn(phone);
  await until('both workouts are on the server, with their weights', () => onServer(phone), '100 60 72.5');
  await until('and on the phone', async () => weights(await saved(phone.page)), '100 60 72.5');
  ok('the workout in progress is back', !!(await saved(phone.page))?.active);
  await until('and the laptop gets them too', async () => { await laptop.page.reload(); await laptop.page.waitForTimeout(600); return weights(await saved(laptop.page)); }, '100 60 72.5');

  console.log('\n== one workout changed on both ==');
  await phone.context.setOffline(true);
  await editPast(phone.page, 60, 65);
  await laptop.page.waitForTimeout(500);
  await editPast(laptop.page, 60, 90);
  await until('the laptop has sent its version', () => onServer(laptop), '100 72.5 90');
  await phone.page.waitForTimeout(1500);
  // Opens the page again: that is when it compares. (Reconnecting alone still sends the whole copy.)
  await phone.page.route('**/api/data', route => route.request().method() === 'PUT' ? route.abort() : route.continue());
  await phone.context.setOffline(false);
  await phone.page.waitForTimeout(1500);
  await phone.page.unroute('**/api/data');
  await phone.page.reload();
  ok('the person is told', await shows(phone.page.getByText('Two versions found')));
  await shot(phone.page, 'two-versions');
  const kept = await phone.page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('gym_clash_')).flatMap(key => JSON.parse(localStorage.getItem(key)).items.map(({ kept, other }) => [kept, other].map(w => w.entries[0].sets[0].w).sort().join('/'))));
  ok('both versions are kept', kept.join() === '65/90', kept.join());
  await phone.page.getByRole('button', { name: 'Got it' }).click();
  await phone.page.waitForTimeout(2500);

  console.log('\n== signing out on purpose ==');
  await signOut(phone.page);
  ok('asks when something would be lost', await shows(phone.page.getByText('Not everything has been sent')));
  ok('and names it', /workout in progress/.test(await phone.page.getByRole('dialog').last().innerText().catch(() => '')));
  await shot(phone.page, 'sign-out');
  await phone.page.getByRole('button', { name: 'Stay signed in' }).click();
  ok('staying keeps everything', !!(await saved(phone.page))?.active);
  await signOut(phone.page);
  await phone.page.getByRole('button', { name: 'Sign out anyway' }).click();
  await phone.page.getByRole('button', { name: 'Sign in with passkey' }).waitFor();
  const left = await phone.page.evaluate(() => JSON.stringify({ ...localStorage }));
  ok('then the device is clear', !/72\.5|"sets"|Anna/.test(left), left.slice(0, 200));
  ok('and a clean sign-out does not ask', await (async () => { await signOut(laptop.page); return shows(laptop.page.getByRole('button', { name: 'Sign in with passkey' })); })());
} catch (error) {
  ok('the run finished', false, error.message.split('\n').slice(0, 3).join(' '));
} finally {
  await browser.close();
}
