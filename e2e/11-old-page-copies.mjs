/* What a page from before the server merged sends is refused, and signing out there deletes it from
 * the device. The server keeps it aside, and the owner can put it back with state/history.js.
 * Needs the same as 09, and the api folder and the data folder of that TEST server:
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 E2E_OLD='first=http://localhost:5198 live=http://localhost:5199' \
 *   E2E_API=../api E2E_DATA=/tmp/a-test-data-folder node 11-old-page-copies.mjs */
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { launch, newIdentity, register, signIn, ok, passkeys, exportCredentials, importCredentials } from './lib.mjs';
import { logPast, onServer, saved, shows, signOut, through, until, weights } from './workouts.mjs';

const NEW = process.env.E2E_APP, OLD = process.env.E2E_OLD.split(' ').filter(Boolean).map(one => one.split('='));
const browser = await launch();
const tool = `${realpathSync(process.env.E2E_API)}/state/history.js`;     // it does nothing when started through a link
const history = (...args) => new Promise(done => execFile(process.execPath, [tool, ...args.map(String)],
  { env: { PATH: process.env.PATH, DATA_DIR: process.env.E2E_DATA } }, (error, stdout, stderr) => done({ status: error?.code || 0, text: stdout + stderr })));
/* The copies of old pages kept with the sign-in of this person. */
const copies = async person => Promise.all((await history('list', person.id)).text.split('\n').filter(line => line.includes('sent by an old page')).map(async line => {
  const n = line.split(' ')[0];
  return { n, line, weights: weights(JSON.parse((await history('show', person.id, n)).text)) };
}));
const all = async person => (await copies(person)).map(copy => copy.weights).sort().join(' | ');

/* A person with 60, 70 and 80 on the server, and a phone signed in on the old page. */
async function flow([name, old], title, scenario) {
  // The live page asks before it signs out with unsent work, and follows what other tabs do.
  const is = text => `${name}, ${title}: ${text}`, site = { app: old, refused: 0 }, opened = [], live = name !== 'first';
  const leave = async page => { await signOut(page); if (live) await page.getByRole('button', { name: 'Sign out anyway' }).click(); };
  const device = async (label, app) => {
    const one = await newIdentity(through(browser, app), label);
    one.page.setDefaultTimeout(25000); one.page.removeAllListeners('console'); opened.push(one);
    return one;
  };
  try {
    const laptop = await device('laptop', () => NEW), phone = await device('phone', () => site.app);
    phone.context.on('response', response => { if (response.status() === 426) site.refused++; });
    const person = await register(laptop, title);
    for (const weight of [60, 70, 80]) await logPast(laptop.page, weight);
    await until(is('three workouts to begin with'), () => onServer(laptop), '60 70 80');
    await importCredentials(phone, await exportCredentials(laptop), 1000);
    await signIn(phone);
    await until(is('the old page shows them'), async () => weights(await saved(phone.page)), '60 70 80');
    await scenario({ is, live, leave, site, person, phone, laptop, device, newTab: async () => {
      const page = await phone.context.newPage();
      page.setDefaultTimeout(25000);
      await page.goto('/');
      await page.getByText('Hi ' + title).waitFor();      // it goes to its first screen when it has loaded
      await page.waitForTimeout(1000);
      return { page, ...await passkeys(page) };
    } });
  } catch (error) {
    ok(is('the run finished'), false, error.message.split('\n').slice(0, 3).join(' '));
  } finally { await Promise.all(opened.map(one => one.context.close())); }
}
const nowhere = page => page.evaluate(() => !/72\.5|"w":111/.test(JSON.stringify({ ...localStorage })));
const isSignedOut = page => shows(page.getByRole('button', { name: 'Sign in with passkey' }));

async function signedOut({ is, leave, site, person, phone, laptop }) {
  await logPast(phone.page, 72.5);
  await until(is('the server refuses it'), async () => site.refused > 0, true);
  await leave(phone.page);
  ok(is('signed out'), await isSignedOut(phone.page));
  ok(is('it is gone from the device'), await nowhere(phone.page));
  ok(is('and not in the profile'), await onServer(laptop) === '60 70 80');
  const listed = (await history('list')).text.split('\n').find(line => line.startsWith(`${person.id}  signed out`) && line.includes('old page'));
  ok(is('"list" shows it to the owner'), !!listed?.includes(`same workouts: ${person.id} (signed out) 3; in no profile: 1`), listed);
  await until(is('with the 72.5 kg'), () => all(person), '60 70 72.5 80');
  const [{ n }] = await copies(person), asked = await history('restore', person.id, n);
  ok(is('without a named person nothing changes'), asked.status === 1 && asked.text.startsWith('Nothing was changed') && await onServer(laptop) === '60 70 80');
  const done = await history('restore', person.id, n, '--owner', person.id);
  ok(is('restored for the named person'), done.status === 0 && /^put back/.test(done.text), done.text.trim());
  await until(is('the profile has it, once'), () => onServer(laptop), '60 70 72.5 80');
  site.app = NEW;
  await signIn(phone);
  await until(is('and so has the new page'), async () => weights(await saved(phone.page)), '60 70 72.5 80');
}

async function twoTabs({ is, live, leave, site, person, phone, laptop, newTab }) {
  const tab = await newTab();
  await until(is('the second tab shows the three'), async () => weights(await saved(tab.page)), '60 70 80');
  await logPast(phone.page, 72.5);
  await until(is('the first tab is refused'), async () => site.refused > 0, true);
  const refused = site.refused;
  await logPast(tab.page, 111);
  await until(is('and so is the second'), async () => site.refused > refused, true);
  await leave(tab.page);
  ok(is('signed out'), await isSignedOut(tab.page));
  // The second tab of the live page has the work of the first as well.
  if (live) await until(is('both are found'), async () => (await all(person)).split(' | ').includes('111 60 70 72.5 80'), true);
  else await until(is('both are found'), () => all(person), '111 60 70 80 | 60 70 72.5 80');
  for (const { n } of await copies(person)) await history('restore', person.id, n, '--owner', person.id);
  await until(is('both are restored, once'), () => onServer(laptop), '111 60 70 72.5 80');
}

async function otherPerson({ is, live, site, person, phone, laptop, device, newTab }) {
  const other = await device('Ben', () => NEW), ben = await register(other, 'Ben');
  await logPast(other.page, 50);
  await until(is('Ben has one workout'), () => onServer(other), '50');
  const tab = await newTab();
  await signOut(tab.page);
  ok(is('the first person signs out in a second tab'), await isSignedOut(tab.page));
  await importCredentials(tab, await exportCredentials(other), 1000);
  await signIn(tab);
  await until(is('Ben signs in there'), () => onServer(phone), '50');
  if (live) {
    await until(is("the old tab shows what is Ben's"), async () => weights(await saved(phone.page)), '50');
    ok(is('whose profile is as it was'), await onServer(laptop) === '60 70 80');
    return;
  }
  const before = JSON.stringify(await other.page.evaluate(async () => (await fetch('/api/data')).json())), refused = site.refused;
  await logPast(phone.page, 111);
  await until(is('the old tab is refused'), async () => site.refused > refused, true);
  await until(is('its copy is kept with the sign-in it came with'), () => all(ben), '111 60 70 80');
  const [{ n, line }] = await copies(ben);
  ok(is('and says who has the same workouts'), line.includes(`same workouts: ${person.id} (other person) 3; in no profile: 1`), line);
  const asked = await history('restore', ben.id, n);
  ok(is('it cannot be restored without a named person'), asked.status === 1 && asked.text.startsWith('Nothing was changed'), asked.text.split('\n').at(-2));
  ok(is("Ben's profile is unchanged"), JSON.stringify(await other.page.evaluate(async () => (await fetch('/api/data')).json())) === before, await onServer(other));
  const done = await history('restore', ben.id, n, '--owner', person.id);
  ok(is('restored for the first person'), done.status === 0 && /^put back/.test(done.text), done.text.trim());
  await until(is('who has it, once'), () => onServer(laptop), '111 60 70 80');
  ok(is('and Ben still has only their own'), await onServer(other) === '50');
}

// E2E_ONLY names one of them.
for (const old of OLD) await Promise.all(Object.entries({ 'signed out': signedOut, 'two tabs': twoTabs, 'other person': otherPerson }).filter(([title]) => (process.env.E2E_ONLY || title) === title).map(one => flow(old, ...one)));
await browser.close();
