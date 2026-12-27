/* What one browser keeps for several people and tabs, and what it does when it must not go on.
 * Needs the same servers as 08:
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 node 10-one-browser.mjs */
import { launch, newIdentity, register, signIn, ok, exportCredentials, importCredentials, stored, BASE } from './lib.mjs';
import { addBench, logPast, onServer, saved, setWeight, shot, shows, signOut, startEmpty, through, until, weights } from './workouts.mjs';

const browser = await launch(), throughApp = through(browser, () => process.env.E2E_APP || 'http://localhost:5173');
// E2E_ONLY names one of them.
const step = async (label, run) => {
  if ((process.env.E2E_ONLY || label) !== label) return;
  const one = await newIdentity(throughApp, label);
  one.page.setDefaultTimeout(25000); one.page.removeAllListeners('console');
  try { await run(one, one.page); } catch (error) { ok(label, false, error.message.split('\n').slice(0, 3).join(' ')); }
  await one.context.close();
};
const signInScreen = page => shows(page.getByRole('button', { name: 'Sign in with passkey' }));

await Promise.all([
  step('guest', async (one, page) => {
    await register(one, 'Gina'); await logPast(page, 60); await page.waitForTimeout(2500); await signOut(page);
    await page.getByRole('button', { name: 'Continue without account' }).click();
    await logPast(page, 11); await startEmpty(page);
    await page.goto('/#/settings');
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    ok('signing in asks about the workouts of a guest', await shows(page.getByText('Add the workouts on this device?')));
    ok('which are not mixed in', weights(await saved(page)) === '60' && !(await saved(page)).active);
    await shot(page, 'guest-sheet');
    await page.getByRole('button', { name: 'Not now' }).click();
    await page.reload(); await page.waitForTimeout(1500); await page.goto('/#/settings');
    ok('Settings offers it later', await shows(page.getByRole('button', { name: 'Add to my profile' })));
    await page.getByRole('button', { name: 'Add to my profile' }).scrollIntoViewIfNeeded(); await shot(page, 'guest-settings');
    await page.getByRole('button', { name: 'Add to my profile' }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Add to my profile' }).click();
    await until('then they are on the server', () => onServer(one), '11 60');
    ok('and the workout in progress goes on', !!(await saved(page)).active);
    ok('and nothing is left for a guest', !(await page.evaluate(() => 'transforma_data_guest' in localStorage)));
  }),
  step('offline', async (one, page) => {
    await register(one, 'Olga'); await logPast(page, 60); await page.waitForTimeout(2500);
    // The page itself comes from a service worker in real life; here only the server is away.
    await page.context().route('**/api/**', route => route.abort());
    await signOut(page);
    ok('signing out works without a connection', await signInScreen(page));
    await page.reload();
    ok('and holds after a reload', await signInScreen(page));
    await page.context().unroute('**/api/**');
    await page.reload(); await page.waitForTimeout(2000);
    ok('also when the server is back', await signInScreen(page));
    ok('which has ended the session', (await page.context().request.get(BASE + '/api/me')).status() === 401);
    await signIn(one); await page.waitForTimeout(1500); await page.reload(); await page.waitForTimeout(1500);
    ok('signing in again works', weights(await saved(page)) === '60' && !(await page.getByRole('button', { name: 'Sign in with passkey' }).isVisible()));
  }),
  step('two tabs', async (one, page) => {
    await register(one, 'Tom'); await logPast(page, 60); await page.waitForTimeout(2500);
    const other = await page.context().newPage(); other.setDefaultTimeout(25000);
    await other.goto('/'); await other.waitForTimeout(1500);
    await page.context().setOffline(true);
    // Both forms are open and filled in from the same state, then saved at the same moment.
    const fill = async (tab, weight) => { await tab.goto('/#/history/new'); await addBench(tab, /^Add/); await setWeight(tab, weight); await tab.getByRole('checkbox', { name: 'Set 1 done' }).click(); };
    await fill(page, 71); await fill(other, 72);
    await Promise.all([page, other].map(tab => tab.evaluate(() => { [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save workout').click(); })));
    await until('two tabs saving at once keep both workouts', async () => weights(await saved(page)), '60 71 72');
    await page.context().setOffline(false);
    await until('which reach the server', () => onServer(one), '60 71 72');
  }),
  step('stopped at once', async (one, page) => {
    await register(one, 'Cleo'); await logPast(page, 60); await page.waitForTimeout(2500);
    /* Two tabs save at the same moment, and both are gone before they hear of each other, as when
       the browser is killed. Here they are deaf: closing a page would still tell it something. */
    const deaf = () => { for (const name of ['storage', 'visibilitychange', 'pagehide']) window.addEventListener(name, event => event.stopImmediatePropagation(), true); };
    const all = [60], context = page.context(), wanted = () => all.map(String).sort().join(' ');
    let overwritten = 0;
    for (const weight of [100, 200, 300]) {
      const tabs = await Promise.all([weight, weight + 1].map(async w => {
        const tab = await context.newPage(); tab.setDefaultTimeout(25000);
        await tab.addInitScript(deaf);
        await tab.goto('/'); await tab.waitForTimeout(1500);
        await tab.goto('/#/history/new'); await addBench(tab, /^Add/); await setWeight(tab, w); await tab.getByRole('checkbox', { name: 'Set 1 done' }).click();
        return tab;
      }));
      all.push(weight, weight + 1);
      await one.page.close();
      await context.setOffline(true);
      const at = Date.now() + 1000;
      await Promise.all(tabs.map(tab => tab.evaluate(at => {
        while (Date.now() < at);
        [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save workout').click();
      }, at)));
      await Promise.all(tabs.map(tab => tab.close()));
      await context.setOffline(false);
      one.page = await context.newPage(); one.page.setDefaultTimeout(25000);
      await one.page.goto(BASE + '/api/config');           // the storage as they left it, without the app
      if (weights(await stored(one.page)) !== wanted()) overwritten++;
      await one.page.goto('/');
      await until(`two tabs stopped while saving, ${weight}: the next start has both workouts`, async () => weights(await stored(one.page)), wanted());
    }
    ok('although one had overwritten the other', overwritten > 0, `${overwritten} of 3 times`);
    await until('and they are on the server', () => onServer(one), wanted());
  }),
  step('typing', async (one, page) => {
    await register(one, 'Tara'); await logPast(page, 60); await page.waitForTimeout(2500);
    const banner = page.getByText('You are signed out, but what you typed is still here.'), expired = async () => {
      await page.context().request.post(BASE + '/test/expire');
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    const again = async () => { ok('then the page is locked', await shows(page.getByText('Continue without account')) && await page.waitForTimeout(300).then(() => true) && !(await page.getByRole('dialog').isVisible())); await signIn(one); await page.waitForTimeout(1500); };
    const past = async weight => { await page.goto('/#/history/new'); await addBench(page, /^Add/); await setWeight(page, weight); await page.getByRole('checkbox', { name: 'Set 1 done' }).click(); };
    // A past workout.
    await past(87.5); await expired();
    ok('the session ends while a workout is typed: the page says so', await shows(banner));
    ok('and keeps the form', await page.getByRole('textbox', { name: /weight/i }).first().inputValue() === '87.5');
    await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, 'closing');
    await page.getByRole('button', { name: 'Save workout' }).click();
    await again(); await until('and what was saved arrives', () => onServer(one), '60 87.5');
    await past(88); await expired(); await shows(banner);
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    await banner.waitFor({ state: 'hidden' });
    ok('signing in again keeps the form', await page.getByRole('textbox', { name: /weight/i }).first().inputValue() === '88');
    await page.getByRole('button', { name: 'Save workout' }).click(); await until('and it arrives', () => onServer(one), '60 87.5 88');
    // An exercise of one's own.
    await page.goto('/#/library'); await page.getByText('Create your own exercise').first().click();
    await page.getByPlaceholder('Exercise name').fill('Sled push'); await page.getByRole('dialog').getByRole('button', { name: 'back', exact: true }).click(); await expired();
    ok('the same for an exercise', await shows(page.getByRole('dialog').getByText('You are signed out, but')) && await page.getByPlaceholder('Exercise name').inputValue() === 'Sled push');
    await shot(page, 'closing-sheet');
    await page.getByRole('button', { name: 'Create exercise' }).click(); await again();
    await until('which arrives', async () => (await page.evaluate(async () => (await (await fetch('/api/data')).json()).state.customEx)).map(ex => ex.n).join(), 'Sled push');
    // Body weight.
    await page.goto('/#/stats'); await page.getByRole('button', { name: 'Log', exact: true }).click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('81.5'); await expired(); await shows(banner);
    ok('and for body weight', await page.getByRole('dialog').getByRole('textbox').first().inputValue() === '81.5');
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click(); await again();
    await until('which arrives as well', async () => (await page.evaluate(async () => (await (await fetch('/api/data')).json()).state.bodyweight)).map(one => one.w).join(), '81.5');
    // Nothing typed: it locks at once, also with a sheet open.
    await page.goto('/#/library'); await page.getByText('Create your own exercise').first().click(); await expired();
    await again();
  }),
  step('backup', async (one, page) => {
    await register(one, 'Bea'); await logPast(page, 60); await page.waitForTimeout(2500);
    await page.goto('/#/settings');
    const file = data => ({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await page.locator('input[type=file][accept*=json]').setInputFiles(file({ workouts: { 0: {} }, routines: [] }));
    ok('a file of another shape is refused at once', await shows(page.getByText('This is not a complete transforma backup. Nothing was changed.')) && !(await page.getByText('Import backup?').isVisible()));
    await until('and nothing is gone', async () => `${weights(await saved(page))}, ${await onServer(one)}`, '60, 60');
    await startEmpty(page); await page.goto('/#/settings');
    await page.route('**/api/data/merge', route => /"replace":true/.test(route.request().postData()) ? route.fulfill({ status: 413, json: { error: 'Too large', code: 'TOO_LARGE' } }) : route.continue());
    await page.locator('input[type=file][accept*=json]').setInputFiles(file({ workouts: [], routines: [] }));
    await page.getByRole('dialog').last().getByRole('button', { name: 'Import', exact: true }).click();
    ok('a backup the server refuses changes nothing', await shows(page.getByText('Nothing was changed. Check your connection')));
    ok('and the workout in progress goes on', !!(await saved(page)).active && weights(await saved(page)) === '60');
  }),
  step('too old', async (one, page) => {
    await register(one, 'Rita'); await logPast(page, 60); await page.waitForTimeout(2500);
    await page.context().route('**/api/data/merge', route => route.fulfill({ status: 426, json: { error: 'Reload', code: 'RELOAD' } }));
    let loads = 0; page.on('load', () => loads++);
    await logPast(page, 72.5);
    ok('a page that is too old says so', await shows(page.getByText('This page is out of date')));
    await shot(page, 'outdated');
    await startEmpty(page); await setWeight(page, 42.5); await page.waitForTimeout(4000);
    ok('and never reloads by itself', loads === 0);
    await page.context().unroute('**/api/data/merge');
    await page.getByRole('button', { name: 'Reload transforma' }).click();
    await until('after a reload everything arrives', () => onServer(one), '60 72.5');
    ok('and the workout in progress goes on', (await saved(page)).active.entries[0].sets[0].w === 42.5);
  }),
  step('no room', async (one, page) => {
    await register(one, 'Nora'); await logPast(page, 60); await page.waitForTimeout(2500);
    await page.context().route('**/api/data/**', route => route.abort());
    // The edits that are noted twice would make room.
    await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('transforma_edits_')) localStorage.removeItem(key); });
    await page.evaluate(() => { let size = 1 << 20; while (size) { try { localStorage.filler = (localStorage.filler || '') + 'x'.repeat(size); } catch { size >>= 1; } } });
    await logPast(page, 72.5);
    ok('without room it says that the change is only on this page', await shows(page.getByText('This browser has no storage space left')));
    await shot(page, 'full');
    await page.context().request.post(BASE + '/test/expire');
    await page.context().unroute('**/api/data/**');
    await logPast(page, 73);
    ok('when the session ends too, the page stays and says so', await shows(page.getByText('You are signed out, and this browser')));
    await shot(page, 'ended');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup', exact: true }).first().click()]);
    const { readFile } = await import('node:fs/promises');
    ok('everything can be exported', /"w": 72\.5/.test(await readFile(await download.path(), 'utf8')));
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    await until('and is sent after signing in again', () => onServer(one), '60 72.5 73');
  })
]);
await browser.close();
