/* Exercises in 3D: the details sheet, a workout, and what happens without 3D.
 * Stands alone, as a guest; nothing from the earlier phases is needed. */
import { launch, BASE, ok, seedGuest, asGuest } from './lib.mjs';

const browser = await launch();
const SHOTS = process.env.E2E_SHOTS;
const ex = id => ({ id, sets: 3, reps: 8, weight: 60, mode: 'reps' });
const routines = [{ id: 'a', name: 'Push', ex: [ex('0025'), ex('0047')] }];
const seed = { unit: 'kg', bodyweight: [], exWeights: {}, routines, week: {}, workouts: [] };
const chunk = /three|bench-press|\/(squat|deadlift|pull-up)/;
const LIFTS = ['barbell full squat', 'barbell deadlift', 'barbell romanian deadlift', 'barbell bent over row', 'dumbbell standing overhead press', 'barbell curl', 'dumbbell lateral raise', 'pull-up', 'push-up', 'cable triceps pushdown (v-bar)'];

async function open(options = {}, init) {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 360, height: 780 }, hasTouch: true, ...options });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const loaded = [], errors = [];
  // The pictures are not part of the repository.
  await page.route(/:\d+\/(img|gif)\//, route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"/>' }));
  page.on('request', r => chunk.test(r.url()) && loaded.push(r.url()));
  page.on('pageerror', e => errors.push(e.message));
  if (init) await page.addInitScript(init);
  await page.goto('/'); await asGuest(page);
  await seedGuest(page, { ...seed, ...(options.state || {}) });
  await page.reload();
  return { context, page, loaded, errors, shot: name => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` }) };
}
const details = async (page, search, name) => {
  await page.goto('/#/library');
  await page.getByPlaceholder(/search/i).fill(search);
  await page.getByText(name, { exact: true }).first().click();
};
const button = (page, name) => page.locator('.lift3d').last().getByRole('button', { name });
const ready = page => page.waitForFunction(() => [...document.querySelectorAll('.lift3d')].pop()?.querySelector('.lift3d-stage canvas:not(.lift3d-ink)'));
const on = (page, name) => button(page, name).getAttribute('aria-pressed').then(v => v === 'true');

const sheet = async () => {
  const { context, page, loaded, errors, shot } = await open();
  await details(page, 'barbell front squat', 'barbell front squat');
  await page.locator('#modal-root .exmedia img').waitFor();
  ok('another exercise keeps its animation and downloads no 3D', !loaded.length && !await page.locator('.lift3d').count());
  await page.keyboard.press('Escape');
  await details(page, 'barbell bench press', 'barbell bench press');
  await ready(page);
  ok('the bench press opens in 3D, in Learn', await on(page, 'Learn') && !await page.locator('[role=dialog] .exmedia').count());
  for (const [i, [name, cue]] of [['Touch', 'Touch your lower chest gently.'], ['Press', 'Push up and back toward your shoulders.'], ['Lock out', 'Straighten your arms above your shoulders.'], ['Lower', 'Lower with elbows about 60° out.']].entries()) {
    await button(page, new RegExp(name + '$')).click();
    ok(`tapping ${name} shows that step`, await on(page, new RegExp(name + '$')) && await page.getByText(cue).isVisible());
    await page.waitForTimeout(250); await shot(`sheet-${i}`);
  }
  await button(page, 'Pause').click();
  const still = await page.locator('.lift3d-work').innerHTML(); await page.waitForTimeout(500);
  ok('Pause holds the lift still', still === await page.locator('.lift3d-work').innerHTML());
  const box = await page.locator('.lift3d-stage').boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  ok('tapping the picture plays it again', await button(page, 'Pause').isVisible());
  await button(page, 'Watch').click(); await page.waitForTimeout(400);
  ok('Watch explains the red', await page.getByText('Stronger red means more work. Drag to turn.').isVisible()); await shot('sheet-watch');
  await page.locator('.drop').waitFor({ state: 'detached' });       // while it flies it shows a cut-out of a hidden copy
  const wide = await page.evaluate(() => [...document.querySelectorAll('.lift3d, .lift3d *')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline').map(e => e.className || e.tagName));
  ok('nothing is cut off at 360px', !wide.length, wide.join());
  // A finger moving up over the picture has to scroll the sheet, not get stuck on the model.
  const cdp = await context.newCDPSession(page), dialog = page.locator('#modal-root [role=dialog]').last();
  await cdp.send('Input.synthesizeScrollGesture', { x: box.x + box.width / 2, y: box.y + box.height / 2, yDistance: -200, gestureSourceType: 'touch' });
  ok('swiping up over the picture scrolls the sheet', await dialog.evaluate(e => e.scrollTop) > 100);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Escape'); await page.locator('.lift3d').waitFor({ state: 'detached' });
    await page.getByText('barbell bench press', { exact: true }).first().click(); await ready(page);
  }
  ok('still in 3D after opening it 12 more times', await page.locator('.lift3d').count() === 1);
  ok('no errors in the sheet', !errors.length, errors[0]);
  await context.close();
};

const workout = async () => {
  const { context, page, loaded, errors, shot } = await open();
  await page.goto('/#/workout'); await page.getByText('Push', { exact: true }).first().click();
  await page.getByText('Start without weighing in').click();
  for (let i = 0; i < 4 && await page.locator('#modal-root [role=dialog]').count(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  const open3d = page.getByRole('button', { name: /Watch in 3D/ }); await open3d.waitFor(); await page.waitForTimeout(500);
  ok('a workout starts with a small picture and downloads no 3D', !loaded.length && !await page.locator('.lift3d').count());
  await open3d.click();
  await ready(page); await page.waitForTimeout(500); await shot('workout');
  ok('in a workout it starts at normal speed, without the lesson', await on(page, 'Watch') && !await page.locator('.lift3d-steps').isVisible());
  await button(page, 'Learn').click(); await page.waitForTimeout(400); await shot('workout-learn');
  ok('Learn is one tap away', await page.locator('.lift3d-steps').isVisible());
  await page.getByRole('button', { name: /Minimize/ }).click();
  ok('the same tap closes it', !await page.locator('.lift3d, .exmedia').count());
  await open3d.click(); await ready(page);
  ok('and brings the 3D back', await page.locator('.lift3d').count() === 1);
  // As on a busy phone: React takes the page off at once, and cleans up a moment later.
  await page.evaluate(() => { const { postMessage } = MessagePort.prototype; MessagePort.prototype.postMessage = function (...all) { setTimeout(() => postMessage.apply(this, all), 60); }; });
  await page.locator('#tabbar').getByRole('button', { name: 'Stats', exact: true }).click();
  const stats = page.getByRole('heading', { name: 'Stats', exact: true }); await stats.waitFor().catch(() => {}); await page.waitForTimeout(500);
  ok('leaving the workout with the 3D on the screen opens the next page', await stats.isVisible());
  ok('no errors in the workout', !errors.length, errors[0]);
  await context.close();
};

const without = async () => {
  const { context, page, errors } = await open({}, () => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : real.call(this, type, ...rest); };
  });
  await details(page, 'barbell bench press', 'barbell bench press');
  await page.locator('#modal-root .exmedia img').waitFor();
  ok('a browser without 3D keeps the animation', !await page.locator('.lift3d').count() && !errors.length, errors[0]);
  await context.close();
};

// Every other exercise with a 3D model: it opens, each step shows its own advice, and nothing is cut off.
const every = part => async () => {
  const { context, page, errors, shot } = await open({ state: { lang: process.env.E2E_LANG } });
  for (const name of LIFTS.filter((_, i) => i % 2 === part)) {
    await details(page, name, name); await ready(page);
    const steps = page.locator('.lift3d-steps button'), cues = new Set(), cut = [];
    for (let i = 0; i < await steps.count(); i++) {
      await steps.nth(i).click(); await page.waitForTimeout(350);
      // A busy computer draws the step later. An advice that never changes is counted once, and fails below.
      await page.waitForFunction(seen => !seen.includes(document.querySelector('.lift3d-cue').innerText), [...cues], { timeout: 5000 }).catch(() => {});
      cues.add(await page.locator('.lift3d-cue').innerText());
      cut.push(...await page.evaluate(() => [...document.querySelectorAll('.lift3d, .lift3d *')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline').map(e => e.innerText || e.className)));
      await shot(`${name}-${i}`);
    }
    ok(`${name}: four steps, nothing cut off`, cues.size === 4 && !cut.length, `${cues.size} ${cut.join()}`);
    await page.keyboard.press('Escape'); await page.locator('.lift3d').waitFor({ state: 'detached' });
  }
  ok('no errors in them', !errors.length, errors[0]);
  await context.close();
};

const calm = async () => {
  const { context, page } = await open({ reducedMotion: 'reduce' });
  await details(page, 'barbell bench press', 'barbell bench press'); await ready(page);
  ok('with "less motion" on, it waits for you to press Play', await button(page, 'Play').isVisible());
  await context.close();
};

await Promise.all(Object.entries({ sheet, workout, without, calm, 'every 1': every(0), 'every 2': every(1) }).map(async ([name, run]) => {
  try { await run(); } catch (error) { ok(name, false, error.message.split('\n')[0]); }
}));
await browser.close();
