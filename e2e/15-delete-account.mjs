/* Agreeing to the terms, and deleting an account with a real passkey. Needs a TEST server started with
 * OPERATOR_NAME, OPERATOR_EMAIL, ADMIN_USERNAME=admin and ADMIN_PASSWORD=admin-password-for-tests, and
 * the site in front of it. All accounts it makes are deleted again.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 15-delete-account.mjs */
import { launch, newIdentity, apiCall, ok } from './lib.mjs';

const browser = await launch(), BOX = /I am 18 or older/, KEY = 'transforma_person';
const shot = async (page, name) => process.env.SHOTS && await page.waitForTimeout(500) === undefined && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
const phone = async label => { const one = await newIdentity(browser, label); await one.page.setViewportSize({ width: 390, height: 844 }); one.page.setDefaultTimeout(15000); return one; };
const person = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null')?.user || null, KEY);
const signedIn = async page => { await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || 'null')?.user, KEY); return person(page); };
const leftOf = (page, id) => page.evaluate(id => Object.entries(localStorage).filter(([key, value]) => key.includes(id) || value.includes(id)).map(([key]) => key), id);
const create = async (page, name, tick = true) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Create new profile' }).click();
  await page.getByPlaceholder('Your name').fill(name);
  if (tick) await page.getByLabel(BOX).check();
  await page.getByRole('button', { name: 'Create passkey' }).click();
};
const remove = page => page.getByRole('button', { name: 'Delete my account' }).click();
const gone = page => page.getByRole('heading', { name: 'Your account is deleted' }).waitFor();

try {
  console.log('\n== the pages ==');
  const reader = await browser.newContext({ baseURL: process.env.E2E_BASE, javaScriptEnabled: false }), plain = await reader.newPage();
  await plain.setViewportSize({ width: 390, height: 844 });
  for (const [path, title] of [['/privacy', 'Privacy policy'], ['/terms', 'Terms of use'], ['/delete-account', 'Delete your account']]) {
    await plain.goto(path); ok(`${path} without JavaScript`, await plain.getByRole('heading', { level: 1 }).textContent() === title);
    await shot(plain, `page${path.replace('/', '-')}`);
  }

  console.log('\n== a new member ==');
  const ana = await phone('ana'), { page } = ana;
  await create(page, 'Ana Test', false);
  await page.getByText('Please tick the box first.').waitFor(); await shot(page, 'sign-up');
  ok('no account without the box', await person(page) === null);
  await page.getByLabel(BOX).check(); await page.getByRole('button', { name: 'Create passkey' }).click();
  const { id, agreed } = await signedIn(page);
  ok('the server knows the version', /^\d{4}-/.test(agreed), agreed);
  await page.waitForTimeout(1500); ok('and does not ask again', !await page.getByText('Before you go on').isVisible());

  console.log('\n== a member from before the terms ==');
  const ben = await phone('ben'), old = ben.page;
  await old.route('**/api/register/options', route => route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), agreed: undefined }) }));
  await create(old, 'Ben Test'); const benId = (await signedIn(old)).id;
  await old.getByText('Before you go on').waitFor(); await shot(old, 'question');
  await old.keyboard.press('Escape'); ok('stays until it is answered', await old.getByText('Before you go on').isVisible());
  await old.getByRole('button', { name: 'Agree and continue' }).click(); await old.getByText('Please tick the box first.').waitFor();
  await old.getByLabel(BOX).check(); await old.getByRole('button', { name: 'Agree and continue' }).click();
  await old.getByText('Before you go on').waitFor({ state: 'hidden' }); await old.reload(); await old.waitForTimeout(1500);
  ok('asked only once', !await old.getByText('Before you go on').isVisible() && !!(await person(old)).agreed);

  console.log('\n== deleting ==');
  await page.goto('/#/settings'); await page.getByRole('button', { name: 'lb', exact: true }).click(); await page.getByRole('button', { name: 'Delete my account' }).scrollIntoViewIfNeeded(); await shot(page, 'settings'); await remove(page);
  await page.getByText('It cannot be undone').waitFor(); await shot(page, 'delete');
  await page.evaluate(() => { const real = navigator.credentials.get; navigator.credentials.get = () => { navigator.credentials.get = real; return Promise.reject(new DOMException('no', 'NotAllowedError')); }; });
  await remove(page); await page.getByText('Not confirmed, so nothing was deleted.').waitFor();
  ok('a cancelled passkey deletes nothing', (await apiCall(ana, '/api/me')).payload.user?.id === id);
  const second = await ana.context.newPage(); await second.goto('/#/home'); await second.getByText('Hi Ana').waitFor();
  await remove(page); await gone(page); await shot(page, 'deleted');
  ok('nothing of the person is in the browser', (await leftOf(page, id)).length === 0, (await leftOf(page, id)).join());
  await second.getByRole('button', { name: 'Sign in with passkey' }).waitFor(); ok('the other tab is signed out', true);
  await page.getByRole('button', { name: 'Close' }).click(); await page.getByRole('button', { name: 'Sign in with passkey' }).click();
  await page.getByText(/unknown passkey/).waitFor(); ok('the passkey opens nothing any more', true);

  console.log('\n== without the app, signed out ==');
  await ben.context.clearCookies(); await old.evaluate(() => localStorage.clear());
  await old.goto('/delete-account'); await old.getByRole('link', { name: 'Delete my account on this website' }).click();
  await old.getByText('Sign in first').waitFor(); await shot(old, 'delete-signed-out');
  await old.getByRole('button', { name: 'Sign in with passkey' }).click(); await old.getByText('You confirm this with your passkey.').waitFor();
  // The answer gets lost, but the server has done it.
  await old.route('**/api/account/delete', async route => { await route.fetch(); await route.abort(); });
  await remove(old); await gone(old); ok('deleted', (await leftOf(old, benId)).length === 0);

  console.log('\n== by the admin ==');
  const cleo = await phone('cleo'); await create(cleo.page, 'Cleo Test'); await signedIn(cleo.page);
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); boss.setDefaultTimeout(15000);
  await boss.goto('/#/admin'); await boss.locator('#admin-username').fill('admin'); await boss.locator('#admin-password').fill('admin-password-for-tests'); await boss.keyboard.press('Enter');
  await boss.getByText('Cleo Test').first().click(); await boss.getByRole('button', { name: 'Delete account…' }).click();
  const button = boss.getByRole('button', { name: 'Delete account', exact: true }); ok('needs the name', await button.isDisabled());
  await boss.getByPlaceholder('Type the name to confirm').fill('Cleo Test'); await shot(boss, 'admin'); await button.click(); await boss.getByText('Account deleted').waitFor();
  ok('the member is out', (await apiCall(cleo, '/api/me')).status === 401);
} finally { await browser.close(); }
