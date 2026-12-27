/* A session that ends must not take unsent workouts with it, and nobody else may see or upload them.
 * Needs a throwaway server that can end a session (POST /test/expire), such as
 * transforma_native/scripts/test-server.mjs, and the site served somewhere (vite or vite preview):
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 node 08-unsent-work.mjs
 *
 * Works with a server that merges (docs/SYNC.md) and with an older one, and says which it found. */
import { readFile } from 'node:fs/promises';
import { launch, newIdentity, register, signIn, ok, exportCredentials, importCredentials, BASE } from './lib.mjs';
import { deletePast, editPast, logPast, merges, onServer, saved, shot, shows, signOut, startEmpty, through, until, weights } from './workouts.mjs';

const APP = process.env.E2E_APP || 'http://localhost:5173';
const browser = await launch();
const throughApp = through(browser, () => APP);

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
  await startEmpty(phone.page);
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
  await phone.context.setOffline(false);
  ok('the person is told', await shows(phone.page.getByText('Two versions found')));
  await shot(phone.page, 'two-versions');
  const kept = await phone.page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('transforma_clash_')).flatMap(key => JSON.parse(localStorage.getItem(key)).items.map(({ kept, other }) => [kept, other].map(w => w.entries[0].sets[0].w).sort().join('/'))));
  ok('both versions are kept', kept.join() === '65/90', kept.join());
  await phone.page.getByRole('button', { name: 'Got it' }).click();
  await phone.page.waitForTimeout(2500);

  if (await merges(phone)) {
    console.log('\n== this server merges ==');
    await phone.context.setOffline(true);
    await deletePast(phone.page, 100);
    await logPast(laptop.page, 33);
    await until('the laptop has sent a new one', async () => (await onServer(laptop)).split(' ').includes('33'), true);
    await phone.context.setOffline(false);
    await until('the deletion holds, the new one stays', async () => weights(await saved(phone.page)) === await onServer(phone) && !/\b100\b/.test(await onServer(phone)) && /\b33\b/.test(await onServer(phone)), true);
    await logPast(laptop.page, 34);
    await until('a page that becomes visible has it too', async () => {
      await phone.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      return /\b34\b/.test(weights(await saved(phone.page)));
    }, true);

    console.log('\n== resetting while another device saves ==');
    const [backup] = await Promise.all([phone.page.waitForEvent('download'), (async () => { await phone.page.goto('/#/settings'); await phone.page.getByText('Export backup (JSON)').click(); })()]);
    const file = await backup.path(), before = await onServer(phone);
    ok('the backup has no version number', !/_rev/.test(await readFile(file, 'utf8')));
    let late = true, forgotten = 0;
    await phone.page.route('**/api/coach/forget', route => { forgotten++; return route.continue(); });
    await phone.page.route('**/api/data/merge', async route => {
      if (late && /"replace":true/.test(route.request().postData())) { late = false; await logPast(laptop.page, 35); await until('the laptop was faster', async () => /\b35\b/.test(await onServer(laptop)), true); }
      await route.continue();
    });
    await phone.page.getByText('Reset everything', { exact: true }).click();
    ok('says that a copy is kept', await shows(phone.page.getByText(/A copy of what you have now is kept for a while/)));
    await shot(phone.page, 'reset');
    await phone.page.getByRole('button', { name: 'Delete everything' }).click();
    ok('asks again', await shows(phone.page.getByText('Another device saved something'), 15000));
    ok('and does not say that it is done', !(await phone.page.getByText('All data reset').isVisible()) && forgotten === 0);
    await shot(phone.page, 'reset-again');
    ok('and nothing is gone yet', /\b35\b/.test(await onServer(laptop)));
    await phone.page.reload();
    ok('also after a reload', await shows(phone.page.getByText('Another device saved something')));
    await phone.page.getByRole('button', { name: 'Replace that as well' }).click();
    await until('then everything is', () => onServer(phone), '');
    await until('and what the Coach holds', async () => forgotten, 1);
    await until('and on the laptop', async () => { await laptop.page.reload(); await laptop.page.waitForTimeout(600); return weights(await saved(laptop.page)); }, '');

    await phone.page.goto('/#/settings');
    await phone.page.locator('input[type=file][accept*=json]').setInputFiles(file);
    ok('restoring says it too', await shows(phone.page.getByText(/with the backup file. A copy of what you have now is kept/)));
    await phone.page.getByRole('dialog').last().getByRole('button', { name: 'Import', exact: true }).click();
    await until('the backup is back', () => onServer(phone), before);
    ok('and the workout in progress', !!(await saved(phone.page))?.active);
  } else console.log('\n== this server does not merge ==');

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
