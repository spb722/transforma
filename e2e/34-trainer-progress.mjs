/* A client's progress for the trainer, the labels and icons around it, and what the page of fees says about a wrong field.
 * Needs a TEST server like 27-trainer-pages.mjs. Makes its own accounts. One workout is done for real; the eight weeks before it are
 * copies of it in the server's answer, because they cannot be trained on one day.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=prefix of the pictures] node 34-trainer-progress.mjs */
import { launch, newIdentity, apiCall, ok, uuid, openProfile } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, timezoneId: 'UTC' };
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
async function look(page, name) {
  for (const [width, height] of [[1280, 900], [320, 700], [390, 844]]) {
    await page.setViewportSize({ width, height });
    for (const theme of SHOTS ? ['light', 'dark'] : []) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}-${name}-${width}-${theme}.png`, fullPage: true });
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(`${name}: nothing is wider than ${width} px`, wide <= 0, `${wide} px`);
  }
  await page.setViewportSize({ width: 320, height: 700 });
  const out = await page.locator('.coaching-main').evaluate(area => {
    const all = [...area.querySelectorAll('*')], sizes = all.map(item => parseFloat(getComputedStyle(item).fontSize)); all.forEach((item, i) => { item.style.fontSize = `${sizes[i] * 2}px`; });
    return all.filter(item => !item.closest('.sr-only') && item.getBoundingClientRect().right > innerWidth + 1).map(item => `${item.className || item.tagName} ${item.textContent.slice(0, 20)}`);
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}-${name}-320-large.png`, fullPage: true });
  ok(`${name}: twice as large at 320 px, nothing is cut off`, !out.length, out.join());
  if (name === 'progress') { const pieces = await broken(page, '.progress-report b'); ok('and no name is in pieces', !pieces.length, pieces.join()); }
  await page.locator('.coaching-main').evaluate(area => { for (const item of area.querySelectorAll('*')) item.style.fontSize = ''; }); await page.setViewportSize(phone.viewport);
}
// A name is broken when a piece of it that is not a whole word begins a line.
const broken = (page, where) => page.locator(where).evaluateAll(names => names.filter(name => {
  const node = name.firstChild, range = document.createRange(); let top = null;
  for (let i = 0; i < node.length; i++) {
    range.setStart(node, i); range.setEnd(node, i + 1);
    const at = range.getBoundingClientRect(); if (!at.width) continue;
    if (top !== null && at.top > top + 2 && !/\s/.test(node.data[i - 1])) return true;
    top = at.top;
  }
  return false;
}).map(name => name.textContent));

try {
  const trainer = await join('Tara Test'), client = await join('Asha Test'), desk = trainer.page;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true }), here = `/#/studio/clients/${id}`;
  const exercise = (entryId, exerciseId, name, mode, sets) => ({ entryId, exerciseId, name, mode, sets, restSec: 90, notes: '' }), reps = weight => [1, 2, 3].map(() => ({ reps: 8, weight }));
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId: id, kind: 'workout', expectedVersion: 0, content: { name: 'Strength for Asha', unit: 'kg', days: [{ id: 'A', name: 'Squat and bench', weekdays: [1, 2, 3, 4, 5, 6, 7], exercises: [
    exercise('e1', '0043', 'barbell full squat', 'reps', reps(70)), exercise('e2', '0025', 'barbell bench press', 'reps', reps(45)), exercise('e3', '0334', 'dumbbell lateral raise', 'reps', reps(7)),
    exercise('e4', '0652', 'pull-up', 'reps', reps(0)), exercise('e5', '0464', 'front plank with twist', 'time', [{ seconds: 45 }])] }] } });
  const day = (await call(client, 'GET', `/api/coaching/workspace?relationshipId=${id}`)).occurrences.find(row => row.state === 'scheduled'), sessionId = uuid();
  await call(client, 'POST', '/api/coaching/sessions/start', { sessionId, occurrenceId: day.id, expectedOccurrenceVersion: day.version });
  const sets = (...all) => all.map(set => ({ ...set, done: true }));
  await call(client, 'PUT', '/api/coaching/sessions/result', { sessionId, state: 'finished', clientFinishedAt: new Date().toISOString(), actualWorkout: { unit: 'kg', entries: [
    { entryId: 'e1', id: '0043', sets: sets({ w: 60, r: 8 }, { w: 70, r: 8 }, { w: 70, r: 7 }) }, { entryId: 'e2', id: '0025', sets: sets({ w: 44.5, r: 8 }, { w: 44.5, r: 8 }, { w: 44.5, r: 8 }) },
    { entryId: 'e3', id: '0334', sets: sets({ w: 7, r: 8 }, { w: 7, r: 8 }, { w: 7, r: 8 }) }, { entryId: 'e4', id: '0652', sets: sets({ w: 0, r: 8 }, { w: 0, r: 6 }, { w: 0, r: 5 }) }, { entryId: 'e5', id: '0464', sets: sets({ sec: 40 }) }] } });
  await call(client, 'PUT', '/api/coaching/sessions/feedback', { sessionId, note: 'My knee felt fine.', difficulty: 3, pain: null, expectedVersion: 0 });

  const back = days => new Date(Date.parse(`${day.scheduledDate}T12:00:00Z`) - days * 864e5).toISOString().slice(0, 10);
  const said = date => { const [weekday, number, month] = new Date(`${date}T12:00:00Z`).toUTCString().replace(',', '').split(' '); return `${weekday}, ${Number(number)} ${month}`; };
  // One step lighter for each week before.
  await desk.route('**/api/coaching/progress?*', async route => {
    const response = await route.fetch(), body = await response.json(), { sessions: [real] } = body.data;
    const names = ['Squat and bench', 'Legs and back', 'Deadlift and shoulders'], older = Array.from({ length: 23 }, (_, i) => {
      const n = i + 1, lighter = Math.round(n * 2.4), change = exercise => ({ ...exercise, sets: exercise.sets.map(set => ({ ...set, actual: { ...set.actual, ...(exercise.entryId === 'e1' && { w: set.actual.w - lighter / 5.5 }), ...(exercise.entryId === 'e2' && { w: set.actual.w - Math.round(lighter / 6) / 2 }), ...(exercise.entryId === 'e4' && n > 20 && { r: 5 }), ...(exercise.entryId === 'e5' && { sec: 45 }) } })) });
      return { ...real, sessionId: uuid(), workoutName: names[n % 3], scheduledDate: back(lighter), classification: n === 2 ? 'partial' : 'completed', extra: n === 4, feedback: null, exercises: real.exercises.map(change) };
    });
    Object.assign(body.data, { sessions: [real, ...older], scheduled: 24, completed: 22, personalExtra: 2, weight: [{ date: back(7), value: 62.5, unit: 'kg', source: 'personal' }, { date: back(1), value: 62, unit: 'kg', source: 'personal' }] });
    await route.fulfill({ response, json: body });
  });

  console.log('\n== progress ==');
  const open = async (path, area) => { await desk.goto('about:blank'); await desk.goto(here + path); await desk.locator(area).first().waitFor(); };
  await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor();       // now the page knows that she is a trainer
  await open('/progress', '.progress-report');
  ok('what the client wrote stands on top', (await desk.locator('.progress-report > *').nth(1).innerText()).includes('wrote you a note') && await desk.locator('.progress-report > *').first().innerText() === 'Feedback to review');
  const lifts = await desk.locator('.progress-report > ul').first().locator('li').evaluateAll(rows => rows.map(row => row.innerText.replace(/\s*\n\s*/g, ' | '))), start = said(back(55));
  ok('then strength', await desk.locator('.progress-report > h2').nth(1).innerText() === 'Strength');
  ok('one row for each exercise, with what changed since a day that is named', lifts.join('\n') === [
    `Barbell full squat | 60 kg on ${start} | 70 kg | +10 kg`, `Barbell bench press | 40 kg on ${start} | 44.5 kg | +4.5 kg`, `Dumbbell lateral raise | 7 kg on ${start} | 7 kg | the same`,
    `Pull-up | 5 reps on ${start} | 8 reps | +3 reps`, `Front plank with twist | 45 sec on ${start} | 40 sec | −5 sec`].join('\n'), `\n${lifts.join('\n')}`);
  const results = desk.locator('.session-report summary'), lines = () => results.evaluateAll(rows => rows.map(row => row.innerText.replace(/\s*\n\s*/g, ' | ')));
  ok('then the workouts', await desk.getByText('22 of 24 planned days done').isVisible());
  ok('the one to read and five others, with a word only where something is different', (await lines()).join('\n') === [
    `Squat and bench | ${said(back(0))} · wrote you a note`, `Legs and back | ${said(back(2))}`, `Deadlift and shoulders | ${said(back(5))} · partly done`, `Squat and bench | ${said(back(7))}`, `Legs and back | ${said(back(10))} · extra`, `Deadlift and shoulders | ${said(back(12))}`].join('\n'), `\n${(await lines()).join('\n')}`);
  await look(desk, 'progress');
  for (const width of [390, 320]) { await desk.setViewportSize({ width, height: 844 }); const pieces = await broken(desk, '.progress-report b'); ok(`no name is in pieces at ${width} px`, !pieces.length, pieces.join()); }
  await desk.setViewportSize(phone.viewport);
  await results.first().tap(); const planned = desk.locator('.session-report[open]');
  await planned.getByText('My knee felt fine.').first().waitFor();
  ok('a tap opens what was planned and what was done', await planned.getByRole('columnheader', { name: 'Planned' }).first().isVisible() && await planned.getByText('60 kg × 8 reps').isVisible());
  if (SHOTS) await desk.screenshot({ path: `${SHOTS}-progress-open-390.png`, fullPage: true });
  await results.first().tap();
  await desk.getByRole('button', { name: 'Show all' }).tap(); ok('Show all shows them all', await results.count() === 24);
  await desk.getByRole('button', { name: 'Show fewer' }).tap(); ok('and six again', await results.count() === 6);
  await desk.getByLabel('Progress range').selectOption('4'); await desk.getByText('Last 4 weeks').waitFor(); await desk.locator('.progress-report').waitFor(); ok('the number of weeks can be chosen', true);

  const own = client.page; await own.goto(`/#/coaching/${id}/progress`); await own.locator('.progress-report').waitFor();
  ok('the client has the same page, without what is meant for the trainer', await own.getByText('70 kg', { exact: true }).isVisible() && (await own.locator('.session-report summary small').innerText()) === said(back(0)).replace(',', ''), await own.locator('.session-report summary small').innerText());
  ok('and an exercise done on one day has no difference', await own.locator('.progress-now small').count() === 0);
  if (SHOTS) await own.screenshot({ path: `${SHOTS}-progress-client-390.png` });

  console.log('\n== the page of the client ==');
  await open('', '.client-page'); await desk.getByText('Feedback to review').first().waitFor(); await desk.waitForTimeout(400);
  const boxes = await desk.locator('.client-page .lrow').evaluateAll(rows => rows.filter(row => row.querySelector('.lrow-i')).map(row => row.querySelector('.lrow-t').textContent));
  ok('only what needs attention has an icon', boxes.length > 0 && boxes.every(title => title === 'Feedback to review'), boxes.join());
  ok('all pages are still there', (await desk.locator('.client-page .sect').filter({ hasText: 'Plans and records' }).locator('.lrow-t').allInnerTexts()).join() === 'Details,Workout plan,Diet,Meals,Weekly check-in,Fees,Progress');
  await look(desk, 'client');

  console.log('\n== the workout plan ==');
  await desk.route('**/api/coaching/workspace?*', async route => {
    const response = await route.fetch(), body = await response.json(), rows = body.data.occurrences, real = rows.find(row => row.id === day.id);
    const past = [1, 2, 3, 4, 5].map(n => ({ ...real, id: uuid(), scheduledDate: back(n), originalDate: back(n), day: n === 2 ? { state: 'missed', label: 'Missed' } : n === 4 ? { state: 'partial', label: 'Partly done' } : { state: 'completed', label: 'Completed' } }));
    rows.push(...past.reverse()); rows.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)); await route.fulfill({ response, json: body });
  });
  await open('/workout', '.coaching-occurrence-list');
  const past = desk.locator('.coaching-schedule-group').filter({ hasText: 'Past workouts' }), main = await desk.locator('.coaching-main').innerText();
  ok('a past workout has a label only when something is different', (await past.locator('.badge').allInnerTexts()).join() === 'Missed,Partly done', (await past.locator('.badge').allInnerTexts()).join());
  ok('a screen reader still hears that the others are completed', await past.locator('.sr-only').filter({ hasText: 'Completed' }).count() === 3);
  ok('no row says what cannot be done, or that it is scheduled', !/cannot be changed|Scheduled/.test(main));
  await look(desk, 'workout');
  for (const width of [390, 320]) { await desk.setViewportSize({ width, height: 844 }); const pieces = await broken(desk, '.day-name strong, .workout-details-link'); ok(`no name is in pieces at ${width} px`, !pieces.length, pieces.join()); }
  await desk.setViewportSize(phone.viewport);

  console.log('\n== a fee with a mistake ==');
  const fee = { id: 'f1', amountMinor: 9000, currency: 'EUR', exponent: 2, periodStart: back(0), periodEnd: back(0), dueDate: back(0), status: 'unpaid', version: 1, events: [] };
  let refusal, changed = 0; const host = 'This payment site is not allowed. Use a link from one of these: pay.example.com, paypal.com.';
  // The test server has no payment sites. These are the answers of one that has (api/test/coaching-fees.test.js).
  await desk.route('**/api/coaching/bootstrap', async route => { const response = await route.fetch(), body = await response.json(); Object.assign(body.data, { feeSetupReady: true, currencies: [{ code: 'EUR', exponent: 2 }] }); await route.fulfill({ response, json: body }); });
  await desk.route('**/api/coaching/workspace?*', async route => { const response = await route.fetch(), body = await response.json(); body.data.fees = [fee]; await route.fulfill({ response, json: body }); });
  await desk.route('**/api/coaching/fees', route => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_ERROR', ...refusal } } }));
  await desk.route('**/api/coaching/fees/void', route => { changed++; return route.fulfill({ json: { data: fee } }); });
  await open('/fees', '.coaching-fees');
  refusal = { message: 'Enter the amount, for example 90.', fields: { amountMinor: 'Enter the amount, for example 90.' } }; await desk.getByRole('button', { name: 'Add fee' }).tap();
  await desk.getByText(refusal.message).waitFor(); await desk.waitForTimeout(200);
  ok('a missing amount is said at the amount, and the keyboard goes there', await desk.getByLabel('Amount').evaluate(one => document.activeElement === one && one.getAttribute('aria-invalid') === 'true') && await desk.getByText(refusal.message).count() === 1);
  await desk.getByLabel('Amount').fill('90'); await desk.getByLabel('Payment link').fill('https://other.example.com/x');
  refusal = { message: 'Use an approved HTTPS payment host', fields: { paymentUrl: host } }; await desk.getByRole('button', { name: 'Add fee' }).tap();
  await desk.getByText(host).waitFor(); await desk.waitForTimeout(200);
  ok('another payment site: the allowed ones are named, at the link', await desk.getByLabel('Payment link').evaluate(one => document.activeElement === one) && await desk.getByText(/approved HTTPS|for example 90/).count() === 0);
  await look(desk, 'fees');
  desk.once('dialog', dialog => dialog.dismiss()); await desk.getByRole('button', { name: 'Cancel fee' }).tap(); await desk.waitForTimeout(300);
  ok('closing the question of Cancel fee changes nothing and says nothing', changed === 0 && await desk.getByText('Please correct').count() === 0);
  desk.once('dialog', dialog => dialog.accept('Wrong month')); await desk.getByRole('button', { name: 'Cancel fee' }).tap(); await desk.waitForTimeout(500); ok('with a reason it is cancelled', changed === 1);
} catch (error) { console.log(error); process.exitCode = 1; } finally { await browser.close(); }
