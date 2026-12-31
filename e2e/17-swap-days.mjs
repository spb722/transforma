/* Swapping workout days on a phone: the client swaps today, undoes it, rests today, brings a day forward and swaps
 * back; the trainer sees it, puts it back, and swaps right in the week and from the page of one workout.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 17-swap-days.mjs */
import { launch, newIdentity, apiCall, ok, uuid } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
const day = n => { const date = new Date(`${iso}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + n); return date.toISOString().slice(0, 10); };
const weekday = n => new Date(`${day(n)}T12:00:00Z`).getUTCDay() || 7;
const wide = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Every button that can be seen: big enough for a finger, and no word cut off.
const small = (page, area) => page.locator(area).locator('button:visible').evaluateAll(all => all.filter(button => {
  const { height, width } = button.getBoundingClientRect(); return Math.round(height) < 44 || Math.round(width) < 44 || button.scrollWidth > button.clientWidth + 1;
}).map(button => button.textContent.trim()));
// Words that break in the middle, with letters of twice the size: a line in such a place holds only a part of a word.
const broken = (page, area) => page.locator(area).evaluateAll(all => {
  const found = [], range = document.createRange();
  for (const area of all) for (const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT); walk.nextNode();) {
    const { textContent: text, parentElement } = walk.currentNode;
    if (!parentElement.getClientRects().length || parentElement.closest('.sr-only')) continue;
    for (const { 0: word, index } of text.matchAll(/\S+/g)) {
      range.setStart(walk.currentNode, index); range.setEnd(walk.currentNode, index + word.length);
      if (new Set([...range.getClientRects()].map(box => Math.round(box.top))).size > 1) found.push(word);
    }
  }
  return found;
});
// Every text of this area grows, as with a browser's text setting.
async function large(page, area, name) {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const [size, scale] of [['200 %', 2], ['130 %', 1.3], ['the usual size', 1]]) {
    await page.locator(area).evaluate((area, scale) => {
      const items = [area, ...area.querySelectorAll('*')]; for (const item of items) item.dataset.size ||= parseFloat(getComputedStyle(item).fontSize);
      for (const item of items) item.style.fontSize = scale === 1 ? '' : `${item.dataset.size * scale}px`;
    }, scale);
    const words = await broken(page, area), tight = await small(page, area);
    ok(`${name}, ${size}: no word is broken`, !words.length, words.join()); ok('and nothing is too wide', await wide(page) <= 0 && !tight.length, tight.join());
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${scale}.png` });
  }
  await page.setViewportSize(phone.viewport);
}
const focus = page => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent || '');

// At 360 px in both themes, and then back.
async function shot(page, name) {
  const before = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 780 });
  for (const theme of SHOTS ? ['dark', 'light'] : ['dark']) {
    const was = await page.evaluate(theme => { const root = document.documentElement, was = root.dataset.theme; root.dataset.theme = theme; return was || ''; }, theme);
    if (SHOTS) { await page.waitForTimeout(450); await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` }); }
    await page.evaluate(was => { document.documentElement.dataset.theme = was; }, was);
  }
  ok(`${name}: nothing is wider than 360 px`, await wide(page) <= 0, `${await wide(page)} px over`);
  await page.setViewportSize(before);
  ok(`${name}: nothing is wider than 390 px`, await wide(page) <= 0, `${await wide(page)} px over`);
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
  const trainer = await join('Tara Test'), client = await join('Asha Test'), { page } = client, desk = trainer.page;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: zone });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' });
  const { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });
  const exercise = (n, name) => ({ entryId: `e${n}`, exerciseId: '0025', name, mode: 'reps', sets: [12, 10, 8].map(reps => ({ reps, weight: 30 })), restSec: 90, notes: '' });
  const workout = (id, n, ...names) => ({ id, name: id, weekdays: [weekday(n)], exercises: names.map((name, i) => exercise(id + i, name)) });
  // A long name, because that is where a narrow phone breaks.
  const LONG = 'Shoulders, arms and mobility', plan = [workout('Legs', 0, 'Barbell squat', 'Leg press', 'Leg curl'), workout('Chest', 2, 'Barbell bench press', 'Cable fly'), workout(LONG, 3, 'Dumbbell shoulder press'), workout('Back', 6, 'Pull up')];
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 0, content: { name: 'Strength plan', unit: 'kg', days: plan } });
  // What the server says is on each day.
  const onServer = async () => {
    const { workout: { occurrences } } = await call(trainer, 'GET', `/api/coaching/workspace?relationshipId=${relationshipId}`);
    return Array.from({ length: 7 }, (_, n) => occurrences.find(row => row.scheduledDate === day(n) && row.state !== 'canceled')?.prescription.dayName || '-').join(' | ');
  };
  const START = ['Legs', '-', 'Chest', LONG, '-', '-', 'Back'].join(' | '), week = (...names) => names.join(' | ');
  const is = async (what, expected) => { const now = await onServer(); ok(what, now === expected, now === expected ? '' : now); };

  console.log('\n== the client swaps today ==');
  await page.reload(); await page.goto('/#/home');
  const card = page.locator('.trainer-block'), sheet = page.getByRole('dialog'), toast = page.locator('#toast');
  await card.getByRole('heading', { name: 'Legs' }).waitFor(); await shot(page, 'client-1-today');
  ok('the buttons of the card fit a finger', !(await small(page, '.trainer-block')).length, (await small(page, '.trainer-block')).join());
  await card.getByRole('button', { name: 'See exercises' }).tap(); await sheet.getByText('Barbell squat').waitFor(); await shot(page, 'client-2-exercises');
  await sheet.getByRole('button', { name: 'Close' }).tap(); await sheet.waitFor({ state: 'detached' });
  const swapDay = card.getByRole('button', { name: /^Swap day, Legs/ });
  await swapDay.tap(); await sheet.getByRole('heading', { name: 'Swap Legs' }).waitFor(); await shot(page, 'client-3-choose');
  ok('the choices fit a finger', !(await small(page, '[role=dialog]')).length, (await small(page, '[role=dialog]')).join());
  ok('three workouts and three free days', await sheet.locator('.swap-list button').count() === 3 && await sheet.locator('.swap-free button').count() === 3);
  ok('each says where Legs goes', (await sheet.locator('.swap-list button').allTextContents()).every(text => /Legs moves to \w+/.test(text)));
  await large(page, '[role=dialog]', 'client-3-choose');
  await page.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' });
  ok('closed without a choice, the focus is on the button again', /^Swap day, Legs/.test(await focus(page)), await focus(page)); await is('and nothing has changed', START);
  await swapDay.tap(); await sheet.getByRole('button', { name: /Chest/ }).tap(); await toast.getByText('Chest is today.').waitFor(); await sheet.waitFor({ state: 'detached' });
  await card.getByRole('heading', { name: 'Chest' }).waitFor(); await card.getByText(/^Legs is now on/).waitFor(); await shot(page, 'client-4-done');
  await is('both workouts have moved', week('Chest', '-', 'Legs', LONG, '-', '-', 'Back'));
  ok('the focus is on "Swap back"', /^Swap back, Chest/.test(await focus(page)), await focus(page)); ok('Undo fits a finger', !(await small(page, '#toast')).length);
  await page.evaluate(() => document.activeElement.blur()); await toast.getByRole('button', { name: 'Undo' }).press('Enter');     // with a keyboard, from nowhere
  await card.getByRole('heading', { name: 'Legs' }).waitFor(); await swapDay.waitFor(); await is('Undo puts both back', START);
  ok('after Undo the focus is on "Swap day"', /^Swap day, Legs/.test(await focus(page)), await focus(page));

  console.log('\n== the client rests today, and brings a day forward ==');
  await swapDay.tap(); await sheet.locator('.swap-free button').first().tap(); await card.getByRole('heading', { name: 'Rest day' }).waitFor(); await shot(page, 'client-5-rest');
  await is('Legs went to a free day', week('-', 'Legs', 'Chest', LONG, '-', '-', 'Back')); await toast.waitFor(); 
  await card.getByRole('button', { name: /^Swap back/ }).tap(); await card.getByRole('heading', { name: 'Legs' }).waitFor(); await is('Swap back brings it back', START);
  await swapDay.tap(); await sheet.locator('.swap-list').getByRole('button', { name: /Chest/ }).tap(); await card.getByRole('heading', { name: 'Chest' }).waitFor(); await toast.getByText('Chest is today.').waitFor();
  const number = n => String(Number(day(n).slice(8))); const cell = async n => { if (weekday(n) <= weekday(0)) await page.getByRole('button', { name: 'Next week' }).tap(); await page.locator('.daycell').filter({ has: page.locator('.num', { hasText: new RegExp(`^${number(n)}$`) }) }).tap(); };
  await cell(3); await card.getByRole('button', { name: 'Do it today' }).tap(); await toast.getByText(`${LONG} is today.`).waitFor(); await is('a second swap', week(LONG, '-', 'Legs', 'Chest', '-', '-', 'Back'));
  await toast.getByRole('button', { name: 'Undo' }).tap(); await toast.getByText('Chest is today.').waitFor(); await is('Undo takes back only that one', week('Chest', '-', 'Legs', LONG, '-', '-', 'Back'));
  await page.reload(); await card.getByText(/^Legs is now on/).waitFor(); ok('and the first is still the client\'s own', await page.getByText('Moved by your trainer').count() === 0);
  await card.getByRole('button', { name: /^Swap back/ }).tap(); await card.getByRole('heading', { name: 'Legs' }).waitFor(); await is('and can be taken back as well', START);
  await cell(3); await card.getByRole('heading', { name: LONG }).waitFor(); await card.getByText(/^Legs moves to/).waitFor(); await shot(page, 'client-6-coming-day');
  await card.getByRole('button', { name: 'Do it today' }).tap(); await card.getByText(/^Legs is now on/).waitFor(); await is('it is done today, Legs that day', week(LONG, '-', 'Chest', 'Legs', '-', '-', 'Back')); await shot(page, 'client-7-long-name');
  ok('the focus is on the card', !/^(|\s*Home.*)$/.test(await focus(page)) && await card.evaluate(card => card.contains(document.activeElement)), await focus(page));
  await toast.getByRole('button', { name: 'Undo' }).tap(); await card.getByRole('heading', { name: 'Legs' }).waitFor(); await is('Undo here as well', START);
  ok('and the focus is on the card again', await card.evaluate(card => card.contains(document.activeElement)), await focus(page));
  await cell(3); await card.getByRole('button', { name: 'Do it today' }).tap(); await card.getByText(/^Legs is now on/).waitFor();
  await page.goto('/#/workout'); await page.getByRole('button', { name: /^Swap back/ }).waitFor(); await shot(page, 'client-8-start');
  await page.goto('/#/plan'); await page.getByText('Your trainer plans this. You can swap days.').waitFor(); await shot(page, 'client-9-plan');
  await page.goto(`/#/coaching`); await page.getByRole('button', { name: /^Swap back/ }).waitFor(); await shot(page, 'client-10-coaching');

  console.log('\n== without the internet ==');
  await page.goto('/#/home'); await card.getByRole('button', { name: /^Swap back/ }).waitFor(); await client.context.setOffline(true);
  await card.getByRole('button', { name: /^Swap back/ }).tap(); await toast.getByText('Could not connect. Check your internet, then try again.').waitFor();
  ok('nothing moves on the page', await card.getByRole('heading', { name: LONG }).isVisible()); await client.context.setOffline(false); await is('nor on the server', week(LONG, '-', 'Chest', 'Legs', '-', '-', 'Back'));

  console.log('\n== the trainer sees it, and puts it back ==');
  await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor(); await desk.goto(`/#/studio/clients/${relationshipId}/workout`);
  const at = n => desk.locator(`[data-date="${day(n)}"]`), told = desk.locator('#toast'), hint = desk.locator('.day-hint'), weeks = desk.locator('.day-weeks');
  await at(0).getByText('Swapped by Asha').waitFor(); await weeks.scrollIntoViewIfNeeded(); await shot(desk, 'trainer-1-swapped-by-client');
  ok('both days say so', await weeks.getByText('Swapped by Asha').count() === 2); ok('every button of the week fits a finger', !(await small(desk, '.day-weeks')).length, (await small(desk, '.day-weeks')).join());
  await large(desk, '.day-weeks', 'trainer-1-swapped-by-client'); await weeks.evaluate(list => list.scrollIntoView());
  const lower = at(7).locator('.day-act'), top = () => lower.evaluate(button => Math.round(button.getBoundingClientRect().top - button.closest('.day-weeks').getBoundingClientRect().top)), before = await top();
  await lower.tap(); await hint.getByText(/^Tap the day/).waitFor(); ok('nothing jumps while a day is chosen', await top() === before, `${before} ${await top()}`);
  await at(7).locator('.day-name').tap({ force: true }); await hint.getByText(/^Tap the day/).waitFor({ state: 'detached' }); ok('a tap anywhere on the day counts', true);
  await desk.getByRole('button', { name: /^Put back/ }).tap(); await told.getByText(/Legs is on/).waitFor(); await at(0).getByText('Legs').waitFor(); await is('one tap puts it back', START);

  console.log('\n== the trainer swaps in the week ==');
  await at(0).getByRole('button', { name: /^Swap Legs/ }).tap(); await hint.getByText('Tap the day to swap Legs with').waitFor(); await weeks.evaluate(list => list.scrollIntoView()); await shot(desk, 'trainer-2-choose');
  ok('own row says Cancel, workouts "Swap here", rest days "Move here"', /Cancel$/.test(await at(0).textContent()) && /Swap here$/.test(await at(2).textContent()) && /Move here$/.test(await at(1).textContent()));
  ok('the focus is on Cancel', /^Cancel, Legs/.test(await focus(desk)), await focus(desk));
  await large(desk, '.day-weeks', 'trainer-2-choose');
  await at(0).getByRole('button', { name: /^Cancel/ }).tap(); ok('Cancel ends it', await hint.textContent() === ''); await is('without a change', START);
  await at(0).getByRole('button', { name: /^Swap Legs/ }).tap(); const row = await at(2).boundingBox(); await desk.touchscreen.tap(row.x + 40, row.y + row.height / 2);   // the whole row, not only its word
  await told.getByText(/Legs is on .*Chest is on/).waitFor(); await at(2).getByText('Legs').waitFor(); await shot(desk, 'trainer-3-done'); await is('two taps swap two days', week('Chest', '-', 'Legs', LONG, '-', '-', 'Back'));
  ok('the row says where it comes from', /From \w+, \d+/.test(await at(2).textContent()), await at(2).textContent()); ok('the focus is on the day that was tapped', /^Swap Legs/.test(await focus(desk)), await focus(desk));
  await told.getByRole('button', { name: 'Undo' }).tap(); await at(0).getByText('Legs').waitFor(); await is('Undo', START);
  await at(0).getByRole('button', { name: /^Swap Legs/ }).tap(); await at(1).getByRole('button', { name: /^Move here/ }).tap(); await at(1).getByText('Legs').waitFor(); await is('onto a rest day', week('-', 'Legs', 'Chest', LONG, '-', '-', 'Back'));
  ok('the old day says so', /Now a rest day/.test(await at(0).textContent()));

  console.log('\n== on the page of one workout ==');
  await at(1).getByRole('button', { name: /^Legs/ }).tap(); const details = desk.locator('.workout-details'); await details.getByRole('button', { name: /^Put back on/ }).waitFor();
  await details.getByLabel('Move Legs to another date').fill(day(2)); await details.getByRole('button', { name: 'Swap with Chest' }).waitFor(); await details.scrollIntoViewIfNeeded(); await shot(desk, 'trainer-4-workout');
  ok('its buttons fit a finger', !(await small(desk, '.workout-changes')).length, (await small(desk, '.workout-changes')).join());
  await details.getByRole('button', { name: 'Swap with Chest' }).tap(); await told.getByText(/Legs is on/).waitFor(); await is('a taken date is a swap, not the end of the road', week('-', 'Chest', 'Legs', LONG, '-', '-', 'Back'));
  await details.getByRole('button', { name: /^Put back on/ }).tap(); await at(0).getByText('Legs').waitFor(); await is('and it goes back to its first date', week('Legs', 'Chest', '-', LONG, '-', '-', 'Back'));
  ok('the focus stays on the page of the workout', await details.evaluate(details => details.contains(document.activeElement)), await focus(desk));
  await weeks.getByRole('button', { name: 'Show all' }).tap(); await shot(desk, 'trainer-5-all');
  const lastDay = await weeks.locator('[data-date]').last().getAttribute('data-date'); ok('the list ends with the last day that is written', lastDay === day(28), lastDay);
  await details.getByRole('button', { name: 'Close details' }).tap(); await desk.waitForTimeout(200); ok('closed, the focus is on its row', /^Legs/.test(await focus(desk)), await focus(desk));

  console.log('\n== a workout that has begun stays ==');
  await page.reload(); await page.goto('/#/home'); await card.getByRole('heading', { name: 'Legs' }).waitFor(); await swapDay.waitFor();
  const begin = card.getByRole('button', { name: 'Start workout' }), asked = []; page.on('request', request => request.url().endsWith('/sessions/start') && asked.push(request));
  await page.route('**/sessions/start', route => route.abort(), { times: 1 }); await begin.tap(); await toast.getByText('Could not connect.').waitFor(); ok('without the internet the button works again', await begin.getAttribute('aria-busy') === null);
  let answer; const waits = new Promise(done => { answer = done; }); await page.route('**/sessions/start', async route => { await waits; await route.continue(); }); asked.length = 0;
  await begin.tap(); await card.locator('.trainer-cta[aria-busy=true]').waitFor({ timeout: 500 }); await shot(page, 'client-start-slow');
  ok('while it opens the button keeps its colour and its words', await begin.evaluate(one => getComputedStyle(one).opacity === '1' && one.textContent === 'Start workout')); await begin.tap({ force: true });
  await cell(1); ok('meanwhile no other workout can be started', await card.getByRole('button', { name: 'Do it today' }).isDisabled()); if (SHOTS) await page.screenshot({ path: `${SHOTS}/client-start-other-day.png` }); answer();
  await page.getByText('Barbell squat').first().waitFor(); ok('two taps are one start', asked.length === 1, String(asked.length)); await page.goto('/#/home'); await card.getByRole('button', { name: 'Continue workout' }).waitFor();
  ok('the client is offered no swap', await card.getByRole('button', { name: /^Swap/ }).count() === 0);
  await desk.reload(); await at(0).getByText('In progress').waitFor();
  ok('and it is on the page only once', await desk.getByText('No past workouts yet.').count() === 1);
  ok('the trainer neither', await at(0).getByRole('button', { name: /^Swap/ }).count() === 0);
} catch (error) {
  ok('the flow goes on', false, error.message.split('\n').slice(0, 3).join(' '));
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { if (SHOTS) await page.screenshot({ path: `${SHOTS}/stuck-${i}.png` }); console.log(page.url(), (await page.locator('body').innerText()).slice(0, 900).replaceAll('\n', ' | ')); }
} finally { await browser.close(); }
