/* Ready-made workout plans on a phone: three questions, the plan that fits, days and start, the workouts, swapping,
 * other days, another plan, stopping, the end of a plan; without an account, without the internet, and with a trainer.
 * Needs a TEST server like 16-auto-weight.mjs. The clock of the pages stands on Wednesday 6 January 2027.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] [ONLY=words of a part] node 22-ready-plans.mjs */
import { launch, BASE, newIdentity, register, signIn, exportCredentials, importCredentials, apiCall, ok, seedGuest, stored, uuid, asGuest } from './lib.mjs';

const browser = await launch(), { SHOTS, ONLY } = process.env;
const phone = { baseURL: BASE, viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin' };
const noon = date => new Date(`${date}T12:00:00+01:00`);
// How far the page, or a part of these screens, sticks out on the right; the rows of filters slide on purpose.
const wide = page => page.evaluate(() => Math.round(Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth,
  ...[...document.querySelectorAll('.plans *, .home *, .keep-safe *, [role=dialog] *')].filter(one => !one.closest('.chips, .sr-only, .plate')).map(one => one.getBoundingClientRect().right - document.documentElement.clientWidth))));
// Buttons that are too small for a finger, or that cut a word off. The two links inside the sentence of the terms are as high as its lines.
const small = page => page.locator('.plans, .home, .keep-safe, [role=dialog]').locator('button:visible, a:visible:not(.agree a)').evaluateAll(all => all.filter(one => {
  // The plate on Home sticks out of its card on purpose. What counts is the words.
  const { height, width } = one.getBoundingClientRect(), plate = one.querySelector('.plate'); if (plate) plate.style.display = 'none'
  const cut = one.scrollWidth > one.clientWidth + 1; if (plate) plate.style.display = ''
  return height < 43.5 || width < 43.5 || cut;
}).map(one => `${one.textContent.trim() || one.getAttribute('aria-label')} ${Math.round(one.getBoundingClientRect().width)}x${Math.round(one.getBoundingClientRect().height)}`));
const setText = (page, scale) => page.evaluate(scale => {
  const items = [...document.querySelectorAll('.narrow, .narrow *')]; for (const item of items) item.dataset.size ||= parseFloat(getComputedStyle(item).fontSize);
  for (const item of items) item.style.fontSize = scale === 1 ? '' : `${item.dataset.size * scale}px`;
}, scale);

// One screen at 375 and 320 px, light and dark, and with letters of twice the size.
async function look(page, name) {
  const before = page.viewportSize(), wrong = [];
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 780 });
    if (await wide(page) > 0) wrong.push(`${await wide(page)} px too wide at ${width}`);
    const tight = await small(page); if (tight.length) wrong.push(`at ${width}: ${tight.join('; ')}`);
    if (SHOTS) for (const theme of ['dark', 'light']) {
      const was = await page.evaluate(theme => { const { dataset } = document.documentElement, was = dataset.theme || ''; dataset.theme = theme; return was; }, theme);
      await page.waitForTimeout(350); await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png`, fullPage: true });
      await page.evaluate(was => { document.documentElement.dataset.theme = was; }, was);
    }
  }
  await setText(page, 2);
  if (await wide(page) > 0) wrong.push(`${await wide(page)} px too wide with 200 % text`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-large.png`, fullPage: true });
  await setText(page, 1); await page.setViewportSize(before);
  ok(`${name}: fits at 375 and 320 px and with 200 % text`, !wrong.length, wrong.join(' | '));
}

const part = async (label, run, state, date = '2027-01-06') => {
  if (ONLY && !label.includes(ONLY)) return;
  const context = await browser.newContext(phone), page = await context.newPage(); page.setDefaultTimeout(15000);  // 3D without a graphics card is slow
  page.on('pageerror', error => ok(`${label}: page error`, false, error.message));
  await page.clock.setFixedTime(noon(date));
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' }), dialog = page.getByRole('dialog').last();
  const tools = { page, context, button, dialog, saved: () => stored(page), go: path => page.goto('/#' + path), heading: name => page.getByRole('heading', { name, exact: true }).waitFor(),
    answer: words => page.locator('.answer', { has: page.getByText(words, { exact: false }) }).or(page.getByRole('button', { name: words })).first(), row: words => page.locator('.plans-row', { hasText: words }).first(), on: async date => { await page.clock.setFixedTime(noon(date)); await page.reload(); } };
  try {
    await page.goto('/'); await asGuest(page); await page.getByText('What will you train?').waitFor();
    if (state) { await seedGuest(page, state); await page.reload(); await page.getByRole('button', { name: 'Next week' }).waitFor(); }
    await run(tools);
  } catch (error) { ok(label, false, error.message.split('\n').slice(0, 4).join(' ')); if (SHOTS) await page.screenshot({ path: `${SHOTS}/broken-${label.replace(/\W+/g, '-')}.png` }).catch(() => {}); }
  await context.close();
};
const mine = { unit: 'kg', bodyweight: [{ d: '2027-01-01', w: 80, t: 1 }], routines: [{ id: 'own', name: 'My own day', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60, mode: 'reps' }] }], week: { 2: 'own', 0: 'own' }, dayPlan: { '2027-01-09': 'own' } };
// After the first plan a guest is asked once about a profile.
const started = async button => { const page = button('Start plan').page(); await button('Start plan').click(); if (!asked.has(page)) { await button('Later, keep it on this phone').click(); asked.add(page); } }, asked = new WeakSet();
// Choosing a plan by its id, on its usual days.
const begin = async ({ button, go, heading }, id, when = 'This week') => { await go(`/plans/start?id=${id}`); await heading('Which days suit you?'); await button(when).click(); await started(button); };

await Promise.all([
  part('from the questions to the first workout', async ({ page, button, dialog, saved, heading, row, answer, on }) => {
    await look(page, '1-home-new');
    const focus = () => page.evaluate(() => document.activeElement === document.body ? '' : document.activeElement.textContent), press = async words => { for (let i = 0; i < 30 && !(await focus())?.includes(words); i++) await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); };
    await press('Find my plan'); await heading('How long have you trained?');
    await page.waitForFunction(() => document.activeElement.textContent === 'How long have you trained?', null, { timeout: 2000 }).catch(() => {}); ok('the keyboard opens the questions, and the question has the focus', await focus() === 'How long have you trained?', await focus());
    await look(page, '2-question-1'); await press('6 months to 2 years'); ok('the answer is marked before the next question comes', await answer('6 months to 2 years').getAttribute('aria-pressed') === 'true'); await heading('Where do you train?');
    await page.waitForFunction(() => document.activeElement.textContent === 'Where do you train?', null, { timeout: 2000 }).catch(() => {}); ok('each question gets the focus', await focus() === 'Where do you train?', await focus());
    await look(page, '3-question-2'); await press('In a gym'); await heading('How many days a week?'); await look(page, '4-question-3');
    await button('Back').click(); await heading('Where do you train?'); ok('Back shows the answer that was given', await answer('In a gym').getAttribute('aria-pressed') === 'true'); await answer('In a gym').click();
    await answer(/^4 days/).click(); await page.getByText('It fits you: in a gym, 4 days a week and 6 months to 2 years of training.').waitFor(); await page.waitForTimeout(1200); await look(page, '5-result');
    ok('it fits all answers', await page.getByRole('heading', { name: 'Strength, 4 days' }).isVisible()); ok('and the goal is not said to be from the details of a guest', (await row('Other plans and goals').click(), await row('See all').waitFor(), await look(page, '5-other'), await page.getByText('From your details', { exact: false }).count() === 0));
    await row('Goal: Get stronger and fitter').click(); await dialog.getByText('Lose fat').waitFor(); await look(page, '6-goal'); await dialog.getByText('Lose fat').click();
    await heading('Lose fat, 4 days'); ok('another goal gives another plan', true); await row('Other plans and goals').click(); await row('Goal: Lose fat').waitFor();
    await row('See all').click(); await heading('All plans'); await button('All levels').click(); await page.getByText(/^\d\d plans$/).waitFor(); await look(page, '7-all');
    await button('Advanced').click(); await button('50 and older').click(); await page.getByText('No plan like this yet').waitFor(); await look(page, '8-none'); await button('Show all plans').click(); await page.getByText(/^\d\d plans$/).waitFor();
    await row('Barbell basics, 3 days').click(); await heading('Barbell basics, 3 days'); await look(page, '9-plan');
    await row('Where this comes from').click(); await look(page, '10-plan-sources');
    await button('Choose this plan').click(); await heading('Which days suit you?'); await look(page, '11-days');
    const day = name => page.locator('.plans-days button', { hasText: name });
    await day('Fri').click(); ok('too few days do not start', await button('Start plan').isDisabled() && await page.getByText('2 of 3 days chosen').isVisible());
    await day('Thu').click(); await page.getByText('Two of these days follow each other.', { exact: false }).waitFor(); await day('Thu').click(); await day('Sun').click();
    await button('Next Monday').click(); await button('Start plan').click(); await heading('Keep your plan safe'); await page.waitForTimeout(700); await look(page, '11-safe'); await button('Later, keep it on this phone').click(); await page.getByText('Starts on').waitFor(); await look(page, '12-home-soon');
    ok('the week is the first one of the plan, under the plan that is ready', await page.getByText('Your plan is ready').isVisible() && await page.getByText('11 – 17 January').isVisible() && await page.getByText('Mon 11 Jan · Full body A').isVisible());
    ok('and nothing counts to zero', await page.getByText(/workouts? so far/).count() === 0 && await page.getByText('Body weight').count() === 0);
    await button('Previous week').click(); ok('back is this week', await page.getByText('This week', { exact: true }).isVisible()); await page.goto('/#/plan'); await page.getByText('11 – 17 January').waitFor(); await page.goto('/#/home');
    let s = await saved(); ok('the plan starts next Monday, on the chosen days', s.program.start === '2027-01-11' && Object.keys(s.week).join() === '0,1,3', `${s.program.start} ${Object.keys(s.week)}`);
    await button('Start today instead').click(); await button('Look at my plan').waitFor({ state: 'detached' }).catch(() => {}); await page.getByText('Week 1 of 12').first().waitFor(); await look(page, '13-home-today');
    // On a screen this high the second of two quick taps lands beside the window that the first one opened.
    const size = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 }); const { x, y, width, height } = await button('Start workout').boundingBox(), arrow = [x + width - 28, y + height / 2];
    await page.touchscreen.tap(...arrow); await page.waitForTimeout(150); await page.touchscreen.tap(...arrow); await page.waitForTimeout(500); ok('two quick taps open one window, and leave it open', await page.getByRole('dialog').count() === 1); await page.setViewportSize(size);
    await button('Start without weighing in', dialog).click(); await page.getByText('First time: pick a weight you can lift easily.').first().waitFor(); await look(page, '14-workout');
    s = await saved(); ok('the workout asks for no weight', s.active.entries.every(entry => entry.sets.every(set => !set.w)));
    ok('and says when to stop', await page.getByText(/Stop when you could do \d more/).first().isVisible());
    await page.getByRole('textbox', { name: /^Set 1: Weight/ }).fill('40'); await button('Set 1: 4+ left').click();
    await page.waitForFunction(() => +document.querySelector('[aria-label^="Set 2: Weight"]').value > 0);
    const second = await page.getByRole('textbox', { name: /^Set 2: Weight/ }).inputValue(); ok('after "4 or more" the next set is heavier', +second > 40, `${second} kg`);
    await button('Set 2: 1 left').click(); await page.waitForFunction(() => +document.querySelector('[aria-label^="Set 3: Weight"]').value > 0);
    const third = await page.getByRole('textbox', { name: /^Set 3: Weight/ }).inputValue(); ok('1 left where the plan asks for 3 makes the next set lighter', +third < +second, `${third} kg`);
    await page.waitForTimeout(550); await button('Finish').click(); await button('Finish workout', dialog).click(); await button('Nice!').click(); await page.goto('/#/home'); await page.getByRole('heading', { name: 'Done.' }).first().waitFor(); await look(page, '15-home-done');
    await on('2027-01-10'); await page.getByText('Full body B').first().waitFor(); ok('on Sunday it is the other workout', true);
    await page.goto('/#/plan'); await page.getByText('4 – 10 January').waitFor(); await look(page, '16-plan-tab');
  }),

  part('own workouts come back', async tools => {
    const { page, button, dialog, saved, go, heading, row } = tools, before = await saved(), own = s => JSON.stringify([s.routines.find(one => one.id === 'own'), Object.entries(s.week).sort(), s.dayPlan]);
    ok('somebody with a plan of their own keeps the usual Home', await page.getByText('What will you train?').count() === 0); await look(page, '20-home-own');
    await go('/plan'); await row('Ready-made plans').click(); await heading('How long have you trained?');
    await begin(tools, 'beginner-gym-full-body-3'); await page.getByText('Week 1 of 12').first().waitFor(); await look(page, '21-home-running');
    let s = await saved(); ok('the plan takes the week, the own workout stays', !Object.values(s.week).includes('own') && s.routines.some(one => one.id === 'own'));
    await page.locator('.home-program').click(); await heading('Barbell basics, 3 days'); await look(page, '22-my-plan');
    const first = page.locator('.plans-ex').first(), name = await first.innerText(); await first.click(); await dialog.getByText('These train the same muscle.').waitFor(); await look(page, '23-swap');
    ok('the sheet says for how long', await dialog.getByText('This changes every week of the plan.').isVisible()); const other = await dialog.locator('.item .tt').first().innerText(); await dialog.locator('.item').first().click(); await page.getByText('Swapped').waitFor();
    ok('an exercise can be swapped', (await first.innerText()).startsWith(other.trim()) && !name.startsWith(other.trim()), `${name.split('\n')[0]} became ${other}`);
    await row('Change my days').click(); await heading('Which days suit you?'); await page.locator('.plans-days button', { hasText: 'Fri' }).click(); await page.locator('.plans-days button', { hasText: 'Sat' }).click(); await look(page, '24-other-days');
    await button('Save my days').click(); await heading('Barbell basics, 3 days'); s = await saved(); ok('the days change, the swap stays', Object.keys(s.week).join() === '1,3,6' && s.routines.find(one => one.name === 'Full body A').ex[0].id !== before.routines[0].id, Object.keys(s.week).join());
    await row('Choose another plan').click(); await heading('All plans'); await button('All levels').click(); await row('Start at home').click(); await button('Choose this plan').click(); await dialog.getByText('Change to Start at home?').waitFor(); await look(page, '25-change');
    await button('Keep the old one', dialog).click(); await button('Choose this plan').click(); await button('Change my plan', dialog).click(); await heading('Which days suit you?'); await started(button); await page.getByText('Your plan is ready').waitFor();
    s = await saved(); ok('another plan takes its place', s.program.name === 'Start at home' && s.routines.length === 3, s.routines.map(one => one.name).join());
    await go('/plans/mine'); await row('Stop this plan').click(); await dialog.getByText('Stop this plan?').waitFor(); await look(page, '26-stop'); await button('Keep the plan', dialog).click(); await row('Stop this plan').click(); await button('Stop the plan', dialog).click();
    await page.getByRole('button', { name: 'Next week' }).waitFor(); s = await saved(); ok('after stopping everything of their own is as it was', !s.program && s.routines.length === 1 && own(s) === own(before), own(s)); ok('and Home is open', page.url().endsWith('/home'), page.url());
  }, mine),

  part('the end of a plan', async tools => {
    const { page, button, saved, row, on } = tools;
    await begin(tools, 'beginner-gym-short-2'); await page.getByText('Starts on Thursday 7 January').waitFor(); ok('a plan that begins this week is ready until its first workout, and today is a rest day that can be swapped', await button('Start today instead').count() === 0 && await page.locator('.now-card', { hasText: 'Rest day' }).locator('[data-swap]').count() === 1);
    // Two workouts in each of eight weeks, but one was missed.
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.transforma_data_guest), { state } = data, { a, b } = state.program.routines, iso = n => new Date(Date.UTC(2027, 0, 4 + n)).toISOString().slice(0, 10);
      state.program.start = '2027-01-04';
      for (let week = 0; week < 8; week++) for (const [day, routineId] of [[0, a], [3, b]]) if (week !== 3 || day) state.workouts.push({ id: `w${week}${day}`, d: iso(week * 7 + day), start: 1, end: 2, routineId, name: 'Quick', entries: [{ id: '0025', target: { sets: 1, reps: 8, mode: 'reps' }, sets: [{ w: 40, r: 8, done: true }] }] });
      localStorage.transforma_data_guest = JSON.stringify(data);
    });
    await on('2027-02-25'); await page.getByText('You finished your plan').waitFor(); await row('Barbell basics').waitFor(); await look(page, '30-finished');
    ok('it counts what was done', await page.getByText('8 weeks, 15 of 16 workouts.').isVisible());
    await row('Do this plan again').click(); await page.getByText('Your plan starts again').waitFor(); const s = await saved();
    ok('again begins the day after today\'s workout, with the old workouts kept', s.program.start === '2027-02-26' && s.workouts.length === 15 && s.routines.length === 2, `${s.program.start}, ${s.workouts.length}, ${s.routines.length}`);
    ok('and there is no "Start today" after a workout', await page.getByText('Start today instead').count() === 0); await look(page, '31-again');
  }),

  part('a lighter week, and a broken plan', async tools => {
    const { page, on, go } = tools;
    await begin(tools, 'intermediate-gym-upper-lower-4');
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.transforma_data_guest), { state } = data; state.program.start = '2027-01-04';
      for (let week = 0; week < 5; week++) state.workouts.push({ id: `w${week}`, d: new Date(Date.UTC(2027, 0, 4 + week * 7)).toISOString().slice(0, 10), start: 1, end: 2, routineId: state.program.routines.a, name: 'Upper', entries: [{ id: '0025', target: { sets: 1, reps: 8, mode: 'reps' }, sets: [{ w: 40, r: 8, done: true }] }] });
      localStorage.transforma_data_guest = JSON.stringify(data);
    });
    await on('2027-02-08'); await page.getByText('This is a lighter week', { exact: false }).waitFor(); await look(page, '35-lighter');
    for (const program of [7, 'x', [], {}, { id: 'a', routines: null }]) {
      await page.evaluate(program => { const data = JSON.parse(localStorage.transforma_data_guest); data.state.program = program; localStorage.transforma_data_guest = JSON.stringify(data); }, program);
      await page.reload(); await page.getByText(/workouts? so far/).waitFor(); await go('/plans/mine'); await page.waitForURL('**/home'); await go('/plan'); await page.getByText('Week schedule').waitFor(); await go('/home');
    }
    ok('broken data of a plan counts as no plan', true);
  }),

  part('days of the week and workouts, by hand', async tools => {
    const { page, button, dialog, saved, go, heading, row, on } = tools;
    const rows = () => page.locator('.swap-day:has(b) .swap-name').allInnerTexts().then(all => all.map(text => text.split('\n')[0].trim().toLowerCase()).join(' | '));
    // What a weekday has every week: a rest day has the way in its sheet, a workout on its own page.
    const day = name => page.locator('.blocklist').first().getByRole('button', { name: new RegExp(`^${name}`) }), everyWeek = page.getByRole('button', { name: /^Choose a workout for every week/ }), choice = name => dialog.locator('.item', { hasText: name }).first();
    await begin(tools, 'beginner-gym-full-body-3', 'Next Monday'); await page.getByText('Starts on').waitFor(); await go('/plan'); await page.getByText('4 – 10 January').waitFor();
    ok('before the start the Plan tab shows the own week', await rows() === 'rest | my own day | rest | rest | rest | my own day | my own day', await rows());
    await day('Sun').click(); await everyWeek.click(); await choice('Rest day').click(); await dialog.waitFor({ state: 'detached' }); await page.waitForURL('**/plan'); await day('Fri').click(); await everyWeek.click(); await choice('My own day').click(); await dialog.waitFor({ state: 'detached' });
    ok('and a change is there at once', await rows() === 'rest | my own day | rest | rest | my own day | my own day | rest', await rows());
    await on('2027-01-11'); await page.getByText('11 – 17 January').waitFor(); await page.waitForFunction(() => document.body.innerText.includes('Full body A') || document.body.innerText.includes('Full Body A'));
    const usual = await rows(); ok('from the start on it shows the plan', /^Full Body A \| Rest \| Full Body B \| Rest \| Full Body A \| Rest \| Rest$/i.test(usual), usual);
    await day('Tue').click(); await everyWeek.click(); await choice('My own day').waitFor(); await look(page, '40-day'); ok('a day offers no workout of the plan', await dialog.getByText(/^Full body/).count() === 0);
    await choice('Change my days').click(); await heading('Which days suit you?'); ok('and leads to the days of the plan', await page.getByText('Mon, Wed and Fri').isVisible()); await button('Back').click();
    // The editor: nothing changed is nothing changed, and a typed weight counts.
    const edit = async change => { await page.locator('.list .item').first().click(); await dialog.getByText('Reps', { exact: true }).first().waitFor(); await change?.(); await button('Save', dialog).click(); await dialog.waitFor({ state: 'detached' }); };
    await go('/plan'); await day('Mon').click(); await row('Edit workout').click(); await button('Delete workout').waitFor(); await page.getByText('Barbell Full Squat', { exact: false }).first().waitFor();
    const squat = async () => (await saved()).routines.find(one => one.name === 'Full body A').ex[0], was = await squat(); await edit(); let is = await squat();
    ok('saving an exercise without a change adds no lower number of reps', is.reps === was.reps && !('repsMin' in is), JSON.stringify(is));
    await edit(async () => { const box = dialog.locator('.stp-w', { hasText: 'Weight' }).locator('input'); await box.fill('60'); await box.press('Tab'); }); is = await squat(); ok('a weight can be typed', is.weight === 60, JSON.stringify(is));
    await go('/home'); await button('Start workout').click(); await button('Start without weighing in', dialog).click(); await page.getByRole('textbox', { name: /^Set 1: Weight/ }).waitFor();
    ok('and the workout starts with it', await page.getByRole('textbox', { name: /^Set 1: Weight/ }).inputValue() === '60' && await page.getByRole('textbox', { name: /^Set 1: Reps/ }).inputValue() === String(was.reps));
    await button('Discard workout').click(); await button('Discard', dialog).click(); await go('/plan');
    // Deleting B: A stays on Monday and Friday, and the next week goes on.
    await day('Wed').click(); await row('Edit workout').click(); await button('Delete workout').click(); await button('Delete', dialog).click(); await page.getByText('11 – 17 January').waitFor();
    ok('without the deleted workout the others keep their days', /^Full Body A \| Rest \| Rest \| Rest \| Full Body A \| Rest \| Rest$/i.test(await rows()), await rows());
    await go('/plans/mine'); await row('Stop this plan').click(); await button('Stop the plan', dialog).click(); await page.getByRole('button', { name: 'Next week' }).waitFor();
    const s = await saved(); ok('after stopping, the own week is the one that was changed before the start', JSON.stringify(Object.entries(s.week).sort()) === '[["2","own"],["5","own"]]' && s.routines.length === 1, JSON.stringify(s.week));
  }, mine),

  part('the doctor sentence and the last days of a week', async tools => {
    const { page, button, go, heading, on } = tools, wrong = [];
    // The button waits right behind the sentence at the end of the page, so nobody sees it without the sentence.
    const place = () => page.evaluate(() => { const at = one => one.getBoundingClientRect(), text = at(document.querySelector('#doctor')), start = at(document.querySelector('.details-foot')); return { top: text.top, end: text.bottom, start: start.top, last: start.bottom }; });
    for (const lang of ['en', 'de', 'ru']) for (const [width, height] of [[320, 568], [375, 667], [390, 844]]) for (const scale of [1, 2]) {
      await page.setViewportSize({ width, height }); if (scale === 1) { await seedGuest(page, { lang }); await page.reload(); await page.waitForFunction(lang => document.documentElement.lang === lang, lang); }
      await go('/home'); await go('/plans/start?id=beginner-gym-full-body-3'); await page.locator('#doctor').waitFor(); if (scale === 2) await setText(page, 2);
      const { top, end, start, last } = await place(); if (start < end || (scale === 1 && last - top > height)) wrong.push(`${lang} ${width}x${height} x${scale}: ${Math.round(top)}-${Math.round(end)}, button ${Math.round(start)}`);
    }
    ok('the sentence about the doctor stands before the button, and both are seen together', !wrong.length, wrong.join(' | '));
    await seedGuest(page, {}); await page.setViewportSize(phone.viewport); await on('2027-01-09'); await go('/plans/start?id=beginner-gym-full-body-3'); await heading('Which days suit you?'); await button('Next Monday').waitFor();
    ok('on Saturday a plan for Monday to Friday starts next Monday only', await button('This week').count() === 0);
    await page.locator('.plans-days button', { hasText: 'Fri' }).click(); await page.locator('.plans-days button', { hasText: 'Sun' }).click(); await button('This week').waitFor(); ok('with Sunday it can start this week', true);
  }),

  part('the chosen filter is on the screen', async ({ page, go }) => {
    await seedGuest(page, { planAnswers: { level: 'advanced', place: 'gym', days: 4 } }); await page.reload();
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 700 }); await go('/home'); await go('/plans/all'); const chip = page.locator('.chip.on').first(); await chip.waitFor(); await page.waitForTimeout(200);
      const box = await chip.boundingBox(); ok(`the chosen level can be seen at ${width} px`, box.x >= 0 && box.x + box.width <= width && await page.evaluate(() => scrollY) === 0, `${Math.round(box.x)} to ${Math.round(box.x + box.width)}`);
    }
  }),

  part('start today instead', async tools => {
    const { page, button, saved, on, go } = tools, days = () => page.locator('.daycell').allInnerTexts().then(all => all.map(text => text.split('\n').at(-1).trim()).join(' '));
    await on('2027-01-07'); await begin(tools, 'beginner-gym-full-body-3', 'Next Monday'); await button('Start today instead').click(); await page.getByText('Week 1 of 12').first().waitFor();
    ok('on Thursday: A today, and not again on Friday', await days() === '4 5 6 A Off 9 10', await days()); ok('nothing is called rescheduled', await page.getByText('rescheduled').count() === 0); await look(page, '45-start-today');
  }),

  part('without the internet, with own workouts', async ({ page, context, row, answer }) => {
    await page.waitForLoadState('networkidle'); await context.setOffline(true); await page.locator('.tabbar, nav').getByRole('button', { name: 'Plan' }).or(page.locator('nav a', { hasText: 'Plan' })).first().click();
    await row('Ready-made plans').click(); await answer('Not yet').click(); await answer('In a gym').click(); await answer(/^3 days/).click();
    ok('somebody with own workouts finds a plan without the internet', await page.getByText('It fits you: in a gym, 3 days a week and new to training.').waitFor().then(() => true, () => false));
  }, mine),

  part('without the internet', async tools => {
    const { page, context, button, go, heading, row, answer } = tools;
    await page.waitForLoadState('networkidle'); await context.setOffline(true);
    await button('Find my plan').click(); await answer('Not yet').click(); await answer('In a gym').click(); await answer(/^3 days/).click();
    ok('somebody who has seen Home finds a plan without the internet', await page.getByText('It fits you: in a gym, 3 days a week and new to training.').waitFor().then(() => true, () => false)); await context.setOffline(false); await page.reload();
    await begin(tools, 'beginner-gym-full-body-3'); await page.getByText('Week 1 of 12').first().waitFor(); await context.setOffline(true);
    await page.locator('.home-program').click(); await heading('Barbell basics, 3 days'); await row('Change my days').click(); await heading('Which days suit you?'); await button('Save my days').click(); await heading('Barbell basics, 3 days');
    await go('/plans?q=1'); await heading('How long have you trained?'); ok('the plan and the questions open without the internet', true);
  }),

  part('every language', async ({ page, go, saved }) => {
    const wrong = [];
    await page.setViewportSize({ width: 320, height: 780 });
    for (const lang of ['de', 'es', 'fr', 'hi', 'it', 'ko', 'pl', 'pt', 'ru', 'tr', 'zh']) {
      await seedGuest(page, { ...await saved(), lang, planAnswers: { level: 'advanced', place: 'none', days: 3 } });
      await page.reload(); await page.waitForFunction(lang => document.documentElement.lang === lang, lang); await page.waitForTimeout(300);
      for (const path of ['/home', '/plans', '/plans?q=2', '/plans?q=3', '/plans/match', '/plans/other', '/plans/all', '/plans/new-dumbbells-gentle-3', '/plans/start?id=new-dumbbells-gentle-3']) {
        await go(path); await page.locator('.plans, .home').first().waitFor(); await page.waitForTimeout(120);
        if (path === '/plans/match') await page.locator('.match .plate').waitFor();
        if (await wide(page) > 0) wrong.push(`${lang} ${path} ${await wide(page)} px too wide`); const tight = await small(page); if (tight.length) wrong.push(`${lang} ${path} ${tight.join('; ')}`);
        if (SHOTS && ['/plans/match', '/plans/start?id=new-dumbbells-gentle-3', '/home'].includes(path)) await page.screenshot({ path: `${SHOTS}/lang-${lang}-${path.replace(/\W+/g, '-')}.png`, fullPage: true });
      }
    }
    ok('nothing is cut off at 320 px in any language', !wrong.length, wrong.join(' | '));
  }),

  !ONLY || 'two devices'.includes(ONLY) ? (async () => {
    try {
      const one = await newIdentity(browser, 'phone', phone); await register(one, 'Mira Test'); const keys = await exportCredentials(one);
      const two = await newIdentity(browser, 'tablet', phone); await importCredentials(two, keys, 100); await signIn(two);
      const start = async ({ page }, id) => { await page.goto(`/#/plans/start?id=${id}`); await page.getByRole('button', { name: 'Start plan' }).click(); await page.getByText('Starts on').waitFor(); };
      const change = async ({ page }, from, to) => { await page.goto('/#/plans/days'); const day = name => page.locator('.plans-days button', { hasText: name }); await day('Mon').waitFor(); for (const name of [...from, ...to]) await day(name).click(); await page.getByRole('button', { name: 'Save my days' }).click(); };
      const settle = async () => { for (const { page } of [one, two, one, two]) { await page.goto('/#/home'); await page.reload(); await page.getByText('Synced').first().waitFor(); await page.waitForTimeout(400); } };
      const asked = async () => (await Promise.all([one, two].map(({ page }) => page.getByText('Two versions found').count()))).join();
      for (const { page } of [one, two]) { page.setDefaultTimeout(15000); await page.getByText('Synced').first().waitFor(); }
      // Two plans at the same time: the later one, and no question.
      await two.context.setOffline(true); await start(one, 'beginner-gym-full-body-3'); await one.page.waitForTimeout(800); await start(two, 'new-gym-full-body-3'); await two.context.setOffline(false); await settle();
      let [a, b] = [await stored(one.page), await stored(two.page)];
      ok('two plans at the same time: both devices have the later one, and nobody is asked', a.program.id === 'new-gym-full-body-3' && b.program.id === a.program.id && a.routines.length === 2 && await asked() === '0,0', `${a.program.id}, ${b.program.id}, ${a.routines.length}, ${await asked()}`);
      // Other days on both: the days of one of them as a whole.
      await two.context.setOffline(true); await change(one, ['Mon', 'Wed', 'Fri'], ['Tue', 'Thu', 'Sat']); await one.page.waitForTimeout(800); await change(two, ['Mon', 'Wed'], ['Tue', 'Sun']); await two.context.setOffline(false); await settle();
      [a, b] = [await stored(one.page), await stored(two.page)].map(state => Object.keys(state.week).join()); ok('other days on both: three days, those of the later one', a === '0,2,5' && b === a && await asked() === '0,0', `${a} and ${b}, asked ${await asked()}`);
    } catch (error) { ok('two devices', false, error.message.split('\n').slice(0, 4).join(' ')); }
  })() : null,

  !ONLY || 'with a trainer'.includes(ONLY) ? (async () => {
    try {
      const trainer = await newIdentity(browser, 'trainer', phone), client = await newIdentity(browser, 'client', phone), { page } = client; page.setDefaultTimeout(15000);
      const { id } = await register(trainer, 'Tara Test'); await register(client, 'Asha Test');
      const call = async (who, method, path, body) => { const { status, payload } = await apiCall(who, path, { method, body: body && { mutationId: uuid(), ...body } }); if (status > 299) throw new Error(`${path}: ${status} ${JSON.stringify(payload)}`); return payload.data; };
      await page.goto('/#/plans/start?id=beginner-gym-full-body-3'); await page.getByRole('button', { name: 'Start plan' }).waitFor();
      // This part runs on the real date: late in a week only the next Monday is offered.
      const thisWeek = page.getByRole('button', { name: 'This week' }); if (await thisWeek.count()) await thisWeek.click(); await page.getByRole('button', { name: 'Start plan' }).click(); await page.getByText('Barbell basics').first().waitFor(); await page.getByText('Synced').first().waitFor(); await page.waitForTimeout(1500);
      ok('somebody with an account can start a plan, and nobody asks about two versions', await page.getByText('Two versions found').count() === 0);
      const boss = await (await browser.newContext({ baseURL: BASE })).newPage(); await boss.goto('/');
      await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, id);
      await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'Europe/Berlin' });
      const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
      const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });
      await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 0, content: { name: 'Strength plan', unit: 'kg', days: [{ id: 'legs', name: 'Legs', weekdays: [1, 2, 3, 4, 5, 6, 7], exercises: [{ entryId: 'e1', exerciseId: '0025', name: 'Barbell bench press', mode: 'reps', sets: [{ reps: 8, weight: 30 }], restSec: 90, notes: '' }] }] } });
      await page.goto('/#/home'); await page.reload(); await page.locator('.trainer-block').getByRole('heading', { name: 'Legs' }).waitFor();
      ok('the trainer\'s plan counts on Home', await page.getByText('Barbell basics').count() === 0 && await page.getByText('Find my plan').count() === 0);
      await page.goto('/#/plans'); await page.getByText('Your trainer plans this. You can swap days.').waitFor(); ok('the questions lead to the trainer\'s plan', page.url().endsWith('/plan'), page.url());
      ok('and the own plan is still in the data', (await stored(page)).program?.name === 'Barbell basics, 3 days');
    } catch (error) { ok('with a trainer', false, error.message.split('\n').slice(0, 4).join(' ')); if (SHOTS) for (const context of browser.contexts()) await context.pages()[0]?.screenshot({ path: `${SHOTS}/broken-trainer-${browser.contexts().indexOf(context)}.png` }).catch(() => {}); }
  })() : null
]);
await browser.close();
