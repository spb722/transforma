/* The trainer sees what a client marked: in the list, on the page of the week and in the sheet of one day; and gives fewer calories on rest days.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 21-meals-trainer.mjs */
import { launch, newIdentity, apiCall, ok, uuid } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const small = (page, area) => page.locator(area).locator('button:visible').evaluateAll(all => all.filter(button => {
  const { height, width } = button.getBoundingClientRect(), more = parseFloat(getComputedStyle(button, '::after').height) || 0;
  return Math.max(height, more) < 44 || width < 44;
}).map(button => button.textContent.trim() || button.getAttribute('aria-label')));
// 375 and 320 px, both themes, and all letters twice as large. The week scrolls inside its own table.
async function look(page, name, area = '.dm') {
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
    return [...area.querySelectorAll('*')].filter(item => !item.closest('.mw-week') && item.getBoundingClientRect().right > innerWidth + 1).map(item => `${item.className || item.tagName} ${item.textContent.slice(0, 20)}`);
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-large.png`, fullPage: area !== '[role=dialog]' });
  ok(`${name}: twice as large at 320 px, nothing is cut off`, !over.length && await wide(page) <= 0, over.join());
  await page.locator(area).evaluate(area => { for (const item of [area, ...area.querySelectorAll('*')]) item.style.fontSize = ''; });
  await page.setViewportSize(phone.viewport);
}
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

try {
  const trainer = await join('Tara Test'), client = await join('Asha Test'), other = await join('Meera Test'), desk = trainer.page;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  const coach = async (who, clientName) => {
    const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName });
    const { consentVersion } = await call(who, 'POST', '/api/coaching/invitations/preview', { token });
    return (await call(who, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true })).id;
  };
  const relationshipId = await coach(client, 'Asha Test'), otherId = await coach(other, 'Meera Test');
  const workspace = (who = trainer, id = relationshipId) => call(who, 'GET', `/api/coaching/workspace?relationshipId=${id}`);
  const answers = { goal: 'lose', sex: 'f', birthYear: new Date().getFullYear() - 29, heightCm: 162, weightKg: 68, units: { height: 'cm', weight: 'kg' }, activity: 1, diet: 'all', allergies: [], otherAllergy: '', meals: null, health: [], healthHidden: false, injury: '' };
  let told = 0;
  const tell = async more => call(client, 'PUT', '/api/coaching/client-details', { relationshipId, expectedVersion: told++, answers: { ...answers, ...more } });
  await tell({});
  const button = (name, exact) => desk.getByRole('button', { name, exact }), title = name => desk.getByRole('heading', { name, level: 2 }).waitFor();
  const page = async (path, area) => { await desk.goto('about:blank'); await desk.goto(`/#/studio${path}`); await desk.locator(area).first().waitFor(); };
  const diet = async () => { await page(`/clients/${relationshipId}/diet`, '.dm-foot'); await title('Who is it for?'); await button('Next: targets').tap(); await title('Daily targets'); };
  const rest = desk.getByRole('switch', { name: /^Fewer calories on rest days/ }), kcal = async (area = '.dm-calories output') => Number((await desk.locator(area).textContent()).replace(/\D/g, ''));
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), weekday = n => new Date(Date.now() + n * 864e5).getUTCDay() || 7;
  const plan = async (...days) => call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: (await workspace()).workoutAssignmentVersion, content: { name: 'Strength plan', unit: 'kg',
    days: days.map(([name, ...weekdays], i) => ({ id: `d${i}`, name, weekdays, exercises: [{ entryId: `e${i}`, exerciseId: '0025', name: 'Barbell squat', mode: 'reps', sets: [{ reps: 10, weight: 30 }], restSec: 90, notes: '' }] })) } });
  const mark = (mealId, kind, more) => call(client, 'PUT', '/api/coaching/meal-marks', { relationshipId, date: day(0), mealId, kind, note: '', items: [], at: new Date().toISOString(), ...more });

  console.log('\n== without a diet ==');
  await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor();
  await page('', '.trainer-today-row'); ok('both are in the list without a diet', await desk.getByText('No diet yet').count() === 2);
  await page(`/clients/${relationshipId}/meals`, '.mw'); await title('No diet yet'); await look(desk, 'meals-1-none', '.mw');

  console.log('\n== fewer calories on rest days ==');
  await diet(); ok('not without a workout plan', await rest.isDisabled() && await desk.getByText('Asha has no workout plan yet, so there are no rest days.').isVisible());
  await plan(['Every day', 1, 2, 3, 4, 5, 6, 7]); await diet(); ok('nor with one that has no rest days', await rest.isDisabled() && await desk.getByText('Asha’s workout plan has no rest days.').isVisible());
  ok('nothing happens when it is pressed', await rest.press('Space').then(() => rest.getAttribute('aria-checked')) === 'false');
  await plan(['Pull Day', weekday(0), weekday(3)], ['Shoulders, arms and mobility', weekday(2)], ['Legs', weekday(5)]);
  await diet(); await desk.getByText('Asha has 3 rest days a week').waitFor(); ok('off at first', await rest.getAttribute('aria-checked') === 'false');
  const full = await kcal(); ok('one number for every day', await desk.getByText('Workout days', { exact: true }).count() === 0); await rest.press('Space'); await desk.getByText('Workout days', { exact: true }).waitFor(); const rested = '.dm-rest output';
  ok('about 10 % less is suggested', Math.abs((full - await kcal(rested)) - full * .1) <= 25 && await desk.getByText(/less than on workout days \(suggested\)/).isVisible()); await look(desk, 'meals-2-targets');
  const low = await kcal(rested); await button('More calories on rest days').tap(); ok('plus adds 50 kcal', await kcal(rested) === low + 50);
  while (await button('Fewer calories on rest days', true).isEnabled()) await button('Fewer calories on rest days', true).tap();
  await desk.locator('.dm-say', { hasText: 'even at rest' }).first().waitFor(); const least = await kcal(rested); ok('never below what the body needs at rest', least >= 1390, String(least)); await look(desk, 'meals-3-lowest');
  for (const next of ['Next: foods', 'Next: meals', 'See the day']) await button(next).tap();
  await title('Asha’s day'); ok('rest days come first', await button('Rest day', true).getAttribute('aria-pressed') === 'true');
  const servings = await desk.locator('.dm-less').count(); ok('smaller servings are named', servings > 0 && /instead of/.test(await desk.locator('.dm-less').first().textContent())); await look(desk, 'meals-4-rest-day');
  const dinner = desk.locator('.dm-meal', { hasText: 'Dinner' }), kind = async name => { await button(name, true).tap(); await desk.locator(`.dm-seg button[aria-pressed=true]`, { hasText: name }).waitFor(); };
  await kind('Workout day'); const usual = await dinner.textContent(); ok('a workout day keeps its servings', await desk.locator('.dm-less').count() === 0); await look(desk, 'meals-5-workout-day');
  await kind('Rest day'); await dinner.tap(); await title('Dinner on rest days'); await look(desk, 'meals-6-rest-meal');
  const first = desk.locator('.dm-item').first(), before = await first.locator('output').textContent(); await first.getByRole('button', { name: /^More/ }).tap(); const after = await first.locator('output').textContent(); ok('a serving can be changed for rest days', before !== after);
  await button('Done').tap(); await title('Asha’s day'); ok('and it leads back to the rest day', await button('Rest day', true).getAttribute('aria-pressed') === 'true');
  await kind('Workout day'); ok('a workout day has not changed', await dinner.textContent() === usual); await dinner.tap(); await title('Dinner'); await desk.getByText('Rest days follow what you change here').waitFor();
  await desk.goBack(); await title('Asha’s day'); await kind('Rest day'); await desk.locator('.dm-meal', { hasText: 'Evening snack' }).tap(); await title('Evening snack on rest days');
  while (await desk.locator('.dm-item').count()) await desk.locator('.dm-item').first().getByRole('button', { name: /^Less/ }).tap();
  await desk.getByText('This meal is left out on rest days.').waitFor(); await button('Done').tap(); await desk.getByText('Not on rest days').waitFor(); await desk.getByText(/Evening snack: no food\./).waitFor(); ok('a meal can be left out on rest days', await button('Send to Asha').isEnabled()); await look(desk, 'meals-6b-left-out');
  await desk.reload(); await title('Asha’s day'); ok('all of it is still there after a reload', await desk.getByRole('group', { name: 'Kind of day' }).isVisible());
  const send = async () => { await button('Send to Asha').tap(); await desk.getByRole('dialog').getByRole('button', { name: 'Send to Asha' }).tap(); await title('Sent to Asha'); };
  await send(); ok('it says from when it counts', await desk.getByText(/count from today, on every rest day/).isVisible()); await look(desk, 'meals-7-sent');
  const sent = (await workspace()).diet.content; ok('the diet holds the servings of rest days', sent.rest?.cut === full - least && sent.rest.meals.some(meal => meal.id === 'evening' && !meal.items.length) && sent.rest.targets.calories === least, JSON.stringify(sent.rest)?.slice(0, 90));
  await diet(); ok('and opens with them again', await rest.getAttribute('aria-checked') === 'true' && await kcal(rested) === least);
  await plan(['Every day', 1, 2, 3, 4, 5, 6, 7]); await diet(); await rest.press('Space');
  ok('without rest days it can be switched off, and the keyboard stays', await rest.getAttribute('aria-checked') === 'false' && await desk.evaluate(() => document.activeElement.getAttribute('role') === 'switch'));
  await page(`/clients/${relationshipId}`, '.coaching-panel'); await desk.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('transforma_diet_v1_')) localStorage.removeItem(key); });
  await plan(['Pull Day', weekday(0), weekday(3)], ['Shoulders, arms and mobility', weekday(2)], ['Legs', weekday(5)]);
  await tell({ health: ['diabetes'] }); await diet(); ok('with diabetes it is not offered', await rest.count() === 0 && await desk.getByText(/A doctor or dietitian should set these numbers/).isVisible()); await tell({});

  console.log('\n== what the client marked ==');
  await mark('breakfast', 'ate'); await page('', '.trainer-today-row');
  ok('the list counts them', await desk.getByText(/Meals today: 1 of \d marked/).count() === 1);
  await page(`/clients/${relationshipId}/meals`, '.mw-row'); ok('seven days', await desk.locator('.mw-row').count() === 7);
  ok('today is a workout day', /^Today, .*, Pull Day: Breakfast Ate it, Lunch Not marked/.test(await desk.locator('.mw-row').first().getAttribute('aria-label')), await desk.locator('.mw-row').first().getAttribute('aria-label'));
  const { occurrences } = await workspace(client), today = occurrences.find(row => row.scheduledDate === day(0) && row.state === 'scheduled');
  await call(client, 'POST', '/api/coaching/occurrences/swap', { occurrenceId: today.id, expectedVersion: today.version, scheduledDate: day(1), other: null });
  await page(`/clients/${relationshipId}/meals`, '.mw-row'); await desk.locator('.mw-row').first().getByText('Rest day').waitFor(); ok('after a swap it is a rest day', true);
  await desk.locator('.mw-row').first().press('Enter'); const sheet = desk.getByRole('dialog'); await sheet.getByText(/^Rest day · about/).waitFor();
  const restTotal = Math.round(sent.rest.meals.concat(sent.meals.filter(meal => !sent.rest.meals.some(({ id }) => id === meal.id))).flatMap(meal => meal.items).reduce((sum, item) => sum + item.nutrition.calories, 0));
  const shownTotal = Number((await sheet.getByText(/^Rest day · about/).textContent()).match(/of ([\d,]+) kcal/)[1].replace(',', '')); ok('with the servings of a rest day', shownTotal < full, `${shownTotal} of ${full}, ${restTotal}`);
  await look(desk, 'meals-8-day', '[role=dialog]'); await desk.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); ok('the keyboard is back on that day', await desk.evaluate(() => document.activeElement.className === 'mw-row'));
  await page('', '.trainer-today-row'); const open = desk.getByRole('button', { name: /^Open Asha Test’s day: Rest day, Meals today: 1 of \d marked/ }); ok('on a rest day a client stays in the list', await open.isVisible());
  await desk.screenshot({ path: SHOTS ? `${SHOTS}/meals-9-list.png` : undefined, fullPage: true }); await open.tap(); await button('See meals').tap(); await desk.locator('.mw-row').first().waitFor(); ok('and leads to the meals', true);

  console.log('\n== a meal that goes wrong ==');
  // Older days cannot be marked, so the answer of the server is filled in.
  const seen = [], second = { id: 'lunch', type: 'missed', name: 'Lunch', count: 3, skipped: true };
  let more = data => data;
  const filled = change => { more = change; };
  await desk.route('**/api/coaching/workspace?*', async route => { const answer = await route.fetch(), body = await answer.json(); body.data = more(body.data); await route.fulfill({ response: answer, json: body }); });
  await desk.route('**/api/coaching/overview', async route => { const answer = await route.fetch(), body = await answer.json(); for (const item of body.data.items) if (item.relationship.id === relationshipId) item.meals.signs = [sign]; await route.fulfill({ response: answer, json: body }); });
  await desk.route('**/api/coaching/meal-signs/seen', async route => { seen.push(route.request().postDataJSON()); ok('the server takes it', (await route.fetch()).ok()); return route.fulfill({ json: { data: { signs: seen.length > 1 ? [] : [second] } } }); });
  const sign = { id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: false }, of = (date, mealId, kind, extra) => ({ date, mealId, kind, note: '', items: [], calories: kind === 'skip' ? 0 : 400, open: false, planned: { name: mealId === 'dinner' ? 'Dinner' : 'Lunch', time: '8:30 PM', foods: ['Chapati', 'Chicken curry'], calories: 470 }, at: `${date}T20:00:00Z`, ...extra });
  filled(data => ({ ...data, meals: { ...data.meals, days: data.meals.days.map((day, i) => i === 4 ? { ...day, kind: 'workout', workout: 'Shoulders, arms and mobility' } : day), signs: seen.length > 1 ? [] : seen.length ? [second] : [sign], marks: [...data.meals.marks, of(day(-1), 'dinner', 'skip', { note: 'Came home late, went straight to bed' }), of(day(-2), 'lunch', 'ate'),
    of(day(-3), 'dinner', 'other', { items: [{ foodId: 'masala-dosa', name: 'Masala dosa', count: 1.5, unit: 'dosa', grams: 225, calories: 390 }, { note: 'maggi' }], calories: 390, open: true }), of(day(-5), 'dinner', 'skip')] } }));
  await page('', '.trainer-today-row'); await desk.getByText('Everyone else').waitFor(); ok('the list names it first', /Dinner not as planned 3 times/.test(await desk.locator('.trainer-today-row').first().textContent())); await look(desk, 'meals-10-attention', '.coaching-client-list');
  await page(`/clients/${relationshipId}/meals`, '.mw-alert'); await title('Dinner not as planned 3 times'); await look(desk, 'meals-11-sign', '.mw');
  ok('what was different is written down', await desk.getByText('Masala dosa ×1½, maggi').isVisible() && await desk.getByText('“Came home late, went straight to bed”').isVisible());
  await button('Message Asha').tap(); await desk.getByText('The client has not shared a WhatsApp contact number.').waitFor(); ok('no message without a shared number', trainer.context.pages().length === 1);
  await trainer.context.setOffline(true); await button('Message Asha').tap(); await desk.getByText('Could not connect. Check your internet, then try again.').first().waitFor(); ok('without internet it says so in plain words', await desk.getByText('Failed to fetch').count() === 0); await trainer.context.setOffline(false);
  await call(client, 'POST', '/api/coaching/contact/preference', { relationshipId, expectedVersion: 0, enabled: true, whatsAppNumber: '+919876543210' });
  // Nothing leaves this test: the tab is a stand-in.
  await desk.evaluate(() => { window.open = () => (window.draft = { location: { href: '' }, close() {} }); }); await button('Message Asha').tap(); await desk.waitForFunction(() => window.draft.location.href);
  ok('a draft opens in WhatsApp', /^https:\/\/wa\.me\/919876543210\?text=Hi%20Asha%2C%20dinner%20did%20not%20go%20as%20planned/.test(await desk.evaluate(() => window.draft.location.href)));
  await button('Seen').tap(); await title('Lunch skipped 3 times'); ok('Seen names the sign on the page, and a new one is shown', JSON.stringify(seen[0]) === JSON.stringify({ relationshipId, signs: ['dinner'] }), JSON.stringify(seen[0]));
  await button('Seen').focus(); await desk.keyboard.press('Enter'); await desk.locator('.mw-alert').waitFor({ state: 'detached' });
  ok('Seen takes the last sign away', seen.length === 2 && await button('Change the diet').isVisible()); await desk.waitForTimeout(80); ok('and the keyboard goes on below it', await desk.evaluate(() => document.activeElement.className === 'mw-count'));

  console.log('\n== a typed diet with twelve meals ==');
  const names = Array.from({ length: 12 }, (_, i) => i ? `Meal number ${i + 1} with a very long name` : 'Verylongmealnamewithoutanyspaces');
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'diet', expectedVersion: (await workspace()).diet.version, content: { name: 'Typed diet', notes: '', meals: names.map((name, i) => ({ id: `m${i}`, name, notes: '', items: [{ name: 'Dosa', portion: '2', notes: '' }] })) } });
  filled(data => data); await mark('m1', 'ate'); await mark('m2', 'other', { items: [{ note: 'something from a stall' }] });
  await page(`/clients/${relationshipId}/meals`, '.mw-row'); await look(desk, 'meals-12-typed', '.mw');
  ok('the day stays in sight while the meals scroll', await desk.locator('.mw-week').evaluate(async week => { week.scrollLeft = 500; await new Promise(requestAnimationFrame); return week.scrollLeft > 300 && [...week.querySelectorAll('.mw-day')].every(day => Math.abs(day.getBoundingClientRect().left - week.getBoundingClientRect().left) < 1); }));
  await desk.locator('.mw-row').first().tap(); await sheet.getByText('Ate: something from a stall').waitFor();
  ok('no calories are made up', !/kcal|NaN|null/.test((await sheet.textContent()).replace(/Rest day · about[^·]*?known/, ''))); ok('the breakfast of the diet before is still there', /Breakfast\s*Ate it/.test(await sheet.textContent())); await look(desk, 'meals-13-typed-day', '[role=dialog]'); await desk.keyboard.press('Escape');

  console.log('\n== a server without meals ==');
  filled(({ meals, ...data }) => data); await desk.goto('/#/home'); await desk.goto(`/#/studio/clients/${relationshipId}/meals`); await button('Edit diet').waitFor(); ok('the page leads to the client', await button('See meals').count() === 0);
  await page(`/clients/${otherId}`, '.coaching-section-grid'); ok('another client is as before', true);
  await page(`/clients/${relationshipId}/diet`, '.coaching-panel'); await button('Make a diet page by page').tap(); await button('Next: targets').tap(); await title('Daily targets'); ok('and there is no switch for rest days', await rest.count() === 0);
  // A draft from the time when the server knew rest days.
  await button('More calories').tap(); const drafted = await desk.evaluate(() => { const key = Object.keys(localStorage).find(key => key.startsWith('transforma_diet_v1_')), draft = JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify({ ...draft, state: { ...draft.state, restCut: 150 } })); return draft.state.restCut; });
  await desk.reload(); await title('Daily targets'); for (const next of ['Next: foods', 'Next: meals', 'See the day']) await button(next).tap();
  await title('Asha’s day'); ok('nor a second kind of day', drafted === 0 && await desk.getByRole('group', { name: 'Kind of day' }).count() === 0);
} catch (error) {
  ok('the test ran to its end', false, error.message);
  if (SHOTS) for (const [n, context] of browser.contexts().entries()) for (const page of context.pages()) await page.screenshot({ path: `${SHOTS}/error-${n}.png` });
}
await browser.close();
