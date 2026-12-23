/* Someone with a history: corrects it, adds to it, switches units and finds exercises.
 * Stands alone, as a guest on a phone; nothing from the earlier phases is needed. */
import { launch, BASE, ok } from './lib.mjs';

const browser = await launch();
const day = back => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const workout = (id, back, w) => ({ id, d: day(back), start: Date.now() - back * 86400000, end: Date.now() - back * 86400000 + 3600000, name: 'Push Day', routineId: 'push', bw: 80, prs: ['0025'], vol: w * 8, entries: [{ id: '0025', topW: w, target: { sets: 1, reps: 8, weight: 60, mode: 'reps' }, sets: [{ w, r: 8, done: true }] }] });
const seed = {
  unit: 'kg', bodyweight: [{ d: day(9), w: 80, t: Date.now() }], exWeights: { '0025': { w: 700, d: day(2) } },
  routines: [{ id: 'push', name: 'Push Day', ex: [{ id: '0025', sets: 1, reps: 8, weight: 60, mode: 'reps' }] }],
  week: { [new Date().getDay()]: 'push' }, workouts: [workout('old', 9, 65), workout('typo', 2, 700)]
};
const step = async (label, run) => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(6000);
  page.on('pageerror', error => ok(`${label}: page error`, false, error.message));
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('gym_state_v1')));
  try {
    await page.goto('/'); await button('Continue without account').click();
    await page.evaluate(state => localStorage.setItem('gym_state_v1', JSON.stringify(state)), seed);
    await page.reload(); await page.getByText('Week streak').waitFor();
    await run({ page, button, saved, dialog: page.getByRole('dialog').last(), go: path => page.goto('/#' + path) });
  } catch (error) { ok(label, false, error.message.split('\n')[0]); }
  await context.close();
};

await Promise.all([
  step('switching units', async ({ button, saved, dialog, go, page }) => {
    await go('/settings');
    await button('lb').click();
    await button('Convert my weights', dialog).click();
    let s = await saved();
    ok('switching units converts body weight and lifts', s.unit === 'lb' && Math.abs(s.bodyweight[0].w - 176.4) < 0.1 && Math.abs(s.workouts[0].entries[0].sets[0].w - 143.3) < 0.1, `80 kg became ${s.bodyweight[0].w} lb`);
    await button('kg').click(); await button('Convert my weights', dialog).click();
    s = await saved();
    ok('switching back returns the same numbers', s.bodyweight[0].w === 80 && s.workouts[0].entries[0].sets[0].w === 65);
    await button('lb').click(); await button('Only change the label', dialog).click();
    s = await saved();
    ok('the label alone can still be corrected', s.unit === 'lb' && s.bodyweight[0].w === 80);
    await button('kg').click(); await page.keyboard.press('Escape');
    ok('closing the question changes nothing', (await saved()).unit === 'lb');
  }),
  step('correcting a workout', async ({ page, button, saved, dialog, go }) => {
    await go('/history');
    await page.getByText('5,600 kg', { exact: false }).click();
    await button('Edit workout', dialog).click();
    const weight = page.getByRole('textbox', { name: 'Set 1: Weight (kg)' });
    await weight.fill('70');
    await page.getByRole('button', { name: 'Stats', exact: true }).last().click();
    ok('leaving asks before losing the change', await dialog.getByText('Leave without saving?').waitFor().then(() => true, () => false));
    await button('Stay here', dialog).click();
    await button('Save workout').click();
    await page.getByRole('heading', { name: 'History' }).waitFor();
    const s = await saved(), fixed = s.workouts.find(w => w.id === 'typo');
    ok('a wrong weight can be corrected', fixed.entries[0].sets[0].w === 70 && fixed.vol === 560 && s.workouts.length === 2);
    ok('and the next workout starts from the corrected weight', s.exWeights['0025'].w === 70, String(s.exWeights['0025'].w));
  }),
  step('adding a past workout', async ({ page, button, saved, dialog, go }) => {
    await go('/history');
    await button('Add past workout').click();
    await page.getByLabel('Date').fill(day(5));
    await button('Push Day').click();
    await button('Save workout').click();
    ok('an empty past workout is explained, not saved', await page.getByRole('alert').isVisible() && (await saved()).workouts.length === 2);
    await page.getByRole('textbox', { name: 'Set 1: Weight (kg)' }).fill('67.5');
    await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    await button('Add exercise').click();
    await dialog.getByLabel('Search exercises').fill('pushup');
    await dialog.locator('.item', { hasText: /^push-up/i }).first().click();
    await button('Add to workout', dialog).click();
    await page.getByRole('dialog').first().waitFor({ state: 'detached' });
    await button('Save workout').click();
    await page.getByRole('heading', { name: 'History' }).waitFor();
    const s = await saved();
    ok('a past workout is saved on its own day, in order', s.workouts.map(w => w.d).join() === [day(9), day(5), day(2)].join() && s.workouts[1].entries[0].sets[0].w === 67.5 && !s.active, s.workouts.map(w => w.d).join());
    ok('and leaves out what was not done', s.workouts[1].entries.length === 1);
  }),
  step('a missed day', async ({ page, button, dialog, go }) => {
    await go('/home');
    await page.getByRole('button', { name: 'Previous week' }).click();
    await page.locator('.daycell').first().click();
    await button('Add a workout you did', dialog).click();
    ok('tapping a past day offers to add what was done', await page.getByLabel('Date').inputValue() < day(0));
    await go('/home');
    const date = new Date(); date.setDate(date.getDate() - 2);
    if ((date.getDay() + 6) % 7 > (new Date().getDay() + 6) % 7) await page.getByRole('button', { name: 'Previous week' }).click();
    await page.locator('.daycell').nth((date.getDay() + 6) % 7).click();
    await dialog.getByText('5,600 kg', { exact: false }).click();
    ok('and a day already logged shows that workout first', await button('Edit workout', dialog).waitFor().then(() => true, () => false));
  }),
  step('searching', async ({ page, go }) => {
    await go('/library');
    const first = async query => { await page.getByPlaceholder('Search…').fill(query); await page.waitForTimeout(150); return (await page.locator('.exercise-list .tt').nth(1).innerText().catch(() => 'nothing')).toLowerCase(); };
    for (const [query, name] of [['pushup', 'push-up'], ['lat pull down', 'cable pulldown'], ['bench press', 'barbell bench press']]) {
      const found = await first(query); ok(`"${query}" leads to ${name}`, found === name, found);
    }
    ok('"rdl" finds the Romanian deadlift', (await first('rdl')).includes('romanian deadlift'));
  }),
  step('finishing the planned workout', async ({ page, button, saved, dialog, go }) => {
    await go('/workout');
    await button('Start Push Day').click();
    await button('Start without weighing in', dialog).click();
    await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
    await dialog.locator('.btn.primary').click(); await page.waitForTimeout(300);
    if (await button('Finish workout', dialog).count()) await button('Finish workout', dialog).click();
    await button('Nice!').click();
    await go('/home');
    await page.getByText('Done today', { exact: true }).waitFor();
    ok('Home says a finished planned workout is done', await page.getByText('See what you did').isVisible());
    await go('/workout');
    ok('Start says so too, and allows another go', await page.getByText('Done today').isVisible() && await button('Do it again').isVisible() && (await saved()).workouts.length === 3);
  })
]);
await browser.close();
