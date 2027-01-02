// The one Coaching page of a client: every row leads on and back, what can be shared, no internet, the end, coaching of before. Also the dates on Plan,
// a rest day, and the targets in a running workout. Needs a throwaway server with ADMIN_USERNAME and ADMIN_PASSWORD. SHOTS=<folder> keeps pictures.
import { launch, newIdentity, register, apiCall, uuid, ok, BASE } from './lib.mjs';

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, timezoneId: 'UTC' };
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), weekday = n => new Date(`${day(n)}T12:00:00Z`).getUTCDay() || 7;
const browser = await launch();
try {
  const trainer = await newIdentity(browser, 'trainer', phone), client = await newIdentity(browser, 'client', phone), { page } = client;
  for (const one of [trainer, client]) { one.page.setDefaultTimeout(8000); await register(one, one === trainer ? 'Tara Test' : 'Mira Test'); one.id = (await apiCall(one, '/api/me')).payload.user.id; }
  const boss = await (await browser.newContext({ baseURL: BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  const call = async (who, method, path, body) => { const { status, payload } = await apiCall(who, path, { method, body: body && { mutationId: uuid(), ...body } }); if (status > 299) throw new Error(`${path} ${status} ${JSON.stringify(payload)}`); return payload.data; };
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC', whatsAppNumber: '+919876543210' });

  const button = (name, from = page) => from.getByRole('button', { name }), row = name => page.locator('.plans-row').filter({ hasText: name }), dialog = page.getByRole('dialog'), bar = page.locator('#tabbar');
  const rows = () => page.locator('.plans-row').evaluateAll(all => all.map(one => [...one.querySelectorAll('b,small')].map(part => part.textContent).join(': ')));
  const go = async hash => { await page.goto('/#/library'); await page.goto(`/#${hash}`); }, title = name => page.getByRole('heading', { name, level: 1, exact: true }).waitFor();
  const shot = async name => { if (!process.env.SHOTS) return; await page.waitForTimeout(500); for (const theme of ['dark', 'light']) { await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(700); await page.screenshot({ path: `${process.env.SHOTS}/web-client-${name}-${theme}.png` }); } await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); };
  const at = async (width, name) => { await page.setViewportSize({ width, height: width > 1000 ? 800 : 844 }); await page.waitForTimeout(200); const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${name}: nothing sticks out at ${width} px`, wide <= 0, `${wide}`); await shot(`${name}-${width}`); await page.setViewportSize(phone.viewport); };

  console.log('\n== nobody, then an invitation ==');
  await go('/coaching'); await page.getByText('No active trainer').waitFor(); ok('without a trainer the bar stays, with Coaching', await button('Coaching', bar).getAttribute('aria-current') === 'page'); await shot('none');
  await button('Home', bar).tap(); await page.getByText(/^Hi Mira/).waitFor(); await page.waitForTimeout(1200); ok('and on leaving, its tab goes without a trace', await bar.locator('button').count() === 5 && await bar.locator('.drop').count() === 0);
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Mira Test' });
  await page.goto(`/#/join/${token}`); await page.getByRole('checkbox').tap(); await button('Join coaching').tap(); await page.waitForURL('**/details?joined'); await button('Later').waitFor(); ok('no bar over the questions about the client', await bar.count() === 0);
  const id = (await call(client, 'GET', '/api/coaching/bootstrap')).relationships[0].id;
  await page.goto(`/#/join/${token}`); await title('Coaching'); ok('a used invitation opens this page', (await page.evaluate(() => location.hash)) === `#/coaching/${id}`);

  console.log('\n== one page ==');
  ok('before the trainer sent anything', (await rows()).join(' | ') === 'Weekly check-in: Not sent this week | Diet: No diet yet | Fees: Nothing to pay | Progress: Your workouts and weights | Message your trainer | What your trainer can see', (await rows()).join(' | '));
  const meal = (slot, name, time) => ({ id: slot, slot, name, time, notes: '', items: [{ name: 'Idli', portion: '3 idli (114 g)', notes: '', foodId: 'idli', count: 3, unit: 'idli', grams: 114 }] });
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId: id, kind: 'diet', expectedVersion: 0, content: { name: 'Diet for Mira', notes: '', targets: { calories: 1600, protein: 105, carbs: 185, fat: 50 }, meals: [meal('breakfast', 'Breakfast', '8:00 AM'), meal('lunch', 'Lunch', '1:30 PM'), meal('dinner', 'Dinner', '8:30 PM')] } });
  const exercise = (entryId, exerciseId, name, mode, sets) => ({ entryId, exerciseId, name, mode, sets, restSec: 90, notes: entryId === 'e1' ? 'Slowly down' : '' }), three = set => [1, 2, 3].map(() => set);
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId: id, kind: 'workout', expectedVersion: 0, content: { name: 'Strength for Mira', unit: 'kg', days: [
    { id: 'A', name: 'Legs', weekdays: [weekday(0)], exercises: [exercise('e1', '0043', 'barbell full squat', 'reps', three({ reps: 8, weight: 40 })), exercise('e2', '0464', 'front plank', 'time', three({ seconds: 45 }))] },
    { id: 'B', name: 'Upper body', weekdays: [weekday(2)], exercises: [exercise('e3', '0025', 'barbell bench press', 'reps', three({ reps: 8, weight: 30 }))] }] } });
  await page.reload(); await row('Diet for Mira, 3 meals').waitFor(); await title('Coaching'); await page.getByText('With Tara Test').waitFor(); await page.getByText('Tara Test needs a few details').waitFor();
  ok('nothing of Home or Plan is here', !/Breakfast|Legs|Scheduled/.test(await page.locator('#app').innerText())); ok('six words in the bar', await bar.locator('button').count() === 6);
  await shot('coaching-390'); await at(320, 'coaching'); await at(1280, 'coaching');
  await at(195, 'coaching');      // a phone zoomed to 200 %
  for (const [name, heading] of [['Weekly check-in', 'Weekly check-in'], ['Diet', 'My diet'], ['Fees', 'Fees'], ['Progress', 'Progress']]) { await row(name).first().tap(); await title(heading); ok(`${name} opens with the same bar`, await button('Coaching', bar).getAttribute('aria-current') === 'page'); if (name === 'Diet') { await at(1280, 'diet'); await button('Something else').first().tap(); await button(/^Leave it at/).waitFor(); await shot('ate-390'); await at(1280, 'ate'); await button('Back').first().tap(); await title('My diet'); } await button('Back').first().tap(); await title('Coaching'); }
  await page.getByText('Fill in my details').tap(); await page.waitForURL('**/details*'); await go('/coaching'); await row('Diet for Mira').waitFor();

  console.log('\n== the two sheets ==');
  await row('Message your trainer').tap(); await button('Open WhatsApp', dialog).waitFor(); await button('Copy number', dialog).waitFor(); await dialog.getByText('+919876543210').waitFor(); await shot('message'); await button('Close', dialog).tap(); await dialog.waitFor({ state: 'detached' });
  ok('the focus is on its row again', /Message your trainer/.test(await page.evaluate(() => document.activeElement.textContent)));
  await row('What your trainer can see').tap(); await dialog.getByText(/your workout and weight history, the plans they gave you, the meals you mark/).waitFor(); await dialog.getByText('Your history has 0 workouts and 0 weigh-ins.').waitFor();
  await dialog.getByLabel(/WhatsApp number/).fill('+919812345678'); await dialog.getByRole('checkbox').check(); await button('Save contact sharing', dialog).tap(); await dialog.getByText('Contact sharing is on.').waitFor(); await shot('sees');
  await button('Revoke contact sharing', dialog).tap(); await dialog.getByText('Contact sharing is off.').waitFor(); ok('a number can be shared and taken back', true);
  await button('End coaching', dialog).tap(); await page.getByText('End coaching?').waitFor(); await shot('end'); await button('Cancel').tap(); ok('ending asks first', (await call(client, 'GET', '/api/coaching/bootstrap')).relationships[0].status === 'active'); await button('Close', dialog).tap(); await dialog.waitFor({ state: 'detached' });

  console.log('\n== lines that change ==');
  await call(client, 'PUT', '/api/coaching/check-ins', { relationshipId: id, weekStart: day(1 - weekday(0)), expectedVersion: 0, adherence: 'mostly', weightValue: null, weightUnit: 'kg', notes: '' });
  await page.reload(); await row('Sent this week').waitFor(); ok('the check-in was sent', true);

  console.log('\n== dates on Plan ==');
  const [, second] = (await call(client, 'GET', `/api/coaching/workspace?relationshipId=${id}`)).occurrences.filter(one => one.scheduledDate >= day(0)).sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  await call(trainer, 'POST', '/api/coaching/occurrences/swap', { occurrenceId: second.id, expectedVersion: second.version, scheduledDate: day(3), other: null });
  await page.reload(); await row('Sent this week').waitFor(); await go('/plan'); const dates = page.locator('h4', { hasText: 'Dates' }).locator('+ .blocklist > *'); await dates.first().waitFor(); await dates.first().scrollIntoViewIfNeeded();
  const labels = await dates.locator('.tag').allInnerTexts(); ok('only special dates have a label', labels.join() === 'Today,Moved by your trainer' && await dates.count() > 4, labels.join());
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await shot('dates-390'); await at(320, 'dates');
  await dates.filter({ hasText: 'Moved by your trainer' }).tap(); await dialog.getByText('Barbell bench press').or(dialog.getByText('barbell bench press')).first().waitFor(); await dialog.getByText(/Moved from/).waitFor(); await dialog.getByText('90 s rest').waitFor(); await shot('date'); await button('Close', dialog).tap(); await dialog.waitFor({ state: 'detached' });

  console.log('\n== a rest day ==');
  await go('/home'); await page.locator('.trainer-block').getByRole('heading', { name: 'Legs' }).waitFor(); await button(/^Swap day/).tap(); await dialog.locator('.swap-free button').last().tap(); await page.locator('.trainer-block').getByRole('heading', { name: 'Rest day' }).waitFor(); await page.locator('.trainer-block').getByText(/^Next: .* · Upper body/).waitFor(); await shot('rest-home');
  await go('/workout'); await page.getByText(/^Next: .* · Upper body/).waitFor(); await shot('rest-start'); ok('Home and Start say what comes next', true); await button(/^Swap back/).tap(); await button('Start workout').waitFor();

  console.log('\n== a running workout ==');
  await button('Start workout').tap(); await page.getByText('90 s rest').waitFor(); const text = () => page.locator('#app').innerText();
  ok('the numbers of the trainer are there once', !/Prescribed|Target:/.test(await text()) && /Slowly down/.test(await text())); await shot('targets-390'); await at(320, 'targets');
  await button('Set 1: raise Weight (kg)').tap(); await page.getByText('Target: 40 kg × 8 reps').waitFor(); await shot('targets-changed'); await button('Set 1: lower Weight (kg)').tap(); ok('and the target when a number was changed', await page.getByText(/^Target:/).count() === 0);
  await button('Next').tap(); await button('Set 2: lower Seconds').tap(); await page.getByText('Target: 45s').waitFor(); await shot('targets-time'); ok('also for seconds', true); await at(1280, 'targets');

  console.log('\n== without the internet ==');
  await go('/coaching'); await row('Diet for Mira').waitFor(); await client.context.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByText('Could not connect. Check your internet, then try again.').waitFor(); await page.getByText(/^Last loaded:/).waitFor(); ok('what was loaded stays', await page.locator('.plans-row').count() === 6); await shot('offline');
  await row('Diet for Mira').tap(); await title('My diet'); await page.getByText('Breakfast').first().waitFor(); await button('Back').first().tap(); await title('Coaching'); await client.context.setOffline(false); await button('Try again').tap(); await page.getByText('Could not connect.').waitFor({ state: 'detached' }); ok('and "Try again" works', true);

  console.log('\n== the end, and a second trainer ==');
  await row('What your trainer can see').tap(); await button('End coaching', dialog).tap(); await button('End coaching', page.getByRole('dialog').last()).tap(); await page.getByText('No active trainer').waitFor(); await dialog.waitFor({ state: 'detached' });
  ok('after the end it is in the past', (await rows()).length === 1 && /^Past coaching: Ended /.test((await rows())[0]), (await rows()).join()); await shot('after');
  await row('Past coaching').tap(); await page.getByText('Nothing here can be changed. You keep these records.').waitFor(); await page.getByText('With Tara Test').waitFor(); await page.getByText('Barbell bench press: 30 kg × 8 reps').waitFor(); await shot('ended');
  for (const [name, heading] of [['Weekly check-in', 'Weekly check-in'], ['Diet', 'My diet'], ['Fees', 'Fees'], ['Progress', 'Progress']]) { await row(name).first().tap(); await title(heading); await button('Back').first().tap(); await page.getByText('Nothing here can be changed.').waitFor(); }
  await row('What your trainer can see').tap(); await dialog.getByText(/can no longer see your records/).waitFor(); ok('the records of before all open, and nothing can be ended again', await button('End coaching', dialog).count() === 0); await button('Close', dialog).tap(); await dialog.waitFor({ state: 'detached' });
  await button('Back').first().tap(); await page.getByText('No active trainer').waitFor();
  const again = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Mira Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token: again.token });
  await call(client, 'POST', '/api/coaching/invitations/accept', { token: again.token, consentVersion, confirmSharing: true });
  await page.reload(); await row('Message your trainer').waitFor(); await row('Past coaching').waitFor(); ok('the trainer of now, and the past under it', (await rows()).length === 7, (await rows()).join(' | '));
  await row('Past coaching').tap(); await page.getByText('Nothing here can be changed.').waitFor(); await button('Coaching', bar).tap(); await page.getByText('Not sent this week').waitFor(); ok('the tab leads from the past to now', true);
} catch (error) { if (process.env.SHOTS) await browser.contexts().at(-2)?.pages()[0]?.screenshot({ path: `${process.env.SHOTS}/web-client-failed.png` }); ok('to the end', false, error.message.split('\n').slice(0, 3).join(' ')); }
await browser.close();
