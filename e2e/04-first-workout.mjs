/* A newcomer signs up and logs a first workout on a phone, without a plan or a trainer.
 * Stands alone: it makes its own account, so it needs nothing from the earlier phases. */
import { launch, newIdentity, ok, stored } from './lib.mjs';
import { signOut } from './workouts.mjs';

const browser = await launch();
try {
  const newcomer = await newIdentity(browser, 'newcomer');
  const { page, cdp, authenticatorId } = newcomer;
  page.setDefaultTimeout(8000);
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog').last();
  const saved = () => stored(page);
  const shows = (locator, timeout = 4000) => locator.waitFor({ timeout }).then(() => true, () => false);
  const step = async (label, run) => { try { await run(); } catch (error) { ok(label, false, error.message.split('\n')[0]); } };

  const order = async () => (await page.locator('.login .btn').evaluateAll(all => all.map(one => `${one.textContent}${one.classList.contains('primary') ? ' (green)' : ''}`))).join(', ');
  const NEW = 'Create new profile (green), Sign in with passkey, Continue without account', KNOWN = 'Sign in with passkey (green), Create new profile, Continue without account';
  await button('Create new profile').waitFor();
  ok('where nobody has signed in yet a new profile comes first', await order() === NEW, await order());
  await step('signing in without a passkey explains what to do', async () => {
    await button('Sign in with passkey').click();
    ok('signing in without a passkey explains what to do', await shows(page.getByRole('alert').filter({ hasText: 'Create new profile' }), 8000));
    ok('a try that failed is not a sign-in', await order() === NEW, await order());
  });

  await button('Create new profile').click();
  const name = dialog.getByRole('textbox', { name: 'Your name' });
  await step('an empty name is explained at the field', async () => {
    await button('Create passkey', dialog).click();
    ok('an empty name is explained at the field', await shows(dialog.getByRole('alert').filter({ hasText: 'Enter a name' })) && await name.getAttribute('aria-invalid') === 'true');
  });
  await step('a refused passkey check is explained', async () => {
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await name.fill('Nadia'); await dialog.getByLabel(/I am 18 or older/).check();
    await button('Create passkey', dialog).click();
    ok('a refused passkey check is explained', await shows(dialog.getByRole('alert').filter({ hasText: 'try again' }), 8000));
    ok('and keeps the name', await name.inputValue() === 'Nadia');
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  });
  await step('Enter submits the name', async () => {
    await name.press('Enter');
    const signedIn = await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('transforma_person') || 'null')?.user, null, { timeout: 8000 }).then(() => true, () => false);
    ok('Enter submits the name', signedIn);
    if (!signedIn) await button('Create passkey', dialog).click();
  });
  await page.getByRole('heading', { name: 'What will you train?' }).waitFor({ timeout: 15000 });
  ok('a new profile opens Home, without questions', page.url().endsWith('#/home'), page.url());
  ok('Home avoids gym shorthand', !/PPL/.test(await page.locator('body').innerText()));

  const startEmpty = async () => {
    await page.goto('/#/workout');
    await page.getByRole('button', { name: /^Start without a plan/ }).click();
  };
  // Real touches, so that the browser decides between scrolling and dragging as on a phone.
  const pull = async (from, by) => {
    const { x, y, width } = await from.boundingBox(), touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at == null ? [] : [{ x: x + width / 2, y: at }] });
    await touch('touchStart', y + 2); for (let i = 1; i <= 8; i++) await touch('touchMove', y + 2 + by * i / 8); await touch('touchEnd');
  };
  const gone = () => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 2000 }).then(() => true, () => false);
  await step('the check-in before a workout can be left', async () => {
    const leave = { 'pulling it down': () => pull(dialog.locator('.grab'), 200), 'a tap beside it': () => page.mouse.click(195, 40), 'Escape': () => page.keyboard.press('Escape') };
    for (const [how, run] of Object.entries(leave)) {
      await startEmpty(); await dialog.waitFor(); await page.waitForTimeout(450); await run();
      ok(`${how} closes the check-in and starts nothing`, await gone() && !(await saved()).active);
    }
    await startEmpty(); await dialog.waitFor(); await page.waitForTimeout(450); await pull(dialog.locator('.grab'), 40); await page.waitForTimeout(300);
    ok('a small pull springs back', await dialog.isVisible() && await dialog.evaluate(el => !el.style.transform));
    await page.keyboard.press('Escape'); await gone();
  });

  await startEmpty();
  await step('no weight is offered before the person gives one', async () => {
    const save = button('Save & start workout', dialog);
    ok('no weight is offered before the person gives one', !/\b70\b/.test(await dialog.innerText()) && await save.isDisabled());
    await dialog.getByRole('textbox').fill('64.5');
    ok('typing a weight allows saving it', await save.isEnabled());
    await button('Start without weighing in', dialog).click();
    ok('skipping saves no weight', (await saved()).bodyweight.length === 0);
  });

  await step('finishing with nothing done does not count', async () => {
    await button('Finish').click();
    ok('finishing with nothing done offers to carry on or discard', await shows(button('Keep going', dialog)) && await button('Discard workout', dialog).count() === 1);
    await button('Keep going', dialog).click();
    ok('keep going leaves the workout open', !!(await saved()).active);
    await button('Finish').click();
    await button('Discard workout', dialog).click();
    await page.getByRole('heading', { name: 'Start workout' }).waitFor();
    const after = await saved();
    ok('an empty workout is not counted', after.workouts.length === 0 && !after.active, `${after.workouts.length} saved`);
  });

  await startEmpty();                            // skipped a moment ago, so it does not ask again
  await button('Add exercise').click();
  await dialog.getByLabel('Search exercises').fill('barbell bench press');
  await dialog.locator('.item', { hasText: 'Barbell Bench Press' }).first().click();
  await step('the add button is named for the workout and on screen', async () => {
    const add = button('Add to workout', dialog);
    await add.waitFor();
    await page.waitForTimeout(450);
    const box = await add.boundingBox();
    ok('the add button is named for the workout and on screen', box.y + box.height <= 844, `bottom ${Math.round(box.y + box.height)} of 844`);
    ok('nothing shows through below it', await add.evaluate(el => { const sheet = el.closest('.sheet').getBoundingClientRect(); return !!document.elementFromPoint(sheet.x + sheet.width / 2, sheet.bottom - 4).closest('.sheet-cta'); }));
    const [title, value] = await dialog.locator('.lrow').first().evaluate(row => ['.lrow-t', '.lrow-v'].map(selector => { const range = document.createRange(); range.selectNodeContents(row.querySelector(selector)); return range.getBoundingClientRect().toJSON(); }));
    ok('the progression rule does not run into its label', title.right <= value.left, `${Math.round(title.right)} then ${Math.round(value.left)}`);
    await add.click();
    ok('adding returns to the workout', await page.getByRole('dialog').first().waitFor({ state: 'detached' }).then(() => true, () => false));
  });

  await step('ticking an empty weight asks first', async () => {
    const tick = number => page.getByRole('checkbox', { name: `Set ${number} done` });
    const weight = number => page.getByRole('textbox', { name: `Set ${number}: Weight (kg)` });
    await tick(1).click();
    ok('ticking an empty weight asks first', await shows(button('Add the weight', dialog)) && !await tick(1).isChecked());
    await button('Add the weight', dialog).click();
    await page.waitForTimeout(300);
    ok('and leads to the weight box', await weight(1).evaluate(input => input === document.activeElement));
    await page.keyboard.type('40');
    await tick(1).click();
    ok('a real weight is ticked straight away', await tick(1).isChecked() && await page.getByRole('dialog').count() === 0);
    ok('the next sets start from that weight', await weight(2).inputValue() === '40' && await weight(3).inputValue() === '40');
    await page.locator('#timer').waitFor();
    await page.waitForTimeout(700);
    ok('the rest timer leaves the next set reachable', await tick(2).evaluate(box => { const r = box.getBoundingClientRect(); return box.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
    ok('and does not cover its row', await page.evaluate(() => document.querySelectorAll('.setrow')[1].getBoundingClientRect().bottom <= document.querySelector('#timer').getBoundingClientRect().top));
    await button('Finish').click();
    await button('Finish workout', dialog).click();
    await button('Nice!').click();
    ok('the real workout is counted', (await saved()).workouts.length === 1);
  });

  await step('Home shows the finished workout', async () => {
    await page.goto('/#/home');
    ok('Home shows the finished workout', await shows(page.getByText('Done today', { exact: true })) && await page.getByText('Rest day', { exact: true }).count() === 0);
    await page.getByRole('button', { name: /Done today/ }).click();
    ok('and opens what was done', await shows(dialog.getByText('Barbell Bench Press', { exact: false }).first()));
    await page.keyboard.press('Escape');
  });
  await step('after signing out, signing in comes first', async () => {
    await signOut(page); await button('Create new profile').waitFor();
    ok('after signing out, signing in comes first', await order() === KNOWN, await order());
    await page.reload(); await button('Create new profile').waitFor();
    ok('also the next time', await order() === KNOWN, await order());
  });
} finally {
  await browser.close();
}
