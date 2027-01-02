/* What is stored is what was done or chosen: the weights, the way on and the end of a workout, removing a logged set,
 * a new routine, height and weight. Needs a TEST server like 16-auto-weight.mjs. Guests on a phone, and one account of its own.
 *
 *   E2E_BASE=http://localhost:5190 node 25-honest.mjs */
import { launch, BASE, newIdentity, register, apiCall, ok, seedGuest, stored, asGuest } from './lib.mjs';

const browser = await launch(), [BENCH, SQUAT, PUSH_UP] = ['0025', '0043', '0662'], MANY = [BENCH, SQUAT, '0027', '0334', '0294', '0032'];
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
    page, dialog, button, saved, at, go: path => page.goto('/#' + path), closed: () => dialog.waitFor({ state: 'detached' }),
    tick: (n, scope = page) => scope.getByRole('checkbox', { name: `Set ${n} done` }).click(),
    move: async name => { const was = await at(); await button(name).click(); await page.waitForFunction(was => JSON.parse(localStorage.getItem('transforma_data_guest')).state.active.cur !== was, was); await page.waitForTimeout(550); }      // as fast as a person
  };
  try {
    await page.goto('/'); await asGuest(page); await page.getByText('What will you train?').waitFor();
    await seedGuest(page, { unit: 'kg', sound: false, ...state }); await page.reload();
    await page.goto(state.active ? '/#/workout' : '/#/plan'); await run(tools);
  } catch (error) { ok(label, false, error.message.split('\n').slice(0, 4).join(' ')); }
  await context.close();
};
const finish = async ({ button, dialog, saved, page }) => { await page.locator('.btn', { hasText: /^Finish workout/ }).last().click(); if (await dialog.getByText('Finish early?').isVisible()) await button('Finish workout', dialog).click(); await button('Nice!').waitFor(); return saved(); };
const green = locator => locator.evaluate(one => one.classList.contains('primary'));
const timed = more => entry('2135', sets(1, 0, { sec: 30 }), { target: { mode: 'time', sec: 30 }, ...more });

await Promise.all([
  part('the weight of today', { ...history, active: active([entry(BENCH, sets(2, 50)), entry(SQUAT, sets(1, 60))]) }, async tools => {
    const { tick, dialog, button, page } = tools, next = button('Next');
    await tick(1); ok('Next is grey while a set is open', !await green(next)); await page.waitForTimeout(400); const before = await next.boundingBox(), wide = await page.locator('.logset').evaluate(one => one.offsetHeight + parseFloat(getComputedStyle(one).marginTop) + parseFloat(getComputedStyle(one).marginBottom));
    await tick(2); await page.waitForTimeout(400); const after = await next.boundingBox();
    ok('after the last set no window, and Next is green', !await dialog.count() && await green(next)); ok('it moves by the wide button that is gone, and no more', after.x === before.x && after.width === before.width && after.height === before.height && Math.abs(before.y - after.y - wide) < 6, `${before.y} ${after.y} ${wide}`);
    const s = await finish(tools), [done] = s.workouts.at(-1).entries;
    ok('the workout has what was lifted', s.workouts.length === 2 && !done.topW && done.sets.every(set => set.w === 50)); ok('the best weight is not lowered', s.exWeights[BENCH].w === 77.5);
    ok('with a set open it is "saved", and says how much', await dialog.getByText('Workout saved').isVisible() && await dialog.getByText('2 of 3', { exact: true }).isVisible());
  }),
  part('a set corrected afterwards', { ...history, unit: 'lb', active: active([entry(BENCH, sets(1, 500), { topW: 500, asked: true }), entry(SQUAT, sets(1, 60))]) }, async tools => {
    const { tick, move, page } = tools;
    await tick(1); await move('Next'); await move('Previous'); await page.getByRole('textbox', { name: 'Set 1: Weight (lb)' }).fill('50');
    const s = await finish(tools), [done] = s.workouts.at(-1).entries;
    ok('a wrong weight that was corrected is nowhere', !done.topW && done.sets[0].w === 50 && s.exWeights[BENCH].w === 77.5, `${done.topW} ${s.exWeights[BENCH].w}`);
  }),
  part('a new best and bodyweight', { ...history, routines: [{ id: 'r1', name: 'Push Day', emoji: 'dumbbell', ex: [{ id: BENCH, sets: 3, reps: 8, weight: 50, mode: 'reps', rest: 60 }] }], week: { 1: 'r1' }, active: active([entry(BENCH, sets(1, 80)), entry(PUSH_UP, sets(1, 0))]) }, async ({ page, tick, move, dialog, button, saved }) => {
    await tick(1); await move('Next'); await tick(1); ok('no window at the end either', !await dialog.count()); ok('one green button on the page', await page.locator('.btn.primary').count() === 1);
    await button('Finish workout').dblclick(); await button('Nice!').waitFor(); const said = await dialog.innerText();
    ok('all done is complete', /Workout complete!/.test(said) && /2 of 2/.test(said)); ok('a record has its number and what it beat', /80 kg\s+Your best barbell bench press\. Before: 77.5 kg/i.test(said) && !/push-up/i.test(said), said.replace(/\s+/g, ' '));
    const s = await saved(); ok('two taps keep one workout', s.workouts.length === 2); ok('a higher weight is the one for next time', s.exWeights[BENCH].w === 80); ok('and none is made up for bodyweight', !s.exWeights[PUSH_UP]);
    // The plate drops into the day: one, never in the way, and gone afterwards.
    const plates = () => page.locator('body > .plate').count(); await page.emulateMedia({ reducedMotion: 'no-preference' }); await button('Nice!').evaluate(one => { one.click(); one.click(); });
    await page.getByText(/workouts? so far/).waitFor(); await page.waitForTimeout(150); ok('one plate flies, also after two taps', await plates() === 1);
    await page.waitForTimeout(1300); ok('nothing of it stays', await plates() === 0 && await page.locator('.num.waits').count() === 0); ok('Home has the focus', await page.evaluate(() => document.activeElement.tagName === 'H1' && !!document.activeElement.closest('.home')));
  }),
  part('any order', { active: active([entry(BENCH, sets(1, 50)), timed(), entry(SQUAT, sets(1, 60), { sg: 'x' }), entry(PUSH_UP, sets(1, 0), { sg: 'x' })]) }, async ({ page, tick, button, move, at }) => {
    await move('Next'); await move('Next'); const pair = page.locator('.setcard'), end = button('Finish workout');
    ok('the last in the row leads nowhere yet', await button('Next').isDisabled());
    await tick(1, pair.first()); ok('half a superset is not done', await button('Next').isDisabled()); await page.waitForTimeout(550); await tick(1, pair.last()); ok('the last in the row is not the end', await green(button('Next')) && !await end.count());
    await move('Next'); await page.getByText('Exercise 1 / 3').waitFor(); ok('it goes to the earlier open one', await at() === 0); ok('which starts at its top', await page.evaluate(() => scrollY) === 0);
    await tick(1); await move('Next'); ok('then to the next open one', await at() === 1, String(await at()));
    await tick(1); await end.waitFor(); ok('with the last open set it is the end, here of a timed one', await green(end)); await page.waitForTimeout(550);
    await tick(1); await button('Next').waitFor(); ok('not when a set is opened again', !await end.count() && !await green(button('Next')));
  }),
  part('two quick taps', { active: active([entry(BENCH, sets(3, 50)), entry(SQUAT, sets(3, 60)), entry(BENCH, sets(3, 50))]) }, async ({ page, button, at, saved }) => {
    const next = button('Next'); await next.scrollIntoViewIfNeeded(); await next.dblclick(); await page.waitForTimeout(300);
    ok('two quick taps on Next go one further and log nothing', await at() === 1 && (await saved()).active.entries.every(one => one.sets.every(set => !set.done)), String(await at()));
  }),
  part('a workout from a trainer', { active: active([entry(BENCH, sets(1, 50), { target: { sets: [{ weight: 50, reps: 8 }] } }), entry(SQUAT, sets(1, 60), { target: { sets: [{ weight: 60, reps: 8 }] } })], { assignedSessionId: 's1' }) }, async ({ page, tick, move, dialog, button }) => {
    await move('Next'); await tick(1); ok('the last in the row is not the end here either', await green(button('Next')) && !await dialog.count());
    await move('Next'); await tick(1); ok('and the end is the same button', await green(button('Finish workout')) && !await dialog.count());
  }),
  part('a ready-made plan', { active: active([entry(BENCH, sets(1, 50), { target: { left: 3, autoWeight: true } }), entry(SQUAT, sets(1, 60), { target: { left: 3, autoWeight: true } })]) }, async ({ page, tick, move, dialog, button }) => {
    await move('Next'); await tick(1); ok('a ready-made plan goes on to the open one', await green(button('Next')) && !await dialog.count());
    await move('Next'); await tick(1); ok('and ends the same way', await green(button('Finish workout')) && !await dialog.count());
  }),
  part('a second tap in the same place', { active: active([entry(BENCH, sets(5, 50)), entry(SQUAT, sets(1, 60))]) }, async ({ page, tick, move, dialog, button, at, saved }) => {
    const middle = async one => { const { x, y, width, height } = await one.boundingBox(); return [x + width / 2, y + height / 2]; }, twice = async one => { const spot = await middle(one); await page.mouse.click(...spot); await page.waitForTimeout(150); await page.mouse.click(...spot); await page.waitForTimeout(400); };
    const set = n => page.getByRole('checkbox', { name: `Set ${n} done` }), last = set(5), next = button('Next'); await last.waitFor(); await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 99999)); await page.waitForTimeout(100);
    for (const n of [1, 2, 3, 4]) { await tick(n); await page.waitForTimeout(550); }
    await page.locator('#timer').waitFor(); await page.waitForTimeout(600); await page.evaluate(() => scrollTo(0, 99999)); await page.waitForTimeout(100); const was = await middle(next);
    await twice(last); ok('on the last set: no other set changes', (await saved()).active.entries[0].sets.every(set => set.done)); ok('and nothing slides when the rest bar goes', (await middle(next)).every((at, i) => Math.abs(at - was[i]) < 1), `${was} ${await middle(next)}`);
    await twice(next); ok('on "Next": one exercise further, and nothing in it is touched', await at() === 1 && !(await saved()).active.entries[1].sets[0].done && !await dialog.count());
    await page.waitForTimeout(550); await tick(1); await button('Finish workout').click(); await button('Nice!').waitFor(); await page.waitForTimeout(500);
    await twice(button('Nice!')); ok('on "Nice!": Home, and nothing opened', /#\/home$/.test(page.url()) && !await dialog.count(), page.url());
  }),
  part('quick keys', { active: active([entry(BENCH, sets(3, 50))]) }, async ({ page, saved }) => {
    const set = n => page.getByRole('checkbox', { name: `Set ${n} done` }), done = async () => (await saved()).active.entries[0].sets.map(set => +set.done).join(''); await set(3).waitFor(); await page.waitForTimeout(500);
    // click() gives what a key gives, a click without a place (detail 0). Real keys come too slowly from here.
    const took = await page.evaluate(async () => { const began = performance.now(), ticks = document.querySelectorAll('.chk'); ticks[0].click(); await new Promise(done => setTimeout(done, 60)); const took = performance.now() - began; document.querySelectorAll('.chk')[1].click(); return Math.round(took); });
    ok('a key counts on every set, however quick', took < 500 && await done() === '110', `${took} ms`); await set(3).focus(); await page.keyboard.press('Space'); await page.waitForTimeout(300); ok('a real key ticks', await done() === '111');
  }),
  part('very large letters', { active: active([entry(BENCH, sets(6, 100, { done: true }))]) }, async ({ page, dialog, button }) => {
    await page.setViewportSize({ width: 195, height: 422 }); await button('Finish workout').click(); await button('Nice!').waitFor();
    ok('the numbers of the summary fit', await dialog.evaluate(one => one.scrollWidth <= one.clientWidth && [...one.querySelectorAll('.finish-facts .headline')].every(big => big.scrollWidth <= big.clientWidth && big.offsetHeight < 30)), await dialog.evaluate(one => `${one.scrollWidth}/${one.clientWidth} ` + [...one.querySelectorAll('.finish-facts .headline')].map(big => `${big.innerText} ${big.scrollWidth}/${big.clientWidth} ${big.offsetHeight}`)));
  }),
  part('a small phone and many records', { workouts: [{ ...old, entries: MANY.map(id => ({ id, topW: null, target: null, sets: [{ w: 40, r: 8, done: true }] })) }], active: active(MANY.map(id => entry(id, sets(1, 42.5, { done: true })))) }, async ({ page, dialog, button }) => {
    await page.setViewportSize({ width: 320, height: 568 }); await button('Finish workout').click(); const nice = button('Nice!'); await nice.waitFor(); await page.waitForTimeout(500);
    const inView = () => nice.evaluate(one => { const r = one.getBoundingClientRect(); return r.top > 0 && r.bottom <= innerHeight && one.contains(document.elementFromPoint(r.x + 5, r.y + 5)); });
    ok('six records: "Nice!" is in view at once', await inView() && await dialog.locator('.blocklist .row').count() === 5); ok('nothing is wider than the page', await dialog.evaluate(one => one.scrollWidth <= one.clientWidth) && await dialog.evaluate(one => one.scrollTop) === 0);
    await dialog.evaluate(one => { one.scrollTop = 99999; }); ok('and at the end of the page', await inView() && await dialog.locator('.bodymap').evaluate((map, nice) => map.getBoundingClientRect().bottom <= document.querySelector('.page-foot').getBoundingClientRect().top + 1));
  }),
  part('a rest', { active: active([entry(BENCH, sets(3, 50), { target: { restSec: 60 } }), entry(SQUAT, sets(1, 60))]) }, async ({ page, tick, button }) => {
    const bar = page.locator('#timer'); await tick(1); await bar.waitFor(); ok('the rest says how far the workout is', /1\/4 sets/.test(await bar.innerText()), await bar.innerText());
    await tick(2); ok('and counts on', /2\/4 sets/.test(await bar.innerText())); ok('Skip is as quiet as the other two', !await bar.locator('.primary').count()); await button('Skip', bar).click(); await bar.waitFor({ state: 'detached' });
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
      await register(two, 'Leo'); await page.goto('/#/stats'); await button('Log').first().click(); const dialog = page.getByRole('dialog').last(); await dialog.getByRole('textbox', { name: /^Weight/ }).fill('81'); await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await dialog.waitFor({ state: 'detached' });
      await page.goto('/#/details?page=body'); await button('Next').click(); await page.goto('/#/details?page=check'); const line = page.getByRole('button', { name: /^Height and weight/ }); await line.waitFor(); await page.waitForTimeout(200);
      ok('a weigh-in counts as known, the height does not', /weight81 kg$/.test(await line.textContent()), await line.textContent());
    } catch (error) { ok('a weigh-in', false, error.message.split('\n').slice(0, 4).join(' ')); }
  })()
]);
await browser.close();
