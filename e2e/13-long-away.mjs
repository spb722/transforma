/* A device comes back after more than a month. The server no longer has the version it was made from,
 * only that there was one. With nothing unsent, the device takes what the server has: what was deleted
 * or reset meanwhile stays like that. Needs the new site, and the api folder and the data folder of a
 * TEST server that merges:
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 E2E_API=../api E2E_DATA=/tmp/a-test-data-folder node 13-long-away.mjs */
import { realpathSync } from 'node:fs';
import { launch, newIdentity, register, signIn, ok, exportCredentials, importCredentials } from './lib.mjs';
import { deletePast, logPast, onServer, saved, shows, through, until, weights } from './workouts.mjs';

const browser = await launch(), api = realpathSync(process.env.E2E_API), dataDir = process.env.E2E_DATA;
const { openCoachingDb } = await import(`${api}/coaching/db.js`), { stateStore } = await import(`${api}/state/store.js`);
const { db } = openCoachingDb({ dataDir }), store = stateStore({ db, dataDir });
// 31 days pass for this person, and the server cleans up as it does every hour.
const month = async id => { db.prepare('UPDATE state_versions SET replaced_at = replaced_at - ? WHERE user_id = ? AND replaced_at IS NOT NULL').run(31 * 86_400_000, id); await store.sweep(); };

async function flow(title, { meanwhile, left, wanted, unsent }) {
  const is = text => `${title}: ${text}`, opened = [];
  const device = async label => { const one = await newIdentity(through(browser, () => process.env.E2E_APP), label); one.page.setDefaultTimeout(25000); one.page.removeAllListeners('console'); opened.push(one); return one; };
  try {
    const laptop = await device('laptop'), phone = await device('phone'), person = await register(laptop, title);
    for (const weight of [60, 70]) await logPast(laptop.page, weight);
    await until(is('two workouts to begin with'), () => onServer(laptop), '60 70');
    await importCredentials(phone, await exportCredentials(laptop), 1000); await signIn(phone);
    await until(is('also on the phone'), async () => weights(await saved(phone.page)), '60 70');
    await laptop.page.waitForTimeout(2000); if (unsent) { await laptop.context.route('**/api/**', route => route.abort()); await logPast(laptop.page, unsent); }
    else await laptop.page.goto('about:blank');       // leaving sends what is unsent, past the route above
    await meanwhile(phone.page); await until(is('changed on the phone'), () => onServer(phone), left);
    await month(person.id);
    const answers = [];
    laptop.page.on('response', async response => { if (response.url().includes('/api/data?base=')) answers.push(await response.json().then(({ baseKnown, baseOld }) => `${baseKnown} ${baseOld}`).catch(() => 'nothing')); });
    await laptop.context.unroute('**/api/**'); await laptop.page.goto('/'); await laptop.page.reload();
    await until(is('the laptop shows what is there now'), async () => weights(await saved(laptop.page)), wanted);
    await laptop.page.waitForTimeout(3000);
    ok(is('and it stays like that on the server'), await onServer(phone) === wanted, await onServer(phone));
    if (!unsent) ok(is('because the version was only too old'), answers[0] === 'false true', answers.join());
    ok(is('nobody is asked about versions'), !await laptop.page.getByText('Two versions found').isVisible());
  } catch (error) { ok(is('the run finished'), false, error.message.split('\n').slice(0, 3).join(' ')); }
  await Promise.all(opened.map(one => one.context.close()));
}
const deleted = page => deletePast(page, 70);
const reset = async page => {
  await page.goto('/#/settings'); await page.getByText('Reset everything', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click(); await shows(page.getByText('All data reset'));
};
await Promise.all([
  flow('a deleted workout', { meanwhile: deleted, left: '60', wanted: '60' }),
  flow('a reset profile', { meanwhile: reset, left: '', wanted: '' }),
  // Nobody can say then what was deleted, so nothing counts as deleted, and nothing is lost.
  flow('something unsent', { meanwhile: deleted, left: '60', unsent: 80, wanted: '60 70 80' })
]);
db.close(); store.close(); await browser.close();
