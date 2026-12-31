/* The first minute: the welcome, three questions, the plan, the days, and "Keep your plan safe".
 * Needs a TEST server like 16-auto-weight.mjs. The clock of the pages stands on Wednesday 6 January 2027.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 28-first-minute.mjs */
import { launch, newIdentity, passkeys, apiCall, ok, seedGuest, stored, signInButton } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const shows = (locator, timeout = 5000) => locator.waitFor({ timeout }).then(() => true, () => false);
const part = async (label, run, { state, keys = true, before } = {}) => {
  const one = await newIdentity(browser, label, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'Europe/Berlin' }), { page, cdp, authenticatorId } = one; page.setDefaultTimeout(10000);
  page.on('pageerror', error => ok(`${label}: page error`, false, error.message));
  try {
    await page.clock.setFixedTime(new Date('2027-01-06T12:00:00+01:00')); if (before) await before(one);
    await page.goto('/');
    if (state) { await page.evaluate(() => localStorage.setItem('transforma_person', '{"guest":true}')); await seedGuest(page, state); }
    await page.reload();
    const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' }), heading = name => page.getByRole('heading', { name, exact: true });
    await run({ ...one, button, heading, answer: name => page.locator('.answer', { hasText: name }).first(), verified: isUserVerified => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }),
      q: n => ['How long have you trained?', 'Where do you train?', 'How many days a week?'].map(heading)[n - 1].waitFor(), saved: () => stored(page), shot: name => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` }) });
  } catch (error) { ok(label, false, error.message.split('\n').slice(0, 4).join(' ')); if (SHOTS) await page.screenshot({ path: `${SHOTS}/broken-28-${label.replace(/\W+/g, '-')}.png` }).catch(() => {}); }
  await one.context.close();
};
const plan = async ({ page, button }, id = 'beginner-gym-full-body-3') => { await page.goto(`/#/plans/start?id=${id}`); await button('Start plan').click(); };
// What the server has, as soon as it has the plan.
const onServer = async page => { let state; for (let i = 0; i < 20; i++) { ({ state } = (await apiCall({ page }, '/api/data')).payload); if (state?.program) return state; await page.waitForTimeout(250); } return state || {}; };
const box = page => page.getByLabel(/I am 18 or older/);

await Promise.all([
  part('the welcome and the questions', async ({ page, button, answer, q, heading, saved }) => {
    const lit = () => page.locator('.quiz-steps .lit').count();
    await button('Get started').dblclick(); await q(1); await page.waitForTimeout(500); ok('two quick taps on "Get started" answer nothing', await page.locator('.answer.on').count() === 0 && await lit() === 0);
    await page.goBack(); ok('Back from the first question is the welcome, with the way in', await shows(heading('Stronger than last time.')) && await button('I have a profile').isVisible());
    await button('Get started').click(); await q(1);
    await page.locator('.answer').evaluateAll(all => { all[0].click(); setTimeout(() => all[1].click(), 100); }); await q(2); await page.waitForTimeout(600); ok('another answer within the moment goes one page on, not two', await page.url().endsWith('q=2') && (await saved()).planAnswers.level === 'beginner', page.url());
    await page.reload(); await q(2); ok('a reload stays on the second question', await lit() === 1);
    await answer('In a gym').click(); await page.goBack(); await q(1); await page.waitForTimeout(600); ok('Back is stronger than the next question', await heading('How long have you trained?').isVisible() && await answer('Less than 6 months').getAttribute('aria-pressed') === 'true');
    await answer('Less than 6 months').dblclick(); await q(2); await page.waitForTimeout(500); await q(2); ok('two quick taps on an answer go one page on', true);
    await answer('In a gym').click(); await q(3); await page.locator('.answer').nth(1).click();
    ok('the plan says why it fits', await shows(page.getByText('It fits you: in a gym, 3 days a week and less than 6 months of training.'))); ok('and lights the first of its weeks', await page.locator('.plate .lit').count() === 1 && await page.locator('.plate circle').count() === 12);
    ok('nobody is a guest yet', await page.evaluate(() => JSON.parse(localStorage.transforma_person || 'null')) === null);
    await button('Choose my days').click(); await button('Start plan').waitFor(); await page.waitForTimeout(450); await button('Start plan').dblclick(); await heading('Keep your plan safe').waitFor(); ok('the plan is started', (await saved()).program.name === 'Barbell basics, 3 days' && (await saved()).routines.length === 2);
    await page.reload(); ok('a reload stays there, with the plan', await shows(heading('Keep your plan safe')));
    await page.goBack(); if (await shows(button('Choose my days'), 1500)) { await button('Choose my days').click(); ok('Back never offers to replace the plan with itself', await shows(button('Save my days'))); }
    await page.goto('/#/home'); await page.getByText('Your plan is ready').waitFor();
    await plan({ page, button }, 'new-gym-full-body-3').catch(() => {}); ok('a second plan does not ask again', await shows(page.getByText('Learn the gym, 3 days')) && !await heading('Keep your plan safe').isVisible());
  }),
  part('skipping', async ({ page, button, q, heading }) => {
    await button('Get started').click(); await q(1); await button('Skip the questions').click();
    ok('skipping opens Home with every way', await shows(heading('What will you train?')) && await button('Find my plan').isVisible() && await page.getByText('Train without a plan').isVisible() && await page.getByText('I have a trainer').isVisible());
    await button('Find my plan').click(); await q(1); ok('for a guest there is nothing to skip', await button('Skip the questions').count() === 0);
    await page.goBack(); ok('and Back is Home', await shows(heading('What will you train?')));
  }),
  part('a profile after the plan', async ({ page, button, verified, heading, saved, ...one }) => {
    const alert = words => page.getByRole('alert').filter({ hasText: words }), name = page.getByLabel('Your name');
    ok('a guest of before is not stopped by the page', await shows(page.getByText('This week')) && !await heading('Keep your plan safe').isVisible());
    await plan({ page, button }); await heading('Keep your plan safe').waitFor();
    await button('Create my profile').click(); ok('an empty name is said at the field', await shows(alert('Enter a name')) && await page.evaluate(() => document.activeElement.id) === 'reg-name');
    await name.fill('Mira'); await button('Create my profile').click(); ok('so is the missing tick', await shows(alert('Please tick the box first.')) && await page.evaluate(() => document.activeElement.id) === 'agree-box');
    const [terms] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('link', { name: 'terms of use' }).click()]); await terms.close(); ok('a link opens its page and does not tick', !await box(page).isChecked());
    await box(page).check(); await verified(false); await button('Create my profile').click(); ok('a cancelled passkey is one sentence, name and tick stay', await shows(alert('try again')) && await name.inputValue() === 'Mira' && await box(page).isChecked());
    await verified(true); await page.route('**/api/register/**', route => route.abort()); await button('Create my profile').click(); await page.waitForTimeout(800); ok('without a connection too', await heading('Keep your plan safe').isVisible() && await page.getByRole('alert').count() === 1 && await name.inputValue() === 'Mira');
    ok('and nothing is lost', (await saved()).workouts.length === 1 && !!(await saved()).program && !!(await saved()).active); await page.unroute('**/api/register/**');
    await button('Create my profile').dblclick(); await page.waitForFunction(() => JSON.parse(localStorage.transforma_person || 'null')?.user); await page.getByText('Synced').first().waitFor();
    const state = await onServer(page);
    ok('the server has all of it', state.workouts.length === 1 && state.program.name === 'Barbell basics, 3 days' && state.routines.length === 3 && state.customEx.length === 1 && state.bodyweight.length === 1, JSON.stringify([state.workouts.length, state.program?.name, state.routines.length, state.customEx.length, state.bodyweight.length]));
    // A running workout stays on its device, as always.
    ok('nobody is asked to add it, and the running workout goes on', (await saved()).active.entries[0].sets.filter(set => set.done).length === 2 && await page.getByText('Add the workouts on this device?').count() === 0 && await page.getByText('Resume').isVisible());
    const { payload: me } = await apiCall({ page }, '/api/me'), { payload: config } = await apiCall({ page }, '/api/config'); ok('the agreement is stored with the profile', me.user.agreed === config.terms, `${me.user.agreed}`);
  }, { state: { unit: 'kg', routines: [{ id: 'own', name: 'My own day', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60, mode: 'reps' }] }], week: { 2: 'own' }, bodyweight: [{ d: '2027-01-01', w: 80, t: 1 }], customEx: [{ id: 'c1', n: 'Tyre flip', bp: 'back', eq: 'other', t: 'back', custom: true }],
    workouts: [{ id: 'w', d: '2027-01-04', start: 1, end: 2, routineId: 'own', name: 'My own day', entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }] }],
    active: { id: 'a', d: '2027-01-06', start: Date.parse('2027-01-06T11:30:00+01:00'), routineId: 'own', name: 'My own day', cur: 0, entries: [{ id: '0025', target: { sets: 3, reps: 8, mode: 'reps' }, sets: [{ w: 60, r: 8, done: true }, { w: 60, r: 8, done: true }, { w: 60, r: 8, done: false }] }] } } }),
  part('later, then Settings', async ({ page, button, heading, saved }) => {
    await button('Get started').click(); await plan({ page, button }); await heading('Keep your plan safe').waitFor(); await button('Later, keep it on this phone').click(); await page.getByText('Your plan is ready').waitFor();
    await page.reload(); ok('"Later" keeps the plan on this device', await shows(page.getByText('Your plan is ready')));
    await page.goto('/#/settings'); await button(/^Create passkey profile/).click(); await page.getByPlaceholder('Your name').fill('Lena'); await box(page).check(); await button('Create passkey').click();
    await page.getByText('Synced').first().waitFor(); const state = await onServer(page); ok('Settings still makes a profile, with the plan', state.program?.name === 'Barbell basics, 3 days' && !!(await saved()).program);
  }),
  part('without passkeys', async ({ page, button, heading }) => {
    await button('Get started').waitFor(); ok('the welcome has a way in and says why there is no profile', await button('Get started').isVisible() && await page.getByText("This browser doesn't support passkeys", { exact: false }).isVisible() && await signInButton(page).count() === 0);
    await button('Get started').click(); await plan({ page, button }); ok('and a plan leads straight to Home', await shows(page.getByText('Your plan is ready')) && !await heading('Keep your plan safe').isVisible());
  }, { before: ({ page }) => page.addInitScript(() => { delete window.PublicKeyCredential; Object.defineProperty(window, 'PublicKeyCredential', { value: undefined }); }) }),
  part('on a very small phone', async ({ page, button }) => {
    await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(300);
    const parts = await page.evaluate(() => [...document.querySelectorAll('.welcome-in > *')].map(one => one.getBoundingClientRect()).map(({ top, bottom, right }) => [top, bottom, right]));
    ok('nothing lies on something else, and nothing is wider than the page', parts.every(([top, , right], i) => right <= 320 && (!i || top >= parts[i - 1][1])), JSON.stringify(parts));
    ok('the full button is on the screen', (await button('Get started').boundingBox()).y + 58 <= 568);
  })
]);
await browser.close();
