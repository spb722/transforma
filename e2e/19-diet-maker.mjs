/* A trainer makes a diet page by page: asks for the details, goes through the five pages, sends it, and changes it later.
 * The client sees the targets and the calories of each meal. A typed diet still opens as before.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 19-diet-maker.mjs */
import { launch, newIdentity, apiCall, ok, uuid, openProfile } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Rounded: while a page slides in, 44 px can measure 43.99999.
const small = (page, area) => page.locator(area).locator('button:visible').evaluateAll(all => all.filter(button => {
  const { height, width } = button.getBoundingClientRect(), more = parseFloat(getComputedStyle(button, '::after').height) || 0;
  return Math.round(Math.max(height, more)) < 44 || Math.round(width) < 44;
}).map(button => button.textContent.trim() || button.getAttribute('aria-label')));
// 375 and 320 px, both themes, and all letters twice as large.
async function look(page, name, area = '#app .dm') {
  ok(`${name}: every button fits a finger`, !(await small(page, area)).length, (await small(page, area)).join());
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 780 });
    for (const theme of SHOTS ? ['dark', 'light'] : ['dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      if (SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png`, fullPage: area !== '[role=dialog]' }); }
    }
    ok(`${name}: nothing is wider than ${width} px`, await wide(page) <= 0, `${await wide(page)} px over`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const over = await page.locator(area).evaluate(area => {
    const items = [area, ...area.querySelectorAll('*')], sizes = items.map(item => parseFloat(getComputedStyle(item).fontSize));
    items.forEach((item, i) => { item.style.fontSize = `${sizes[i] * 2}px`; });
    return [...area.querySelectorAll('*')].filter(item => item.getBoundingClientRect().right > innerWidth + 1).map(item => `${item.className || item.tagName} ${item.textContent.slice(0, 20)}`);
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-large.png`, fullPage: area !== '[role=dialog]' });
  ok(`${name}: twice as large at 320 px, nothing is cut off`, !over.length && await wide(page) <= 0, over.join());
  await page.locator(area).evaluate(area => { for (const item of [area, ...area.querySelectorAll('*')]) item.style.fontSize = ''; });
  await page.setViewportSize(phone.viewport);
}
async function join(name) {
  const one = await newIdentity(browser, name, phone), { page } = one; page.setDefaultTimeout(8000);
  await openProfile(page); await page.getByPlaceholder('Your name').fill(name);
  await page.getByLabel(/I am 18 or older/).check(); await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user);
  return { ...one, id: (await apiCall(one, '/api/me')).payload.user.id };
}
const call = async (who, method, path, body) => {
  const { status, payload } = await apiCall(who, path, { method, body: body && { mutationId: uuid(), ...body } });
  if (status > 299) throw new Error(`${path}: ${status} ${JSON.stringify(payload)}`);
  return payload.data;
};

try {
  const trainer = await join('Tara Test'), client = await join('Asha Test'), desk = trainer.page;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' });
  const { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });
  const details = () => call(trainer, 'GET', `/api/coaching/client-details?relationshipId=${relationshipId}`).then(({ details }) => details);
  const answers = { goal: 'lose', sex: 'f', birthYear: new Date().getFullYear() - 29, heightCm: 162, weightKg: 68, units: { height: 'cm', weight: 'kg' }, activity: 1, diet: 'all', allergies: ['peanut'], otherAllergy: '', meals: null, health: null, healthHidden: false, injury: '' };
  const tell = async more => call(client, 'PUT', '/api/coaching/client-details', { relationshipId, expectedVersion: (await details())?.version || 0, answers: { ...answers, ...more } });
  const sentDiet = () => call(trainer, 'GET', `/api/coaching/workspace?relationshipId=${relationshipId}`).then(({ diet }) => diet);
  const button = (name, exact) => desk.getByRole('button', { name, exact }), title = name => desk.getByRole('heading', { name, level: 2 }).waitFor();
  const open = async () => { await desk.goto('/#/home'); await desk.goto(`/#/studio/clients/${relationshipId}/diet`); };

  // How far the big button is from the bottom of the window, once the page has come in.
  const gaps = [], gap = async () => { await desk.waitForTimeout(500); gaps.push(await desk.evaluate(() => Math.round(innerHeight - document.querySelector('.dm-foot .btn').getBoundingClientRect().bottom))); };

  console.log('\n== nothing is known yet ==');
  await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor(); await open(); await title('Who is it for?');
  ok('no way on without the details', await button('Next: targets').isDisabled());
  await look(desk, 'web-1-missing');
  await button('Ask Asha to fill them in').tap(); await button('You asked Asha').waitFor();
  ok('asked once, not twice', await button('You asked Asha').isDisabled());
  await desk.goto(`/#/studio/clients/${relationshipId}/diet?page=5`); await title('Who is it for?'); ok('an address cannot jump over what is missing', true);

  console.log('\n== the five pages ==');
  await tell({ units: { height: 'ft', weight: 'lb' } }); await open(); await button(/^Height\s*5 ft 4 in/).waitFor(); await button(/^Weight\s*150 lb/).waitFor(); ok('height and weight are in the units that were chosen', true);
  await tell({}); await open(); await desk.getByText('Asha filled this in.').waitFor(); await look(desk, 'web-2-client'); await gap();
  for (const [name, step] of [['Age', 'about'], ['Weight', 'body'], ['Daily activity', 'act']]) {
    const there = desk.waitForURL(new RegExp(`/details\\?edit=${step}&back=diet`)); await button(new RegExp(`^${name}`)).tap(); await there; await open(); await title('Who is it for?');
  }
  ok('each box leads to its page of the details', true);
  await button('Next: targets').press('Enter'); await title('Daily targets');
  ok('the title of the new page has the focus', await desk.evaluate(() => document.activeElement.tagName === 'H2'));
  await desk.getByText('Health is open. Ask Asha before you set targets.').waitFor(); await look(desk, 'web-3-targets'); await gap();
  const calories = async () => Number((await desk.locator('.dm-calories output').textContent()).replace(/\D/g, '')), first = await calories();
  await button('More calories').tap(); ok('plus adds 50 kcal', await calories() === first + 50); await button('Reset calories').tap(); ok('Reset brings it back', await calories() === first);
  while (await button('Less calories').isEnabled()) await button('Less calories').tap();
  await desk.getByText(/This is the lowest/).waitFor(); await button('Reset calories').tap();
  await button('How is this worked out?').tap(); await desk.getByText('Their body at rest').waitFor(); await look(desk, 'web-4-worked-out', '[role=dialog]');
  await desk.keyboard.press('Escape'); await desk.getByRole('dialog').waitFor({ state: 'detached' });
  await button('Next: foods').tap(); await title('Which foods?'); await look(desk, 'web-5-foods'); await gap();
  await button('Seafood').tap(); await button('Puttu').tap(); await button('Find another food').tap();
  await desk.getByLabel('Food name').fill('പാവയ്ക്ക'); await button(/^Leave out Bitter gourd/).tap(); await look(desk, 'web-6-find', '[role=dialog]');
  await desk.getByLabel('Food name').fill('peanut'); ok('an allergy cannot be allowed', await desk.getByRole('dialog').getByText('Allergy').count() > 0);
  await button('Done').tap(); await button(/^Bitter gourd.*left out/).waitFor();
  await desk.reload(); await title('Which foods?'); await button(/^Bitter gourd.*left out/).waitFor(); ok('the draft is still there after a reload', await button('Seafood').getAttribute('aria-pressed') === 'true');
  await button('Next: meals').tap(); await title('Which meals?');
  const usual = [/^Breakfast/, /^Lunch/, /^Evening snack/, /^Dinner/];
  for (const name of usual) await desk.getByRole('switch', { name }).tap();
  ok('without a meal there is no way on', await button('See the day').isDisabled());
  for (const name of usual) await desk.getByRole('switch', { name }).tap();
  await look(desk, 'web-7-meals'); await gap(); await button('See the day').tap(); await title('Asha’s day'); await look(desk, 'web-8-day'); await gap();
  ok('the big button is in one place on all five pages', gaps.length === 5 && new Set(gaps).size === 1, gaps.join());
  await button(/^Breakfast/).tap(); await title('Breakfast'); await look(desk, 'web-9-meal');
  await button(/^More /).first().tap(); await button('Add a food').tap(); await desk.getByLabel('Food name').fill('peanut');
  ok('a food with the allergy is not offered', await desk.getByRole('dialog').getByText('Not in our list yet.').count() === 1);
  await desk.getByLabel('Food name').fill('apple, with'); await desk.getByRole('dialog').getByRole('button', { name: /^Apple/ }).tap(); await button('More apple').waitFor();
  await desk.goBack(); await title('Asha’s day'); await button(/^Breakfast.*apple/).waitFor(); ok('the browser’s Back closes the meal and keeps the change', true);

  console.log('\n== sending ==');
  const send = async () => { await button('Send to Asha').tap(); await desk.getByRole('dialog').getByRole('button', { name: 'Send to Asha' }).tap(); };
  await tell({ diet: 'egg' }); await send();
  await desk.getByText(/details have changed\. Check the day again/).waitFor(); ok('answers that changed meanwhile stop it once', !await sentDiet());
  await send(); await title('Sent to Asha'); await look(desk, 'web-10-sent');
  const { content } = await sentDiet();
  ok('older versions of the app find a name and a portion for every food', content.meals.length === 4 && content.meals.every(meal => meal.items.length && meal.items.every(item => item.name && item.portion)));
  ok('nothing in it is meat or fish', !/chicken|beef|fish|ayala|prawn/i.test(JSON.stringify(content.meals)));
  ok('no health or allergy goes along', !/allerg|health/i.test(JSON.stringify(content)));

  console.log('\n== the client reads it ==');
  await client.page.goto(`/#/coaching/${relationshipId}/diet`); await client.page.getByText('Daily targets').waitFor();
  ok('each meal has its calories', await client.page.getByText(/about [\d,]+ kcal/).count() === 4); ok('they are called estimates', await client.page.getByText(/^These numbers are estimates/).count() === 1);
  await look(client.page, 'web-11-client-diet', '.coaching-main');

  console.log('\n== the weekly check-in ==');
  const mine = client.page, tap = name => mine.getByRole('button', { name, exact: true }).tap(), sentTitle = mine.getByRole('heading', { name: 'Sent to your trainer' });
  const checkIn = () => call(client, 'GET', `/api/coaching/workspace?relationshipId=${relationshipId}`).then(({ checkIn }) => checkIn);
  await mine.goto(`/#/coaching/${relationshipId}/check-in`); await tap('Most of it'); await mine.getByLabel('Notes, optional').fill('Line one\nLine two'); await tap('Send to your trainer'); await sentTitle.waitFor();
  const report = await mine.locator('.checkin-sent').innerText(), clock = await mine.evaluate(at => { const d = new Date(at); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`; }, (await checkIn()).updatedAt);
  ok('what was sent is shown, line by line, and the form is gone', /Followed most of it\s+Line one\nLine two/.test(report) && await mine.locator('textarea').count() === 0, report);
  ok('with the time on the client’s own clock', report.includes(clock), clock);
  await tap('Change it'); await mine.getByLabel('Notes, optional').fill('Typed here');
  const before = await checkIn(); await call(client, 'PUT', '/api/coaching/check-ins', { relationshipId, weekStart: before.weekStart, expectedVersion: before.version, adherence: 'all', notes: 'From the other phone', weightValue: null, weightUnit: 'kg' });
  await tap('Send the change'); await mine.getByText(/What you typed is still here/).waitFor(); ok('a check-in changed on another phone is not overwritten', await mine.getByLabel('Notes, optional').inputValue() === 'Typed here' && (await checkIn()).notes === 'From the other phone');
  await tap('Use the newer one'); await sentTitle.waitFor(); ok('the newer one is shown, and nothing about typed text', /From the other phone/.test(await mine.locator('.checkin-sent').innerText()) && !await mine.getByText(/What you typed/).count());

  console.log('\n== changing it later ==');
  await open(); await title('Who is it for?'); await button('Next: targets').tap(); await button('Next: foods').tap(); await title('Which foods?');
  ok('the choices are still known', await button('Seafood').getAttribute('aria-pressed') === 'true' && await button('Puttu').getAttribute('aria-pressed') === 'true');
  ok('a wider kind of food than Asha eats cannot be chosen', await button('Eats all', true).isDisabled() && await button('Veg', true).isEnabled() && await button('Veg + egg', true).isEnabled());
  await look(desk, 'web-5b-kinds'); await button('Asha eats veg + egg. Change it in their details.').tap(); await desk.waitForURL(/\/details\?edit=food&back=diet/); ok('that line leads to the answer', true);
  await tell({ diet: 'veg' }); await open(); await title('Who is it for?'); await button('Next: targets').tap(); await button('Next: foods').tap(); await title('Which foods?');
  ok('an open diet follows a narrower kind', await button('Veg', true).getAttribute('aria-pressed') === 'true' && await button('Veg + egg', true).isDisabled());
  const drafts = () => desk.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('transforma_diet_v1_')).length);
  await tell({ diet: 'egg', allergies: ['peanut', 'egg', 'milk', 'gluten'] });
  await desk.goto(`/#/studio/clients/${relationshipId}`); await desk.getByText(/Asha’s details changed after this diet was sent\. It holds /).waitFor(); ok('a sent diet that no longer fits is pointed out', true); if (SHOTS) await desk.screenshot({ path: `${SHOTS}/web-15-doubt.png`, fullPage: true });
  await tell({ health: ['diabetes', 'med'] }); await open(); await desk.getByText(/Asha’s details say: Diabetes, medicine every day/).waitFor(); await look(desk, 'web-12-care');
  await button('Next: targets').tap(); await title('Daily targets');
  const typed = ['Calories (kcal)', 'Protein (g)', 'Fat (g)'].map(name => desk.getByLabel(name));
  ok('no number is suggested', (await Promise.all(typed.map(input => input.inputValue()))).join('') === '' && await desk.getByText('Suggested').count() === 0 && await button('Next: foods').isDisabled());
  for (const [i, number] of ['1800', '90', '50'].entries()) await typed[i].fill(number);
  await desk.getByText('That leaves 248 g of carbs.').waitFor(); await look(desk, 'web-13-typed-targets'); ok('with the doctor’s numbers it goes on', await button('Next: foods').isEnabled());
  const again = async more => { await tell(more); await open(); await title('Who is it for?'); await button('Next: targets').tap(); await title('Daily targets'); return typed[0].inputValue(); };
  ok('the names of the conditions are not in the draft', !await desk.evaluate(() => /diabetes|"med"|health/.test(Object.entries(localStorage).filter(([key]) => key.startsWith('transforma_diet_v1_')).join())));
  ok('they stay when another answer changes', await again({ health: ['diabetes', 'med'], weightKg: 69 }) === '1800');
  ok('and when a condition is taken away', await again({ health: ['diabetes'] }) === '1800');
  ok('but not when one is added', await again({ health: ['diabetes', 'kidney'] }) === '');
  for (const [i, number] of ['1800', '90', '50'].entries()) await typed[i].fill(number);
  await desk.route('**/api/coaching/progress?*', async route => { const answer = await route.fetch(), body = await answer.json(); body.data.weight = [{ date: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), value: 66, unit: 'kg' }]; await route.fulfill({ response: answer, json: body }); });
  await open(); ok('a weigh-in from before the weight was changed does not count', /68 kg/.test(await button(/^Weight/).textContent()));
  await desk.route('**/api/coaching/client-details?*', async route => { const answer = await route.fetch(), body = await answer.json(); body.data.details.changed.weight = new Date(Date.now() - 5 * 864e5).toISOString(); await route.fulfill({ response: answer, json: body }); });
  await open(); ok('one from after it does, also when other answers changed today', /66 kg/.test(await button(/^Weight/).textContent()));
  await button(/^Weight/).tap(); await desk.getByRole('spinbutton', { name: 'Weight' }).waitFor(); ok('and the wheel opens at the same number', /^66/.test(await desk.getByRole('spinbutton', { name: 'Weight' }).getAttribute('aria-valuetext')));
  await desk.unrouteAll({ behavior: 'wait' }); await open(); await title('Who is it for?'); await button('Next: targets').tap(); await title('Daily targets');

  await typed[1].fill('20'); await button('Next: foods').tap(); await button('Next: meals').tap(); await button('See the day').tap(); await title('Asha’s day');
  await desk.getByText(/\d+ g of protein over the doctor’s number\./).waitFor(); await look(desk, 'web-13b-over'); ok('too much of a doctor’s number is pointed out', await desk.locator('.dm-sum div', { hasText: 'Protein' }).locator('.off').count() === 1);
  await button(/^Lunch/).tap(); await title('Lunch');
  const foodsLeft = () => desk.locator('.dm-item').count();
  for (let left = await foodsLeft(); left; left = await foodsLeft()) {
    const less = desk.locator('.dm-item').last().getByRole('button', { name: /^Less/ }); await less.focus();
    while (await foodsLeft() === left) await desk.keyboard.press('Enter');
    await desk.waitForTimeout(60);
    ok(`the keyboard stays in the list with ${left - 1} foods left`, await desk.evaluate(() => !!document.activeElement.closest('.dm-item, .dm-add')));
  }

  console.log('\n== a typed diet ==');
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'diet', expectedVersion: (await sentDiet()).version, content: { name: 'Typed diet', notes: '', meals: [{ id: 'm1', name: 'Breakfast', notes: '', items: [{ name: 'Dosa', portion: '2', notes: '' }] }] } });
  const check = desk.getByRole('button', { name: /^Check the diet/ });
  const visit = async () => { await desk.goto('/#/home'); const read = desk.waitForResponse(/client-details/); await desk.goto(`/#/studio/clients/${relationshipId}`); await read; await desk.waitForTimeout(150); return check.count(); };
  await tell({ health: ['diabetes', 'kidney'], weightKg: 70 }); ok('a new weight says nothing about a typed diet', await visit() === 0);
  await tell({ health: ['diabetes', 'kidney'], weightKg: 70, otherAllergy: 'kiwi' }); ok('a new allergy calls for a look at a typed diet', await visit() === 1);
  await open(); await desk.getByText(/A newer diet was sent to Asha/).waitFor(); await look(desk, 'web-14-newer'); await button('Use the newer one').tap();
  await desk.getByLabel('Diet name').waitFor(); ok('it opens in the editor for typing', await desk.getByLabel('Diet name').inputValue() === 'Typed diet');
  await button('Make a diet page by page').tap(); await title('Who is it for?'); await button('Type a diet yourself').tap(); await desk.getByLabel('Diet name').waitFor(); ok('nothing is asked when nothing is lost, and either way leads to the other', true);
  await client.page.goto('/#/coaching'); await client.page.goto(`/#/coaching/${relationshipId}/diet`); await client.page.getByText('Typed diet').waitFor();
  ok('the client sees a typed diet as before', await client.page.getByText(/kcal|Daily targets/).count() === 0);

  console.log('\n== from the pages to a typed diet ==');
  await tell({}); await button('Make a diet page by page').tap(); await title('Who is it for?'); await button('Gain muscle').tap(); await button('Type a diet yourself').tap();
  const sheet = desk.getByRole('dialog'); await sheet.getByText('This makes it a typed diet. Targets and calories go away.').waitFor(); await sheet.getByRole('button', { name: 'Keep the pages' }).tap(); await sheet.waitFor({ state: 'detached' });
  ok('“Keep the pages” keeps the draft', await button('Gain muscle').getAttribute('aria-pressed') === 'true' && await drafts() === 1);
  await button('Type a diet yourself').tap(); await sheet.getByRole('button', { name: 'Type it myself' }).tap(); await desk.getByLabel('Diet name').waitFor(); ok('“Type it myself” opens the editor', await drafts() === 0);

  console.log('\n== every language on a small phone ==');
  await button('Make a diet page by page').tap(); await title('Who is it for?'); await button('Next: targets').tap(); await button('Next: foods').tap(); await button('Next: meals').tap(); await button('See the day').tap(); await send(); await title('Sent to Asha');
  const own = client.page, over = [], english = [];
  const words = async () => (await own.locator('.coaching-main, .coaching-nav nav').allInnerTexts()).join('\n');
  let shown = 'English';
  for (const language of ['English', 'Deutsch', 'Español', 'Français', 'Italiano', 'Português', 'Polski', 'Türkçe', 'Русский', '中文', '한국어', 'हिन्दी']) {
    for (const page of [own, desk]) {
      await page.setViewportSize({ width: 320, height: 780 });
      if (language !== shown) { await page.goto('/#/settings'); await page.getByRole('button', { name: shown }).tap(); await page.getByRole('dialog').getByRole('button', { name: language }).tap(); await page.getByRole('dialog').waitFor({ state: 'detached' }); }
    }
    shown = language;
    await own.goto('/#/home'); await own.goto(`/#/coaching/${relationshipId}/diet`); await own.locator('.diet-targets').waitFor();
    const cut = await own.evaluate(() => [...document.querySelectorAll('.coaching-app *')].filter(item => item.getClientRects().length && item.getBoundingClientRect().right > innerWidth + 1).map(item => item.textContent.slice(0, 30)));
    if (await wide(own) > 0 || cut.length) over.push(`${language}: client ${cut}`);
    if (SHOTS) await own.screenshot({ path: `${SHOTS}/lang-${language}.png`, fullPage: true });
    if (language !== 'English') for (const text of ['My diet', 'My workouts', 'Coaching', 'Back', 'Updated', 'Daily targets', 'Breakfast', 'Lunch', 'Evening snack', 'Dinner', 'estimates', 'Reading this page', ' AM', ' PM']) if (new RegExp(`(^|\\W)${text}`, 'm').test(await words()) && !(text === 'Coaching' && ['Deutsch', 'Español', 'Français', 'Italiano', 'Português', 'Polski'].includes(language))) english.push(`${language}: ${text}`);
    await desk.goto('/#/home'); await desk.goto(`/#/studio/clients/${relationshipId}/diet`); await desk.locator('.dm-tiles').waitFor();
    for (const page of [1, 2, 3, 4, 5]) { if (page > 1) await desk.locator('.dm-foot button').tap(); await desk.waitForTimeout(40); if (await wide(desk) > 0) over.push(`${language}: page ${page}`); }
    await desk.locator('.dm-meal').first().tap(); await desk.locator('.dm-item').first().waitFor(); if (await wide(desk) > 0) over.push(`${language}: meal`);
  }
  ok('nothing is wider than 320 px in any language', !over.length, over.join(' | ')); ok('the client’s page has no English words left', !english.length, english.join(' | '));

  console.log('\n== the end of coaching ==');
  await open(); await title('Who is it for?'); await button('Lose fat').tap(); await button('Gain muscle').tap(); ok('a draft is on the device', await drafts() === 1);
  for (const next of ['Next: targets', 'Next: foods', 'Next: meals', 'See the day']) await button(next).tap();
  const { version } = (await call(client, 'GET', '/api/coaching/bootstrap')).relationships.find(one => one.id === relationshipId);
  await call(client, 'POST', '/api/coaching/relationships/end', { relationshipId, expectedVersion: version });
  await send(); await desk.getByText('Coaching with Asha has ended.').waitFor(); ok('sending says that coaching has ended', await drafts() === 0);
} catch (error) {
  ok('the test ran to its end', false, error.message);
  if (SHOTS) for (const [n, context] of browser.contexts().entries()) for (const page of context.pages()) await page.screenshot({ path: `${SHOTS}/error-${n}.png` });
}
await browser.close();
