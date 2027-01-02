/* A ready-made plan on the Plan tab: one row per date, the page of a date, and another exercise for one day or for good, in
 * Chromium and WebKit. Needs a TEST server like 22-ready-plans.mjs. The clock of the pages stands on Monday 4 January 2027.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] [MEDIA=folder with img and gif] [ONLY=words of a part] node 32-plan-day.mjs */
import { chromium, webkit } from 'playwright';
import { launch, BASE, ok, seedGuest, stored, asGuest } from './lib.mjs';

const { SHOTS, MEDIA, ONLY } = process.env, MON = '2027-01-04';
const phone = { baseURL: BASE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin', locale: 'en-GB', serviceWorkers: 'block' };
const noon = date => new Date(`${date}T12:00:00+01:00`);
const setText = (page, scale) => page.evaluate(scale => {
  const items = [...document.querySelectorAll('.narrow, .narrow *, [role=dialog], [role=dialog] *')]; for (const item of items) item.dataset.size ||= parseFloat(getComputedStyle(item).fontSize);
  for (const item of items) item.style.fontSize = scale === 1 ? '' : `${item.dataset.size * scale}px`;
}, scale);
// What sticks out on the right, and what is too small for a finger or cuts a word off.
const faults = page => page.evaluate(() => {
  const root = [...document.querySelectorAll('[role=dialog]')].at(-1) || document.querySelector('.narrow'), width = document.documentElement.clientWidth, seen = one => one.getClientRects().length;
  const wide = Math.round(Math.max(document.documentElement.scrollWidth - width, ...[...root.querySelectorAll('*')].filter(one => seen(one) && !one.closest('.chips, .sr-only, svg, canvas')).map(one => one.getBoundingClientRect().right - width)));
  const small = [...root.querySelectorAll('button:not(.stp *)')].filter(seen).filter(one => { const box = one.getBoundingClientRect(); return box.height < 43.5 || box.width < 43.5 || one.scrollWidth > one.clientWidth + 1; }).map(one => one.textContent.trim() || one.ariaLabel);
  return [wide > 0 && `${wide} px too wide`, ...small].filter(Boolean);
});
async function look(page, name, { text = true } = {}) {
  const before = page.viewportSize(), wrong = [];
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(150);
    wrong.push(...(await faults(page)).map(fault => `at ${width}: ${fault}`));
    if (SHOTS) for (const theme of ['dark', 'light']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}-${name}-${width}-${theme}.png`, fullPage: !await page.getByRole('dialog').count() });
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  }
  if (text) {
    await setText(page, 2); await page.waitForTimeout(300); wrong.push(...(await faults(page)).filter(fault => fault.includes('too wide')).map(fault => `200 % text: ${fault}`));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}-${name}-large.png`, fullPage: !await page.getByRole('dialog').count() });
    await setText(page, 1);
  }
  await page.setViewportSize(before);
  ok(`${name}: fits at 390 and 320 px and with 200 % text`, !wrong.length, wrong.join(' | '));
}

async function run(engine) {
  const kind = engine.name(), browser = await launch(engine);
  const part = async (label, test, { date = MON, state, plan = 'advanced-gym-strength-4' } = {}) => {
    if (ONLY && !label.includes(ONLY)) return;
    const context = await browser.newContext(phone), page = await context.newPage(); page.setDefaultTimeout(12000);
    if (MEDIA) await context.route(url => /^\/(img|gif)\//.test(url.pathname), route => route.fulfill({ path: MEDIA + new URL(route.request().url()).pathname }));
    page.on('pageerror', error => /access control checks/.test(error.message) || ok(`${kind}, ${label}: page error`, false, error.message));
    await page.clock.setFixedTime(noon(date));
    const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' }), sheet = page.getByRole('dialog').last();
    const tools = {
      page, button, sheet, is: (words, right, more) => ok(`${kind}: ${words}`, right, more), saved: () => stored(page), go: path => page.goto('/#' + path), shot: (name, options) => look(page, `${kind}-${name}`, options),
      heading: name => page.getByRole('heading', { name, exact: typeof name === 'string' }).first().waitFor(), day: name => page.locator('.swap-day', { hasText: name }).first(), exercise: name => page.locator('.list .item', { hasText: name }).first(),
      closed: () => page.waitForFunction(() => !document.querySelector('[role=dialog]')),
      // The same data with something changed, as if another device had sent it.
      change: async fn => { await page.evaluate(fn => { const data = JSON.parse(localStorage.transforma_data_guest); (0, eval)(`(${fn})`)(data.state); localStorage.transforma_data_guest = JSON.stringify(data); }, String(fn)); await page.reload(); }
    };
    try {
      await page.goto('/'); await asGuest(page);
      if (state) { await seedGuest(page, state); await page.reload(); }
      if (plan) { await page.goto('/#/plans/start?id=' + plan); await button('This week').click(); await button('Start plan').click(); await button('Later, keep it on this phone').click(); }
      await page.goto('/#/plan'); await tools.heading('Plan');
      await test(tools);
    } catch (error) { ok(`${kind}, ${label}`, false, error.message.split('\n').slice(0, 4).join(' ')); if (SHOTS) await page.screenshot({ path: `${SHOTS}-broken-${kind}-${label.replace(/\W+/g, '-')}.png` }).catch(() => {}); }
    await context.close();
  };
  const own = { id: 'own', name: 'Arms at home', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60, mode: 'reps' }, { id: '0294', sets: 2, reps: 12, weight: 0, mode: 'reps' }] };

  await Promise.all([
    part('the week and a day', async ({ page, button, sheet, is, saved, shot, heading, day, exercise, closed, go }) => {
      await heading(/Week 1 of 12/); await shot('plan');
      is('one row per date, today is named', (await page.locator('.swap-day').allInnerTexts()).slice(0, 7).every((text, i) => text.includes(String(4 + i))) && await page.getByText(/exercises · Today/).count() === 1);
      is('without a workout of one’s own there is one quiet line', await page.getByText('Workouts you make yourself appear here.').isVisible());
      const name = (await page.locator('.swap-name').first().innerText()).split('\n')[0]; await day(name).click(); await heading(name); await shot('day');
      is('the page of a date has its address', page.url().endsWith('/plan/day/' + MON), page.url());

      // One exercise, for today.
      const row = exercise('sled 45° leg press'), at = (await page.locator('.list .item .tt').allInnerTexts()).findIndex(text => /^sled 45° leg press$/i.test(text)), before = await saved();
      await row.click(); await button('Swap exercise', sheet).waitFor(); await page.waitForTimeout(500); await shot('exercise');
      is('it says that the numbers count for every week', await sheet.getByText('This changes every week of the plan.').isVisible());
      // Also with a figure in 3D, which is much taller: nobody has to scroll to find the swap.
      await page.keyboard.press('Escape'); await closed(); const size = page.viewportSize();
      for (const [width, height] of [[390, 844], [360, 640], [320, 568], [1280, 800]]) {
        await page.setViewportSize({ width, height }); await exercise('barbell full squat').click(); await button('Swap exercise', sheet).waitFor(); await page.waitForTimeout(900);
        is(`"Swap exercise" is in sight with a 3D figure at ${width} x ${height}`, await button('Swap exercise', sheet).evaluate(one => { const { left, top, width, height } = one.getBoundingClientRect(); return [1, height - 2].every(y => one.contains(document.elementFromPoint(left + width / 2, top + y))); }));
        if (SHOTS) await page.screenshot({ path: `${SHOTS}-${kind}-3d-${width}.png` });
        await page.keyboard.press('Escape'); await closed();
      }
      await page.setViewportSize(size); await row.click(); await button('Swap exercise', sheet).waitFor();
      await button('Swap exercise', sheet).click(); await sheet.getByText('These train the same muscle. Your sets and reps stay.').waitFor(); await shot('swap');
      const choice = sheet.locator('.item').first(), other = (await choice.innerText()).split('\n')[0].trim(); await choice.click(); await sheet.getByText('How long do you want').waitFor(); await shot('how-long');
      await page.keyboard.press('Escape'); await sheet.getByText('These train the same muscle.', { exact: false }).waitFor(); await choice.click();
      await sheet.locator('.swap-day', { hasText: 'Only today' }).click(); await closed();
      is('only today: the other exercise with its label', await page.locator('.list .item').nth(at).innerText().then(text => text.startsWith(other) && text.includes('Only today')), other);
      const focus = () => page.evaluate(() => document.activeElement.closest('.item')?.textContent || document.activeElement.outerHTML.slice(0, 80)); if (engine === chromium) is('the focus goes back to the exercise', (await focus()).toLowerCase().includes(other.toLowerCase()), await focus());        // Safari gives no focus to a button that is tapped
      await shot('only-today'); let s = await saved();
      is('the plan keeps its own', s.routines[0].ex[at].id === '0739' && Object.keys(s.routines[0].ex[at].once).join() === MON);
      await go('/plan/day/2027-01-11'); await heading(name); await exercise('sled 45° leg press').waitFor(); is('next week it is the old one', await page.locator('.tag', { hasText: 'Only today' }).count() === 0); await page.goBack(); await page.locator('.tag', { hasText: 'Only today' }).waitFor();
      await exercise(other).click(); await sheet.getByText('After that it is sled 45° leg press again').waitFor(); await page.waitForTimeout(500); await shot('stands-in');
      await button('Bring back sled 45° leg press', sheet).click(); await closed(); is('and it can be brought back', JSON.stringify((await saved()).routines[0].ex) === JSON.stringify(before.routines[0].ex));

      // Numbers that are typed before belong to the swap: for today only, the plan keeps its own.
      await row.click(); await sheet.locator('.stp-w', { hasText: 'Sets' }).getByRole('button', { name: 'Increase' }).click(); await button('Swap exercise', sheet).click(); await choice.click(); await sheet.locator('.swap-day', { hasText: 'Only today' }).click(); await closed(); s = await saved();
      is('sets typed before "Only today" are for today only', s.routines[0].ex[at].sets === before.routines[0].ex[at].sets && s.routines[0].ex[at].once[MON].sets === before.routines[0].ex[at].sets + 1, JSON.stringify(s.routines[0].ex[at]));
      await button('Undo').click(); await row.waitFor(); is('and Undo gives everything back', JSON.stringify((await saved()).routines[0].ex) === JSON.stringify(before.routines[0].ex));

      // For good, from the full list, and back again.
      await row.click(); await button('Swap exercise', sheet).click(); await button('Search all exercises', sheet).click(); await sheet.getByRole('textbox').fill('hack squat'); await sheet.getByText(/hack squat/i).first().waitFor(); await page.waitForTimeout(300);
      await sheet.getByRole('button', { name: /hack squat/i }).or(sheet.locator('.item, .row', { hasText: /hack squat/i })).first().click(); await sheet.getByText('How long do you want').waitFor();
      await sheet.locator('.swap-day', { hasText: 'Every week' }).click(); await closed(); s = await saved(); is('every week: it is in the plan, with the same sets', s.routines[0].ex[at].id !== '0739' && !s.routines[0].ex[at].once && s.routines[0].ex[at].sets === before.routines[0].ex[at].sets);
      await button('Undo').click(); await exercise('sled 45° leg press').waitFor(); is('Undo brings the old one back', JSON.stringify((await saved()).routines[0].ex) === JSON.stringify(before.routines[0].ex));

      // The sheet of today: numbers, and removing. And the editor behind "Edit workout", with the way back to this day.
      await row.click(); await sheet.locator('.stp-w', { hasText: 'Sets' }).getByRole('button', { name: 'Increase' }).click(); await button('Save', sheet).click(); await closed(); is('sets can be changed', (await saved()).routines[0].ex[at].sets === before.routines[0].ex[at].sets + 1);
      await button('Add exercise').click(); await sheet.getByRole('textbox').fill('push-up'); await sheet.locator('.item, .row', { hasText: /^push-up/i }).first().click(); await button('Add to workout', sheet).click(); await closed(); await exercise('push-up').waitFor();
      is('an exercise can be added', (await saved()).routines[0].ex.length === before.routines[0].ex.length + 1);
      await page.locator('.plans-row', { hasText: 'Edit workout' }).click(); await button('Delete workout').waitFor(); await page.locator('.list .item').nth(at).click(); await button('Swap exercise', sheet).click(); await sheet.locator('.item').first().click(); await closed();
      is('in the editor it is for good, without a question', (await saved()).routines[0].ex[at].id !== '0739'); await button('Undo').click(); await button('Back').click(); await heading(name); is('and its way back is this day', page.url().endsWith('/plan/day/' + MON));
      // After a reload nobody knows what is behind: the way back still ends at the Plan tab.
      await page.locator('.plans-row', { hasText: 'Edit workout' }).click(); await button('Delete workout').waitFor(); await page.reload(); await button('Delete workout').waitFor();
      const back = async () => { await button(/^(Back|Plan)$/, page.locator('.narrow')).first().click(); await page.waitForTimeout(600); };
      await back(); await heading(name); const there = page.url().endsWith('/plan/day/' + MON); await back(); is('after a reload in the editor each tap on Back is one page, and the second one is the Plan tab', there && page.url().endsWith('/plan'), page.url());
      await heading(/Week 1 of 12/); await page.locator('.plans-row', { hasText: 'Heavy strength' }).click(); await page.locator('.plans-row', { hasText: 'Edit workout' }).first().click().catch(async () => { await page.locator('summary').first().click(); await page.locator('.plans-row', { hasText: 'Edit workout' }).first().click(); });
      await button('Delete workout').waitFor(); await page.reload(); await button('Delete workout').waitFor(); await back(); const mine = page.url().endsWith('/plans/mine'); await back(); is('the same from My plan', mine && page.url().endsWith('/plan'), page.url());
      await page.locator('.swap-day', { hasText: 'Change my training days' }).click(); await heading('Which days suit you?');
    }),

    part('a day that changes', async ({ page, button, sheet, is, saved, heading, day, go, change, shot }) => {
      const name = (await page.locator('.swap-name').first().innerText()).split('\n')[0]; await day(name).click(); await heading(name);
      // To a rest day, with the sheet of the day.
      await button('Swap day').click(); const more = sheet.locator('.swap-day', { hasText: 'Choose another workout' }); await sheet.getByText('Rest / skip this day').or(more).first().waitFor(); if (await more.count()) await more.click();
      await sheet.getByText('Rest / skip this day').click(); await heading(/Week 1 of 12/); is('a day that became a rest day goes back to the Plan tab', page.url().endsWith('/plan'), page.url());
      await page.waitForTimeout(300); is('with the focus on that day', await page.evaluate(() => document.activeElement.dataset.date) === MON, await page.evaluate(() => document.activeElement.outerHTML.slice(0, 90)));
      await page.locator('.swap-day').first().click(); await sheet.waitFor(); is('a tap on a rest day opens its sheet', true); await page.keyboard.press('Escape');
      for (const address of ['/plan/day/x', '/plan/day/2027-02-31', '/plan/day/2027-01-06']) { await go(address); await heading(/Week 1 of 12/); }
      is('an address without a workout goes to the Plan tab', true);
      // The training days: the same ones again change nothing. Other ones take swapped days back, and the page says so before.
      const days = async () => { await page.locator('.swap-day', { hasText: 'Change my training days' }).click(); await heading('Which days suit you?'); }, told = page.getByText('Swapped days go back to the plan.');
      await days(); const silent = await told.count() === 0; await button('Save my days').click(); await heading(/Week 1 of 12/); is('the same training days again leave a swapped day alone', silent && (await saved()).dayPlan[MON] === 'rest', JSON.stringify((await saved()).dayPlan));
      await days(); const first = page.locator('.plans-days button.on').first(), free = page.locator('.plans-days button:not(.on)').first(); await free.click(); await first.click(); is('with other days the page says what happens to it', await told.isVisible());
      await button('Back').click(); await heading(/Week 1 of 12/);
      // Done, and open.
      await change(state => { state.dayPlan = {}; state.workouts.push({ id: 'w', d: '2027-01-04', start: 1, end: 2, routineId: state.routines[0].id, name: 'Done one', entries: [{ id: '0025', target: { sets: 1, reps: 8, mode: 'reps' }, sets: [{ w: 40, r: 8, done: true }] }] }); });
      await go('/plan/day/' + MON); await button('See what you did').waitFor(); await shot('done'); is('a done workout is not swapped', await button('Swap day').count() === 0 && await page.getByText('Tap an exercise', { exact: false }).count() === 0);
      await button('See what you did').click(); await sheet.getByText('Done one').waitFor();
    }),

    part('one’s own workouts beside a plan', async ({ page, button, sheet, is, saved, heading, day, exercise, closed }) => {
      const mine = page.locator('.blocklist').nth(1).getByRole('button', { name: /Arms at home/ }); await mine.waitFor(); is('only one’s own are listed', await page.locator('.blocklist').nth(1).locator('button').count() === 1);
      // In the editor: no guess, only the full list, and it is for good.
      await mine.click(); await exercise('barbell bench press').click(); await button('Swap exercise', sheet).click(); await button('Search all exercises', sheet).waitFor(); is('without a plan nothing is guessed', await sheet.locator('.item').count() === 0);
      await button('Search all exercises', sheet).click(); await sheet.getByRole('textbox').fill('push-up'); await sheet.locator('.item, .row', { hasText: /^push-up/i }).first().click(); await closed();
      const s = await saved(), now = s.routines.find(one => one.id === 'own').ex[0]; is('sets and reps stay, the weight of the old one goes', now.sets === 3 && now.reps === 8 && !('weight' in now) && !('autoWeight' in now), JSON.stringify(now));
      await button('Plan').first().click(); await heading(/Week 1 of 12/);
      // On a free day it is there every week, and that can be changed.
      await day('Wed').click(); await sheet.waitFor(); const every = sheet.locator('.swap-day', { hasText: 'every week' }); if (await every.count()) { await every.click(); await sheet.locator('.item', { hasText: 'Arms at home' }).click(); await closed(); } else await page.keyboard.press('Escape');
    }, { state: { routines: [own] } }),

    part('without a ready-made plan', async ({ page, button, is, heading, go }) => {
      await heading('Week schedule'); is('the week is as it was, by weekdays', (await page.locator('.blocklist').first().innerText()).startsWith('Monday') && await page.locator('.swap-day').count() === 0);
      await heading('My own workouts'); await go('/plan/day/' + MON); await heading('Arms at home'); is('the page of a day works for one’s own week too', await button('Swap day').isVisible() && await page.getByText('3 × 8 · 60 kg').isVisible());
    }, { plan: null, state: { routines: [own], week: { 1: 'own' } } }),

    part('in German, Russian and light', async ({ page, heading, change, shot, go }) => {
      for (const lang of ['de', 'ru']) {
        await page.evaluate(lang => { const data = JSON.parse(localStorage.transforma_data_guest); data.state.lang = lang; localStorage.transforma_data_guest = JSON.stringify(data); }, lang); await page.reload();
        await page.waitForFunction(lang => document.documentElement.lang === lang, lang); await go('/plan'); await page.locator('.swap-day').first().waitFor(); await shot('plan-' + lang); await go('/plan/day/' + MON); await page.locator('.list .item').first().waitFor(); await shot('day-' + lang); await go('/plan');
      }
    })
  ]);
  await browser.close();
}
await Promise.all([run(chromium), run(webkit)]);
