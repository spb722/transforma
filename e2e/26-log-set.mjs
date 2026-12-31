/* The page of an open workout: logging with one wide button, the small picture, another exercise, leaving and throwing away.
 * Guests on a phone; needs a TEST server like 16-auto-weight.mjs. Pictures: E2E_SHOTS names a folder.
 *
 *   E2E_BASE=http://localhost:5190 node 26-log-set.mjs */
import { launch, BASE, ok, seedGuest, stored } from './lib.mjs';

const browser = await launch(), [BENCH, SQUAT, FRONT, RUN] = ['0025', '0043', '0042', '0685'];
const sets = (n, w, more) => Array.from({ length: n }, () => ({ w, r: 8, done: false, ...more }));
const entry = (id, list, more = {}) => ({ id, ...more, target: { mode: 'reps', sets: list.length, reps: 8, weight: 0, restSec: 0, ...more.target }, sets: list });
const active = (entries, more) => ({ id: 'a1', d: new Date().toLocaleDateString('sv'), start: Date.now() - 60000, name: 'Push Day', routineId: null, bw: null, cur: 0, entries, ...more });
const old = { id: 'old', d: '2026-01-05', start: 1767600000000, end: 1767603600000, name: 'Push Day', prs: [], vol: 0, entries: [{ id: BENCH, topW: null, target: null, sets: sets(3, 60, { done: true }) }] };

const part = async (label, state, run, options) => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', ...options }), page = await context.newPage(), loaded = []; page.setDefaultTimeout(15000);
  // The pictures are not part of the repository.
  const drawn = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><path fill="#fff" d="M0 0h180v180H0z"/><path stroke="#333" stroke-width="9" d="M20 60h140M60 60l30 50 30-50M90 110v40"/><circle cx="90" cy="60" r="14" fill="#c33"/></svg>`;
  await page.route(/\/(img|gif)\//, async route => { if (tools.lost) return route.abort(); await new Promise(done => setTimeout(done, tools.slow || 0)); await route.fulfill({ contentType: 'image/svg+xml', body: drawn }); });
  page.on('pageerror', error => ok(`${label}: page error`, false, error.message)); page.on('request', one => loaded.push(one.url()));
  const dialog = page.getByRole('dialog').last(), button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const now = async () => (await stored(page)).active;
  const tools = {
    page, dialog, button, now, loaded, log: page.locator('.logset'), closed: () => dialog.waitFor({ state: 'detached' }), done: async () => (await now()).entries.map(e => e.sets.map(set => +set.done).join('')).join(' '),
    look: async name => { if (process.env.E2E_SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-full.png`, fullPage: true }); } },
    pick: async (search, name) => { await dialog.getByLabel('Search exercises').fill(search); await dialog.locator('.item', { hasText: name }).first().click(); await dialog.waitFor({ state: 'detached' }); }
  };
  try {
    await page.goto('/'); await button('Continue without account').click(); await page.getByText('What will you train?').waitFor();
    await seedGuest(page, { unit: 'kg', sound: false, gifSize: 'full', ...state }); loaded.length = 0; await page.reload();
    await page.goto('/#/workout'); await page.getByRole('button', { name: state.lang === 'de' ? 'Beenden' : 'Finish', exact: true }).waitFor(); await run(tools);
  } catch (error) { ok(label, false, error.message.split('\n').slice(0, 4).join(' ')); }
  await context.close();
};

await Promise.all([
  part('the first look', { workouts: [old], active: active([entry(BENCH, sets(3, 60), { plan: { kind: 'up', why: ['Every rep last time — {0} {1} more.', 2.5, 'kg'] } }), entry(FRONT, sets(3, 50))]) }, async tools => {
    const { page, button, log, look, loaded, now } = tools; await page.locator('.thumb').waitFor(); await page.waitForTimeout(600); await look('3-first');
    const low = await page.evaluate(() => [[...document.querySelectorAll('.setrow')].at(-1).getBoundingClientRect().bottom, document.querySelector('#tabbar').getBoundingClientRect().top].map(Math.round));
    ok('all three sets are in view', low[0] <= low[1], low.join(' of ')); ok('with one wide button', await log.count() === 1 && await log.evaluate(one => one.offsetHeight >= 48 && one.offsetWidth > 300));
    ok('only the still picture was loaded', !loaded.some(url => /\/gif\/|three|bench-press\//.test(url)), loaded.find(url => /\/gif\/|three|bench-press\//.test(url)));
    await button('Next').click(); const show = page.locator('.exshow'); tools.slow = 1500; await show.click(); const color = () => page.locator('.exmedia').evaluate(one => getComputedStyle(one).backgroundColor); const before = await color(); ok('until it is there the place is grey', !/255|rgba/.test(before), before); await page.locator('.exmedia.here').waitFor(); tools.slow = 0; ok('one tap opens the moving picture', loaded.some(url => /\/gif\//.test(url)) && (await now()).entries.length === 2); await look('3-big');
    await page.reload(); await page.locator('.exmedia').waitFor(); ok('the choice is remembered', true); await show.click(); await page.locator('.exmedia').waitFor({ state: 'detached' }); ok('one tap closes it', await show.evaluate(one => one === document.activeElement));
    tools.lost = true; await page.reload(); await page.locator('div.thumb').waitFor(); ok('a picture that does not come leaves a plain sign', !await page.locator('.exshow img').count());
    await show.click(); await page.locator('.exmedia.lost').waitFor(); ok('the big one too', !await page.locator('.exmedia img').count());
  }),
  part('logging', { active: active([entry(BENCH, sets(3, 0))]) }, async ({ page, dialog, button, log, done, closed, look }) => {
    const twice = async () => { const { x, y, width, height } = await log.boundingBox(); for (let i = 0; i < 2; i++) { await page.touchscreen.tap(x + width - 20, y + height / 2); await page.waitForTimeout(120); } };
    await twice(); await dialog.waitFor(); ok('without a weight it asks, and a second tap answers nothing', await done() === '000' && await button('Add the weight', dialog).isVisible());
    await page.waitForTimeout(500); await button('Add the weight', dialog).click(); await closed(); await page.waitForTimeout(200); await page.keyboard.type('40');
    await twice(); await page.waitForTimeout(500); ok('two quick taps log one set', await done() === '100', await done()); ok('and the button goes on', await log.getAttribute('aria-label') === 'Set 2: Log set'); await look('3-logged');
    await log.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(600); ok('the keyboard goes with it', await done() === '110' && await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Set 3: Log set');
    await page.getByRole('checkbox', { name: 'Set 1 done' }).click(); ok('a set that is opened again is the next one', await done() === '010' && await log.getAttribute('aria-label') === 'Set 1: Log set');
  }),
  part('other kinds of sets', { active: active([entry(BENCH, sets(2, 50), { sg: 'x' }), entry(SQUAT, sets(1, 60), { sg: 'x' }), entry('2135', [{ sec: 2, w: 0, done: false }], { target: { mode: 'time', sec: 2 } }), entry(RUN, [{ min: 20, speed: 8, done: false }], { target: { mode: undefined } })]) }, async ({ page, button, log, done, look, now, dialog }) => {
    await look('3-superset'); await log.click(); await page.waitForTimeout(550); ok('a superset goes back and forth', await done() === '10 0 0 0' && await page.locator('.ss-ex').nth(1).locator('.logset').count() === 1 && await log.count() === 1);
    await button('Next').click(); await look('3-timed'); ok('a timed set starts its clock', await log.innerText() === 'Start set'); await log.click(); ok('and not twice', await log.isDisabled());
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('transforma_data_guest')).state.active.entries[2].sets[0].done); ok('which logs what was held', (await now()).entries[2].sets[0].sec === 2);
    if (await dialog.count()) await page.keyboard.press('Escape');
    await button('Next').click(); await look('3-cardio'); await log.click(); await page.waitForTimeout(100); ok('cardio is logged with its fields', await done() === '10 0 1 1');
  }),
  part('another exercise', { active: active([entry(BENCH, sets(3, 50)), entry('2135', [{ sec: 6, w: 0, done: false }], { target: { mode: 'time', sec: 6 } })]) }, async ({ page, dialog, button, log, now, done, closed, pick, look }) => {
    const ids = async () => (await now()).entries.map(e => e.id).join();
    await button('Swap exercise').click(); await dialog.getByRole('heading', { name: 'Swap exercise' }).waitFor(); await look('3-swap'); await page.keyboard.press('Escape'); await closed(); ok('closing the list changes nothing', await ids() === '0025,2135');
    await log.click(); await page.waitForTimeout(550); await button('Swap exercise').click(); await pick('barbell full squat', /^barbell full squat/i); await page.waitForTimeout(550);
    ok('what was logged stays, the rest is for the new one', await ids() === '0025,0043,2135' && await done() === '1 00 0' && (await now()).cur === 1, `${await ids()} ${await done()}`); await page.evaluate(() => scrollTo(0, 0)); await look('3-swapped');
    await button('Next').click(); await log.click(); await button('Swap exercise').click(); await pick('barbell front squat', /^barbell front squat/i); await page.waitForTimeout(6500);
    ok('a hold that is swapped away logs nothing', await ids() === '0025,0043,0042' && await done() === '1 00 0' && !await page.locator('#timer.working').count(), `${await ids()} ${await done()}`);
    await button('Remove exercise').click(); await page.waitForTimeout(200); ok('one without a logged set goes at once', await ids() === '0025,0043' && !await dialog.count());
    await button('Prev').click(); await button('Remove exercise').click(); await dialog.getByText('The sets you logged for it will be lost.').waitFor(); await look('3-remove'); await button('Keep going', dialog).click(); await closed(); ok('"Keep going" keeps a logged one', await ids() === '0025,0043');
    await button('Remove exercise').click(); await button('Remove exercise', dialog).click(); await closed(); await button('Remove exercise').click(); await page.getByText('Add your first exercise to begin.').waitFor(); ok('the last one leaves an empty workout', await ids() === ''); await look('3-empty');
  }),
  part('leaving and throwing away', { active: active([entry(BENCH, sets(2, 50))]) }, async ({ page, dialog, button, log, now, done, closed }) => {
    await log.click(); await page.waitForTimeout(550); const back = await button('Back').boundingBox(); for (let i = 0; i < 2; i++) await page.touchscreen.tap(back.x + 20, back.y + 20);
    await page.getByRole('button', { name: 'Resume' }).waitFor(); await page.waitForTimeout(500); ok('Back leaves the workout open, on Home', await done() === '10' && new URL(page.url()).hash === '#/home', page.url());
    await page.getByRole('button', { name: 'Resume' }).click(); await log.waitFor(); const last = await page.locator('.narrow button').last().innerText(); ok('"Discard workout" is the last thing on the page', last === 'Discard workout', last);
    await button('Discard workout').click(); await button('Keep going', dialog).click(); await closed(); ok('it asks', !!await now()); await button('Discard workout').click(); await button('Discard', dialog).click(); await closed(); await page.waitForTimeout(300); ok('and then it is gone', !await now());
  }),
  part('quick taps', { active: active([entry(BENCH, sets(3, 50), { sg: 'x' }), entry('2135', [{ sec: 30, w: 0, done: false }], { sg: 'x', target: { mode: 'time', sec: 30 } }), entry(FRONT, sets(6, 40)), entry(SQUAT, sets(3, 60)), entry(BENCH, sets(3, 50))]) }, async ({ page, button, dialog, log, done, pick, now }) => {
    const twice = async one => { const { x, y, width, height } = await one.boundingBox(); for (let i = 0; i < 2; i++) { await page.touchscreen.tap(x + width / 2, y + height / 2); await page.waitForTimeout(180); } await page.waitForTimeout(500); };
    const top = () => page.evaluate(() => Math.round(scrollY)), place = async () => page.evaluate(() => [document.querySelector('.logset').getBoundingClientRect().bottom, document.querySelector('#tabbar').getBoundingClientRect().top].map(Math.round));
    ok('opening does not scroll', await top() === 0); await log.click(); await page.waitForTimeout(550); const [low, bar] = await place(); ok('in a superset the next button comes into view', low <= bar && await log.innerText() === 'Start set', `${low} of ${bar}`);
    await page.evaluate(() => scrollBy(0, document.querySelector('.logset').getBoundingClientRect().top - 700)); await twice(log); ok('two taps on "Start set" only start the clock', await done() === '100 0 000000 000 000' && await page.locator('#timer.working').count() === 1, await done());
    await button('Cancel', page.locator('#timer')).click(); await button('Next').click(); await button('Swap exercise').scrollIntoViewIfNeeded(); await button('Swap exercise').click(); await pick('barbell full squat', /^barbell full squat/i); await page.waitForTimeout(550);
    const name = await page.locator('.exshow').boundingBox(); ok('after a swap the name is in view', name.y >= 0 && name.y < 400, String(name.y)); const count = (await now()).entries.length; await twice(button('Remove exercise')); ok('two taps on "Remove exercise" remove one', (await now()).entries.length === count - 1 && !await dialog.count());
  }),
  part('a quick second tap answers no question', { active: active([entry(BENCH, sets(3, 50, { done: true })), entry(SQUAT, sets(3, 0), { target: { restSec: 90 } })]) }, async ({ page, button, dialog, log, done, closed, now }) => {
    // Each button is moved to where the answer comes up that loses something.
    const over = async (one, answer) => {
      await one.click(); const at = await button(answer, dialog).evaluate(async one => { await new Promise(done => setTimeout(done, 600)); const box = one.getBoundingClientRect(); return box.top + box.height / 2; });
      await page.keyboard.press('Escape'); await closed(); await page.waitForTimeout(550); await page.evaluate(() => { document.querySelector('#app').style.padding = '700px 16px 1500px'; });
      await one.evaluate((one, at) => { const box = one.getBoundingClientRect(); scrollBy(0, box.top + box.height / 2 - at); }, at); const box = await one.boundingBox(), was = await done(), x = Math.min(290, box.x + box.width / 2);
      ok(`"${answer}" comes up under the finger`, Math.abs(box.y + box.height / 2 - at) < 3 && x > 60, `${Math.round(box.y + box.height / 2)} ${Math.round(at)}`);
      for (const wait of [130, 700]) { await page.touchscreen.tap(x, at); await page.waitForTimeout(wait); } ok('and waits for an answer', await done() === was && await button(answer, dialog).isVisible(), await done());
    };
    await over(page.getByRole('button', { name: /^Finish workout early/ }), 'Finish workout'); await button('Keep going', dialog).click(); await closed(); ok('the workout is still open', !!await now()); await page.waitForTimeout(550);
    await over(button('Remove exercise'), 'Remove exercise'); await button('Remove exercise', dialog).click(); await closed(); ok('which still counts', await done() === '000'); await page.waitForTimeout(550);
    await over(log, 'Log it as 0 kg'); await button('Log it as 0 kg', dialog).click(); await closed(); await page.waitForTimeout(550); ok('here too', await done() === '100', await done());
    await page.locator('#timer.rest').waitFor(); await over(button('Discard workout'), 'Discard'); await button('Discard', dialog).click(); await closed(); await button('Start workout').or(page.getByText('What will you train?')).first().waitFor(); ok('and the workout is thrown away with an answer only', !await now());
  }),
  part('the same for a set', { active: active([entry(BENCH, sets(3, 50, { done: true }))]) }, async ({ page, button, dialog, done, closed }) => {
    const one = button('Remove set'); await one.click(); await page.waitForTimeout(600); const red = await button('Remove set', dialog).boundingBox(), at = red.y + red.height / 2; await page.keyboard.press('Escape'); await closed(); await page.waitForTimeout(550);
    await page.evaluate(() => { document.querySelector('#app').style.padding = '700px 16px 1500px'; }); await one.evaluate((one, at) => { const box = one.getBoundingClientRect(); scrollBy(0, box.top + box.height / 2 - at); }, at); const box = await one.boundingBox();
    for (const wait of [130, 700]) { await page.touchscreen.tap(box.x + box.width / 2, at); await page.waitForTimeout(wait); } ok('a logged set waits for an answer', await done() === '111' && await dialog.isVisible(), await done());
    await button('Remove set', dialog).click(); await closed(); ok('and then goes', await done() === '11', await done());
  }),
  part('very large letters', { active: active([entry('0241', sets(3, 60))]) }, async ({ page, look }) => {
    await look('3-large'); const lines = await page.locator('.exshow b').evaluate(one => Math.round(one.offsetHeight / 24)); ok('the name stays readable', lines <= 5, `${lines} lines`);
  }, { viewport: { width: 195, height: 422 } }),
  part('a workout from a trainer', { active: active([entry(BENCH, sets(3, 50), { name: 'Bench press', target: { sets: sets(3, 50).map(() => ({ weight: 50, reps: 8 })), notes: 'Slow down.' } })], { assignedSessionId: 's1' }) }, async ({ button, log, look }) => {
    await look('3-trainer'); ok('it can be logged, not rebuilt', await log.count() === 1 && !await button('Swap exercise').count() && !await button('Discard workout').count());
  }),
  part('a narrow phone in German', { lang: 'de', workouts: [old], active: active([entry('0241', sets(3, 60)), entry(SQUAT, sets(3, 50))], { name: 'Oberkörper mit Schulterschwerpunkt' }) }, async ({ page, look }) => {
    await page.getByText('Satz eintragen').waitFor(); await look('3-narrow'); const wide = await page.evaluate(() => [...document.querySelectorAll('.narrow *')].filter(one => { const box = one.getBoundingClientRect(); return box.width && (box.right > innerWidth + 1 || one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).display !== 'inline'); }).map(one => one.className || one.tagName));
    ok('nothing is cut off', !wide.length, wide.join());
  }, { viewport: { width: 320, height: 640 }, locale: 'de-DE' })
]);
await browser.close();
