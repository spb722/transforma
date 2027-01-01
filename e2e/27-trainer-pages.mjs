/* The trainer's pages: the list says who needs them, a client's page says why and leads there, and a plan that was sent ends with a card. The arrow is on the left everywhere.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts. The reasons are filled into the server's answers, because missed days cannot be made on one day.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 27-trainer-pages.mjs */
import { launch, newIdentity, apiCall, ok, uuid, openProfile } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, LONG = 'Maximiliane-Alexandra Schwarzenberger-Obermeyer';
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
const over = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// 390, 320 and 1440 px, dark and light, and all letters twice as large.
async function look(page, name) {
  for (const [width, height] of [[1440, 900], [320, 700], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const theme of SHOTS ? ['light', 'dark'] : []) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/7-${name}-${width}${theme === 'light' ? '-light' : ''}.png`, fullPage: width !== 390 });
    }
    ok(`${name}: nothing is wider than ${width} px`, await over(page) <= 0, `${await over(page)} px`);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  const out = await page.locator('.coaching-main').evaluate(area => {
    const all = [...area.querySelectorAll('*')], sizes = all.map(item => parseFloat(getComputedStyle(item).fontSize)); all.forEach((item, i) => { item.style.fontSize = `${sizes[i] * 2}px`; });
    return all.filter(item => item.getBoundingClientRect().right > innerWidth + 1).map(item => `${item.className || item.tagName} ${item.textContent.slice(0, 20)}`);
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/7-${name}-large.png`, fullPage: true });
  ok(`${name}: twice as large at 320 px, nothing is cut off`, !out.length, out.join());
  await page.locator('.coaching-main').evaluate(area => { for (const item of area.querySelectorAll('*')) item.style.fontSize = ''; }); await page.setViewportSize(phone.viewport);
}

try {
  const trainer = await join('Tara Test'), client = await join('Asha Test'), desk = trainer.page;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  const button = (name, exact = true) => desk.getByRole('button', { name, exact }), url = () => new URL(desk.url()).hash, heading = name => desk.getByRole('heading', { name, exact: true });
  const page = async (path, area) => { await desk.goto('about:blank'); await desk.goto(`/#/studio${path}`); await desk.locator(area).first().waitFor(); };

  console.log('\n== no client yet ==');
  await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor();
  await page('', '.coaching-banner'); await button('Set up and invite').waitFor();
  ok('without a studio only the way to set it up', await desk.getByLabel('Search clients').count() === 0 && await desk.getByText('No clients yet').count() === 0); await look(desk, 'list-no-studio');
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  await page('', '.empty-state'); ok('with one, nothing to search either', await button('Invite client').isVisible() && await desk.getByLabel('Search clients').count() === 0);

  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true }), here = `/clients/${id}`;

  console.log('\n== a workout plan is sent ==');
  let posts = 0, answer = 'fail', wait = 1500;
  await desk.route('**/api/coaching/plans/publish', async route => { posts++; if (answer === 'fail') return route.abort(); const response = await route.fetch(); if (answer === 'lost') return route.abort(); await new Promise(done => setTimeout(done, wait)); await route.fulfill({ response }).catch(() => {}); });
  const send = async () => { await desk.locator('.plan-send-bar button').tap(); await desk.getByRole('dialog').getByRole('button', { name: 'Send to Asha' }).evaluate(one => { one.click(); one.click(); }); };
  await page(`${here}/workout`, '.plan-card'); await button(/^3-day starter plan/).tap(); await desk.getByLabel('Plan name', { exact: true }).fill('My own name'); await desk.evaluate(() => window.scrollTo(0, 2000));
  await send(); await desk.locator('.plan-send-bar').getByText('Could not connect. Check your internet, then try again.').waitFor();
  ok('without a connection the plan is still there and can be sent again', await desk.getByLabel('Plan name', { exact: true }).inputValue() === 'My own name' && await button('Send to Asha').isEnabled());
  answer = 'lost'; await send(); await desk.locator('.plan-send-bar').getByText('Could not connect. Check your internet, then try again.').waitFor();       // the server has it, only the answer did not come
  answer = 'slow'; posts = 0; await send(); await button('Sending…').waitFor(); ok('while it is sent the button cannot be tapped', await button('Sending…').isDisabled() && await desk.locator('.coaching-composer .coaching-panel').first().evaluate(one => one.inert));
  if (SHOTS) await desk.screenshot({ path: `${SHOTS}/7-sending.png` });
  await heading('Sent to Asha').waitFor(); await desk.waitForTimeout(200);
  const { occurrences } = await call(trainer, 'GET', `/api/coaching/workspace?relationshipId=${id}`), first = occurrences.filter(row => row.state === 'scheduled')[0], [weekday, date, month] = new Date(`${first.scheduledDate}T12:00:00Z`).toUTCString().replace(',', '').split(' ');
  ok('it was sent once', posts === 1, String(posts));
  ok('the card is in sight and has the keyboard', await desk.evaluate(() => scrollY === 0 && document.activeElement.textContent === 'Sent to Asha'));
  ok('with the first workout', (await desk.locator('.dm-big p').textContent()).startsWith(`First workout: ${weekday} ${Number(date)} ${month}`) && (await desk.locator('.dm-big p').textContent()).endsWith(first.prescription.dayName), await desk.locator('.dm-big p').textContent());
  await look(desk, 'sent'); await button('Done').tap(); await heading('Plans and records').waitFor(); ok('Done leads to the client', url() === `#/studio${here}`, url());
  // The answer comes when another client is open by now. That client is made up from Asha.
  const other = '**/api/coaching/workspace?relationshipId=other'; await desk.route(other, async route => { const response = await route.fetch({ url: route.request().url().replace('=other', `=${id}`) }), json = await response.json(); json.data.relationship.id = 'other'; json.data.client.name = 'Chitra Test'; await route.fulfill({ response, json }).catch(() => {}); });
  wait = 5000; await page(`${here}/workout`, '.plan-send-bar, .coaching-panel'); await button(/^Edit the weekly plan/).tap(); await desk.getByLabel('Plan name', { exact: true }).fill('Another name');
  const answered = desk.waitForResponse('**/plans/publish'); await send(); await button('Sending…').waitFor(); await button('Back').tap(); await desk.waitForTimeout(300); ok('the arrow does not offer to throw away what is on its way', await desk.getByRole('dialog').count() === 0 && await button('Sending…').isVisible());
  await desk.getByRole('link', { name: 'Overview' }).or(button('Overview')).first().tap(); await button('Leave').tap(); await heading('Clients').waitFor(); await desk.evaluate(() => { location.hash = '#/studio/clients/other'; }); await heading('Chitra Test').waitFor(); await desk.locator('.client-page').waitFor();
  await answered; await desk.waitForTimeout(1000); ok('the next client stays when the plan of the one before arrives', await desk.locator('.client-page').isVisible() && await heading('Chitra Test').isVisible()); await desk.unroute(other);

  console.log('\n== the list ==');
  const reasons = [{ feedbackNeedsAttention: true, fees: [{ amountMinor: 100, currency: 'INR', exponent: 2, overdue: true }] }, { missedWorkouts: [{}, {}] }], names = ['Ben Test', 'Chitra Test', LONG, 'Dev Test'];
  await desk.route('**/api/coaching/overview', async route => {
    const response = await route.fetch(), json = await response.json(), [one] = json.data.items;
    const today = { ...one.today, state: 'scheduled', label: 'Scheduled', workoutName: 'Push', reason: null };
    json.data.items = Array.from({ length: 12 }, (_, i) => ({ ...one, today: i > 8 ? { ...today, state: 'no_workout', workoutName: null, reason: 'planned_rest_day' } : i === 3 ? { ...today, state: 'completed', label: 'Completed', workoutName: 'Shoulders, arms and mobility', finishedAt: new Date().toISOString() } : today, relationship: { ...one.relationship, id: i === 1 ? id : `x${i}` }, client: { ...one.client, name: names[i] || `Client ${i}` }, ...reasons[i] }));
    await route.fulfill({ response, json });
  });
  await page('', '.trainer-today-row'); const rows = desk.locator('.trainer-today-row');
  ok('one important reason stands above two small ones', /^C?Chitra Test/.test(await rows.first().textContent()) && /Ben Test/.test(await rows.nth(1).textContent()));
  const places = await rows.evaluateAll(all => all.map(one => { const { top, bottom } = one.getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; })), inView = places.filter(([, bottom]) => bottom <= 844 - 64).length;
  ok('the first client is high on the page, and more than two are in view', places[0][0] < 380 && inView > 2, `${places[0][0]} px, ${inView} clients`);
  ok('three groups', (await desk.locator('.trainer-today-group').allTextContents()).join() === 'Needs attention,Training today,Everyone else'); await look(desk, 'list');

  await desk.route('**/api/coaching/overview', route => route.abort()); await page('', '.coaching-error'); ok('without a connection the list says so in plain words', /Could not connect/.test(await desk.locator('.coaching-error').textContent()), await desk.locator('.coaching-error').textContent());

  console.log('\n== one client ==');
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  let full = data => ({ ...data, client: { ...data.client, name: LONG }, missedWorkouts: [{ date: day(-2), occurrenceId: null, workoutName: 'Shoulders, arms and mobility' }, { date: day(-4), occurrenceId: null, workoutName: 'Push' }], feedbackNeedsAttention: true, weekly: { partial: 1, zero: 0 }, checkIn: { needsReview: true, weekStart: day(-3), adherence: 'mostly' },
    fees: [{ id: 'f', status: 'unpaid', overdue: true, events: [], amountMinor: 100, currency: 'INR', exponent: 2, periodStart: day(-9), periodEnd: day(9), dueDate: day(-1) }], meals: { days: [], marks: [], signs: [{ id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: true }] } }), change = data => data;
  await desk.route('**/api/coaching/workspace?*', async route => { const response = await route.fetch(), json = await response.json(); json.data = change(json.data); await route.fulfill({ response, json }).catch(() => {}); });
  const section = name => desk.locator('.sect', { has: heading(name) }), lines = name => section(name).locator('.lrow-t').allTextContents();
  await page(here, '.client-page'); ok('nothing is said when there is no reason', await heading('Needs attention').count() === 0);
  ok('one line for every page', (await lines('Plans and records')).join() === 'Details,Workout plan,Diet,Meals,Weekly check-in,Fees,Progress', (await lines('Plans and records')).join());
  const missed = () => button(/^Missed 2 workouts/).tap();
  const whatsapp = button(/^Message on WhatsApp/); await desk.getByText('Asha has not shared a number').waitFor(); ok('no message without a number', await whatsapp.isDisabled()); await look(desk, 'client-quiet');
  change = data => ({ ...data, missedWorkouts: [{ date: day(-2), occurrenceId: 'gone', workoutName: 'Push' }, { date: day(-4), occurrenceId: null, workoutName: 'Pull' }] });
  await page(here, '.client-page'); await desk.getByText('Asha has not shared a number').waitFor(); await missed(); await desk.waitForURL('**/workout?occurrence=gone'); ok('without a number a missed workout opens that workout', true);
  await call(client, 'POST', '/api/coaching/contact/preference', { relationshipId: id, expectedVersion: 0, enabled: true, whatsAppNumber: '+919876543210' });
  change = full; await page(here, '.client-page'); await heading('Needs attention').waitFor();
  const wanted = [['Missed 2 workouts'], ['Feedback to review', 'progress'], ['Check-in to answer', 'check-in'], ['Unfinished workout', 'progress'], ['Dinner skipped 3 times', 'meals'], ['Fee overdue', 'fees']];
  ok('every reason has its line, the most important first', (await lines('Needs attention')).join() === wanted.map(([name]) => name).join(), (await lines('Needs attention')).join()); await desk.getByText('You see the message before you send it').waitFor(); await look(desk, 'client');
  for (const [name, place] of wanted.slice(1)) { await section('Needs attention').getByRole('button', { name: new RegExp(`^${name}`) }).tap(); await desk.waitForURL(`**/${id}/${place}`); await button('Back').tap(); await heading('Needs attention').waitFor(); }
  const contact = '**/api/coaching/contact?*', slow = async route => { await new Promise(done => setTimeout(done, 1500)); await route.continue().catch(() => {}); }; await desk.route(contact, slow); await page(here, '.client-page');
  await missed(); const sheet = desk.getByRole('dialog'); await sheet.getByLabel('Workout date').waitFor(); await desk.unroute(contact); ok('also before the number is known', url() === `#/studio${here}`, url());
  ok('a missed workout opens the message about its day', await sheet.getByLabel('Workout date').inputValue() === day(-2)); if (SHOTS) await desk.waitForTimeout(600).then(() => desk.screenshot({ path: `${SHOTS}/7-client-message.png` }));
  await sheet.getByRole('button', { name: 'Close', exact: true }).tap(); await sheet.waitFor({ state: 'detached' });
  await button(/^Add a workout for one date/).tap(); await desk.getByRole('heading', { name: 'Assign workout for a date' }).waitFor(); ok('a workout for one date opens where it can be seen', await desk.locator('.one-time-workout h2').evaluate(one => { const { top, bottom } = one.getBoundingClientRect(); return top >= 0 && bottom < innerHeight; }));
  await desk.locator('.one-time-workout').getByRole('button', { name: 'Close' }).tap();

  console.log('\n== the arrow ==');
  for (const path of ['', '/workout', '/diet', '/meals', '/check-in', '/progress', '/fees', '/details']) {
    await page(here + path, '.coaching-title'); await desk.waitForTimeout(400);
    const [arrow, title] = [await button('Back').boundingBox(), await desk.getByRole('heading', { level: 1 }).boundingBox()];
    ok(`${path || '/'}: top left, before the title, wide enough for a finger`, arrow.x <= 20 && arrow.x + arrow.width <= title.x && arrow.width >= 44 && arrow.height >= 44 && await over(desk) <= 0, JSON.stringify([arrow, title]));
    if (SHOTS) for (const width of [320, 390]) { await desk.setViewportSize({ width, height: 844 }); await desk.screenshot({ path: `${SHOTS}/7-arrow${path.replace('/', '-')}-${width}.png` }); }
  }
} catch (error) { console.log(error); process.exitCode = 1; } finally { await browser.close(); }
