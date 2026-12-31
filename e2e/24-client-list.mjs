/* The way back from a client to the trainer's list: the same search, filter and place, and the row lights up; a quick second tap opens nothing. And rows answer the finger.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts. One client is shown 25 times; the answer takes 300 ms, as on a phone.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 24-client-list.mjs */
import { webkit } from 'playwright';
import { launch, newIdentity, apiCall, ok, uuid } from './lib.mjs';

const browser = await launch(), safari = await webkit.launch(), { SHOTS, E2E_BASE: baseURL } = process.env;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
async function join(name) {
  const one = await newIdentity(browser, name, phone), { page } = one; page.setDefaultTimeout(8000);
  await page.getByRole('button', { name: 'Create new profile' }).click(); await page.getByPlaceholder('Your name').fill(name);
  await page.getByLabel(/I am 18 or older/).check(); await page.getByRole('button', { name: 'Create passkey' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user);
  return { ...one, id: (await apiCall(one, '/api/me')).payload.user.id };
}
const call = async (who, method, path, body) => {
  const { status, payload } = await apiCall(who, path, { method, body: body && { mutationId: uuid(), ...body } });
  if (status > 299) throw new Error(`${path}: ${status} ${JSON.stringify(payload)}`);
  return payload.data;
};

// `order` changes what the server answers from now on.
async function check(name, page, relationshipId) {
  let order = all => all, y = 0;
  page.setDefaultTimeout(8000);
  await page.route('**/api/coaching/overview', async route => {
    const answer = await route.fetch(), json = await answer.json(), [one] = json.data.items;
    json.data.items = order(Array.from({ length: 25 }, (_, i) => ({ ...one, client: { ...one.client, name: `Client ${String(i + 1).padStart(2, '0')}` }, relationship: i === 19 ? one.relationship : { ...one.relationship, id: `x${i}-${relationshipId}` } })));
    await new Promise(done => setTimeout(done, 300)); await route.fulfill({ response: answer, json }).catch(() => {});
  });
  const row = page.locator('.trainer-today-row', { hasText: 'Client 20' }), rows = page.locator('.trainer-today-row'), search = page.getByLabel('Search clients');
  const top = () => row.evaluate(one => Math.round(one.getBoundingClientRect().top)), back = () => page.getByRole('button', { name: 'Back', exact: true }).click();
  const lit = () => row.evaluate(one => one.getAnimations().some(animation => !(animation instanceof CSSTransition)));
  const tapRow = async () => {
    await row.evaluate(one => window.scrollBy(0, one.getBoundingClientRect().top - 300)); await page.waitForTimeout(400);
    const before = await top(); y = await page.evaluate(() => scrollY); await row.click(); await page.getByRole('heading', { name: 'Workout plan' }).waitFor(); return before;
  };
  const same = async (label, before, words = '') => {
    await row.waitFor(); await page.waitForTimeout(120);
    ok(`${name}, ${label}: the row lights up`, await lit());
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${label}.png` });
    await page.waitForTimeout(700);
    const now = await top();
    ok(`${name}, ${label}: the same place, search and filter`, Math.abs(now - before) <= 2 && await search.inputValue() === words && await page.locator('.trainer-today-filters [aria-pressed=true]').textContent() === `Awaiting check-in25`, `${before} px, then ${now} px`);
    await page.waitForTimeout(700); ok(`${name}, ${label}: and goes out`, !await lit());
  };

  await page.goto('/#/home'); await page.getByText('Your clients').first().click(); await rows.nth(24).waitFor();
  ok(`${name}: a visit from the menu starts empty`, await search.inputValue() === '');
  await search.fill('client'); await page.getByRole('button', { name: /^Awaiting check-in/ }).click();
  ok(`${name}: the search is not in the address`, !/client|checkin/i.test(page.url()), page.url());
  let before = await tapRow(); await back(); await same('arrow', before, 'client');
  before = await tapRow(); await page.goBack(); await same('Back', before, 'client');
  for (const below of ['Manage fees', 'View progress', 'Assign diet', 'Send a weekly plan', 'Ask again or fill them in']) {
    before = await tapRow(); await page.getByRole('button', { name: below }).click(); await page.waitForURL(url => new URL(url).hash.split('/').length === 5);
    await page.waitForTimeout(300); await back(); await page.getByRole('heading', { name: 'Workout plan' }).waitFor(); await back(); await same(below, before, 'client');
  }
  before = await tapRow(); order = all => [...all.slice(0, 9), all[19], ...all.slice(9, 19), ...all.slice(20)]; await back(); await same('another order', before, 'client');
  before = await tapRow(); order = all => all.filter((_, i) => i !== 19); await back(); await rows.nth(23).waitFor(); await page.waitForTimeout(800);
  ok(`${name}: without that client it is the old place`, await rows.count() === 24 && await search.inputValue() === 'client' && Math.abs(await page.evaluate(() => scrollY) - y) <= 2, `${y} px`); order = all => all;

  // A second tap right after the way back falls on whatever is under the finger by now: a client, or at the top "Invite client".
  const start = async () => { await page.goto('/#/home'); await page.getByText('Your clients').first().click(); await rows.nth(24).waitFor(); await search.fill('client'); await page.getByRole('button', { name: /^Awaiting check-in/ }).click(); await page.waitForTimeout(500); };
  await start();
  for (const from of ['a place further down', 'the top']) for (const [label, gap, wanted] of [['two quick taps on the arrow', 60, '#/studio'], ['two taps on the arrow', 200, '#/studio'], ['two taps while the page is busy', 150, '#/studio'], ['Back and a tap', 100, '#/studio'], ['a tap on what is there by now', 700, from === 'the top' ? '#/studio/invitations' : /^#\/studio\/clients\/./]]) {
    await row.waitFor(); if (from === 'the top') await row.evaluate(one => { window.scrollTo(0, 0); one.click(); }); else await tapRow();
    await page.getByRole('heading', { name: 'Workout plan' }).waitFor();
    // Timed in the page, so that a busy computer does not make a slow tap of a quick one.
    await page.getByRole('button', { name: 'Back', exact: true }).evaluate((arrow, [gap, own, busy]) => {
      const { x, y, width, height } = arrow.getBoundingClientRect(), tap = () => document.elementFromPoint(x + width / 2, y + height / 2).closest('button').click();
      if (own) window.history.back(); else tap();
      if (busy) { const from = performance.now(); while (performance.now() - from < gap); tap(); } else setTimeout(tap, gap);
    }, [gap, label.startsWith('Back'), label.endsWith('busy')]);
    await page.waitForTimeout(gap + 500); const { hash } = new URL(page.url());
    ok(`${name}, from ${from}: ${label}`, wanted.test ? wanted.test(hash) : hash === wanted, hash.slice(0, 20)); if (hash !== '#/studio') await start();
  }

  // Coaching ends: that client is gone, the rest is as it was. The answer is made up, the other browser needs the client.
  await page.route('**/api/coaching/relationships/end', route => route.fulfill({ json: { data: {} } }));
  await row.waitFor(); await tapRow(); order = all => all.filter((_, i) => i !== 19); await page.getByRole('button', { name: 'End coaching' }).click(); await page.getByRole('button', { name: 'End coaching' }).last().click();
  await rows.nth(23).waitFor(); await page.waitForTimeout(800);
  ok(`${name}: after End coaching the same search and place`, await search.inputValue() === 'client' && Math.abs(await page.evaluate(() => scrollY) - y) <= 2, `${y} px, then ${await page.evaluate(() => scrollY)} px`);
  await page.goBack(); await page.waitForTimeout(300); ok(`${name}: and the list is there once`, page.url().endsWith('#/home'), page.url()); order = all => all;

  await page.goto('/#/home'); await page.getByText('Your clients').first().click(); await rows.nth(24).waitFor();
  ok(`${name}: a new visit starts empty again`, await search.inputValue() === '' && await page.evaluate(() => scrollY) === 0);

  // A tapped message: the list was never behind this page.
  await page.goto('about:blank'); await page.goto(`/#/studio/clients/${relationshipId}`); await page.getByRole('heading', { name: 'Workout plan' }).waitFor(); await back(); await rows.nth(24).waitFor();
  ok(`${name}: from a link the arrow opens the list`, page.url().endsWith('#/studio') && await search.inputValue() === '');

  // The mouse button stays down: what the finger does, in every browser.
  const press = async (target, label) => {
    await target.scrollIntoViewIfNeeded(); await target.evaluate(one => window.scrollBy(0, one.getBoundingClientRect().top - 300)); await page.waitForTimeout(300);
    const look = () => target.evaluate(one => { const { transform, backgroundColor } = getComputedStyle(one); return { transform, backgroundColor }; }), { x, y, width, height } = await target.boundingBox(), rest = await look(),
      until = async right => { let now = await look(); for (let i = 0; i < 60 && !right(now); i++) { await page.waitForTimeout(50); now = await look(); } return now; };
    await page.mouse.move(x + width / 3, y + height / 2); await page.waitForTimeout(250); await page.mouse.down(); const down = await until(now => now.transform.startsWith('matrix(0.975,'));
    await page.mouse.move(2, 2); await page.mouse.up(); const after = await until(now => now.backgroundColor === rest.backgroundColor && now.transform !== down.transform);
    ok(`${name}: ${label} answers the finger`, down.transform.startsWith('matrix(0.975') && down.backgroundColor !== rest.backgroundColor && after.transform !== down.transform && after.backgroundColor === rest.backgroundColor, JSON.stringify([rest, down, after]));
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.mouse.move(x + width / 3, y + height / 2); await page.mouse.down(); const calm = await until(now => now.backgroundColor === down.backgroundColor);
    ok(`${name}: ${label} only changes its colour with less motion`, /^(none|matrix\(1, 0, 0, 1, 0, 0\))$/.test(calm.transform) && calm.backgroundColor === down.backgroundColor, JSON.stringify(calm));
    await page.mouse.move(2, 2); await page.mouse.up(); await page.emulateMedia({ reducedMotion: 'no-preference' });
  };
  await press(rows.nth(5), 'a client');
  await page.goto('/#/library'); await press(page.locator('.exercise-list .row').nth(3), 'an exercise');
  const plan = page.locator('.exercise-list .row').nth(3).getByRole('button', { name: 'Plan' }), box = await plan.boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); await page.waitForTimeout(150);
  ok(`${name}: the button inside the row does not press the row`, !await page.locator('.exercise-list .row').nth(3).evaluate(one => getComputedStyle(one).transform.includes('0.975')));
  await page.mouse.move(2, 2); await page.mouse.up();
  await page.goto('/#/plan'); await press(page.locator('button.row').nth(2), 'a day of the plan');
  // The week is on Home once there is a plan. It opens on the first week of the plan, and today is one week back.
  await page.goto('/#/plans/start?id=beginner-gym-full-body-3'); await page.getByRole('button', { name: 'Next Monday' }).click(); await page.getByRole('button', { name: 'Start plan' }).click(); await page.getByText('Your plan is ready').waitFor();
  await press(page.locator('.daycell').first(), 'a day'); await press(page.locator('.trainer-cta').first(), 'the big button'); await page.getByRole('button', { name: 'Previous week' }).click(); await press(page.locator('.daycell.today'), 'today');
}

try {
  const trainer = await join('Tara Test'), client = await join('Cem Test');
  const boss = await (await browser.newContext({ baseURL })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Cem Test' });
  const { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });
  await trainer.page.goto('/#/home'); await trainer.page.reload(); await trainer.page.getByText('Your clients').first().waitFor();
  const storageState = await trainer.context.storageState();
  await Promise.all([['Chromium', browser], ['WebKit', safari]].map(async ([name, engine]) => check(name, await (await engine.newContext({ baseURL, storageState, ...phone })).newPage(), id)));
} catch (error) { console.log(error); process.exitCode = 1; } finally { await browser.close(); await safari.close(); }
