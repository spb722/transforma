/* A client marks the meals of the diet: on Home, on the diet page and with "What did you eat?"; without internet, on a
 * second device, on a rest day, and after another diet came. Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 20-meal-marks.mjs */
import { launch, newIdentity, apiCall, ok, uuid, openProfile } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
const day = n => { const date = new Date(`${iso}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + n); return date.toISOString().slice(0, 10); };
const weekday = n => new Date(`${day(n)}T12:00:00Z`).getUTCDay() || 7;
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const small = (page, area) => page.locator(area).locator('button:visible,input:visible').evaluateAll(all => all.filter(item => {
  const { height, width } = item.getBoundingClientRect(); return Math.round(height) < 44 || Math.round(width) < 44;
}).map(item => item.textContent.trim() || item.getAttribute('aria-label')));
// 375 and 320 px, both themes, and all letters twice as large.
async function look(page, name, area, fullPage = area !== '[role=dialog]') {
  await page.locator(area).first().waitFor();
  ok(`${name}: every button fits a finger`, !(await small(page, area)).length, (await small(page, area)).join());
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 780 });
    for (const theme of SHOTS ? ['dark', 'light'] : ['dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      if (SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png`, fullPage }); }
    }
    ok(`${name}: nothing is wider than ${width} px`, await wide(page) <= 0, `${await wide(page)} px over`);
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const over = await page.locator(area).first().evaluate(area => {
    const items = [area, ...area.querySelectorAll('*')], sizes = items.map(item => parseFloat(getComputedStyle(item).fontSize));
    items.forEach((item, i) => { item.style.fontSize = `${sizes[i] * 2}px`; });
    return [...area.querySelectorAll('*')].filter(item => item.getBoundingClientRect().right > innerWidth + 1 || (item.matches('button,span,b,h2,h3') && item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== 'inline')).map(item => `${item.className || item.tagName} ${item.textContent.slice(0, 20)}`);
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-large.png`, fullPage });
  ok(`${name}: twice as large at 320 px, nothing is cut off`, !over.length && await wide(page) <= 0, over.join());
  await page.locator(area).first().evaluate(area => { for (const item of [area, ...area.querySelectorAll('*')]) item.style.fontSize = ''; });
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
const focus = page => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName);

// A trainer and a client of their own, with a diet and a plan: today is a training day, tomorrow is not.
async function start() {
  const trainer = await join('Tara Test'), client = await join('Asha Test'), { page } = client;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: zone });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' });
  const { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });

  const food = (foodId, name, count, unit, grams) => ({ foodId, name, portion: `${count} ${unit} (${grams} g)`, notes: '', count, unit, grams });
  const rice = count => food('matta-rice-cooked', 'Matta rice', count, 'katori', count * 105);
  const meal = (id, name, time, ...items) => ({ id, slot: id, name, time, notes: '', items });
  const meals = [meal('breakfast', 'Breakfast', '8:00 AM', food('idli', 'Idli', 3, 'idli', 114), food('kerala-sambar', 'Sambar', 1, 'katori', 150)), meal('lunch', 'Lunch', '1:30 PM', rice(1.5), food('nadan-chicken-curry', 'Chicken curry', 1, 'katori', 150)),
    meal('evening', 'Evening snack', '5:00 PM', food('guava', 'Guava', 1, 'medium', 100)), meal('dinner', 'Dinner', '8:30 PM', food('chapati', 'Chapati', 3, 'medium', 120))];
  const targets = { calories: 1600, protein: 105, carbs: 185, fat: 50 };
  const diet = { name: 'Diet for Asha', notes: 'Drink enough water.', targets, meals, rest: { cut: 150, targets: { ...targets, calories: 1450 }, meals: [{ id: 'lunch', items: [rice(1), meals[1].items[1]] }] } };
  let version = 0; const send = async content => { await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'diet', expectedVersion: version, content }); version += 1; };
  await send(diet);
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 0, content: { name: 'Plan', unit: 'kg', days: [{ id: 'Legs', name: 'Legs', weekdays: [weekday(0)], exercises: [{ entryId: 'e1', exerciseId: '0025', name: 'Squat', mode: 'reps', sets: [{ reps: 8, weight: 30 }], restSec: 90, notes: '' }] }] } });
  const marks = async () => (await call(trainer, 'GET', `/api/coaching/workspace?relationshipId=${relationshipId}`)).meals.marks;
  const says = async () => (await marks()).map(mark => `${mark.date === day(0) ? '' : 'yesterday '}${mark.mealId} ${mark.kind}`).sort().join(', ');
  // The page shows a tap before the server has it.
  const server = async (what, expected) => { let now; for (let i = 0; i < 20; i += 1) { now = await says(); if (now === expected) break; await page.waitForTimeout(100); } ok(what, now === expected, now === expected ? '' : now); };
  const button = (name, exact) => page.getByRole('button', { name, exact }), toast = page.locator('#toast'), card = page.locator('.meal-card'), sheet = page.getByRole('dialog');
  const row = name => page.locator('.meal-done').filter({ hasText: name });
  const mark = (mealId, kind, more) => call(client, 'PUT', '/api/coaching/meal-marks', { relationshipId, date: day(0), mealId, kind, at: new Date().toISOString(), ...more });
  return { client, page, relationshipId, diet, send, marks, server, button, toast, card, sheet, row, mark };
}

async function marking() {
  const { client, page, relationshipId, marks, server, button, toast, card, sheet, row } = await start();

  console.log('\n== on Home ==');
  await page.goto('/#/home'); await page.reload(); await card.getByRole('heading', { name: 'Breakfast' }).waitFor();
  ok('nobody is asked about a day before the diet', await page.locator('.meal-nudge').count() === 0);
  await look(page, 'meals-1-home', '.meal-card');
  await card.getByRole('button', { name: 'Ate it' }).tap(); await toast.getByText('Breakfast: Ate it').waitFor(); await card.getByRole('heading', { name: 'Lunch' }).waitFor(); await card.getByText('1 of 4 marked').waitFor();
  await server('one tap is enough', 'breakfast ate');
  await toast.getByRole('button', { name: 'Undo' }).tap(); await card.getByRole('heading', { name: 'Breakfast' }).waitFor(); await server('Undo takes it back', '');
  await card.getByRole('button', { name: 'Ate it' }).press('Enter'); await card.getByRole('heading', { name: 'Lunch' }).waitFor(); await server('with the keyboard as well', 'breakfast ate');
  ok('and the focus stays on the card', await card.evaluate(card => card.contains(document.activeElement)), await focus(page));

  console.log('\n== something else ==');
  await card.getByRole('button', { name: 'Something else' }).tap(); await page.getByRole('heading', { name: 'What did you eat?' }).waitFor(); await server('is saved at once', 'breakfast ate, lunch other');
  await page.getByText('Eaten often').waitFor(); await look(page, 'meals-2-eat', '.meals');
  const search = page.getByLabel('Search a food');
  await search.fill('dosa'); await button(/^Masala dosa/).waitFor(); await look(page, 'meals-3-search', '.meals');
  await button(/^Masala dosa/).tap(); await button('More Masala dosa').tap(); ok('half a serving more', await page.locator('.meal-item output').textContent() === '1½');
  ok('the keyboard goes on at the food', await focus(page) === 'More Masala dosa', await focus(page));
  await search.fill('maggi'); await page.getByText('It is not in our food list yet').waitFor(); await button(/^Add “maggi” as a note/).tap();
  await page.getByText(/^About \d+ kcal, without your note$/).waitFor(); await page.getByText(/^planned \d+$/).waitFor(); await look(page, 'meals-4-plate', '.meals');
  await search.fill('chai'); await button('Save', true).tap(); await card.getByRole('heading', { name: 'Evening snack' }).waitFor();
  for (let i = 0; i < 20 && !(await marks()).find(mark => mark.mealId === 'lunch').items.length; i += 1) await page.waitForTimeout(100);
  const lunch = (await marks()).find(mark => mark.mealId === 'lunch');
  ok('everything arrives, also words that were not added yet', lunch.items.map(item => item.note || `${item.name} ${item.count}`).join() === 'Masala dosa 1.5,maggi,chai' && lunch.open, JSON.stringify(lunch.items));

  console.log('\n== skipped, with a note ==');
  await card.getByRole('button', { name: 'Skipped' }).tap(); await toast.getByRole('button', { name: 'Add a note' }).waitFor(); await look(page, 'meals-5-toast', '#toast', false);
  await toast.getByRole('button', { name: 'Add a note' }).tap(); await sheet.getByText('Evening snack, today. Your trainer can read it.').waitFor(); await look(page, 'meals-6-note', '[role=dialog]');
  await sheet.getByRole('textbox').fill('Not hungry'); await page.keyboard.press('Enter'); await sheet.waitFor({ state: 'detached' });
  for (let i = 0; i < 20 && !(await marks()).find(mark => mark.mealId === 'evening').note; i += 1) await page.waitForTimeout(100);
  ok('the trainer gets the note', (await marks()).find(mark => mark.mealId === 'evening').note === 'Not hungry');

  console.log('\n== the diet page ==');
  await card.getByRole('button', { name: 'Open my diet' }).tap(); await row('Breakfast').waitFor(); await row('“Not hungry”').waitFor(); await row('Masala dosa ×1½, maggi, chai').waitFor();
  await page.getByText('Workout day').waitFor(); await look(page, 'meals-7-diet', '.meals');
  await row('Breakfast').press('Enter'); await page.waitForTimeout(100); ok('Change opens the meal, and the focus is on the answer', /^Ate it/.test(await focus(page)), await focus(page));
  await page.locator('[data-open=breakfast]').getByRole('button', { name: 'Skipped' }).press('Enter'); await row('Breakfast').getByText('Skipped').waitFor(); await page.waitForTimeout(100);
  ok('after it the focus is on the line', /^Breakfast, Skipped/.test(await focus(page)), await focus(page)); await server('a mark can be changed', 'breakfast skip, evening skip, lunch other');
  await toast.getByRole('button', { name: 'Undo' }).tap(); await row('Breakfast').getByText('Ate it').waitFor(); await server('and put back', 'breakfast ate, evening skip, lunch other');
  await row('Lunch').tap(); await button('Change what you ate').tap(); await button('Remove chai').tap(); await button('Back', true).tap();
  await sheet.getByRole('heading', { name: 'Keep this change?' }).waitFor(); await sheet.getByRole('button', { name: 'Keep', exact: true }).tap(); await row('Masala dosa ×1½, maggi').waitFor();
  ok('Back asks before a change is lost', await row('chai').count() === 0);
  await button('Yesterday', true).tap(); await page.locator('[data-open=breakfast]').getByRole('button', { name: 'Ate it' }).tap(); await row('Breakfast').waitFor(); await server('yesterday can be marked', 'breakfast ate, evening skip, lunch other, yesterday breakfast ate');
  await page.goto('/#/home'); await page.locator('.meal-nudge').getByText('3 meals of yesterday are not marked').waitFor(); await page.locator('.meal-nudge').tap(); await row('Breakfast').waitFor(); ok('Home leads to yesterday', await button('Yesterday', true).getAttribute('aria-pressed') === 'true');
  const remind = page.getByRole('switch', { name: /^Remind me at 9 PM/ }); await remind.tap(); await page.waitForFunction(() => document.querySelector('.meal-switch')?.getAttribute('aria-checked') === 'true');
  await page.reload(); await page.waitForFunction(() => document.querySelector('.meal-switch')?.getAttribute('aria-checked') === 'true'); ok('the reminder stays on', true);

  console.log('\n== in a language with long words ==');
  const there = page.url();
  await page.goto('/#/settings'); await page.getByRole('button', { name: /^Language/ }).tap(); await page.getByRole('button', { name: /^Deutsch/ }).tap(); await page.getByText('Sprache', { exact: true }).waitFor(); await page.goto(there);
  await page.getByText('Um 21 Uhr erinnern').waitFor(); await look(page, 'meals-12-german', '.meals');
  await page.goto('/#/home'); await card.getByText('3 von 4 markiert').waitFor(); await look(page, 'meals-13-german-home', '.meal-card');
}

// What goes wrong on the way: two taps at once, full storage, a blocked browser, a new diet while somebody types.
async function trouble() {
  const { client, page, relationshipId, diet, send, marks, server, button, card, sheet, row } = await start();
  const again = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));

  console.log('\n== two taps, and full storage ==');
  await page.goto('/#/home'); await page.reload(); await card.getByRole('heading', { name: 'Breakfast' }).waitFor();
  const box = await card.getByRole('button', { name: 'Ate it' }).boundingBox(), spot = [box.x + box.width / 2, box.y + box.height / 2];
  await page.touchscreen.tap(...spot); await page.waitForTimeout(150); await page.touchscreen.tap(...spot); await page.waitForTimeout(600); await server('a double tap marks one meal', 'breakfast ate');
  const fill = () => page.evaluate(() => { for (let part = 'x'.repeat(1 << 20); part;) try { localStorage.setItem(`fill${localStorage.length}`, part); } catch { part = part.slice(0, part.length >> 1); } });
  await fill();
  await card.getByRole('button', { name: 'Ate it' }).tap(); await server('with full storage a tap is sent all the same', 'breakfast ate, lunch ate'); await card.getByRole('heading', { name: 'Evening snack' }).waitFor();
  await page.waitForTimeout(500); await fill(); await page.route('**/api/coaching/meal-marks', route => route.abort()); await card.getByRole('button', { name: 'Ate it' }).tap(); await card.getByText('This could not be saved.').waitFor();
  ok('what can neither be stored nor sent is not shown as marked', await card.getByRole('heading', { name: 'Evening snack' }).count() === 1);
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('fill')) localStorage.removeItem(key); });

  console.log('\n== signing out with a tap that was not sent ==');
  await card.getByRole('button', { name: 'Skipped' }).tap(); await card.getByText(/^No internet/).waitFor();
  await page.goto('/#/settings'); await page.getByRole('button', { name: /^Sign out/ }).first().tap(); await sheet.getByRole('button', { name: /^Sign out/ }).tap();
  await sheet.getByText('Only on this device: meals you marked. If you sign out now, you may lose it.').waitFor(); ok('it is named, and the person is asked', true);
  await sheet.getByRole('button', { name: 'Stay signed in' }).tap(); await page.unroute('**/api/coaching/meal-marks'); await again(); await server('and it is sent later', 'breakfast ate, evening skip, lunch ate');

  console.log('\n== a new diet while somebody types ==');
  await page.goto(`/#/coaching/${relationshipId}/diet`); await row('Evening snack').tap(); await page.locator('[data-open=evening]').getByRole('button', { name: 'Something else' }).tap();
  const search = page.getByLabel('Search a food'); await search.fill('masala dosa'); await button(/^Masala dosa/).tap(); await search.fill('masala dosa'); await button(/^Masala dosa/).tap();
  ok('a food that is there already is found, and counts once more', await page.locator('.meal-item output').allTextContents().then(all => all.join()) === '2');
  const more = button('More Masala dosa'); for (let i = 0; i < 14; i += 1) await more.click();
  ok('at the most the plus says that it is the most', await page.locator('.meal-item output').textContent() === '9' && await more.getAttribute('aria-disabled') === 'true');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/meals-14-most.png` });
  await search.fill('and tea'); await send({ ...diet, meals: diet.meals.filter(meal => meal.id !== 'evening') }); await again(); await row('Masala dosa ×9, and tea').waitFor();
  for (let i = 0; i < 20 && !(await marks()).find(mark => mark.mealId === 'evening').items.length; i += 1) await page.waitForTimeout(100);
  ok('what was entered is saved, although the meal has left the diet', (await marks()).find(mark => mark.mealId === 'evening').items.map(item => item.note || item.count).join() === '9,and tea');

  console.log('\n== the day, and a browser that may not show messages ==');
  await button('Yesterday', true).press('Enter'); await page.waitForTimeout(300); ok('the focus stays on the day', await focus(page) === 'Yesterday' && await button('Yesterday', true).getAttribute('aria-pressed') === 'true', await focus(page));
  await page.addInitScript(() => { let now = 'default'; Object.defineProperty(Notification, 'permission', { get: () => now }); Notification.requestPermission = async () => (now = 'denied'); }); await page.reload();
  const remind = page.getByRole('switch', { name: /^Remind me at 9 PM/ }), says = 'The reminder is on, but this browser may not show notifications.';
  await remind.tap(); await page.locator('.meals').getByText(says).waitFor(); ok('the page says so, and the reminder stays on', await remind.getAttribute('aria-checked') === 'true');
  await remind.tap(); await page.waitForFunction(() => document.querySelector('.meal-switch').getAttribute('aria-checked') === 'false'); await page.getByText(says).waitFor({ state: 'detached' });
  await remind.tap(); await page.getByText(says).waitFor(); ok('also when they were blocked before', true); await look(page, 'meals-15-blocked', '.meals');
}

async function otherDays() {
  const { client, page, relationshipId, diet, send, server, button, card, row, mark } = await start();
  await mark('breakfast', 'ate'); await mark('evening', 'skip');
  await mark('lunch', 'other', { items: [{ foodId: 'masala-dosa', count: 1.5, unit: 'dosa', grams: 150 }, { note: 'maggi' }] });

  console.log('\n== without internet, and on two devices ==');
  await page.goto('/#/home'); await page.reload(); await card.getByRole('heading', { name: 'Dinner' }).waitFor(); await client.context.setOffline(true);
  await card.getByRole('button', { name: 'Ate it' }).tap(); await card.getByText('All meals are marked').waitFor(); await card.getByText('No internet. Your taps are kept and sent later.').waitFor(); await look(page, 'meals-8-offline', '.meal-card');
  await client.context.setOffline(false); await server('it is sent when the internet is back', 'breakfast ate, dinner ate, evening skip, lunch other');
  await card.getByText(/^No internet/).waitFor({ state: 'detached' });
  await page.route('**/api/coaching/meal-marks', route => route.request().postDataJSON().kind === 'skip' ? route.abort() : route.continue()); await page.goto(`/#/coaching/${relationshipId}/diet`); await row('Dinner').tap(); await page.locator('[data-open=dinner]').getByRole('button', { name: 'Skipped' }).tap(); await page.getByText(/^No internet/).waitFor();
  await page.reload(); await row('Dinner').getByText('Skipped').waitFor(); ok('a kept tap is still there after a reload', true);
  await mark('dinner', null);
  await page.unroute('**/api/coaching/meal-marks'); await page.reload(); await page.locator('[data-open=dinner]').waitFor(); await page.waitForTimeout(500); await server('a later Undo on another device wins, and the older tap does not come back', 'breakfast ate, evening skip, lunch other');
  await page.route('**/api/coaching/foods', route => route.abort()); await page.reload(); await page.locator('[data-open=dinner]').getByRole('button', { name: 'Something else' }).tap(); await page.getByText('The food list needs internet. You can write a note.').waitFor();
  await page.getByLabel('Write a note').fill('Biryani at a wedding'); await button('Save as a note').tap(); await row('Biryani at a wedding').waitFor(); await page.unroute('**/api/coaching/foods');

  console.log('\n== a rest day ==');
  const { workout } = await call(client, 'GET', `/api/coaching/workspace?relationshipId=${relationshipId}`), today = workout.occurrences.find(one => one.scheduledDate === day(0));
  await call(client, 'POST', '/api/coaching/occurrences/swap', { occurrenceId: today.id, expectedVersion: today.version, scheduledDate: day(1), other: null });
  await page.reload();
  await page.goto(`/#/coaching/${relationshipId}/diet`); await page.getByText('On rest days your trainer gives you a little less: Matta rice.').waitFor(); await page.getByText('1,450 kcal').waitFor(); ok('the servings follow a workout that was swapped', true);
  await row('Lunch').tap(); ok('and are smaller', /Matta rice1 katori \(105\u00a0g\)/.test(await page.locator('[data-open=lunch]').textContent()), await page.locator('[data-open=lunch]').textContent());
  await look(page, 'meals-9-rest', '.meals');

  console.log('\n== another diet at noon, typed, with 12 meals ==');
  const LONG = 'After the evening walk with the neighbours';
  await send({ name: 'Typed diet', notes: '', meals: Array.from({ length: 12 }, (_, i) => ({ id: `typed-${i}`, name: i ? `Meal ${i + 1}` : LONG, notes: '', items: [{ name: 'Curd rice with pomegranate and mustard', portion: 'one medium steel bowl', notes: '' }] })) });
  await page.reload(); await page.getByRole('heading', { name: LONG }).waitFor();
  ok('today’s marks are still there', await row('Breakfast').count() === 1 && await row('Masala dosa ×1½').count() === 1 && await row('Planned: Idli, Sambar').count() === 1);
  await page.locator('[data-open=typed-0]').getByRole('button', { name: 'Ate it' }).tap(); await row(LONG).waitFor(); await look(page, 'meals-10-typed', '.meals');
  await page.goto('/#/home'); await card.getByText('1 of 12 marked').waitFor(); await look(page, 'meals-11-typed-home', '.meal-card');
  await page.goto('/#/coaching'); await page.getByRole('button', { name: 'Diet Typed diet, 12 meals' }).waitFor(); ok('meals are marked on Home only', await card.count() === 0);

  console.log('\n== no calories with an eating disorder ==');
  await send(diet);
  await call(client, 'PUT', '/api/coaching/client-details', { relationshipId, expectedVersion: 0, answers: { goal: 'keep', sex: 'f', birthYear: 1997, heightCm: 162, weightKg: 60, units: { height: 'cm', weight: 'kg' }, activity: 1, diet: 'all', allergies: [], otherAllergy: '', meals: null, health: ['eating'], healthHidden: false, injury: '' } });
  await page.goto(`/#/coaching/${relationshipId}/diet`); await page.reload(); await row('Masala dosa').waitFor();
  const none = async what => { const text = await page.locator('#app').innerText(); ok(`${what} has none`, !/kcal|calorie/i.test(text), text.match(/.{20}(kcal|calorie)/i)?.[0]); };
  await none('the diet page'); await row('Lunch').tap(); await button('Change what you ate').tap(); const search = page.getByLabel('Search a food'); await search.fill('porotta'); await button(/porotta/i).first().waitFor(); await none('“What did you eat?”'); await search.fill(''); await page.goto('/#/home'); await card.waitFor(); await none('Home');
}

try {
  // At the same time: none knows of the others.
  const ends = await Promise.allSettled([marking(), otherDays(), trouble()]), broken = ends.find(end => end.reason);
  if (broken) throw broken.reason;
} catch (error) {
  ok('the flow goes on', false, error.message.split('\n').slice(0, 4).join(' '));
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { if (SHOTS) await page.screenshot({ path: `${SHOTS}/stuck-${i}.png` }); console.log(page.url(), (await page.locator('body').innerText()).slice(0, 900).replaceAll('\n', ' | ')); }
} finally { await browser.close(); }
