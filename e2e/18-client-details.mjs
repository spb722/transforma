/* Client details: after joining, from Settings and by the trainer; the wheels; two people saving at once.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 18-client-details.mjs */
import { launch, newIdentity, apiCall, ok, uuid, openProfile } from './lib.mjs';

const browser = await launch(), { SHOTS } = process.env;
const phone = { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const YEAR = new Date().getFullYear();
// The page cuts off what is too wide and never scrolls sideways, so its own width says nothing: look where every part and its text end.
const wide = page => page.evaluate(() => {
  const parts = [...document.querySelectorAll('.details, .details *, .details-card, .details-card *, .home-coaching, .home-coaching *, .coaching-panel, .coaching-panel *')];
  if (!parts.length) return NaN;
  const text = part => { const range = document.createRange(); range.selectNodeContents(part); return range; };
  return Math.max(0, ...parts.flatMap(part => [part, text(part)]).map(one => one.getBoundingClientRect()).filter(box => box.width).map(box => Math.ceil(Math.max(box.right - innerWidth, -box.left) - 0.5)));
});
const small = page => page.locator('.details, .home-coaching, .coaching-main').locator('button:visible').evaluateAll(all => all.filter(button => {
  const { height, width } = button.getBoundingClientRect(); return Math.round(height) < 44 || Math.round(width) < 44 || button.scrollWidth > button.clientWidth + 1;
}).map(button => `${button.textContent.trim() || button.getAttribute('aria-label')} ${Math.round(button.getBoundingClientRect().height)}`));
const focus = page => page.evaluate(() => document.activeElement?.textContent || '');

// At 375 and 320 px, light and dark, and with letters of twice the size.
async function look(page, name) {
  await page.locator('.drop').waitFor({ state: 'detached' });       // while it flies it shows a cut-out of a hidden copy
  const before = page.viewportSize(), tight = await small(page);
  ok(`${name}: every button fits a finger`, !tight.length, tight.join(', '));
  for (const theme of SHOTS ? ['dark', 'light'] : []) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme); await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` });
  }
  await page.setViewportSize({ width: 320, height: 640 });
  ok(`${name}: nothing is wider than 320 px`, await wide(page) <= 0, `${await wide(page)} px over`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-320.png` });
  await page.evaluate(() => { const items = [...document.querySelectorAll('#app *')], sizes = items.map(item => parseFloat(getComputedStyle(item).fontSize)); items.forEach((item, i) => { item.style.fontSize = `${sizes[i] * 2}px`; }); });
  await page.waitForTimeout(100);
  ok(`${name}: nor with letters of twice the size`, await wide(page) <= 0, `${await wide(page)} px over`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-320-large.png` });
  await page.evaluate(() => { for (const item of document.querySelectorAll('#app *')) item.style.fontSize = ''; });
  await page.setViewportSize(before);
}
const person = async name => { const one = await newIdentity(browser, name, phone); one.page.setDefaultTimeout(8000); return one; };
async function profile(one, name) {
  const { page } = one;
  await openProfile(page); await page.getByPlaceholder('Your name').fill(name);
  await page.getByLabel(/I am 18 or older/).check(); await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user);
}
const call = async (who, method, path, body) => {
  const { status, payload } = await apiCall(who, path, { method, body: body && { mutationId: uuid(), ...body } });
  if (status > 299) throw new Error(`${path}: ${status} ${JSON.stringify(payload)}`);
  return payload.data;
};

try {
  const trainer = await person('Rahul'), asha = await person('Asha'), { page } = asha, desk = trainer.page;
  const button = (name, on = page) => on.getByRole('button', { name, exact: true }), title = (name, on = page) => on.getByRole('heading', { name }).waitFor();
  const next = () => button('Next').tap(), skip = () => button('Skip').tap();
  const at = (one, on = page) => on.getByRole('spinbutton', { name: one }).getAttribute('aria-valuetext');
  const is = async (what, one, value, on = page) => { await on.waitForFunction(([one, value]) => document.querySelector(`[role=spinbutton][aria-label="${one}"]`)?.getAttribute('aria-valuetext') === value, [one, value], { timeout: 3000 }).catch(() => {}); ok(what, await at(one, on) === value, await at(one, on)); };

  const asks = async on => { const question = on.getByRole('dialog').getByText('Keep this change?'); await question.waitFor({ timeout: 1500 }).catch(() => {}); return question.isVisible(); };

  const settings = async (on = page) => { await on.goto('/#/settings'); await on.getByRole('button', { name: /Your details/ }).tap(); };
  // Said only where a trainer makes a diet and a plan from the answers.
  const used = async (on = page) => (await on.getByText(/Used to work out how much food|The formula only knows|never shows up in the suggested meals|It keeps your plan safe/).count()) > 0;

  console.log('\n== from Settings, without a trainer ==');
  await profile(asha, 'Asha'); await page.waitForURL(/#\/home$/); ok('a new profile is not asked', !await page.locator('.details').count()); await settings(); await title('A few questions about you'); await look(page, '1-start');
  ok('it says who sees it', await page.getByText('Only you. If a trainer invites you later').isVisible());
  await button('Start now').tap(); await title('What do you want most?'); await look(page, '2-goal');
  ok('the focus is on the question', await focus(page) === 'What do you want most?', await focus(page));
  ok('without an answer the button says Skip', await button('Skip').isVisible() && !await button('Next').isVisible());
  await button('Lose fat').tap(); await next(); await title('About you'); ok('nothing is worked out from the age', !await used());
  const year = page.getByLabel('Year of birth');
  await year.fill('199'); await year.press('Enter'); await page.getByText('Check the year of birth. It needs four digits.').waitFor();
  await year.fill(String(YEAR - 17)); await next(); await page.getByText('Transforma is for people of 18 and older.').waitFor(); await look(page, '3-about');
  await year.fill(String(YEAR - 29)); await button('Female').tap(); await next(); await title('Height and weight');

  console.log('\n== the wheels ==');
  await is('height starts at a usual value', 'Height', '160 cm'); await is('and weight', 'Weight', '60 kg'); await look(page, '4-body');
  await is('looking does not turn them', 'Height', '160 cm');
  const height = page.getByRole('spinbutton', { name: 'Height' }), weight = page.getByRole('spinbutton', { name: 'Weight' });
  await height.focus(); for (const key of ['ArrowDown', 'ArrowDown', 'PageDown']) await page.keyboard.press(key); await is('arrow keys and Page Down', 'Height', '172 cm');
  await page.keyboard.press('Home'); await is('Home', 'Height', '120 cm'); await page.keyboard.press('ArrowUp'); await is('it ends there', 'Height', '120 cm'); await page.keyboard.press('End'); await is('End', 'Height', '220 cm');
  await height.evaluate(list => { list.scrollTop = 42 * list.firstElementChild.offsetHeight; }); await is('scrolling', 'Height', '162 cm');
  await weight.focus(); await Promise.all(Array.from({ length: 8 }, () => page.keyboard.press('ArrowDown'))); await page.waitForTimeout(500); await is('eight quick presses are eight steps', 'Weight', '64 kg');
  await weight.getByText('61 kg', { exact: true }).tap(); await is('a tap on a number', 'Weight', '61 kg');
  await button('ft').tap(); await is('the same height in feet', 'Height', '5 ft 4 in'); await button('lb').tap(); await is('and weight in pounds', 'Weight', '134 lb');
  await button('cm').tap(); await is('and back, unchanged', 'Height', '162 cm'); await button('kg').tap(); await is('both', 'Weight', '61 kg');
  await button('Back').tap(); await title('About you'); await next(); await is('Back from a turned wheel keeps it', 'Height', '162 cm'); await is('both of them', 'Weight', '61 kg');
  await next(); await title('What is a normal day like?'); await button('Back').tap(); await is('Back shows them again', 'Height', '162 cm'); await next();

  console.log('\n== the rest of the pages ==');
  await title('What is a normal day like?'); await look(page, '5-activity'); await page.getByRole('button', { name: /On my feet sometimes/ }).tap(); await next();
  await title('What do you eat?'); ok('nor are meals suggested', !await used()); await button('No allergy').tap(); await button('Peanut').tap();
  ok('an allergy takes "No allergy" away', await button('No allergy').getAttribute('aria-pressed') === 'false');
  await button('I eat all').tap(); await page.getByLabel('Another allergy').fill('kiwi'); await page.getByText('The app can’t check the food you typed').waitFor(); await look(page, '6-food'); await next();
  await title('When do you usually eat?'); for (const meal of ['Breakfast', 'Lunch', 'Dinner']) await page.getByRole('checkbox', { name: meal }).tap(); await look(page, '7-meals'); await next();
  await title('Does any of this fit you?'); ok('nobody else is promised to nobody', await page.getByText('Nobody else sees your answer').isVisible() && !await used());
  await page.getByRole('checkbox', { name: 'None of these' }).tap(); await page.getByRole('checkbox', { name: /Injury or pain/ }).tap(); await page.getByLabel('Where is the injury or pain?').fill('left knee'); await look(page, '8-health'); await next();
  await title('Is this right?'); await look(page, '9-check');
  for (const line of ['Lose fat', 'about 29 years, female', '162 cm, 61 kg', 'On my feet sometimes', 'Eats all, allergy: peanut, kiwi', 'Breakfast, lunch, dinner', 'Injury or pain when moving (left knee)']) ok(`it says ${line}`, await page.getByText(line, { exact: true }).isVisible());
  await page.getByRole('button', { name: /^Goal/ }).tap(); await page.goBack(); await title('Is this right?'); ok('an answer that was only looked at asks nothing', !await asks(page));
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Build muscle').tap(); await page.goBack(); ok('the browser’s Back asks about a changed answer', await asks(page));
  await look(page, '23-keep'); await page.keyboard.press('Escape'); await title('What do you want most?'); ok('Escape stays on the page', await button('Build muscle').getAttribute('aria-pressed') === 'true');
  await button('Back').tap(); ok('and so does the Back button of the page', await asks(page)); await button('Don’t keep').tap(); await title('Is this right?'); ok('"Don’t keep" leaves it as it was', await page.getByText('Lose fat').isVisible());
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Build muscle').tap(); await page.goBack(); await asks(page); await page.goBack().catch(() => {}); await page.waitForTimeout(300); ok('going back again closes the question and stays', !await page.getByText('Keep this change?').count()); await title('What do you want most?'); await page.goBack(); ok('and Back asks anew', await asks(page)); await button('Don’t keep').tap(); await title('Is this right?');
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Build muscle').tap(); await page.goBack(); await asks(page); await button('Keep').tap(); await title('Is this right?'); ok('"Keep" keeps it', await page.getByText('Build muscle').isVisible());
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Lose fat').tap(); await button('Done').tap(); await title('Is this right?'); ok('Done asks nothing', !await asks(page));
  await page.getByRole('button', { name: /^Height and weight/ }).tap(); await page.getByRole('spinbutton', { name: 'Height' }).focus(); await page.keyboard.press('ArrowDown'); await is('a turned wheel', 'Height', '163 cm'); await button('Back').tap(); ok('counts as a change too', await asks(page)); await button('Don’t keep').tap(); await title('Is this right?'); ok('and goes back', await page.getByText('162 cm, 61 kg').isVisible());
  await page.getByRole('button', { name: /^Usual meals/ }).tap(); await button('Remove this answer').tap(); await page.getByText('Not answered').waitFor();
  await button('Save').tap(); await page.getByText('Your details are saved. You find them in Settings.').waitFor(); await page.waitForURL(/#\/settings$/);
  const own = (await call(asha, 'GET', '/api/coaching/details')).details;
  ok('the server has them', own.answers.heightCm === 162 && own.answers.weightKg === 61 && own.answers.meals === null && own.version === 1, JSON.stringify(own.answers));
  await page.goto('/#/settings'); await page.getByRole('button', { name: /Your details/ }).tap(); await title('Is this right?'); ok('Settings opens the own ones', /#\/details/.test(page.url()));
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Stay healthy').tap(); await button('Done').tap(); await title('Is this right?'); await button('Back').tap(); await page.getByText('Leave without saving?').waitFor(); await button('Stay here').tap(); await page.getByText('Stay healthy').waitFor();
  await button('Back').tap(); await button('Leave').tap(); await title('Settings');

  console.log('\n== an invitation ==');
  await profile(trainer, 'Rahul'); await desk.waitForURL(/#\/home$/);
  const id = (await apiCall(trainer, '/api/me')).payload.user.id, boss = await (await browser.newContext({ baseURL: process.env.E2E_BASE })).newPage(); await boss.goto('/');
  await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, id);
  await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Rahul', businessTimeZone: zone });
  const invite = async clientName => (await call(trainer, 'POST', '/api/coaching/invitations', { clientName })).token;
  await page.goto(`/#/join/${await invite('Asha')}`); await page.getByRole('checkbox').tap(); await button('Join coaching').tap();
  await title('Share these with Rahul?'); await look(page, '10-share');
  const relationshipId = page.url().match(/coaching\/([^/]+)\/details/)[1], shared = `/api/coaching/client-details?relationshipId=${relationshipId}`;
  await button('Not now').tap(); await page.waitForURL(/#\/home$/); await page.getByText('Rahul needs a few details').waitFor(); await look(page, '11-home').catch(() => {});
  ok('nothing was sent', (await call(trainer, 'GET', shared)).details === null);
  await settings(); await title('Is this right?'); await page.getByRole('button', { name: /^Age and sex/ }).tap(); await title('About you'); ok('with a trainer the own pages say what the answers are for', await used()); await page.goto('/#/home');

  console.log('\n== the trainer sees nothing, asks, and sees the answers ==');
  await desk.reload(); await desk.getByText('Your clients').first().waitFor(); await desk.goto(`/#/studio/clients/${relationshipId}`); await desk.getByRole('button', { name: /^Details Not filled in yet/ }).tap();
  await title('Not filled in yet', desk); await look(desk, '12-trainer-empty');
  ok('nothing says that there are answers already', !/before|already|own/.test(await desk.locator('.coaching-main').textContent()));
  await button('Ask Asha again', desk).tap(); await desk.getByText('Asha gets a message on the phone.').waitFor(); await desk.getByText(/You asked Asha on/).waitFor(); ok('asked once a day', await button('Ask Asha again', desk).isDisabled());
  await button('Fill in my details').tap(); await title('Share these with Rahul?'); await page.getByRole('button', { name: /^Health/ }).tap();
  await page.getByText('Rahul sees your answer').waitFor(); await page.getByRole('checkbox', { name: 'Diabetes' }).tap(); await button('Done').tap(); await title('Share these with Rahul?');
  await button('Send to Rahul').tap(); await title('Rahul has your answers'); await look(page, '13-sent'); await button('Done').tap();
  await page.goto('/#/home'); await page.getByText('From your trainer').first().waitFor(); ok('the card is gone', await page.getByText('Rahul needs a few details').count() === 0);
  await desk.reload(); await desk.getByText('Filled in by Asha').waitFor(); await look(desk, '14-trainer-filled');
  for (const line of ['Diabetes.', 'The app won’t suggest targets.', 'Allergy: kiwi.', 'On their feet sometimes']) ok(`the trainer reads ${line}`, await desk.getByText(line).isVisible());
  await page.goto('/#/settings'); await page.getByRole('button', { name: /Your details/ }).tap(); await title('Is this right?'); ok('Settings now opens the shared ones', page.url().includes(`/coaching/${relationshipId}/details`));

  console.log('\n== both change something at the same time ==');
  await desk.getByRole('button', { name: /^Daily activity/ }).tap(); await title('What is a normal day like for Asha?', desk); await desk.getByRole('button', { name: /^Very active/ }).tap(); await button('Done', desk).tap(); await desk.getByText('Filled in by Asha and you').waitFor();
  await page.getByRole('button', { name: /^Goal/ }).tap(); await button('Stay healthy').tap(); await button('Done').tap(); await button('Send to Rahul').tap();
  await page.getByText(/Somebody else changed these answers/).waitFor(); ok('both answers are there', await page.getByText('Very active').isVisible() && await page.getByText('Stay healthy').isVisible()); await look(page, '15-conflict');
  ok('nothing is saved over the trainer', (await call(trainer, 'GET', shared)).details.answers.goal === 'lose'); await button('Send to Rahul').tap(); await title('Rahul has your answers');
  const both = (await call(trainer, 'GET', shared)).details; ok('then both are saved', both.answers.goal === 'keep' && both.answers.activity === 3 && both.filledBy === 'both');
  await desk.goto(`/#/studio/clients/${relationshipId}/details?edit=goal&back=diet`); await desk.reload(); await title('What does Asha want most?', desk); await button('Lose fat', desk).tap(); await button('Done', desk).tap(); await desk.waitForURL(/\/diet$|\/details$/);

  console.log('\n== joining without answers, and the trainer fills them in ==');
  const ravi = await person('Ravi'), his = ravi.page; await his.goto(`/#/join/${await invite('Ravi')}`); await profile(ravi, 'Ravi');
  await his.getByRole('checkbox').tap(); await button('Join coaching', his).tap(); await title('Help Rahul make a plan that fits you', his); await his.getByText('You joined Rahul’s coaching').waitFor(); await look(his, '16-joined');
  await button('Later', his).tap(); await his.goto('/#/coaching'); await his.getByText('Rahul needs a few details').waitFor();
  const { relationships } = await call(ravi, 'GET', '/api/coaching/bootstrap'); await desk.goto(`/#/studio/clients/${relationships[0].id}/details`); await button('Fill them in for Ravi', desk).tap();
  await title('What does Ravi want most?', desk); await button('Skip', desk).tap(); await title('About Ravi', desk); await button('Male', desk).tap(); await button('Next', desk).tap(); await is('a man starts at 170 cm', 'Height', '170 cm', desk); await button('Skip', desk).tap();
  for (let i = 0; i < 3; i++) await button('Skip', desk).tap(); await title('Does any of this fit Ravi?', desk); ok('pregnancy is not asked', await desk.getByText('Pregnant').count() === 0); await button('Skip', desk).tap(); await button('Save', desk).tap();
  await desk.getByText('Filled in by you').waitFor(); await desk.getByText('Missing for the diet:').waitFor(); await desk.getByText('Health is open.').waitFor(); ok('it says what is missing', await desk.getByText('age, height, weight, daily activity.').isVisible()); await look(desk, '17-trainer-missing');
  await his.goto(`/#/coaching/${relationships[0].id}/details`); await his.getByText('Filled in by Rahul').waitFor(); ok('and the client sees who filled them in', true);

  console.log('\n== own answers, "Not now", and the trainer fills in a part ==');
  const meera = await person('Meera'), hers = meera.page; await profile(meera, 'Meera');
  const blank = { goal: null, sex: null, birthYear: null, heightCm: null, weightKg: null, units: { height: 'cm', weight: 'kg' }, activity: null, diet: null, allergies: null, otherAllergy: '', meals: null, health: null, healthHidden: false, injury: '' };
  const alone = { ...blank, goal: 'lose', sex: 'f', birthYear: YEAR - 40, heightCm: 162.6, weightKg: 60.8, units: { height: 'ft', weight: 'lb' }, allergies: ['peanut'], otherAllergy: 'kiwi', health: ['diabetes', 'pain'], injury: 'left knee' };
  await call(meera, 'PUT', '/api/coaching/details', { expectedVersion: 0, answers: alone });
  await hers.goto(`/#/join/${await invite('Meera')}`); await hers.getByRole('checkbox').tap(); await button('Join coaching', hers).tap(); await title('Share these with Rahul?', hers);
  const inUnits = await hers.getByRole('button', { name: /^Height and weight/ }).textContent(); ok('height and weight in the unit chosen', inUnits.includes('5 ft 4 in, 134 lb'), inUnits);
  const third = hers.url().match(/coaching\/([^/]+)\/details/)[1], theirs = `/api/coaching/client-details?relationshipId=${third}`; await button('Not now', hers).tap(); await hers.waitForURL(/#\/home$/);
  await call(trainer, 'PUT', '/api/coaching/client-details', { relationshipId: third, expectedVersion: 0, answers: { ...blank, goal: 'gain', activity: 2, allergies: ['milk'], health: ['med'] } });
  await hers.goto('/#/settings'); await hers.reload(); await hers.getByRole('button', { name: /Your details/ }).tap(); await title('Is this right?', hers);
  const note = hers.getByText('Some answers come from your own details. Rahul sees them only if you send them.'); await note.waitFor({ timeout: 4000 }).catch(() => {});
  ok('a line says that own answers are there too', await note.isVisible()); await look(hers, '20-own-too');
  const lines = await hers.locator('.details-list').textContent(); for (const part of ['Build muscle', 'about 40 years, female', '5 ft 4 in, 134 lb', 'Active', 'milk', 'peanut', 'kiwi', 'iabetes', 'edicine every day', 'left knee']) ok(`the client reads ${part}`, lines.includes(part), lines);
  const before = (await call(trainer, 'GET', theirs)).details; ok('nothing went to the trainer', before.version === 1 && before.answers.sex === null && !JSON.stringify(before).includes('peanut'));
  await button('Back', hers).tap(); await title('Settings', hers); ok('and leaving does not ask, nothing was typed', await hers.getByText('Leave without saving?').count() === 0);
  await hers.getByRole('button', { name: /Your details/ }).tap(); await title('Is this right?', hers); await button('Send to Rahul', hers).tap(); await title('Rahul has your answers', hers);
  const all = (await call(trainer, 'GET', theirs)).details.answers, still = (await call(meera, 'GET', '/api/coaching/details')).details.answers, whole = a => a.goal === 'gain' && a.sex === 'f' && a.birthYear === YEAR - 40 && a.weightKg === 60.8 && a.activity === 2 && ['milk', 'peanut'].every(x => a.allergies.includes(x)) && a.otherAllergy === 'kiwi' && ['diabetes', 'med', 'pain'].every(x => a.health.includes(x)) && a.injury === 'left knee';
  ok('after sending, the trainer has the answers of both', whole(all), JSON.stringify(all)); ok('and so have the own ones', whole(still), JSON.stringify(still));
  await button('See or change my answers', hers).tap(); await title('Is this right?', hers); ok('the line is gone', !await note.isVisible());
  await call(trainer, 'PUT', '/api/coaching/client-details', { relationshipId: third, expectedVersion: 2, answers: { ...all, units: { height: 'ft', weight: 'lb' } } });
  await desk.goto(`/#/studio/clients/${third}/details`); const hersLine = desk.getByRole('button', { name: /^Height and weight/ }); await hersLine.waitFor(); ok('the trainer reads the unit chosen too', (await hersLine.textContent()).includes('5 ft 4 in, 134 lb'), await hersLine.textContent());

  console.log('\n== the own answers change in a second tab ==');
  await hers.goto('/#/home'); await hers.goto(`/#/coaching/${third}/details`); await title('Is this right?', hers);
  const mineNow = async () => (await call(meera, 'GET', '/api/coaching/details')).details, atFirst = await mineNow();
  const second = await meera.context.newPage(); second.setDefaultTimeout(8000); await second.goto('/#/details'); await title('Is this right?', second);
  await second.getByRole('button', { name: /^Food/ }).tap(); await button('Fish', second).tap(); await button('Done', second).tap(); await title('Is this right?', second); await button('Save', second).tap(); await second.getByText('Your details are saved.').waitFor(); await second.close();
  await hers.getByRole('button', { name: /^Daily activity/ }).tap(); await hers.getByRole('button', { name: /^Very active/ }).tap(); await button('Done', hers).tap(); await title('Is this right?', hers); await button('Send to Rahul', hers).tap();
  await hers.getByText(/Somebody else changed these answers/).waitFor({ timeout: 4000 }).catch(() => {}); const shown = await hers.locator('.details').textContent();
  ok('it says that something changed, and shows both changes', shown.includes('Somebody else changed') && shown.includes('fish') && shown.includes('Very active'), shown); ok('and that own answers are there too', await note.isVisible());
  ok('nothing was sent, and the own ones are as the second tab left them', !(await call(trainer, 'GET', theirs)).details.answers.allergies.includes('fish') && (await mineNow()).version === atFirst.version + 1);
  await button('Send to Rahul', hers).tap(); await title('Rahul has your answers', hers); const sentNow = (await call(trainer, 'GET', theirs)).details.answers, keptNow = (await mineNow()).answers;
  ok('then both have both', [sentNow, keptNow].every(one => one.activity === 3 && ['milk', 'peanut', 'fish'].every(x => one.allergies.includes(x)) && one.health.includes('diabetes')), JSON.stringify([sentNow, keptNow]));
  await button('See or change my answers', hers).tap(); await title('Is this right?', hers); await hers.getByRole('button', { name: /^Goal/ }).tap(); await button('Stay healthy', hers).tap(); await button('Done', hers).tap(); await title('Is this right?', hers); await button('Send to Rahul', hers).tap(); await title('Rahul has your answers', hers); ok('sending again from the same page works at once', true);

  await desk.reload(); await desk.getByRole('button', { name: /^Daily activity.*Very active/ }).waitFor();
  await desk.getByRole('button', { name: /^Usual meals/ }).tap(); await desk.getByRole('checkbox', { name: 'Lunch' }).tap(); await desk.goBack(); ok('the trainer is asked too', await asks(desk));
  await button('Keep', desk).tap(); await desk.waitForURL(/\/details$/); await desk.getByRole('button', { name: /^Usual meals.*Lunch/ }).waitFor(); ok('and "Keep" saves it, as Done does', (await call(trainer, 'GET', theirs)).details.answers.meals?.join() === 'lunch');
  await desk.goto(`/#/studio/clients/${third}/diet`); await desk.waitForTimeout(500); await desk.goto(`/#/studio/clients/${third}/details?edit=act&back=diet`); await desk.getByRole('button', { name: /^Mostly sitting/ }).tap(); await button('Back', desk).tap(); ok('also on the way back to the diet', await asks(desk));
  await button('Don’t keep', desk).tap(); await desk.waitForURL(/\/diet$/); ok('"Don’t keep" saves nothing', (await call(trainer, 'GET', theirs)).details.answers.activity === 3); await desk.goto(`/#/studio/clients/${third}/details`);

  // A tapped message changes the address from outside, like one that is typed.
  await hers.evaluate(id => { location.hash = `#/coaching/${id}/details`; }, third); await title('Is this right?', hers); await hers.getByRole('button', { name: /^Goal/ }).tap(); await button('Lose fat', hers).tap(); await button('Back', hers).tap(); ok('after a tapped message, Back asks as well', await asks(hers));
  await button('Keep', hers).tap(); await title('Is this right?', hers); await hers.evaluate(() => { location.hash = '#/home'; }); const leave = hers.getByText('Leave without saving?'); await leave.waitFor({ timeout: 3000 }).catch(() => {}); ok('and another message does not throw away what was typed', await leave.isVisible());
  await button('Stay here', hers).tap().catch(() => {}); ok('staying keeps the page and its answers', hers.url().endsWith(`/coaching/${third}/details`) && await hers.getByText('Lose fat').isVisible(), hers.url());
  await hers.evaluate(() => { location.hash = '#/home'; }); await button('Leave', hers).tap(); await hers.waitForURL(/#\/home$/); ok('and leaving leaves', !await hers.getByText('Is this right?').isVisible());

  console.log('\n== coaching ends while both are typing ==');
  await desk.getByRole('button', { name: /^Goal/ }).tap(); await title('What does Meera want most?', desk); await button('Lose fat', desk).tap();
  await hers.goto('/#/home'); await hers.goto(`/#/coaching/${third}/details`); await title('Is this right?', hers); await hers.getByRole('button', { name: /^Goal/ }).tap(); await button('Stay healthy', hers).tap(); await button('Done', hers).tap(); await title('Is this right?', hers);
  const link = (await call(meera, 'GET', '/api/coaching/bootstrap')).relationships.find(one => one.id === third); await call(meera, 'POST', '/api/coaching/relationships/end', { relationshipId: third, expectedVersion: link.version });
  const reads = async (what, text, on) => { await on.getByText(text).waitFor({ timeout: 4000 }).catch(() => {}); ok(what, await on.getByText(text).isVisible(), (await on.getByRole('alert').allTextContents()).join(' ')); };
  await button('Done', desk).tap(); await reads('the trainer reads that coaching has ended', 'Coaching with Meera has ended.', desk);
  await button('Send to Rahul', hers).tap(); await reads('and the client that the own answers are still there', 'Coaching has ended. Your own answers are still in Settings.', hers);

  console.log('\n== typed texts that are too long together ==');
  const long = await person('Lena'), lena = long.page; await profile(long, 'Lena');
  await call(long, 'PUT', '/api/coaching/details', { expectedVersion: 0, answers: { ...blank, otherAllergy: 'a'.repeat(90) } });
  const { consentVersion } = await call(long, 'POST', '/api/coaching/invitations/preview', { token: await invite('Nobody') }), linked = (await call(long, 'POST', '/api/coaching/invitations/accept', { token: await invite('Lena'), consentVersion, confirmSharing: true })).id;
  await call(trainer, 'PUT', '/api/coaching/client-details', { relationshipId: linked, expectedVersion: 0, answers: { ...blank, otherAllergy: 'b'.repeat(90) } });
  await lena.reload(); await lena.goto(`/#/coaching/${linked}/details`); await title('Is this right?', lena); await desk.goto(`/#/studio/clients/${linked}/details`); ok('an address from outside asks about the open change', await asks(desk)); await button('Don’t keep', desk).tap(); await desk.getByText('Filled in by you').waitFor(); await look(desk, '22-trainer-long-word'); await button('Send to Rahul', lena).tap(); await reads('the page says which answer to shorten', 'The text under “Food” is too long. Tap that line and make it shorter.', lena); await look(lena, '21-too-long');
  await lena.getByRole('button', { name: /^Food/ }).tap(); await lena.getByLabel('Another allergy').fill('kiwi, sesame'); await button('Done', lena).tap(); await title('Is this right?', lena); await button('Send to Rahul', lena).tap(); await title('Rahul has your answers', lena); ok('and then it can be sent', true);

  console.log('\n== in another language ==');
  await his.goto('/#/settings'); await his.getByRole('button', { name: /Language/ }).tap(); await his.getByRole('button', { name: 'हिन्दी' }).tap(); await his.goto(`/#/coaching/${relationships[0].id}/details`); await title('क्या यह सही है?', his); await look(his, '18-hindi');
  // The longest words: the three kinds of food do not fit in one row at 320 px.
  await his.goto('/#/settings'); await his.getByRole('button', { name: /भाषा/ }).tap(); await his.getByRole('button', { name: 'Русский' }).tap(); await his.goto(`/#/coaching/${relationships[0].id}/details?edit=food`); await title('Что вы едите?', his); await look(his, '19-russian');
} catch (error) { ok('the test ran to its end', false, error.stack); if (SHOTS) for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `${SHOTS}/end-${uuid().slice(0, 4)}.png` }).catch(() => {}); }
finally { await browser.close(); }
