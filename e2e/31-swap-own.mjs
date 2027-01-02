/* Swapping days in one's own plan, on a phone: the two buttons of today's card, the sheet with the days, Undo, the question while a
 * workout is open; with a ready-made plan, with own workouts only, and a trainer's client, whose Home is as it was.
 * In Chromium and in WebKit. Needs a TEST server like 17-swap-days.mjs. The clock stands on Monday 4 January 2027.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] [ONLY=words of a part] node 31-swap-own.mjs */
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
import { apiCall, asGuest, BASE, launch, newIdentity, ok, openProfile, seedGuest, stored, uuid } from './lib.mjs';
import { startProgram } from '../frontend/src/lib/ready-plans.js';

const { SHOTS, ONLY } = process.env, MON = '2027-01-04', TUE = '2027-01-05', WED = '2027-01-06', FRI = '2027-01-08';
const phone = { baseURL: BASE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, timezoneId: 'Europe/Berlin' };
const noon = date => new Date(`${date}T12:00:00+01:00`);
const weighed = { unit: 'kg', bodyweight: [{ d: MON, w: 80, t: 1 }] }, bench = { id: '0025', sets: 3, reps: 8, weight: 60, mode: 'reps' };
const withPlan = (more = {}) => {
  const s = { ...weighed, routines: [{ id: 'own', name: 'Arms at home', ex: [bench] }], week: {}, dayPlan: {}, workouts: [], exWeights: {}, customEx: [], active: null, program: null, ...more };
  startProgram(s, JSON.parse(readFileSync(new URL('../frontend/src/lib/ready-plans.json', import.meta.url))).plans.find(plan => plan.id === 'advanced-gym-strength-4'), { days: [1, 2, 4, 5], start: MON });
  return s;
};

// How far something sticks out on the right, and buttons that are too small for a finger or cut a word off.
const AREA = '.now-card, .trainer-block, [role=dialog], #toast';
const wide = page => page.evaluate(area => Math.round(Math.max(document.documentElement.scrollWidth, ...[...document.querySelectorAll(area)].flatMap(one => [one, ...one.querySelectorAll('*')]).filter(one => !one.closest('.plate')).map(one => one.getBoundingClientRect().right)) - document.documentElement.clientWidth), AREA);
const small = page => page.locator(AREA).locator('button:visible').evaluateAll(all => all.filter(one => {
  const { height, width } = one.getBoundingClientRect(); return height < 43.5 || width < 43.5 || one.scrollWidth > one.clientWidth + 1;
}).map(one => one.textContent.trim()));
const setText = (page, scale) => page.evaluate(scale => {
  const items = [...document.querySelectorAll('.home, .home *, [role=dialog], [role=dialog] *, #toast, #toast *')]; for (const item of items) item.dataset.size ||= parseFloat(getComputedStyle(item).fontSize);
  for (const item of items) item.style.fontSize = scale === 1 ? '' : `${item.dataset.size * scale}px`;
}, scale);

const run = async engine => {
  const browser = await launch(engine), name = engine.name(), says = (what, good, detail = '') => ok(`${name}: ${what}`, good, good ? '' : String(detail));
  // One screen at 390 and 320 px, dark and light, and with letters of twice the size.
  const look = async (page, what) => {
    const wrong = []; await page.waitForTimeout(300);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      if (await wide(page) > 0) wrong.push(`${await wide(page)} px too wide at ${width}`);
      const tight = await small(page); if (tight.length) wrong.push(`at ${width}: ${tight.join('; ')}`);
      if (SHOTS) for (const theme of ['dark', 'light']) {
        await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(250);
        await page.screenshot({ path: `${SHOTS}/web-home-${what}-${name}-${width}-${theme}.png` });
      }
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await setText(page, 2);
    if (await wide(page) > 0) wrong.push(`${await wide(page)} px too wide with 200 % text`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-home-${what}-${name}-large.png`, fullPage: true });
    await setText(page, 1); await page.setViewportSize(phone.viewport);
    says(`${what}: fits at 390 and 320 px and with 200 % text`, !wrong.length, wrong.join(' | '));
  };
  const part = async (label, test, state) => {
    if (ONLY && !label.includes(ONLY)) return;
    const context = await browser.newContext({ ...phone, reducedMotion: 'reduce' }), page = await context.newPage(); page.setDefaultTimeout(10000);
    page.on('pageerror', error => says(`${label}: page error`, false, error.message));
    await page.clock.setFixedTime(noon(MON));
    const button = (title, scope = page) => scope.getByRole('button', { name: title, exact: typeof title === 'string' });
    const card = page.locator('.now-card', { has: page.locator('.eyebrow') }).last(), sheet = page.getByRole('dialog'), toast = page.locator('#toast');
    const tools = { context, page, button, card, sheet, toast, saved: () => stored(page), today: async title => { await card.getByRole('heading', { name: title }).waitFor(); await sheet.waitFor({ state: 'detached' }); },
      seed: async state => { await seedGuest(page, state); await page.reload(); await card.waitFor(); }, swap: button(/^Swap day/, card), focus: () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent),
      // What is on Monday to Friday, by the first letters of the workouts of the plan.
      cell: date => page.locator(`[data-day="${date}"]`) };
    try { await page.goto('/'); await asGuest(page); await tools.seed(state); await test(tools); } catch (error) { says(label, false, error.message.split('\n').slice(0, 4).join(' ')); if (SHOTS) await page.screenshot({ path: `${SHOTS}/broken-${name}-${label.replace(/\W+/g, '-')}.png` }).catch(() => {}); }
    await context.close();
  };

  await Promise.all([
    part('a ready-made plan', async ({ page, button, card, sheet, toast, saved, today, swap, focus, cell, seed }) => {
      await today('Squat day'); await look(page, '1-today');
      await page.setViewportSize({ width: 360, height: 640 }); const week = await page.locator('.weekdays .num').first().evaluate(one => { const { top, height } = one.getBoundingClientRect(); return top + height / 2 + 10; }), bar = await page.locator('#tabbar').evaluate(one => one.getBoundingClientRect().top);
      says('the days of the week can be read on a small phone', week <= bar, `${week} ${bar}`);
      await page.setViewportSize(phone.viewport);
      await page.evaluate(() => { const { pushState } = history; window.went = []; history.pushState = function (...to) { window.went.push(to[2]); return pushState.apply(this, to); }; });
      await button('See exercises', card).click(); says('"See exercises" opens the page of this day', (await page.evaluate(() => window.went)).some(to => to.includes(`/plan/day/${MON}`)), await page.evaluate(() => window.went.join()));
      await page.goto('/#/home'); await today('Squat day');

      await swap.click(); await sheet.getByRole('heading', { name: 'Swap Squat day' }).waitFor(); await look(page, '2-swap');
      const rows = await sheet.locator('.swap-list').first().locator('button').allInnerTexts();
      says('six days, each with what it gives', rows.length === 6 && /Bench press day\s+Squat day moves to Tue\s5\sJan/.test(rows[0]) && /Rest\s+Mon\s4\sJan is then a rest day/.test(rows[1]), rows.join(' | '));
      await page.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); // Safari gives a button no focus when it is tapped.
      if (name === 'chromium') says('closed, the focus is on the button again', /^Swap day, Squat day/.test(await focus()), await focus());
      await swap.click(); await button(/Bench press day/, sheet).click(); await today('Bench press day'); await look(page, '3-swapped');
      const s = await saved(); says('only these two dates changed', Object.keys(s.dayPlan).sort().join() === [MON, TUE].join() && /Squat/.test(await cell(TUE).getAttribute('aria-label')) && /Deadlift/.test(await cell('2027-01-07').getAttribute('aria-label')), JSON.stringify(s.dayPlan));
      says('the message names both', /Bench press day planned for Mon\s4\sJan\s· Squat day planned for Tue\s5\sJan/.test(await toast.innerText()), await toast.innerText()); says('the focus is on "Swap day"', /^Swap day, Bench/.test(await focus()), await focus());
      await button('Undo', toast).click(); await today('Squat day'); says('Undo puts both back', JSON.stringify((await saved()).dayPlan) === '{}', JSON.stringify((await saved()).dayPlan));

      await swap.click(); await button(/^Wed\s*6/, sheet).click(); await today('Rest day'); await look(page, '4-rest');
      says('a rest day has the swap, and no button in a button', await card.evaluate(card => card.tagName === 'DIV' && card.querySelectorAll('button').length === 1)); says('and the focus is on it', /^Swap day, Mon/.test(await focus()), await focus());
      await swap.click(); await sheet.getByRole('heading', { name: 'Mon 4 Jan' }).waitFor(); await look(page, '5-rest-swap'); await button(/Squat day/, sheet).click(); await today('Squat day'); says('back where the plan has it nothing is remembered', JSON.stringify((await saved()).dayPlan) === '{}');
      // Everything the sheet of the day can do is one tap away, and behind the circles.
      await swap.click(); await button('Choose another workout', sheet).click(); await sheet.getByText('Add a workout you did').waitFor(); await sheet.getByText('Arms at home').click(); await today(/Arms at home/); await cell(MON).click(); await sheet.getByText('Back to weekly plan').click(); await today('Squat day');
      // The way back in the sheet of one of two days is for both.
      await seed({ ...await saved(), dayPlan: {} }); await today('Squat day'); await swap.click(); await button(/Bench press day/, sheet).click(); await today('Bench press day'); await cell(TUE).click(); await sheet.getByText('Back to weekly plan').click(); await today('Squat day');
      says('"Back to weekly plan" takes both days back', /Squat day planned for Mon.*Bench press day planned for Tue/.test((await toast.innerText()).replace(/\s/g, ' ')) && JSON.stringify((await saved()).dayPlan) === '{}', JSON.stringify((await saved()).dayPlan));
      // Left open over midnight: it opens again, for the day that is today now.
      await swap.click(); await sheet.getByRole('heading', { name: 'Swap Squat day' }).waitFor(); await page.clock.setFixedTime(noon(TUE)); await button(/^Wed\s*6/, sheet).click(); await sheet.getByRole('heading', { name: 'Swap Bench press day' }).waitFor();
      says('a sheet that was left open over midnight does not trade with yesterday', JSON.stringify((await saved()).dayPlan) === '{}'); await page.keyboard.press('Escape'); await page.clock.setFixedTime(noon(MON)); await page.reload(); await today('Squat day');
      // Yesterday evening, tomorrow morning: what was done is not offered.
      await seed({ ...await saved(), workouts: [{ id: 'w', d: MON, start: 1, end: 2, name: 'Squat day', routineId: (await saved()).program.routines.a, entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }] }] });
      await today('Done.'); says('a finished workout is not swapped', await swap.count() === 0 && await button(/See what you did/, page).count() === 1);
    }, withPlan()),

    part('a workout that is open', async ({ context, page, button, card, sheet, toast, saved, today, swap }) => {
      const home = async () => { await page.goto('/#/home'); await card.waitFor(); }, begin = async () => { await button('Start workout', card).click(); await button('Finish').waitFor(); };
      await begin(); await home(); says('the two buttons stay', await button('See exercises', card).count() === 1 && await swap.count() === 1); await look(page, '6-open');
      await swap.click(); await button(/Bench press day/, sheet).click(); await sheet.getByText('You did no sets yet, so nothing gets lost.').waitFor(); await look(page, '7-started');
      await button('Keep going with Squat day', sheet).click(); await sheet.waitFor({ state: 'detached' }); let s = await saved(); says('"Keep going" changes nothing', s.active?.name === 'Squat day' && JSON.stringify(s.dayPlan) === '{}');
      await swap.click(); await button(/Bench press day/, sheet).click(); await button('Switch to Bench press day', sheet).dblclick(); await today('Bench press day'); await button('Start workout', card).waitFor(); s = await saved(); says('without a set it is dropped, and the other one is ready', !s.active && !s.workouts.length && Object.keys(s.dayPlan).length === 2, JSON.stringify(s.dayPlan));
      await button('Undo', toast).click(); await today('Squat day');

      await begin(); await page.getByRole('textbox', { name: /^Set 1: Weight/ }).fill('80'); await button(/^Set 1: \d\+? left$/).first().click(); await page.locator('#timer').waitFor();
      await home(); await card.getByText(/^1 of \d+ sets$/).waitFor(); await swap.click(); await button(/Bench press day/, sheet).click(); await sheet.getByText('The sets you did are saved in your history.').waitFor(); await look(page, '8-started-sets');
      await button('Save and switch to Bench press day', sheet).click(); await today('Bench press day'); await button('Start workout', card).waitFor(); s = await saved();
      says('the sets are in the history, once', s.workouts.length === 1 && s.workouts[0].name === 'Squat day' && s.workouts[0].entries[0].sets.filter(set => set.done).length === 1 && !s.active, JSON.stringify(s.workouts)); says('with the weight for the next time', Object.values(s.exWeights).some(({ w }) => w === 80));
      says('no page of celebration, and no rest timer', await button('Nice!').count() === 0 && await page.locator('#timer').count() === 0);
      await button('Undo', toast).click(); await today('Done.'); s = await saved(); says('Undo gives the days back and keeps what was done', s.workouts.length === 1 && JSON.stringify(s.dayPlan) === '{}', JSON.stringify(s.dayPlan));

      // Another day's workout, then rest, through the sheet of the day.
      await page.locator(`[data-day="${MON}"]`).click(); await sheet.locator('.item', { hasText: 'Arms at home' }).last().click(); await today(/Arms at home/); await begin(); await page.getByRole('checkbox', { name: 'Set 1 done' }).click(); await home();
      await page.locator(`[data-day="${MON}"]`).click(); await sheet.getByText('Rest / skip this day').click(); await sheet.getByText('Arms at home is already started').waitFor(); await look(page, '9-rest-question');
      await page.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); says('Escape keeps it open', (await saved()).active?.name === 'Arms at home' && (await saved()).dayPlan[MON] === 'own');
      await page.locator(`[data-day="${MON}"]`).click(); await sheet.getByText('Rest / skip this day').click(); await button('Save and rest today', sheet).waitFor();
      // It ends in another tab while the question is open.
      const other = await context.newPage(); other.setDefaultTimeout(10000); await other.clock.setFixedTime(noon(MON)); await other.goto('/#/workout'); await button('Finish', other).click(); await button('Finish workout', other.getByRole('dialog')).click(); await button('Nice!', other).waitFor(); await other.close();
      await button('Save and rest today', sheet).click(); await today('Done.'); s = await saved(); says('what ended in another tab is not saved twice', s.workouts.length === 2 && s.dayPlan[MON] === 'rest' && !s.active, `${s.workouts.length} ${JSON.stringify(s.dayPlan)}`);
    }, withPlan()),

    part('own workouts only', async ({ page, button, card, sheet, toast, saved, today, swap, focus, seed }) => {
      await today('Arms at home'); await look(page, '10-own'); await swap.focus(); await page.keyboard.press('Enter'); await sheet.waitFor();
      says('the keyboard is in the sheet', await focus() === 'Close', await focus()); await button(/Legs at home/, sheet).focus(); await page.keyboard.press('Enter'); await today(/Legs at home/); let s = await saved();
      says('the week itself stays', s.week[1] === 'own' && s.week[5] === 'legs' && s.dayPlan[MON] === 'legs' && s.dayPlan[FRI] === 'own', JSON.stringify(s.dayPlan)); await button('Undo', toast).click(); await today('Arms at home'); says('Undo', JSON.stringify((await saved()).dayPlan) === '{}');
      await swap.click(); await button(/^Tue\s*5/, sheet).click(); await today('Rest day'); await look(page, '11-own-rest'); await button('Undo', toast).click(); await today('Arms at home');
      for (const lang of ['de', 'ru']) { await seed({ ...await saved(), lang }); await look(page, `12-${lang}`); }
    }, { ...weighed, routines: [{ id: 'own', name: 'Arms at home', ex: [bench] }, { id: 'legs', name: 'Legs at home', ex: [bench] }], week: { 1: 'own', 5: 'legs' } }),

    part('nothing to swap', async ({ page, button, card, sheet, today }) => {
      await today('Rest day'); says('a day with nothing to swap is one button, as before', await card.evaluate(card => card.tagName === 'BUTTON' && !card.querySelector('button'))); await card.click(); await sheet.getByText('Rest / skip this day').waitFor();
    }, { ...weighed, routines: [{ id: 'own', name: 'Arms at home', ex: [bench] }], week: {} })
  ]);
  await browser.close();
};

// A trainer's client sees the card and the buttons of 17-swap-days.mjs, and nothing of these.
const coached = async () => {
  if (ONLY && !'a trainer’s client'.includes(ONLY)) return;
  const browser = await launch(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone, iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  const join = async name => {
    const one = await newIdentity(browser, name, { viewport: phone.viewport, hasTouch: true, isMobile: true }), { page } = one; page.setDefaultTimeout(10000);
    await openProfile(page); await page.getByPlaceholder('Your name').fill(name); await page.getByLabel(/I am 18 or older/).check(); await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user);
    return { ...one, id: (await apiCall(one, '/api/me')).payload.user.id };
  };
  const call = async (who, method, path, body) => { const { status, payload } = await apiCall(who, path, { method, body: { mutationId: uuid(), ...body } }); if (status > 299) throw new Error(`${path}: ${status} ${JSON.stringify(payload)}`); return payload.data; };
  try {
    const trainer = await join('Tara Test'), client = await join('Asha Test'), { page } = client, boss = await (await browser.newContext({ baseURL: BASE })).newPage(); await boss.goto('/');
    await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
    await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: zone });
    const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
    const { id: relationshipId } = await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true }), today = new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;
    const day = (id, weekday) => ({ id, name: id, weekdays: [weekday], exercises: [{ entryId: id, exerciseId: '0025', name: 'Barbell bench press', mode: 'reps', sets: [{ reps: 8, weight: 30 }], restSec: 90, notes: '' }] });
    await call(trainer, 'POST', '/api/coaching/plans/publish', { relationshipId, kind: 'workout', expectedVersion: 0, content: { name: 'Strength plan', unit: 'kg', days: [day('Legs', today), day('Chest', today % 7 + 1)] } });
    await page.reload(); await page.goto('/#/home'); const card = page.locator('.trainer-block'), sheet = page.getByRole('dialog'); await card.getByRole('heading', { name: 'Legs' }).waitFor();
    ok('client: the trainer’s card with its three buttons, and no other', await page.locator('.now-card').count() === 0 && (await card.locator('button').allInnerTexts()).join() === 'Start workout,See exercises,Swap day', (await card.locator('button').allInnerTexts()).join());
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/web-home-13-client.png` });
    await card.getByRole('button', { name: 'See exercises' }).click(); await sheet.getByText('Barbell bench press').waitFor(); await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' });
    await card.getByRole('button', { name: /^Swap day/ }).click(); await sheet.getByText('Your trainer gets a message.').waitFor(); ok('client: the trainer’s sheet, without "Choose another workout"', await sheet.getByText('Choose another workout').count() === 0);
  } catch (error) { ok('client', false, error.message.split('\n').slice(0, 4).join(' ')); }
  await browser.close();
};

await Promise.all([run(chromium), run(webkit), coached()]);
