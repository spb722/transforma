/* Back closes what is open first, and a closed sheet leaves the way it came, in Chromium and in WebKit.
 * Stands alone, as a guest on a phone; nothing from the earlier phases is needed. */
import { chromium, webkit } from 'playwright';
import { BASE, launch, ok, seedGuest, asGuest, stored } from './lib.mjs';

const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('sv');
const seed = {
  unit: 'kg', bodyweight: [{ d: yesterday, w: 80, t: Date.now() }], exWeights: {}, week: { [new Date().getDay()]: 'push' }, routines: [{ id: 'push', name: 'Push Day', ex: [{ id: '0025', sets: 1, reps: 8, weight: 60, mode: 'reps' }] }],
  workouts: Array.from({ length: 30 }, (_, i) => ({ id: 'w' + i, d: yesterday, start: Date.now() - (i + 24) * 3600000, end: Date.now() - (i + 24) * 3600000 + 3600000, name: 'Session ' + i, bw: 80, prs: [], vol: 480, entries: [{ id: '0025', topW: 60, target: { sets: 1, reps: 8, weight: 60, mode: 'reps' }, sets: [{ w: 60, r: 8, done: true }] }] }))
};

const run = async engine => {
  const browser = await launch(engine), name = engine.name();
  const step = async (label, test, options) => {
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 390, height: 844 }, ...options });
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', error => ok(`${name}: ${label}: page error`, false, error.message));
    const button = (title, scope = page) => scope.getByRole('button', { name: title, exact: true }), sheets = page.getByRole('dialog');
    // Playwright's own goBack waits for a page to load, and none does here.
    const back = async (by = -1) => { await page.evaluate(by => { by === -1 ? history.back() : history.forward(); }, by); await page.waitForTimeout(150); };
    const at = () => page.evaluate(() => location.hash), top = () => page.evaluate(() => scrollY), gone = () => page.waitForFunction(() => !document.querySelector('#modal-root > *'));
    const says = (what, right, detail) => ok(`${name}: ${what}`, right, right ? '' : detail);
    try {
      await page.goto('/'); await asGuest(page);
      await seedGuest(page, seed); await page.reload(); await page.getByText(/workouts? so far/).waitFor();
      // From page to page the way a person goes: two entries in the history.
      await page.goto('/#/stats'); await page.waitForTimeout(300); await page.evaluate(() => scrollTo(0, 240)); await page.waitForTimeout(100);
      await page.goto('/#/history'); await page.getByText('Session 0', { exact: true }).waitFor();
      await test({ page, button, sheets, back, at, top, gone, says });
    } catch (error) { says(label, false, error.message.split("\n").slice(0, 3).join(" ")); }
    await context.close();
  };
  const session = (page, i) => page.locator('#app').getByText('Session ' + i, { exact: true });

  await Promise.all([
    step('one and two sheets', async ({ page, button, sheets, back, at, top, gone, says }) => {
      await session(page, 20).click(); await sheets.waitFor(); const place = -await page.evaluate(() => parseInt(document.body.style.top));
      await button('Delete workout', sheets).click(); await page.getByText('Delete workout?').waitFor();
      await back(); says('Back closes only the top one of two', await sheets.count() === 1 && await at() === '#/history', await at());
      says('and the keyboard is in that one', await page.evaluate(() => !!document.activeElement.closest('[role=dialog]')));
      await back(); says('Back again closes the other one', await sheets.count() === 0 && await at() === '#/history', await at());
      says('and the page kept its place', place > 200 && await top() === place, `${place} -> ${await top()}`);
      await gone(); says('and still has it when the sheet has left', await top() === place, `${place} -> ${await top()}`);
      await back(); says('with nothing open Back leaves the page', await at() === '#/stats', await at());
      says('and the page before is at its old place too', await top() === 240, `240 -> ${await top()}`);
      await back(1); says('and Forward goes on again', await at() === '#/history' && await top() === place, `${await at()} ${place} -> ${await top()}`);
    }),
    step('leaving', async ({ page, sheets, back, gone, says }) => {
      const watch = () => page.evaluate(() => { window.seen = []; const look = () => { const box = document.querySelector('#modal-root > [inert]'); if (box) seen.push([Math.round(box.lastChild.getBoundingClientRect().top), +getComputedStyle(box.firstChild).opacity]); window.looking = requestAnimationFrame(look); }; look(); });
      const seen = async () => { await gone(); return page.evaluate(() => { cancelAnimationFrame(looking); return seen; }); };
      const row = session(page, 1); await row.click(); await sheets.waitFor(); await page.waitForTimeout(400);
      await watch(); await page.keyboard.press('Escape');
      says('a closed sheet is gone at once for a screen reader', await sheets.count() === 0);
      const path = await seen(), falls = path.every(([y, dark], i) => !i || (y >= path[i - 1][0] && dark <= path[i - 1][1]));
      says('it slides down while the dark fades', path.length > 3 && falls && path.at(-1)[0] > path[0][0] + 200 && path.at(-1)[1] < .3, JSON.stringify(path));
      await row.click(); await sheets.waitFor(); await page.waitForTimeout(60); const half = await page.locator('.sheet').evaluate(el => el.getBoundingClientRect().top);
      await watch(); await page.keyboard.press('Escape'); const [first] = await seen();
      says('closed on its way up it turns where it is', half > 0 && first[0] <= half + 60, `${half} -> ${first}`);
      await row.click(); await sheets.waitFor(); await page.waitForTimeout(400); await page.keyboard.press('Escape');
      await page.mouse.click(195, 420); await sheets.waitFor({ timeout: 1500 }).then(() => says('the page can be tapped at once', true), () => says('the page can be tapped at once', false));
      await gone().catch(() => {}); await back(); await gone(); says('nothing is left behind', await sheets.count() === 0);
    }),
    step('at once to another page', async ({ page, button, sheets, back, at, gone, says }) => {
      await session(page, 3).click(); await button('Edit workout', sheets).click(); await button('Save workout').waitFor();
      says('a sheet that closes and opens a page does both', /^#\/history\/edit\//.test(await at()) && await page.evaluate(() => scrollY) === 0, await at());
      await gone(); await page.getByRole('textbox', { name: 'Set 1: Weight (kg)' }).fill('70');
      await back(); const asks = page.getByText('Leave without saving?');
      says('Back asks before typed work is lost', await asks.isVisible() && /edit/.test(await at()), await at());
      await back(); says('Back again closes the question and stays', await sheets.count() === 0 && /edit/.test(await at()) && await page.getByRole('textbox', { name: 'Set 1: Weight (kg)' }).inputValue() === '70', await at());
      await back(); await button('Stay here', sheets).click(); await page.waitForTimeout(100); says('"Stay here" stays', /edit/.test(await at()));
      await back(); await button('Leave', sheets).click(); await session(page, 0).waitFor(); await gone(); says('"Leave" leaves', await at() === '#/history', await at());
      await back(); says('and Back goes on from there', await at() === '#/stats', await at());
    }),
    step('the end of a workout', async ({ page, button, back, at, says }) => {
      // With the Coach on, the page has a field to type in.
      await page.route('**/api/config', async route => { const answer = await route.fetch(); await route.fulfill({ response: answer, json: { ...await answer.json(), coach: { enabled: true } } }); });
      await seedGuest(page, { ...seed, coach: { consent: { agreedAt: Date.now() } } });
      await page.goto('/#/home'); await page.reload(); await page.getByText(/workouts? so far/).waitFor();
      const finish = async () => {
        await page.goto('/#/workout'); await page.getByRole('button', { name: /^(Start workout|Do it again)/ }).first().click();
        await page.getByRole('checkbox', { name: 'Set 1 done' }).click(); await button('Finish workout').click(); await button('Nice!').waitFor();
      };
      const last = async () => (await stored(page)).workouts.at(-1);
      await finish(); await button('About right').click(); await page.getByRole('textbox').fill('Knee was fine'); await back();
      await page.getByText(/workouts? so far/).waitFor(); await page.waitForTimeout(600); says('Back at the end of a workout goes Home, like "Nice!"', await at() === '#/home' && !await button('Nice!').count(), await at());
      says('and keeps the note that was being typed', (await last()).note === 'Knee was fine', JSON.stringify(await last()));
      await finish(); await page.keyboard.press('Escape');
      await page.getByText(/workouts? so far/).waitFor(); await page.waitForTimeout(600); says('Escape does the same', await at() === '#/home' && !await button('Nice!').count(), await at());
      await finish(); await button('Nice!').click(); await page.getByText(/workouts? so far/).waitFor(); await page.waitForTimeout(600);
      await back(); says('and no finished workout is behind Home', await at() !== '#/workout', await at());
    }),
    step('less movement', async ({ page, sheets, back, at, says }) => {
      await session(page, 2).click(); await sheets.waitFor(); await back();
      says('with less movement the sheet is gone without sliding', await page.locator('#modal-root > *').count() === 0 && await at() === '#/history', await at());
    }, { reducedMotion: 'reduce' })
  ]);
  await browser.close();
};
await Promise.all([run(chromium), run(webkit)]);
