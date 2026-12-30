/* Somebody else signs in on this browser while a page of the first person is still open. That page
 * stays the first person's: it asks, sends and stores nothing as the second. Needs a TEST server with the Coach on and its
 * stand-in for the provider ({"enabled":true,"provider":"fixture"} in coach.json of its data folder):
 *
 *   E2E_BASE=http://localhost:3597 E2E_APP=http://localhost:5597 E2E_DATA=/tmp/a-test-data-folder node 12-other-person.mjs */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { launch, newIdentity, passkeys, register, signIn, apiCall, exportCredentials, importCredentials, ok } from './lib.mjs';
import { addBench, logPast, onServer, saved, setWeight, shot, shows, signOut, startEmpty, through, until, weights } from './workouts.mjs';

const browser = await launch(), throughApp = through(browser, () => process.env.E2E_APP);
const person = async label => {
  const one = await newIdentity(throughApp, label);
  one.page.setDefaultTimeout(15000); one.page.removeAllListeners('console');
  return one;
};
// E2E_ONLY names one of them.
const step = async (label, run) => {
  if ((process.env.E2E_ONLY || label) !== label) return;
  const one = await person(label);
  try { await run(one, one.page, text => `${label}: ${text}`); } catch (error) { ok(label, false, error.message.split('\n').slice(0, 3).join(' ')); }
  await one.context.close();
};
// What the server has on its disk, for anybody, the jobs for the provider included.
const onDisk = (text, dir = process.env.E2E_DATA) => readdirSync(dir).some(name => {
  const path = `${dir}/${name}`;
  return statSync(path).isDirectory() ? onDisk(text, path) : readFileSync(path).includes(text);
});
const onDevice = (page, text) => page.evaluate(text => JSON.stringify({ ...localStorage, ...sessionStorage }).includes(text), text);
const coachOf = async one => { const { payload } = await apiCall(one, '/api/coach/status'); return payload.job || payload.pending ? 'busy' : 'nothing'; };
const consent = async one => !!(await apiCall(one, '/api/data')).payload.state?.coach?.consent;
const other = page => page.getByText('Somebody else is signed in on this browser now');
const coachOn = async page => {
  await page.goto('/#/coach');
  await page.getByRole('button', { name: 'See what it would use' }).click();
  await page.getByRole('button', { name: 'I understand — turn the Coach on' }).click();
  await page.getByText('The Coach is on').first().waitFor();
};
const answer = async (page, secret) => {
  await page.goto('/#/coach/intake');
  await page.getByRole('button', { name: 'Get stronger' }).click();
  await page.getByRole('button', { name: 'New to lifting' }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('textbox').fill(secret);
  await page.getByRole('button', { name: 'Next' }).click();
};
const build = page => page.getByRole('button', { name: 'Build my plan' }).click();
/* Ana signs out in a second tab, and Ben signs in there. */
const inSecondTab = async (one, name) => {
  const page = await one.context.newPage(); page.setDefaultTimeout(15000);
  await page.goto('/'); await page.waitForTimeout(1000);
  await signOut(page); await page.getByRole('button', { name: 'Create new profile' }).waitFor();
  const tab = { page, context: one.context, ...await passkeys(page) };
  await register(tab, name); await page.waitForTimeout(1000);
  return tab;
};
const asked = page => { const all = []; page.on('request', request => { const { pathname } = new URL(request.url()); if (pathname.startsWith('/api/')) all.push({ path: pathname, whose: request.headers()['x-transforma-person'] || null }); }); return all; };
const wake = page => page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });

await Promise.all([
  step('Coach', async (one, page, is) => {
    const secret = 'ANA-HEART-1', ana = await register(one, 'Ana'); await coachOn(page); await page.waitForTimeout(1500);
    await answer(page, secret);
    const ben = await inSecondTab(one, 'Ben'), sent = asked(page);
    ok(is('the page says that somebody else is signed in'), await shows(other(page)));
    await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, 'coach-other');
    await wake(page); await build(page); await page.waitForTimeout(1500);
    ok(is('and that the answers were not sent'), await shows(page.getByText('Your answers for the Coach are private')));
    ok(is('nothing left the page'), !sent.some(({ path }) => path !== '/api/me' && path !== '/api/config'), sent.map(({ path }) => path).join(' '));
    ok(is('the Coach of Ben has nothing'), await coachOf(ben) === 'nothing');
    ok(is('nor has the server or the provider'), !onDisk(secret));
    ok(is('nor this device'), !await onDevice(ben.page, secret));
    ok(is('Ben has no profile of Ana'), !await consent(ben));
    // Ana's own passkey is in the first tab.
    await page.getByRole('button', { name: 'Sign in with passkey' }).click(); await other(page).waitFor({ state: 'hidden' });
    await build(page); await page.waitForURL(/#\/coach$/);
    await until(is('signed in again, Ana sends them after all'), async () => String(onDisk(secret)), 'true');
    ok(is('as Ana'), sent.filter(({ path }) => path === '/api/coach/plan').map(({ whose }) => whose).join() === ana.id && (await apiCall(one, '/api/me')).payload.user.id === ana.id);
    // The same for answers that are changed later, when the session ends.
    const later = 'ANA-HEART-3'; await page.goto('/#/coach/intake?edit=1');
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('textbox').fill(later); await page.getByRole('button', { name: 'Next' }).click();
    await ben.page.goto('/'); await ben.page.reload(); await ben.page.getByText('Hi Ana').waitFor(); await signOut(ben.page);
    ok(is('changed answers: the page says that Ana is signed out'), await shows(page.getByText('You are signed out. Your answers for the Coach are private')));
    await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(1000);
    ok(is('and they are neither stored nor sent'), !await onDevice(page, later) && !onDisk(later));
  }),
  // The page has not heard of the new sign-in, so here the server decides.
  step('only the server', async (one, page, is) => {
    const secret = 'ANA-HEART-2', ana = await register(one, 'Ada'), ben = await person('Bob'); await register(ben, 'Bob');
    await coachOn(page); await coachOn(ben.page); await page.waitForTimeout(2000);
    await answer(page, secret);
    const own = await one.context.cookies(), sent = asked(page), answers = [];
    page.on('response', async response => { if (response.url().endsWith('/api/coach/plan')) answers.push(`${response.status()} ${(await response.json().catch(() => ({}))).code}`); });
    await one.context.addCookies(await ben.context.cookies());
    await build(page);
    ok(is('the page says that somebody else is signed in'), await shows(other(page)));
    await until(is('the server refused'), async () => answers.join(), '409 OTHER_ACCOUNT');
    ok(is('because the page said whose it is'), sent.find(({ path }) => path === '/api/coach/plan').whose === ana.id);
    const before = sent.length; await wake(page); await build(page); await page.waitForTimeout(1500);
    ok(is('from then on it asks nothing'), !sent.slice(before).some(({ path }) => path !== '/api/me' && path !== '/api/config'));
    ok(is('the Coach of Bob has nothing'), await coachOf(ben) === 'nothing');
    ok(is('nor has the server or the provider'), !onDisk(secret));
    ok(is('nor this device'), !await onDevice(page, secret));
    // Turning the Coach off deletes what the server has for it.
    await one.context.addCookies(own); page.once('dialog', dialog => dialog.accept()); await page.reload(); await page.waitForTimeout(1500);
    await page.goto('/#/coach'); await page.getByText('Turn the Coach off').waitFor();
    await one.context.addCookies(await ben.context.cookies());
    await page.getByText('Turn the Coach off').click(); await page.getByRole('dialog').last().getByRole('button', { name: 'Turn off', exact: true }).click();
    ok(is('the Coach of Bob stays on, and Ada is told'), await shows(page.getByText('Somebody else is signed in')) && await page.waitForTimeout(1000).then(() => consent(ben)));
    await one.context.addCookies(own);
    ok(is('and her own is not half off'), await consent(one));
    await ben.context.close();
  }),
  step('a workout', async (one, page, is) => {
    const ana = await register(one, 'Amy'); await logPast(page, 60); await page.waitForTimeout(2000);
    await page.goto('/#/history/new'); await addBench(page, /^Add/); await setWeight(page, 87.5); await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    const ben = await inSecondTab(one, 'Bea'), sent = asked(page);
    ok(is('the page says that somebody else is signed in'), await shows(other(page)));
    ok(is('and keeps the form'), await page.getByRole('textbox', { name: /weight/i }).first().inputValue() === '87.5');
    await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, 'workout-other');
    await wake(page); await page.waitForTimeout(1500);
    ok(is('nothing left the page'), !sent.some(({ path }) => path !== '/api/me' && path !== '/api/config'), sent.map(({ path }) => path).join(' '));
    const kept = () => ben.page.evaluate(id => ({ data: JSON.parse(localStorage.getItem('transforma_data_' + id))?.state, coaching: localStorage.getItem('coaching_v1_' + id) }), ana.id);
    await page.getByRole('button', { name: 'Save workout' }).click();
    await until(is('it is stored on the device for Amy'), async () => weights((await kept()).data), '60 87.5');
    ok(is('without any trainer page of Bea'), !(await kept()).coaching);
    await page.waitForTimeout(1000); await page.goto('/#/home');
    ok(is('then the page is of Bea'), await shows(page.getByText('Hi Bea')));
    ok(is('who has none of it'), weights(await saved(page)) === '' && await onServer(ben) === '');
    await signOut(page); await page.getByRole('button', { name: 'Create new profile' }).waitFor(); await signIn(one);
    await until(is('and Amy sends it when she signs in again'), () => onServer(one), '60 87.5');
  }),
  // The session ends, and the button of the notice is used with the passkey of somebody else.
  step('the notice', async (one, page, is) => {
    const amy = await register(one, 'Ava'); await logPast(page, 60); await page.waitForTimeout(2000);
    const ben = await person('Bix'); await register(ben, 'Bix');
    const mine = await exportCredentials(one), use = async (credentials, count) => { await one.cdp.send('WebAuthn.clearCredentials', { authenticatorId: one.authenticatorId }); await importCredentials(one, credentials, count); };
    await page.goto('/#/history/new'); await addBench(page, /^Add/); await setWeight(page, 87.5); await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    const typed = () => page.getByRole('textbox', { name: /weight/i }).first().inputValue({ timeout: 2000 }).catch(() => 'gone');
    await one.context.clearCookies(); await wake(page);
    ok(is('says that Ava is signed out'), await shows(page.getByText('You are signed out, but what you typed is still here')));
    await use(await exportCredentials(ben), 500);
    await page.getByRole('button', { name: 'Sign in with passkey' }).click();
    ok(is('then that somebody else is signed in'), await shows(other(page)));
    ok(is('nobody is welcomed'), !await page.getByText('Welcome back').isVisible());
    ok(is('the form is still there'), await typed() === '87.5', await typed());
    await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, 'notice-other');
    await page.getByRole('button', { name: 'Save workout' }).click();
    await until(is('it is stored on the device for Ava'), () => page.evaluate(id => JSON.parse(localStorage.getItem('transforma_data_' + id))?.state.workouts.map(w => w.entries[0].sets[0].w).sort().join(' '), amy.id), '60 87.5');
    await page.waitForTimeout(1000); await page.goto('/#/home');
    ok(is('then the page is of Bix'), await shows(page.getByText('Hi Bix')));
    ok(is('who has none of it'), weights(await saved(page)) === '' && await onServer(ben) === '');
    await signOut(page); await page.getByRole('button', { name: 'Create new profile' }).waitFor(); await use(mine, 900); await signIn(one);
    await until(is('and Ava sends it when she signs in again'), () => onServer(one), '60 87.5');
    await ben.context.close();
  }),
  step('a timer', async (one, page, is) => {
    await register(one, 'Alf'); await startEmpty(page); await setWeight(page, 40); await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    const resting = page.getByRole('button', { name: 'Skip' });
    ok(is('Alf is resting'), await shows(resting));
    await one.context.clearCookies(); await wake(page); await page.getByRole('button', { name: 'Create new profile' }).waitFor();
    // On the same page: loading it again would stop the timer anyway.
    await page.getByRole('button', { name: 'Create new profile' }).click(); await page.getByPlaceholder('Your name').fill('Bo'); await page.getByLabel(/I am 18 or older/).check();
    await page.getByRole('button', { name: 'Create passkey' }).click(); await page.waitForFunction(() => JSON.parse(localStorage.transforma_person || 'null')?.user?.name === 'Bo'); await page.waitForTimeout(500);
    ok(is('Bo is not'), !await resting.isVisible());
  })
]);
await browser.close();
