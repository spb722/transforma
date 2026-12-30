/* Pages from before the server merged cannot save any more: it answers them 426. What was logged
 * there must arrive after a reload into the new page, once and with its exact sets.
 * Needs a server that merges (see 08), the new site, and the old ones, built from their commits:
 * `first` a3b7a64 and `live` 3fcf661.
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 \
 *   E2E_OLD='first=http://localhost:5198 live=http://localhost:5199' node 09-old-page.mjs */
import { launch, newIdentity, register, signIn, ok, passkeys, stored, exportCredentials, importCredentials } from './lib.mjs';
import { addBench, deletePast, editPast, logPast, onServer, saved, setWeight, shows, signOut, startEmpty, through, until, weights } from './workouts.mjs';

const NEW = process.env.E2E_APP || 'http://localhost:5173';
const OLD = (process.env.E2E_OLD || '').split(' ').filter(Boolean).map(one => one.split('='));
const browser = await launch();
const setsOf = workout => workout.entries.map(e => e.sets.filter(s => s.done).map(s => `${s.w}x${s.r}`)).join();
const has = (list, ...wanted) => wanted.every(w => list.split(' ').filter(one => one === String(w)).length === 1);

/* A person with 60, 70 and 80 on the server, a laptop with the new page and a phone with the old one.
 * `early`: the old page was opened before the server was updated, so it never saw a version. */
async function flow([name, old], early, title, scenario) {
  const is = text => `${name}${early ? ' (opened before the update)' : ''}, ${title}: ${text}`;
  const site = { app: old, refused: 0 };
  const phone = await newIdentity(through(browser, () => site.app), name), laptop = await newIdentity(through(browser, () => NEW), 'laptop');
  for (const { page } of [phone, laptop]) { page.setDefaultTimeout(25000); page.removeAllListeners('console'); }
  phone.context.on('response', response => { if (response.status() === 426) site.refused++; });
  if (early) await phone.context.route('**/api/data', async route => {
    if (site.app !== old || route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch(), { state } = await response.json();
    if (state) delete state._rev;
    await route.fulfill({ response, json: { state } });
  });
  try {
    await register(laptop, name);
    for (const weight of [60, 70, 80]) await logPast(laptop.page, weight);
    await until(is('three workouts to begin with'), () => onServer(laptop), '60 70 80');
    await importCredentials(phone, await exportCredentials(laptop), 1000);
    await signIn(phone);
    await until(is('the old page shows them'), async () => weights(await saved(phone.page)), '60 70 80');
    await scenario({ is, name, site, early, phone: phone.page, laptop: laptop.page, server: () => onServer(laptop), newTab: () => phone.context.newPage() });
  } catch (error) {
    ok(is('the run finished'), false, error.message.split('\n').slice(0, 3).join(' '));
    if (process.env.E2E_SHOTS) for (const { context, label } of [phone, laptop]) for (const [i, page] of context.pages().entries()) await page.screenshot({ path: `${process.env.E2E_SHOTS}/failed-${is(label)}-${i}.png` }).catch(() => {});
  } finally { await Promise.all([phone, laptop].map(one => one.context.close())); }
}

async function reload({ is, name, site, early, phone, laptop, server }) {
  await logPast(phone, 72.5);
  await editPast(phone, 70, 75);
  await startEmpty(phone);
  await setWeight(phone, 42.5);
  await phone.getByRole('checkbox', { name: 'Set 1 done' }).click();
  await phone.waitForTimeout(2500);
  ok(is('the server refuses it'), site.refused > 0);
  const before = await saved(phone), sets = before.workouts.map(setsOf).filter(s => !/^[68]0x/.test(s)).sort().join(' ');
  await logPast(laptop, 100);
  await deletePast(laptop, 80);
  await until(is('another device saves meanwhile'), server, '100 60 70');
  site.app = NEW;
  await phone.reload();
  // The first page writes no time into what it edits. If it does not say either what it was made
  // from, nobody can tell which of two versions is newer: the person is told and both are kept.
  const unsure = early && name === 'first', edited = unsure ? 70 : 75, gone = unsure ? 75 : 70;
  await until(is('after a reload everything is on the server, once'), async () => (has(await server(), 100, 60, 72.5, edited) && !has(await server(), gone)) || await server(), true);
  if (unsure) {
    ok(is('the person is told of the edit'), await shows(phone.getByText('Two versions found')));
    ok(is('and both versions are kept'), await phone.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('transforma_clash_') && /"w":75/.test(localStorage[key]) && /"w":70/.test(localStorage[key]))));
    await phone.getByRole('button', { name: 'Got it' }).click();
  }
  await until(is('and on the phone'), async () => weights(await saved(phone)), await server());
  const after = await saved(phone);
  ok(is('with exactly the sets that were logged'), after.workouts.map(setsOf).filter(s => (unsure ? /^72/ : /^7[25]/).test(s)).sort().join(' ') === (unsure ? sets.split(' ')[0] : sets), sets);
  ok(is('the workout in progress goes on'), JSON.stringify(after.active) === JSON.stringify(before.active) && setsOf(after.active).startsWith('42.5x'));
  if (!early) ok(is('what the other device deleted stays deleted'), !has(await server(), 80), await server());
}

async function twoTabs({ is, site, early, phone, laptop, server, newTab }) {
  site.app = NEW;
  const tab = await newTab();
  tab.setDefaultTimeout(25000);
  await tab.goto('/');
  await tab.waitForTimeout(1000);
  await logPast(laptop, 100);
  await until(is('another device saves'), server, '100 60 70 80');
  await tab.reload();
  await until(is('the new tab has it, the old one does not'), async () => has(weights(await saved(tab)), 100), true);
  await logPast(phone, 72.5);                    // the old tab writes its own, older state over it
  await phone.waitForTimeout(2500);
  await logPast(tab, 33);
  await until(is('everything is on the server, once'), async () => has(await server(), 100, 33, 60, 70, 72.5, 80) || await server(), true);
  await until(is('and in the new tab'), async () => weights(await saved(tab)), await server());
}

// The website goes back to the old version for a while, and then forward again.
async function back({ is, name, site, phone, server }) {
  const onDevice = () => phone.evaluate(() => JSON.stringify({ ...localStorage }));
  site.app = NEW;
  await phone.reload(); await phone.waitForTimeout(1500);
  // No connection. The browser's own offline switch lets the last save of a closing page through.
  await phone.evaluate(() => { const real = window.fetch; window.fetch = (url, ...rest) => (/data\/merge/.test(url) ? Promise.reject(new TypeError('no connection')) : real(url, ...rest)); });
  await logPast(phone, 72.5); await startEmpty(phone);
  site.app = OLD.find(([label]) => label === name)[1];
  await phone.reload(); await phone.waitForTimeout(2500);
  await until(is('the old page shows what the server has'), async () => weights(await phone.evaluate(() => JSON.parse(localStorage.getItem('gym_state_v1')))), '60 70 80');
  ok(is('and the save did not get through'), await server() === '60 70 80', await server());
  ok(is('and what was not sent is still on the device'), /72\.5/.test(await onDevice()));
  await logPast(phone, 33); await phone.waitForTimeout(2500);
  site.app = NEW;
  await phone.reload();
  await until(is('forward again: both arrive'), async () => has(await server(), 33, 60, 70, 72.5, 80) || await server(), true);
  ok(is('and the workout in progress is there'), !!(await saved(phone))?.active);
}

// Somebody else uses the new page while a tab of the first person is still open on the old one.
async function someoneElse({ is, name, site, phone, server, newTab }) {
  site.app = NEW;
  const tab = await newTab();
  tab.setDefaultTimeout(25000);
  await tab.goto('/'); await tab.waitForTimeout(1500);
  await passkeys(tab);
  await signOut(tab);
  await register({ page: tab }, 'Ben ' + name);
  await logPast(tab, 50); await tab.waitForTimeout(2500);
  await logPast(phone, 111).catch(() => {});               // the live page has reloaded by now
  await tab.waitForTimeout(3000);
  const left = name === 'first';
  ok(is('Ben sees only their own'), weights(await stored(tab)).split(' ').every(w => w === '50' || (!left && w === '111')), weights(await stored(tab)));
  await tab.reload(); await tab.waitForTimeout(2500);
  ok(is('also after a reload'), !/\b(60|70|80)\b/.test(weights(await stored(tab))) && /\b50\b/.test(weights(await stored(tab))), weights(await stored(tab)));
  ok(is('and so does the first person'), await server() === '60 70 80', await server());
  if (left) ok(is('whose workout is kept under their name'), await tab.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('transforma_data_') && /"w":111/.test(localStorage[key]) && /"w":60/.test(localStorage[key]))));
}

// The new page has been here, and then the person signs out in the old one, without a connection.
async function leftThere({ is, name, site, phone, server }) {
  const nobody = page => shows(page.getByRole('button', { name: 'Sign in with passkey' }));
  const noServer = async () => { await phone.context().route('**/api/**', route => route.abort()); };
  const old = site.app;
  site.app = NEW;
  await phone.reload();
  await until(is('the new page has the data'), async () => weights(await stored(phone)), '60 70 80');
  // What the server has not confirmed yet would wait on the device for its owner.
  await until(is('and knows that the server has it'), () => phone.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find(key => /_data_(?!guest)/.test(key))]).dirty), false);
  site.app = old;
  await phone.reload(); await phone.waitForTimeout(2500);
  await noServer();
  await signOut(phone);
  ok(is('signed out in the old page'), await nobody(phone));
  site.app = NEW;
  await phone.reload(); await phone.waitForTimeout(1000);
  ok(is('without a connection the new page shows nobody'), await nobody(phone) && !(await phone.getByText('Hi ' + name).isVisible()));
  ok(is('and has nothing of that person'), await phone.evaluate(() => !Object.keys(localStorage).some(key => /_data_(?!guest)/.test(key))));
  await phone.context().unroute('**/api/**');
  await phone.reload(); await phone.waitForTimeout(2000);
  ok(is('also when the server is back'), await nobody(phone));
  ok(is('which has ended the session'), (await phone.context().request.get('/api/me')).status() === 401);
  ok(is('and the profile is as it was'), await server() === '60 70 80');
}

// Somebody else signs in there afterwards, and the new page comes back without a connection.
async function nextPerson({ is, name, site, phone }) {
  const old = site.app;
  site.app = NEW;
  await phone.reload(); await until(is('the new page has the data'), async () => weights(await stored(phone)), '60 70 80');
  site.app = old;
  await phone.reload(); await phone.waitForTimeout(2500);
  await signOut(phone); await shows(phone.getByRole('button', { name: 'Create new profile' }));
  await register({ page: phone }, 'Ben ' + name, { old: true }); await logPast(phone, 50); await phone.waitForTimeout(2500);
  await phone.context().route('**/api/**', route => route.abort());
  site.app = NEW;
  await phone.reload(); await phone.waitForTimeout(1000);
  await phone.goto('/#/history'); await phone.waitForTimeout(500);
  const text = await phone.locator('body').innerText();
  ok(is('the next person sees nothing of the first'), !/\b[678]0 ?kg/.test(text) && !/\b[678]0\b/.test(weights(await stored(phone))), weights(await stored(phone)));
  ok(is('and nothing of the first is on the device'), await phone.evaluate(() => !/"w":70/.test(JSON.stringify({ ...localStorage }))));
}

// The phone is closed, with everything sent. What another device deletes stays deleted.
// Only the first page, if it never saw a version, leaves nothing that proves that all was sent: then
// nothing is thrown away, so what was deleted elsewhere is back.
async function firstVisit({ is, name, site, early, phone, laptop, server }) {
  await startEmpty(phone); await setWeight(phone, 42.5); await phone.waitForTimeout(500);
  await phone.goto('about:blank');
  await deletePast(laptop, 80); await editPast(laptop, 70, 75);
  await until(is('another device deletes and corrects'), server, '60 75');
  site.app = NEW;
  await phone.goto('/'); await phone.waitForTimeout(2500);
  const unsure = early && name === 'first', wanted = unsure ? '60 75 80' : '60 75';
  ok(is(unsure ? 'nothing is lost' : 'it stays like that'), await server() === wanted, await server());
  await until(is('also on the phone'), async () => weights(await stored(phone)), wanted);
  if (!unsure) ok(is('and nobody is asked about versions'), !(await phone.getByText('Two versions found').isVisible()));
  ok(is('the workout in progress goes on'), setsOf({ entries: (await stored(phone)).active.entries.map(e => ({ sets: e.sets.map(s => ({ ...s, done: true })) })) }).startsWith('42.5x'));
}

// Something is typed in the old tab when the new page is opened next to it.
async function typing({ is, site, phone, server, newTab }) {
  const id = (await stored(phone)).workouts.find(w => w.entries[0].sets[0].w === 70).id;
  await phone.goto('/#/history/edit/' + id); await setWeight(phone, 87.5);
  let loads = 0; phone.on('load', () => loads++); phone.on('dialog', dialog => dialog.dismiss());
  site.app = NEW;
  const tab = await newTab(); tab.setDefaultTimeout(25000);
  await tab.goto('/'); await tab.waitForTimeout(3000);
  ok(is('the form is still there'), loads === 0 && await phone.getByRole('textbox', { name: /weight/i }).first().inputValue() === '87.5');
  await phone.getByRole('button', { name: 'Save workout' }).click();
  await phone.getByRole('heading', { name: 'History', exact: true }).waitFor();
  await tab.waitForTimeout(3000);
  const got = await server(), both = await tab.getByText('Two versions found').isVisible();
  ok(is('what was typed arrives, or both versions are kept'), got === '60 80 87.5' || (both && got === '60 70 80'), `${got}, asked: ${both}`);
  if (both) ok(is('with what was typed'), await tab.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('transforma_clash_') && /"w":87\.5/.test(localStorage[key]))));
}

// The same without an account: the old tab goes on as a guest.
async function guest([name, old]) {
  const is = text => `${name}, a guest types: ${text}`, site = { app: old };
  const { context, page } = await newIdentity(through(browser, () => site.app), name); page.setDefaultTimeout(25000); page.removeAllListeners('console');
  try {
    await page.getByRole('button', { name: 'Continue without account' }).click();
    await page.goto('/#/history/new'); await addBench(page, /^Add/); await setWeight(page, 87.5);
    let asked = 0; page.on('dialog', dialog => { asked++; dialog.accept(); });
    site.app = NEW;
    const tab = await context.newPage(); tab.setDefaultTimeout(25000);
    for (let n = 0; n < 2; n++) { await tab.goto('/'); await tab.reload(); await tab.waitForTimeout(1500); }
    await page.bringToFront(); await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    await page.evaluate(() => { window.dispatchEvent(new Event('offline')); window.dispatchEvent(new Event('online')); }); await page.waitForTimeout(500);
    ok(is('the form is still there'), await page.getByRole('textbox', { name: /weight/i }).first().inputValue({ timeout: 2000 }).catch(() => 'gone') === '87.5' && !asked);
    await page.getByRole('button', { name: 'Save workout' }).click();
    await until(is('what was typed is in the new page'), async () => weights(await stored(tab)), '87.5');
    ok(is('which is of the guest too'), await tab.evaluate(() => JSON.parse(localStorage.transforma_person).guest));
  } catch (error) { ok(is('the run finished'), false, error.message.split('\n').slice(0, 3).join(' ')); }
  await context.close();
}

// E2E_ONLY=now, early, people, left or open runs a part of it.
const wanted = part => !process.env.E2E_ONLY || process.env.E2E_ONLY === part;
for (const early of [false, true]) if (wanted(early ? 'early' : 'now')) await Promise.all(OLD.flatMap(old => [flow(old, early, 'reload', reload), flow(old, early, 'two tabs', twoTabs)]));
if (wanted('people')) await Promise.all(OLD.flatMap(old => [flow(old, false, 'going back', back), flow(old, false, 'somebody else', someoneElse)]));
if (wanted('left')) await Promise.all(OLD.flatMap(old => [flow(old, false, 'signed out there', leftThere), flow(old, false, 'somebody else there', nextPerson)]));
if (wanted('open')) await Promise.all(OLD.map(guest));
if (wanted('open')) for (const early of [false, true]) await Promise.all(OLD.flatMap(old => [flow(old, early, 'first visit', firstVisit), flow(old, early, 'typing', typing)]));
await browser.close();
