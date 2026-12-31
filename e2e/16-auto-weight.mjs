/* The app finds the weight: a trainer turns it on, the client answers after each set, the trainer sees it.
 * Needs a TEST server started with OPERATOR_NAME, OPERATOR_EMAIL, ADMIN_USERNAME=admin and
 * ADMIN_PASSWORD=admin-password-for-tests, and the site in front of it. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 16-auto-weight.mjs */
import { launch, newIdentity, apiCall, ok, stored, uuid } from './lib.mjs';

const browser = await launch();
const shot = async (page, name) => process.env.SHOTS && await page.waitForTimeout(500) === undefined && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
async function join(name) {
  const one = await newIdentity(browser, name), { page } = one;
  await page.setViewportSize({ width: 360, height: 780 }); page.setDefaultTimeout(15000);  // 3D without a graphics card is slow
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
  const trainer = await join('Tara Test'), client = await join('Cem Test'), { page } = client;
  const boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
  const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Cem Test' });
  const { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
  const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });

  console.log('\n== the trainer writes sets and reps ==');
  const days = [{ id: 'push', name: 'Push day', weekdays: [1, 2, 3, 4, 5, 6, 7], exercises: [{ entryId: 'bench', exerciseId: '0025', name: 'Barbell bench press', mode: 'reps', sets: [12, 10, 8].map(reps => ({ reps, weight: 30 })), restSec: 90, notes: '' }] }];
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 0, content: { name: 'Block 1', unit: 'kg', days } });
  const desk = trainer.page; await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor(); await desk.goto(`/#/studio/clients/${relationshipId}/workout`);
  await desk.getByRole('button', { name: 'Edit the weekly plan' }).click();
  await desk.getByRole('button', { name: /Barbell bench press/ }).click();
  const find = desk.getByRole('switch', { name: 'App finds the weight' });
  ok('off where the trainer gave weights', await find.getAttribute('aria-checked') === 'false');
  await find.click(); await find.scrollIntoViewIfNeeded(); await shot(desk, 'aw-editor');
  ok('the plan line says it', await desk.getByText('3 sets · 8–12 reps · app finds the weight').isVisible());
  ok('no box for the weight is left', await desk.locator('.plan-exercise-fields').getByText('Weight (kg)').count() === 0);
  await find.click(); ok('turned off, the weight is back', await desk.getByText('3 sets · 8–12 reps · 30 kg').isVisible()); await find.click();
  days[0].exercises[0] = { ...days[0].exercises[0], autoWeight: true, sets: [12, 10, 8].map(reps => ({ reps, weight: 0 })) };
  await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 1, content: { name: 'Block 1', unit: 'kg', days } });

  console.log('\n== the client trains ==');
  const row = n => page.locator(`[data-set="0-${n - 1}"]`), weights = async () => (await stored(page)).active.entries[0].sets.map(set => set.w);
  const say = (n, number) => row(n).locator('.repsleft').getByRole('button', { name: `Set ${n}: ${number} left`, exact: true }).click();
  await page.reload(); await page.goto('/#/workout'); await page.getByRole('button', { name: 'Start coach assignment' }).click();
  await page.getByText('First time: pick a weight you can lift easily.').waitFor(); await row(1).scrollIntoViewIfNeeded(); await shot(page, 'aw-first');
  ok('the other sets wait', await row(2).getByText('Weight comes after set 1').isVisible() && await row(3).getByText('Weight comes after set 2').isVisible());
  await say(1, '3'); await page.getByText('How much did you lift?').waitFor(); ok('no weight, no guess', true);
  await page.getByRole('button', { name: 'Add the weight' }).click(); await row(1).getByRole('textbox').first().fill('40'); await say(1, '3');
  const bar = page.locator('#timer'); await bar.getByText('42.5 kg × 10').waitFor(); await page.waitForTimeout(500); await shot(page, 'aw-rest');
  const [question, timer] = [await row(2).locator('.repsleft').boundingBox(), await bar.boundingBox()];
  ok('the next question is not under the rest bar', question.y + question.height <= timer.y + 1, `${Math.round(question.y + question.height)} and ${Math.round(timer.y)}`);
  ok('nothing is wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await bar.getByRole('button', { name: 'Change “3”' }).click(); await shot(page, 'aw-change');
  ok('one row of numbers at a time', await page.locator('.repsleft').count() === 1 && await row(1).locator('.repsleft').isVisible()); await say(1, '0');
  await bar.getByText('40 kg × 10').waitFor(); ok('a correction changes the next weight', (await weights()).join() === '40,40,0', (await weights()).join());
  await row(1).getByRole('button', { name: /^Set 1: 0 left/ }).click(); await say(1, '3'); ok('also from the set itself', (await weights()).join() === '40,42.5,0', (await weights()).join());
  await say(2, '2'); await bar.getByText('45 kg × 8').waitFor(); await say(3, '4+');
  await page.getByRole('button', { name: /Finish/ }).last().click(); await page.waitForFunction(() => !JSON.parse(localStorage.getItem('transforma_data_' + JSON.parse(localStorage.getItem('transforma_person')).user.id)).state.active);
  await page.waitForTimeout(1500);

  console.log('\n== afterwards ==');
  const { workouts } = await stored(page); ok('the answers are kept with the person', workouts.at(-1).entries[0].sets.map(set => `${set.w}:${set.rir}`).join() === '40:3,42.5:2,45:4');
  await desk.goto(`/#/studio/clients/${relationshipId}/progress`); await desk.reload(); const report = desk.locator('.session-report').first(); await report.locator('summary').click();
  await report.getByText('45 kg × 8 reps · 4+ left').waitFor(); await report.scrollIntoViewIfNeeded(); await shot(desk, 'aw-report'); ok('the trainer sees weights and answers', true);
} catch (error) {
  ok('the flow goes on', false, error.message.split('\n').slice(0, 3).join(' '));
  for (const [i, page] of browser.contexts().flatMap(context => context.pages()).entries()) { await shot(page, `aw-stuck-${i}`); console.log(page.url(), (await page.locator('body').innerText()).slice(0, 700).replaceAll('\n', ' | ')); }
} finally { await browser.close(); }
