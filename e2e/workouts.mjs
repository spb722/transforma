// What the browser tests about saving do with workouts, on the screens a person uses.
import { ok, apiCall, stored, BASE } from './lib.mjs';
export { stored as saved };

/* Passkeys only work on the server's own address, so the site's files are passed through to it.
 * `app()` says where the site is served; it can be another version later. */
const files = new Map();                       // each is fetched once: they do not change during a test
let fetcher;
export const through = (browser, app) => ({ newContext: async options => {
  const context = await browser.newContext({ ...options, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await context.route(url => url.href.startsWith(BASE) && !/^\/(api|test)\//.test(url.pathname), async route => {
    const { pathname, search } = new URL(route.request().url()), file = app() + pathname + search;
    if (!files.has(file)) files.set(file, (fetcher ||= browser.newContext()).then(one => one.request.get(file)));
    await route.fulfill({ response: await files.get(file).catch(error => { files.delete(file); throw error; }) });
  });
  return context;
} });
export const weights = state => (state?.workouts || []).map(w => w.entries[0].sets.filter(s => s.done).map(s => s.w).join('+')).sort().join(' ');
export const onServer = async who => weights((await apiCall(who, '/api/data')).payload?.state);
export const until = async (label, read, wanted) => {
  let got;
  for (let i = 0; i < 40; i++) { got = await read().catch(error => error.message); if (got === wanted) break; await new Promise(done => setTimeout(done, 200)); }
  return ok(label, got === wanted, got === wanted ? String(got) : `wanted ${wanted}, got ${got}`);
};
export const shows = (locator, timeout = 8000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
export const addBench = async (page, confirm) => {
  const dialog = page.getByRole('dialog').last();
  await page.getByRole('button', { name: 'Add exercise', exact: true }).click();
  await dialog.getByLabel('Search exercises').fill('barbell bench press');
  await dialog.locator('.item', { hasText: 'Barbell Bench Press' }).first().click();
  await dialog.getByRole('button', { name: confirm }).click();
};
export const setWeight = async (page, weight) => {
  const field = page.getByRole('textbox', { name: /weight/i }).first();
  await field.fill(String(weight));
  await field.blur();
};
// Leaving the form goes back and forth in the history once; the next step has to wait for that.
const save = async page => {
  await page.getByRole('button', { name: 'Save workout' }).click();
  await page.getByRole('heading', { name: 'History', exact: true }).waitFor();
  await page.waitForTimeout(400);
};
export const logPast = async (page, weight) => {
  await page.goto('/#/history/new');
  await addBench(page, /^Add/);
  await setWeight(page, weight);
  await page.getByRole('checkbox', { name: 'Set 1 done' }).click();
  await save(page);
};
export const editPast = async (page, from, to) => {
  const id = (await stored(page)).workouts.find(w => w.entries[0].sets[0].w === from).id;
  await page.goto('/#/history/edit/' + id);
  await setWeight(page, to);
  await save(page);
};
export const deletePast = async (page, weight) => {
  const workouts = [...(await stored(page)).workouts].reverse();         // as the list shows them
  await page.goto('/#/history');
  await page.locator('.list .item').nth(workouts.findIndex(w => w.entries[0].sets[0].w === weight)).click();
  await page.getByRole('button', { name: 'Delete workout' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await page.getByText('Workout deleted').waitFor();
};
export const startEmpty = async page => {
  await page.goto('/#/workout');
  await page.getByRole('button', { name: /^Start without a plan/ }).click();
  // The weight is asked once a week.
  const skip = page.getByRole('button', { name: 'Start without weighing in' });
  await skip.or(page.getByRole('button', { name: 'Add exercise', exact: true })).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await addBench(page, 'Add to workout');
};
export const merges = async who => 'rev' in (await apiCall(who, '/api/data')).payload;
export const signOut = async page => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Sign out', exact: true }).click();
};
// Pictures at every width the design is checked at, if E2E_SHOTS names a folder.
export const shot = async (page, name) => {
  if (!process.env.E2E_SHOTS) return;
  await page.waitForTimeout(500);
  for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
};
