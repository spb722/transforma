/* The glass bar and its drop: what a tap, a drag, a refused change and "reduce motion" do, in Chromium and WebKit. Then the bar of a client with a trainer in every
 * language, the bar of the studio, and that the end of a page can be scrolled clear of it.
 * Needs a TEST server like 16-auto-weight.mjs. Makes its own accounts.
 *
 *   E2E_BASE=http://localhost:5190 [SHOTS=folder] node 29-glass.mjs */
import { webkit, chromium } from 'playwright';
import { launch, newIdentity, apiCall, ok, uuid, register, asGuest, seedGuest, BASE } from './lib.mjs';

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
const routine = { id: 'a', name: 'Legs', ex: [{ id: '0043', sets: 3, reps: 8, weight: 60, mode: 'reps' }] };
const day = back => new Date(Date.now() - back * 86400000), iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const seed = { unit: 'kg', exWeights: {}, routines: [routine], week: { 0: 'a', 1: 'a', 2: 'a', 3: 'a', 4: 'a', 5: 'a', 6: 'a' }, workouts: Array.from({ length: 12 }, (_, i) => ({ id: 'w' + i, d: iso(day(i * 2 + 1)), start: +day(i * 2 + 1), end: +day(i * 2 + 1) + 3600000, name: 'Legs', routineId: 'a', bw: 80, prs: [], vol: 1440, entries: [{ id: '0043', topW: 60, target: routine.ex[0], sets: [{ w: 60, r: 8, done: true }] }] })) };
const at = page => page.evaluate(() => location.hash), drops = page => page.locator('.drop').count();
const go = async (page, hash) => { await page.evaluate(hash => { location.hash = hash; }, hash); await page.waitForTimeout(500); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
// The mouse goes down on one cell of a bar or switch and over the others, each as a part of its width.
const drag = async (page, bar, path, { up = true } = {}) => {
  const box = await bar.boundingBox(), y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * path[0], y); await page.mouse.down();
  for (const part of path.slice(1)) { await page.mouse.move(box.x + box.width * part, y, { steps: 8 }); await page.waitForTimeout(120); }
  if (up) { await page.mouse.up(); await page.waitForTimeout(1100); }
};
const HOME = .1, PLAN = .3, START = .5, STATS = .7, LIBRARY = .9;

async function guest(engine) {
  const name = engine.name(), says = (label, good, detail) => ok(`${name}: ${label}`, good, detail), browser = await launch(engine);
  try {
    const context = await browser.newContext({ baseURL: BASE, ...phone }), page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', error => says('no error', false, error.message));
    await page.goto('/'); await asGuest(page); await seedGuest(page, seed); await page.reload(); await page.getByText(/workouts? so far/).waitFor();
    const bar = page.locator('#tabbar'), tab = label => bar.getByRole('button', { name: label, exact: true }), current = () => bar.locator('> .tabs-row [aria-current=page]').innerText();

    await tab('Stats').click(); await page.waitForTimeout(100); says('a tap opens the page at once', /stats/.test(await at(page)) && await current() === 'Stats');
    await page.waitForTimeout(1200); says('and nothing of the drop is left', await drops(page) === 0);
    await page.evaluate(() => { const real = requestAnimationFrame; window.frames = 0; window.requestAnimationFrame = run => { window.frames++; return real(run); }; }); await page.waitForTimeout(600);
    says('nothing is computed while nothing moves', await page.evaluate(() => window.frames) === 0);

    await drag(page, bar, [STATS, PLAN, LIBRARY], { up: false });
    says('while the finger is down there is one drop and the page stays', await drops(page) === 1 && /stats/.test(await at(page)));
    says('it is hidden from screen readers', await page.locator('.drop').evaluate(drop => drop.inert && drop.ariaHidden === 'true') && await tab('Plan').count() === 1);
    await shot(page, `glass-${name}-drag`);
    await page.mouse.up(); await page.waitForTimeout(1100); says('it opens the tab where the finger lets go', /library/.test(await at(page)) && await current() === 'Exercises' && await drops(page) === 0, await at(page));
    await drag(page, bar, [LIBRARY, PLAN, LIBRARY]); says('back where it was: nothing changes', /library/.test(await at(page)) && await drops(page) === 0);
    await drag(page, bar, [LIBRARY, HOME], { up: false }); await bar.evaluate(bar => bar.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
    await page.waitForTimeout(1100); says('a touch that is taken away changes nothing', /library/.test(await at(page)) && await drops(page) === 0); await page.mouse.up(); await page.waitForTimeout(200);
    says('not even when the finger goes', /library/.test(await at(page)), await at(page));
    await tab('Home').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(1200); says('a key opens a tab too', /home/.test(await at(page)) && await drops(page) === 0);
    const pages = await page.evaluate(() => history.length), stats = await tab('Stats').boundingBox();
    await page.mouse.dblclick(stats.x + 20, stats.y + 20); await page.waitForTimeout(1200); says('two quick taps open it once', /stats/.test(await at(page)) && await page.evaluate(() => history.length) === pages + 1);

    await go(page, '#/history'); await tab('Stats').click(); says('the tab that is open already leads back to its first page', /#\/stats/.test(await at(page)));
    await go(page, '#/history/new'); await page.locator('input[type=date]').fill(iso(day(3))); await page.waitForTimeout(200);
    await drag(page, bar, [STATS, HOME]); const leave = page.getByText('Leave without saving?');
    says('with unsaved work it asks, and waits on the open tab', await leave.isVisible() && /history\/new/.test(await at(page)) && await current() === 'Stats' && await drops(page) === 0);
    await page.getByRole('button', { name: 'Stay here' }).click(); await page.waitForTimeout(500); says('"Stay here" stays', /history\/new/.test(await at(page)));
    await drag(page, bar, [STATS, HOME]); await page.getByRole('button', { name: 'Leave', exact: true }).click(); await page.waitForTimeout(600); says('"Leave" goes there', /home/.test(await at(page)));

    await go(page, '#/stats'); const range = page.locator('.seg-block', { hasText: '90d' }).first(), chosen = () => range.locator('> [aria-pressed=true]').innerText();
    const was = await chosen(); await range.evaluate(one => one.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await drag(page, range, [.37, .6, .88], { up: false }); says('a switch has the drop as well, and changes only at the end', await drops(page) === 1 && await chosen() === was, await chosen()); await shot(page, `glass-${name}-switch`);
    await page.mouse.up(); await page.waitForTimeout(1100); says('it takes the choice where the finger lets go', await chosen() === 'All' && await drops(page) === 0, await chosen());
    await range.getByRole('button', { name: 'Week' }).click(); says('a tap on a switch counts at once', await chosen() === 'Week');
    await page.waitForTimeout(1000); await range.evaluate(one => { one.style.flexWrap = 'wrap'; for (const button of one.children) button.style.flexBasis = '40%'; });
    await range.getByRole('button', { name: '90d' }).click(); says('in two lines it changes without a drop', await drops(page) === 0 && await chosen() === '90d', `${await drops(page)} ${await chosen()}`);

    for (const path of ['home', 'plan', 'stats', 'history', 'library', 'settings']) for (const [width, height] of [[390, 844], [320, 568], [844, 390], [1280, 800]]) {
      await page.setViewportSize({ width, height }); await go(page, '#/' + path); await page.evaluate(() => scrollTo(0, 1e7)); await page.waitForTimeout(150);
      const [end, top] = await page.evaluate(() => [Math.max(...[...document.querySelectorAll('#app :is(button,a,p,h2,input,.card)')].filter(one => one.getClientRects().length).map(one => one.getBoundingClientRect().bottom)), document.querySelector('#tabbar').getBoundingClientRect().top]);
      if (end > top) says(`${path} ends above the bar at ${width} x ${height}`, false, `${end} > ${top}`);
    }
    says('the end of every page is clear of the bar', true); await page.setViewportSize(phone.viewport);

    await go(page, '#/workout'); await page.getByRole('button', { name: 'Start workout' }).click(); await page.getByRole('button', { name: 'Start without weighing in' }).click(); await tab('Resume').waitFor();
    await page.locator('.logset').first().click(); await page.locator('#timer').waitFor(); await page.waitForTimeout(500);
    const [timer, top] = await page.evaluate(() => ['#timer', '#tabbar'].map(one => document.querySelector(one).getBoundingClientRect())).then(([a, b]) => [a.bottom, b.top]); says('the rest timer stands above the bar', timer <= top, `${timer} ${top}`);
    await page.evaluate(() => scrollTo(0, 400)); await page.waitForTimeout(300); const back = page.getByRole('button', { name: 'Back', exact: true }), place = await back.boundingBox();
    says('the way back stays in reach', place.y >= 0 && place.y < 40, JSON.stringify(place)); await shot(page, `glass-${name}-rest`);
    await back.click(); await page.waitForTimeout(600); says('and goes back', !/workout/.test(await at(page)));
    await drag(page, bar, [HOME, START, STATS, START]); says('letting go on "Resume" opens the workout', /workout/.test(await at(page)), await at(page));
    await context.close();

    const calm = await browser.newContext({ baseURL: BASE, ...phone, reducedMotion: 'reduce' }), quiet = await calm.newPage(); quiet.setDefaultTimeout(8000); await quiet.goto('/'); await asGuest(quiet);
    await quiet.evaluate(() => { window.seen = 0; new MutationObserver(list => { for (const { addedNodes } of list) for (const one of addedNodes) if (one.className === 'drop') window.seen++; }).observe(document.body, { childList: true, subtree: true }); });
    await quiet.locator('#tabbar').getByRole('button', { name: 'Stats' }).click(); await drag(quiet, quiet.locator('#tabbar'), [STATS, PLAN]);
    says('with "reduce motion" there is never a drop', await quiet.evaluate(() => window.seen) === 0 && await quiet.locator('#tabbar [aria-current]').innerText() === 'Stats');
    await calm.close();
  } catch (error) { says('to the end', false, error.message.split('\n')[0]); }
  await browser.close();
}

// Real touches, and colours the system chooses: only Chromium can do this here.
async function touched() {
  const browser = await launch();
  try {
    const context = await browser.newContext({ baseURL: BASE, ...phone, hasTouch: true }), page = await context.newPage(); page.setDefaultTimeout(8000); await page.goto('/'); await asGuest(page); await seedGuest(page, seed); await page.reload();
    const bar = page.locator('#tabbar'), cdp = await context.newCDPSession(page), box = await bar.boundingBox(), top = () => page.evaluate(() => Math.round(scrollY)), x = part => box.x + box.width * part, y = box.y + 30;
    const swipe = async points => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] }); let [was] = points;
      for (const to of points.slice(1)) { for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: was.x + (to.x - was.x) * i / 12, y: was.y + (to.y - was.y) * i / 12 }] }); await page.waitForTimeout(12); } was = to; }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(1200);
    };
    for (const [label, part] of [['Stats', STATS], ['Start', START]]) {
      await go(page, '#/library'); await page.evaluate(() => scrollTo(0, 0)); await swipe([{ x: x(part), y }, { x: x(part) + 6, y: y - 300 }]);
      ok(`a swipe up from "${label}" scrolls and opens nothing`, await top() > 200 && /library/.test(await at(page)) && !await page.getByRole('dialog').count() && await drops(page) === 0, `${await top()} ${await at(page)}`);
    }
    await swipe([{ x: x(LIBRARY), y }, { x: x(.55), y: y - 15 }, { x: x(PLAN), y: y - 40 }]); ok('a finger that goes sideways and a little up still opens the tab', /plan/.test(await at(page)), await at(page));
    // It is the browser that lets go of the finger: that needs a movement before and after.
    const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: at, y }] }); await go(page, '#/plan');
    await bar.evaluate(bar => bar.addEventListener('pointerdown', e => { window.finger = e.pointerId; }, { once: true })); await touch('touchStart', x(PLAN)); await touch('touchMove', x(PLAN) + 20); await page.waitForTimeout(100);
    const held = await drops(page); await bar.evaluate(bar => bar.releasePointerCapture(window.finger)); await touch('touchMove', x(PLAN) + 40);
    await page.waitForTimeout(1200); ok('a finger that gets lost leaves no drop behind', held === 1 && await drops(page) === 0, `${held} ${await drops(page)}`); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await go(page, '#/settings'); const sex = page.locator('.seg-block', { hasText: 'Female' }); await sex.scrollIntoViewIfNeeded(); await page.evaluate(() => scrollBy(0, 150)); await page.waitForTimeout(300);
    const widths = await sex.locator('> button').evaluateAll(all => all.map(one => one.getBoundingClientRect().width)); await drag(page, sex, [.2, .8], { up: false });
    ok('a switch with choices of unequal width has the drop', Math.abs(widths[0] - widths[1]) > 5 && await drops(page) === 1, widths.join()); await page.mouse.up(); await page.waitForTimeout(1100);
    ok('and takes the choice', await sex.locator('> [aria-pressed=true]').innerText() === 'Female' && await drops(page) === 0);

    await page.setViewportSize({ width: 195, height: 422 }); await go(page, '#/library');
    ok('at 195 px, a phone at 200 %, every word is inside the bar', await bar.evaluate(bar => { const box = bar.getBoundingClientRect(); return [...bar.querySelectorAll('span')].every(one => { const word = document.createRange(); word.selectNodeContents(one); const { left, right } = word.getBoundingClientRect(); return left > box.left && right < box.right - 2; }); }));
    await page.setViewportSize(phone.viewport); await page.emulateMedia({ forcedColors: 'active' }); const edge = one => page.locator(one).first().evaluate(one => parseFloat(getComputedStyle(one).borderTopWidth));
    await go(page, '#/history'); ok('with forced colours the bar, the way back and the open tab have a border', await edge('#tabbar') >= 1 && await edge('.back') >= 1 && await edge('.tabs-row>.on') >= 2 && await edge('.tabs-row>:not(.on)') === 0);
  } catch (error) { ok('with a finger, to the end', false, error.message.split('\n')[0]); }
  await browser.close();
}

async function coached() {
  const browser = await launch();
  try {
    const trainer = await newIdentity(browser, 'trainer', phone), client = await newIdentity(browser, 'client', phone);
    for (const one of [trainer, client]) { one.page.setDefaultTimeout(8000); await register(one, one.label === 'trainer' ? 'Tara Test' : 'Asha Test'); one.id = (await apiCall(one, '/api/me')).payload.user.id; }
    const boss = await (await browser.newContext({ baseURL: BASE })).newPage(); await boss.goto('/');
    await boss.evaluate(async id => { for (const [path, body] of [['login', { username: 'admin', password: 'admin-password-for-tests' }], ['user/trainer', { id, trainer: true }]]) await fetch(`/api/admin/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }, trainer.id);
    const call = async (who, method, path, body) => (await apiCall(who, path, { method, body: { mutationId: uuid(), ...body } })).payload.data;
    await call(trainer, 'PUT', '/api/coaching/profile', { expectedVersion: 0, displayName: 'Tara Test', businessTimeZone: 'UTC' });
    const { token } = await call(trainer, 'POST', '/api/coaching/invitations', { clientName: 'Asha Test' }), { consentVersion } = await call(client, 'POST', '/api/coaching/invitations/preview', { token });
    await call(client, 'POST', '/api/coaching/invitations/accept', { token, consentVersion, confirmSharing: true });

    const hers = client.page, bar = hers.locator('#tabbar'); await hers.goto('/#/home'); await hers.reload(); await bar.getByText('Coaching').waitFor();
    // As it stands on the device, without asking the server for it again.
    await hers.route('**/api/data*', route => route.abort());
    const put = async (lang, active) => { await hers.evaluate(([id, lang, active]) => { const key = 'transforma_data_' + id, all = JSON.parse(localStorage.getItem(key)); Object.assign(all.state, { lang, active }); localStorage.setItem(key, JSON.stringify(all)); }, [client.id, lang, active]); await hers.reload(); await bar.locator('button').nth(5).waitFor(); await hers.waitForTimeout(300); };
    const running = { id: 'x', d: '2026-01-01', start: Date.now(), name: 'Legs', routineId: null, entries: [], cur: 0 };
    const tight = () => bar.evaluate(bar => {
      const box = bar.getBoundingClientRect(), words = [...bar.querySelectorAll('span')].map(one => { const range = document.createRange(); range.selectNodeContents(one); return { word: one.textContent, ...range.getBoundingClientRect().toJSON() }; });
      return words.filter((one, i) => one.left < box.left + 6 || one.right > box.right - 6 || (words[i + 1] && one.right > words[i + 1].left - 1)).map(one => `${one.word} ${Math.round(one.left - box.left)} to ${Math.round(one.right - box.left)} of ${box.width}`);
    });
    for (const lang of ['en', 'de', 'es', 'fr', 'hi', 'it', 'ko', 'pl', 'pt', 'ru', 'tr', 'zh']) {
      await put(lang, running);
      for (const width of [320, 390]) { await hers.setViewportSize({ width, height: 700 }); await hers.waitForTimeout(150); const out = await tight(); ok(`${lang}: six words fit at ${width} px`, !out.length, out.join()); await shot(hers, `glass-six-${lang}-${width}`); }
    }
    await put('en', null); await hers.setViewportSize(phone.viewport);
    await drag(hers, bar, [.08, .92]); ok('the sixth tab opens coaching, and the bar stays', /coaching/.test(await at(hers)) && await bar.locator('button').count() === 6 && await bar.getByRole('button', { name: 'Coaching' }).getAttribute('aria-current') === 'page', await at(hers));
    await drag(hers, bar, [.92, .08]); ok('and from there "Home" leads home', /home/.test(await at(hers)));

    const desk = trainer.page, studio = desk.locator('#tabbar'); await desk.goto('/#/home'); await desk.reload(); await desk.getByText('Your clients').first().waitFor(); await go(desk, '#/studio'); await desk.getByText('Asha Test').first().waitFor();
    ok('the studio has its four links once', await desk.getByRole('link', { name: 'Invitations' }).count() === 1 && await studio.getByRole('link').count() === 4);
    await drag(desk, studio, [.12, .38], { up: false }); await shot(desk, 'glass-studio'); await desk.mouse.up(); await desk.waitForTimeout(1100); ok('the drop opens its pages', /studio\/invitations/.test(await at(desk)) && await drops(desk) === 0);
    await desk.setViewportSize({ width: 1280, height: 800 }); ok('on a wide screen the links stand at the side', !await studio.isVisible() && await desk.getByRole('link', { name: 'Invitations' }).isVisible()); await desk.setViewportSize(phone.viewport);
    await drag(desk, studio, [.38, .62]); ok('"My workouts" leaves the studio', /home/.test(await at(desk)), await at(desk));

    await desk.emulateMedia({ contrast: 'more' }); ok('with more contrast the bar is solid', await studio.evaluate(bar => { const { backdropFilter, backgroundColor } = getComputedStyle(bar); return backdropFilter === 'none' && backgroundColor.startsWith('rgb('); }));
  } catch (error) { ok('the bars of a client and a trainer', false, error.message.split('\n')[0]); }
  await browser.close();
}
await Promise.all([guest(chromium), guest(webkit), touched(), coached()]);
