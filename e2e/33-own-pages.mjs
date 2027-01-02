/* The pages of somebody who trains alone: the way back covers no words, the body weight before a workout, and the first page on a computer.
 * Stands alone, as a guest. SHOTS=<folder> keeps pictures. */
import { BASE, launch, ok, seedGuest, asGuest, stored } from './lib.mjs';

const day = back => new Date(Date.now() - back * 86400000).toLocaleDateString('sv'), SHOTS = process.env.SHOTS, browser = await launch();
const ex = id => ({ id, sets: 3, reps: 8, weight: 60, mode: 'reps' }), done = { w: 60, r: 8, done: true };
const seed = {
  unit: 'kg', lang: 'en', targetW: 77, bodyweight: [30, 20, 10].map((back, i) => ({ d: day(back), w: 80 - i, t: Date.now() - back * 86400000 })), week: { [new Date().getDay()]: 'push' },
  routines: [{ id: 'push', name: 'Push Day', ex: ['0025', '0047', '0031', '0334'].map(ex) }, { id: 'pull', name: 'Pull Day', ex: ['0027'].map(ex) }, { id: 'legs', name: 'Leg Day', ex: ['0043'].map(ex) }],
  workouts: Array.from({ length: 12 }, (_, i) => ({ id: 'w' + i, d: day(40 - i * 3), start: Date.now() - (40 - i * 3) * 86400000, end: Date.now() - (40 - i * 3) * 86400000 + 3e6, name: 'Push Day', routineId: 'push', prs: [], vol: 1440, entries: [{ id: '0025', topW: 50 + i, target: ex('0025'), sets: [{ ...done, w: 50 + i, rir: 2 }, { ...done, w: 50 + i, rir: 1 }, done] }] }))
};
const guest = async (state, { theme = 'dark', ...options } = {}) => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, serviceWorkers: 'block', ...options }), page = await context.newPage(); page.setDefaultTimeout(8000);
  page.on('pageerror', error => ok('no error', false, error.message));
  await page.goto('/'); await asGuest(page); await seedGuest(page, { ...state, theme }); await page.reload(); await page.locator('#tabbar').waitFor();
  const go = async path => { await page.goto('/#' + path); await page.waitForTimeout(500); };
  return { page, go, button: name => page.getByRole('button', { name, exact: true }), sheet: page.getByRole('dialog'), shot: name => SHOTS && page.screenshot({ path: `${SHOTS}/web-own-${name}.png` }) };
};
const part = (name, run) => run().catch(error => ok(name, false, error.message.split('\n').slice(0, 3).join(' ')));

await Promise.all([
  part('the way back', async () => {
    const { page, go } = await guest(seed), covered = () => page.evaluate(() => {
      const back = document.querySelector('.iconbtn.back'), host = back.parentElement, { left, right, top, bottom } = back.getBoundingClientRect(); back.style.visibility = 'hidden';
      const under = [[left, top], [right - 1, top], [left, bottom - 1], [right - 1, bottom - 1], [(left + right) / 2, (top + bottom) / 2]].map(([x, y]) => document.elementFromPoint(x, y)); back.style.visibility = '';
      return [...new Set(under.filter(one => one !== host && one !== back.nextElementSibling).map(one => one?.className || one?.tagName))].join();
    });
    for (const path of ['/settings', '/history', '/plans/all', '/plans/beginner-gym-full-body-3', '/plan/r/push', '/plan/day/' + day(0), '/history/new']) {
      await go(path); const seen = [];
      for (const y of [0, 30, 60, 130, 300, 700]) { await page.evaluate(y => scrollTo(0, y), y); await page.waitForTimeout(60); seen.push(await covered()); }
      ok(`nothing of ${path} is under the way back`, seen.every(one => !one), seen.join(' | '));
      await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(60);
      const hidden = await page.evaluate(() => { const back = document.querySelector('.iconbtn.back'); return [...back.parentElement.querySelectorAll('*')].filter(one => !back.contains(one) && !back.nextElementSibling.contains(one) && one.getClientRects().length && one.getBoundingClientRect().top < 60).map(one => one.className || one.tagName).join(); });
      ok(`and at its top ${path} shows everything`, !hidden, hidden);
    }
  }),
  part('the weight before a workout', async () => {
    const { page, go, button, sheet } = await guest({ ...seed, bodyweight: [], targetW: null }), field = sheet.getByRole('textbox'), minus = button('minus 0.1'), plus = button('plus 0.1');
    await button('Start workout').click(); await sheet.getByText('Your body weight today').waitFor();
    ok('without a weight minus, plus and saving are off', await minus.isDisabled() && await plus.isDisabled() && await button('Save & start workout').isDisabled() && await sheet.getByRole('slider').count() === 0);
    await field.fill('78,4'); await plus.click(); ok('they go on from what was typed', await field.inputValue() === '78.5', await field.inputValue());
    await field.fill('172.5'); ok('a weight with four digits can be read', await field.evaluate(one => one.scrollWidth <= one.clientWidth), await field.evaluate(one => `${one.scrollWidth} in ${one.clientWidth}`));
    await field.fill(''); ok('and are off again when it is taken away', await minus.isDisabled() && await button('Save & start workout').isDisabled());
    await field.fill('78.4'); await button('Save & start workout').click(); await page.waitForURL('**/workout'); ok('the weight is saved and the workout runs', (await stored(page)).bodyweight.at(-1).w === 78.4 && !!(await stored(page)).active);
    await go('/home'); await page.getByRole('button', { name: /^Body weight/ }).click(); await field.fill(''); await minus.click(); ok('minus begins at the last known weight', await field.inputValue() === '78.3', await field.inputValue());
  }),
  part('where things are now', async () => {
    const { page, go, button, sheet } = await guest(seed);
    await page.getByRole('button', { name: /workouts so far/ }).click(); await page.getByRole('heading', { name: 'History' }).waitFor(); ok('the workouts on Home open the history', true);
    await button('Calendar').click(); ok('which has the calendar', await sheet.locator('.cal-grid').isVisible()); await page.keyboard.press('Escape');
    await go('/settings'); ok('Settings has no ready-made plans', await page.getByText('Ready-made plans').count() === 0);
  }),
  part('the first page', async () => {
    for (const [width, height, colorScheme] of [[1280, 800, 'light'], [1280, 800, 'dark'], [1024, 600, 'dark'], [390, 844, 'dark']]) {
      const page = await (await browser.newContext({ baseURL: BASE, viewport: { width, height }, colorScheme })).newPage(); await page.goto('/'); await page.getByRole('button', { name: 'Get started' }).waitFor(); await page.waitForTimeout(SHOTS ? 5000 : 500);
      const [{ width: w, height: h, left, right, top }, mask] = await page.evaluate(() => { const one = document.querySelector('.welcome-pic'); return [one.getBoundingClientRect().toJSON(), getComputedStyle(one).maskImage]; });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-own-first-${width}-${colorScheme}.png` });
      if (width < 1000) ok('a phone keeps the large plate that fades out', w === width && mask !== 'none', `${w} ${mask}`);
      else ok(`the whole plate is on a computer, ${width} x ${height} ${colorScheme}`, Math.abs(w - h) < 1 && w <= 360 && left >= 0 && right <= width && top >= 0 && mask === 'none' && await page.evaluate(() => document.querySelector('.welcome-pic img').currentSrc.includes('front')), `${w} x ${h} at ${top} ${mask}`);
    }
  }),
  ...(SHOTS ? [['dark', 390, 844], ['light', 390, 844], ['dark', 320, 568], ['dark', 1280, 800]].map(([theme, width, height]) => part('pictures', async () => {
    const { page, go, button, shot } = await guest(seed, { theme, viewport: { width, height }, deviceScaleFactor: width < 1000 ? 2 : 1 }), name = `${width}-${theme}`;
    for (const [path, title] of [['/home', 'home'], ['/workout', 'start'], ['/stats', 'stats'], ['/settings', 'settings'], ['/history', 'history'], ['/plans/all', 'plans'], ['/plan', 'plan']]) {
      await go(path); await shot(`${title}-${name}`);
      await page.evaluate(() => scrollTo(0, 1e6)); await page.waitForTimeout(250); await shot(`${title}-end-${name}`);
      if (title === 'settings') { await page.evaluate(() => scrollTo(0, 420)); await page.waitForTimeout(200); await shot(`settings-middle-${name}`); }
    }
    await go('/plans'); await page.locator('.answer').first().click(); await page.waitForTimeout(900); await page.locator('.answer').first().click(); await page.waitForTimeout(900); await page.locator('.answer').nth(1).click(); await page.waitForTimeout(1500); await shot(`match-${name}`);
    await seedGuest(page, { ...seed, theme, bodyweight: [], targetW: null, workouts: [] }); await page.goto('/#/home'); await page.reload(); await page.locator('#tabbar').waitFor(); await page.waitForTimeout(400); await button('Start workout').click(); await page.waitForTimeout(700); await shot(`weight-${name}`);
    await page.keyboard.press('Escape'); await go('/stats'); await shot(`stats-empty-${name}`); await go('/home'); await shot(`home-empty-${name}`);
  })) : [])
]);
await browser.close();
