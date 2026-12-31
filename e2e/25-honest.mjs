/* What is stored is what was done or chosen: the weight after an exercise, "every exercise done", removing a logged set,
 * a new routine, height and weight. Needs a TEST server like 16-auto-weight.mjs. Guests on a phone, and one account of its own.
 *
 *   E2E_BASE=http://localhost:5190 node 25-honest.mjs */
import { launch, BASE, newIdentity, register, apiCall, ok, seedGuest, stored } from './lib.mjs';

const browser = await launch(), [BENCH, SQUAT, PUSH_UP] = ['0025', '0043', '0662'];
const phone = { baseURL: BASE, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' };
const sets = (n, w, more) => Array.from({ length: n }, () => ({ w, r: 8, done: false, ...more }));
const entry = (id, list, more = {}) => ({ id, ...more, target: { mode: 'reps', sets: list.length, reps: 8, weight: 0, restSec: 0, ...more.target }, sets: list });
const active = (entries, more) => ({ id: 'a1', d: new Date().toLocaleDateString('sv'), start: Date.now() - 60000, name: 'Push Day', routineId: null, bw: null, cur: 0, entries, ...more });
const day = new Date(Date.now() - 9 * 86400000).toLocaleDateString('sv');
const old = { id: 'old', d: day, start: Date.now() - 9 * 86400000, end: Date.now() - 9 * 86400000 + 3600000, name: 'Push Day', prs: [], vol: 620, entries: [{ id: BENCH, topW: 77.5, target: null, sets: [{ w: 77.5, r: 8, done: true }] }] };
const history = { workouts: [old], exWeights: { [BENCH]: { w: 77.5, d: day } } };

const part = async (label, state, run) => {
  const context = await browser.newContext(phone), page = await context.newPage(); page.setDefaultTimeout(15000);  // 3D without a graphics card is slow
  page.on('pageerror', error => ok(`${label}: page error`, false, error.message));
  const dialog = page.getByRole('dialog').last(), button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const saved = () => stored(page), at = async () => (await saved()).active.cur;
  const tools = {
    page, dialog, button, saved, at, go: path => page.goto('/#' + path), whole: page.getByText("That's the whole workout!"), closed: () => dialog.waitFor({ state: 'detached' }),
    tick: (n, scope = page) => scope.getByRole('checkbox', { name: `Set ${n} done` }).click(), asked: () => dialog.getByRole('textbox', { name: /^Weight/ }).inputValue(),
    move: async name => { const was = await at(); await button(name).click(); await page.waitForFunction(was => JSON.parse(localStorage.getItem('transforma_data_guest')).state.active.cur !== was, was); }
  };
  try {
    await page.goto('/'); await button('Continue without account').click(); await page.getByText('What will you train?').waitFor();
    await seedGuest(page, { unit: 'kg', sound: false, ...state }); await page.reload();
    await page.goto(state.active ? '/#/workout' : '/#/plan'); await run(tools);
  } catch (error) { ok(label, false, error.message.split('\n').slice(0, 4).join(' ')); }
  await context.close();
};
const finish = async ({ button, dialog, saved, page }) => { await page.locator('.btn', { hasText: /^Finish workout/ }).last().click(); if (await dialog.getByText('Finish early?').isVisible()) await button('Finish workout', dialog).click(); await button('Nice!').waitFor(); return saved(); };

await Promise.all([
  part('the weight of today', { ...history, active: active([entry(BENCH, sets(2, 50)), entry(SQUAT, sets(1, 60))]) }, async tools => {
    const { tick, dialog, button, asked, saved, closed, page } = tools;
    await tick(1); await tick(2); await dialog.waitFor();
    ok('it starts from what was lifted today', await asked() === '50', await asked()); ok('and still names the best', await dialog.getByText('77.5 kg').isVisible());
    const before = JSON.stringify((await saved()).active); await button('Just close', dialog).click(); await closed();
    let s = await saved(); ok('"Just close" stores nothing, and stays on the exercise', JSON.stringify(s.active) === before && s.exWeights[BENCH].w === 77.5, JSON.stringify(s.active.entries[0]));
    ok('and claims nothing', !await page.getByText(/Tracked/).isVisible());
    s = await finish(tools); const [done] = s.workouts.at(-1).entries;
    ok('the workout has what was lifted', s.workouts.length === 2 && !done.topW && done.sets.every(set => set.w === 50)); ok('the best weight is not lowered', s.exWeights[BENCH].w === 77.5);
  }),
  part('a set corrected afterwards', { ...history, unit: 'lb', active: active([entry(BENCH, sets(1, 500)), entry(SQUAT, sets(1, 60))]) }, async tools => {
    const { tick, dialog, button, asked, saved, closed, move, page } = tools;
    await tick(1); await dialog.waitFor(); ok('in lb too', await asked() === '500' && await dialog.getByText('77.5 lb').isVisible(), await asked());
    await button('Save & next exercise', dialog).click(); await closed(); await move('Prev');
    await page.getByRole('textbox', { name: 'Set 1: Weight (lb)' }).fill('50');
    const s = await finish(tools), [done] = s.workouts.at(-1).entries;
    ok('a corrected set takes the confirmed weight with it', !done.topW && done.sets[0].w === 50 && s.exWeights[BENCH].w === 77.5, `${done.topW} ${s.exWeights[BENCH].w}`);
  }),
  part('a new best and bodyweight', { ...history, active: active([entry(BENCH, sets(1, 80)), entry(PUSH_UP, sets(1, 0))]) }, async tools => {
    const { tick, dialog, button, asked, closed, whole } = tools;
    await tick(1); await dialog.getByText('new record!').waitFor(); await button('Save & next exercise', dialog).click(); await closed();
    await tick(1); await dialog.waitFor(); ok('without a weight it is 0', await asked() === '0', await asked());
    await button('Save', dialog).click(); await whole.waitFor(); await button('Finish workout', dialog).click(); await button('Nice!').waitFor();
    const s = await tools.saved(); ok('a higher weight is the one for next time', s.exWeights[BENCH].w === 80 && s.workouts.at(-1).entries[0].topW === 80); ok('and none is made up for bodyweight', !s.exWeights[PUSH_UP] && !s.workouts.at(-1).entries[1].topW);
  }),
  part('any order', { active: active([entry(BENCH, sets(1, 50)), entry('2135', sets(1, 0, { sec: 30 }), { target: { mode: 'time', sec: 30 } }), entry(SQUAT, sets(1, 60), { sg: 'x' }), entry(PUSH_UP, sets(1, 0), { sg: 'x' })]) }, async ({ page, tick, dialog, button, closed, move, at, whole }) => {
    await move('Next'); await move('Next'); const pair = page.locator('.setcard');
    await tick(1, pair.first()); await dialog.getByText('Then finish the superset partner.').waitFor(); await button('Save weight', dialog).click(); await closed(); ok('half a superset stays there', await at() === 2);
    await tick(1, pair.last()); await dialog.waitFor(); ok('the last in the row is not the end', !await button('Save', dialog).count());
    await button('Save & next exercise', dialog).click(); await closed(); await page.getByText('Exercise 1 / 3').waitFor(); ok('it goes to the earlier open one', await at() === 0 && !await whole.isVisible());
    await tick(1); await dialog.waitFor(); await button('Save & next exercise', dialog).click(); await closed(); ok('then to the next open one', await at() === 1, String(await at()));
    await tick(1); await whole.waitFor(); ok('with the last open set the message comes, here of a timed one', true); await button('Continue workout', dialog).click(); await closed();
    await tick(1); await page.waitForTimeout(200); ok('not when a set is opened again', !await whole.isVisible());
  }),
  part('a workout from a trainer', { active: active([entry(BENCH, sets(1, 50), { target: { sets: [{ weight: 50, reps: 8 }] } }), entry(SQUAT, sets(1, 60), { target: { sets: [{ weight: 60, reps: 8 }] } })], { assignedSessionId: 's1' }) }, async ({ page, tick, move, dialog, button, closed, whole }) => {
    await move('Next'); await tick(1); await page.waitForTimeout(300); ok('the last in the row is not the end here either', !await dialog.count());
    await move('Prev'); await tick(1); await whole.waitFor(); ok('the message speaks of the trainer', await dialog.getByText('Finish now to send it to your trainer.').isVisible());
    await button('Continue workout', dialog).click(); await closed(); ok('and offers no exercise to add', !await page.getByText(/Keep going — tap/).isVisible());
  }),
  part('a ready-made plan', { active: active([entry(BENCH, sets(1, 50), { target: { left: 3, autoWeight: true } }), entry(SQUAT, sets(1, 60), { target: { left: 3, autoWeight: true } })]) }, async ({ page, tick, move, dialog, whole }) => {
    await move('Next'); await tick(1); await page.waitForTimeout(300); ok('no message in a ready-made plan while one is open', !await dialog.count());
    await move('Prev'); await tick(1); await whole.waitFor(); ok('and one when all is done', true);
  }),
  part('removing a set', { active: active([entry(BENCH, [...sets(2, 50, { done: true }), ...sets(1, 50)])]) }, async ({ page, dialog, button, closed, saved }) => {
    const count = async () => (await saved()).active.entries[0].sets.length, remove = () => button('Remove set').first().click();
    await remove(); await page.getByRole('checkbox', { name: 'Set 3 done' }).waitFor({ state: 'detached' }); ok('an open set goes at once', await count() === 2 && !await dialog.count());
    await remove(); await dialog.getByText('Remove set?').waitFor(); ok('a logged one is asked about by name', await dialog.getByText('Set 2: 50×8. It is already logged and will be lost.').isVisible());
    await button('Keep set', dialog).click(); await closed(); ok('"Keep set" keeps it', await count() === 2);
    await remove(); await button('Remove set', dialog).click(); await closed(); ok('and a yes removes it', await count() === 1);
  }),
  part('a new routine', {}, async ({ page, dialog, button, saved, go }) => {
    const names = async () => (await saved()).routines.map(one => one.name).join(), box = page.locator('.hdr input'), open = async () => { await button('New').click(); await box.waitFor(); };
    await open(); ok('"+ New" stores nothing yet', await names() === '' && !await button('Delete routine').count());
    await page.reload(); await box.waitFor(); ok('a reload shows the empty page again', await names() === '');
    await page.goBack(); await page.getByText('No routines yet.').waitFor(); await go('/home'); ok('after Back Home still offers a plan', await page.getByText('What will you train?').isVisible() && await names() === '');
    await go('/plan'); await open(); await box.fill(''); await page.waitForTimeout(100); ok('an emptied name is no entry', await names() === '');
    await button('Pick an icon').click(); await button('dumbbell', dialog).click(); await dialog.waitFor({ state: 'detached' }); ok('nor is an icon alone', await names() === '');
    await box.fill('Legs'); await page.waitForTimeout(100); const named = await names(); await box.fill(''); await page.waitForTimeout(100); ok('a name taken away again takes the routine with it', named === 'Legs' && await names() === '' && await box.isVisible(), `${named} -> ${await names()}`);
    await page.reload(); await box.waitFor(); await box.fill('Legs'); await box.fill('New routine'); await page.waitForTimeout(100); await page.goBack(); await page.getByText('No routines yet.').waitFor(); ok('nor is the name it came with, and Back leaves nothing', await names() === '');
    await open(); await box.fill('Leg'); await page.waitForTimeout(100); await page.keyboard.type('s'); await page.waitForTimeout(100);
    ok('the first entry stores it once, and typing goes on', await names() === 'Legs' && await box.evaluate(one => one === document.activeElement), await names());
    await page.reload(); await box.waitFor(); ok('it is there after a reload', await box.inputValue() === 'Legs');
    await button('Delete routine').click(); await button('Delete', dialog).click(); await page.getByText('No routines yet.').waitFor(); await page.goBack(); await page.waitForTimeout(300); ok('a deleted one does not come back', await names() === '' && await page.getByText('No routines yet.').isVisible());
    await open(); await button('Add exercise').click(); await dialog.getByLabel('Search exercises').fill('pushup'); await dialog.locator('.item', { hasText: /^push-up/i }).first().click(); await dialog.locator('.btn.primary').click(); await page.waitForTimeout(300);
    ok('an exercise is a first entry too', (await saved()).routines[0]?.ex.length === 1, JSON.stringify((await saved()).routines));
    await page.reload(); await box.waitFor(); await box.fill(''); await page.waitForTimeout(100); await go('/plan'); await page.getByText('No routines yet.').waitFor({ timeout: 1000 }).catch(() => {}); ok('one that has an exercise stays, whatever its name', (await saved()).routines[0]?.ex.length === 1);
  }),
  (async () => {
    const one = await newIdentity(browser, 'Mia', phone), { page } = one; page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button', { name, exact: true }), title = name => page.getByRole('heading', { name }).waitFor(), wheel = name => page.getByRole('spinbutton', { name });
    const turn = async (name, key) => { const was = await wheel(name).getAttribute('aria-valuetext'); await wheel(name).press(key); await page.waitForFunction(([name, was]) => document.querySelector(`[role=spinbutton][aria-label="${name}"]`).getAttribute('aria-valuetext') !== was, [name, was]); };
    const body = async () => { await page.goto('/#/details?page=body'); await title('Height and weight'); await page.waitForTimeout(400); }, line = page.getByRole('button', { name: /^Height and weight/ });
    const server = async () => (await apiCall(one, '/api/coaching/details')).payload.data.details?.answers;
    try {
      await register(one, 'Mia'); await page.goto('/#/details?page=goal'); await button('Lose fat').click(); await button('Next').click(); await title('About you'); await button('Skip').click(); await title('Height and weight'); await page.waitForTimeout(400);
      ok('nothing was turned: one quiet Skip', await button('Skip').count() === 1 && !await button('Next').count() && /secondary/.test(await button('Skip').getAttribute('class')), await button('Skip').first().getAttribute('class'));
      await button('ft').click(); await page.waitForTimeout(300); ok('another unit is no answer', !await button('Next').count()); await button('cm').click();
      await button('Skip').click(); await title('What is a normal day like?'); for (let i = 0; i < 4; i++) { await button('Skip').click(); await page.waitForTimeout(100); }
      await title('Is this right?'); ok('skipping gives no height and weight', (await line.textContent()).includes('Not answered'));
      await line.click(); await title('Height and weight'); await page.waitForTimeout(400); await button('Done').click(); await title('Is this right?'); ok('nor does "Done" without a turn', (await line.textContent()).includes('Not answered'), await line.textContent());
      await line.click(); await title('Height and weight'); await turn('Height', 'ArrowDown'); await turn('Height', 'ArrowUp'); await button('Done').click(); await title('Is this right?');
      ok('turned and turned back is an answer, for that wheel alone', /165 cm$/.test(await line.textContent()), await line.textContent());
      await button('Save').click(); await page.getByText('Your details are saved.').waitFor(); let have = await server(); ok('the server has the height and no weight', have.heightCm === 165 && have.weightKg === null, JSON.stringify(have));
      await body(); ok('a stored one makes it Next', await button('Next').isVisible()); await turn('Weight', 'ArrowDown'); await button('Next').click(); await title('What is a normal day like?'); await page.goBack(); await title('Height and weight');
      ok('Back shows both', await wheel('Height').getAttribute('aria-valuetext') === '165 cm' && await wheel('Weight').getAttribute('aria-valuetext') === '65.5 kg', await wheel('Weight').getAttribute('aria-valuetext'));
    } catch (error) { ok('height and weight', false, error.message.split('\n').slice(0, 4).join(' ')); }
    try {
      const two = await newIdentity(browser, 'Leo', phone), { page } = two, button = name => page.getByRole('button', { name, exact: true }); page.setDefaultTimeout(15000);
      await register(two, 'Leo'); await page.goto('/#/home'); await page.getByText('Week streak').waitFor(); await button('Log').first().click(); const dialog = page.getByRole('dialog').last(); await dialog.getByRole('textbox', { name: /^Weight/ }).fill('81'); await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await dialog.waitFor({ state: 'detached' });
      await page.goto('/#/details?page=body'); await button('Next').click(); await page.goto('/#/details?page=check'); const line = page.getByRole('button', { name: /^Height and weight/ }); await line.waitFor(); await page.waitForTimeout(200);
      ok('a weigh-in counts as known, the height does not', /weight81 kg$/.test(await line.textContent()), await line.textContent());
    } catch (error) { ok('a weigh-in', false, error.message.split('\n').slice(0, 4).join(' ')); }
  })()
]);
await browser.close();
