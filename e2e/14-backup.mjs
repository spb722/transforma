/* A backup with a trainer's workout in it: exported on a device whose result has not reached the
 * trainer, and imported by its owner, by somebody else and by a guest. Needs the new site and a TEST
 * server that merges and signs in a client with a trainer at POST /test/session/client:
 *
 *   E2E_BASE=http://localhost:3197 E2E_APP=http://localhost:5197 node 14-backup.mjs */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { launch, newIdentity, register, apiCall, ok } from './lib.mjs';
import { saved, shot, shows, signOut, through, until, weights } from './workouts.mjs';

const browser = await launch(), app = through(browser, () => process.env.E2E_APP), dir = mkdtempSync(`${tmpdir()}/transforma-backup-`);
const RESULT = '**/api/coaching/sessions/result', opened = [];
const device = async label => {
  const one = await newIdentity(app, label); one.page.setDefaultTimeout(20000); one.page.removeAllListeners('console'); opened.push(one);
  one.sent = []; one.page.on('response', response => { if (response.url().endsWith('/sessions/result')) one.sent.push(response.status()); });
  return one;
};
const asClient = async one => { await one.context.request.post('/test/session/client'); await one.page.reload(); await one.page.getByText('Hi Test').waitFor(); await one.page.waitForTimeout(1500);
  const terms = one.page.getByRole('button', { name: 'Agree and continue' });
  if (await terms.isVisible()) { await one.page.getByLabel(/I am 18 or older/).check(); await terms.click(); await terms.waitFor({ state: 'detached' }); }
  return one;
};
const waiting = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('transforma_coaching_outbox')).flatMap(key => JSON.parse(localStorage[key])).length);
const exported = async (page, name) => {
  await page.goto('/#/settings');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByText('Export backup (JSON)').click()]);
  await file.saveAs(`${dir}/${name}`); return JSON.parse(readFileSync(`${dir}/${name}`, 'utf8'));
};
const told = page => page.getByText(/is left out: only the profile it was given to/);
// Says whether the question told that something is left out.
const imported = async (page, name, picture) => {
  await page.goto('/#/settings'); await page.locator('input[type=file][accept*=json]').setInputFiles(`${dir}/${name}`);
  await page.getByText('Import backup?').waitFor(); const said = await told(page).isVisible();
  if (picture) await shot(page, picture);
  await page.getByRole('dialog').last().getByRole('button', { name: 'Import', exact: true }).click();
  await shows(page.getByText('Backup imported')); await page.waitForTimeout(1500);
  return said;
};
const onServer = async one => (await apiCall(one, '/api/data')).payload.state;

try {
  console.log('\n== the device of the owner ==');
  const first = await asClient(await device('first')), { page } = first;
  await page.route(RESULT, route => route.abort());
  await page.goto('/#/workout'); await page.getByRole('button', { name: 'Start coach assignment' }).click();
  await page.getByRole('checkbox', { name: 'Set 1 done' }).first().click(); await page.waitForTimeout(500);
  const open = await exported(page, 'open.json');
  ok('a file with the open workout says whose it is', !!open.active?.assignedSessionId && open._backup?.owner === JSON.parse(await page.evaluate(() => localStorage.transforma_person)).user.id && open._backup?.results.length === 0);
  writeFileSync(`${dir}/nameless.json`, JSON.stringify({ ...open, _backup: undefined }));
  await page.goto('/#/workout'); await page.getByRole('button', { name: 'Finish', exact: true }).first().click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Finish workout' }).click(); await page.getByRole('button', { name: 'Nice!' }).click();
  ok('the result waits', await waiting(page) === 1);
  const done = await exported(page, 'waiting.json'), session = done._backup?.results[0]?.sessionId, id = open.active.assignedSessionId;
  ok('and is in the file', !!session && done._backup.results.length === 1 && session === open.active.assignedSessionId && done._backup.results[0].actualWorkout.entries.length > 0 && !('queuedAt' in done._backup.results[0]));

  for (const who of ['somebody else', 'a guest']) {
    console.log(`\n== ${who} ==`);
    const other = await device(who), theirs = async () => (who === 'a guest' ? saved(other.page) : onServer(other));
    if (who === 'a guest') await other.page.getByRole('button', { name: 'Continue without account' }).click(); else await register(other, 'Somebody');
    for (const name of ['open.json', 'nameless.json', 'waiting.json']) {
      ok(`${who}, ${name}: the question says that something is left out`, await imported(other.page, name, name === 'open.json' && who === 'a guest' && 'backup-left-out'));
      ok(`${who}, ${name}: no workout is open, and nothing waits`, !(await saved(other.page)).active && await waiting(other.page) === 0);
    }
    const now = await saved(other.page), there = JSON.stringify(await theirs());
    ok(`${who}: what was lifted is there, as a workout of their own`, now.workouts.length === 1 && weights(now) === weights(done), weights(now));
    ok(`${who}: without anything of the trainer or the owner`, !/assigned|relationshipId|occurrenceId|_backup/.test(there + JSON.stringify(now)));
    ok(`${who}: nothing was sent to a trainer`, other.sent.length === 0);
  }

  console.log('\n== the owner, on another device ==');
  const second = await asClient(await device('second'));
  ok('the open workout: nothing is left out', !await imported(second.page, 'open.json'));
  ok('and it is open', (await saved(second.page)).active?.assignedSessionId === id);
  ok('nor from a file without a name, for who has that trainer', !await imported(second.page, 'nameless.json') && (await saved(second.page)).active?.assignedSessionId === id);
  await second.page.route(RESULT, route => route.abort());
  ok('the result: nothing is left out either', !await imported(second.page, 'waiting.json'));
  ok('it waits here now', await waiting(second.page) === 1 && !(await saved(second.page)).active);
  await second.page.unroute(RESULT); await second.page.reload();
  await until('and is sent', async () => `${second.sent} ${await waiting(second.page)}`, '200 0');
  await until('the server has it once', async () => (await onServer(second)).workouts.filter(w => w.assignedSessionId === id && w.assignedReceivedAt).length, 1);
  ok('and no part of the file', !/_backup/.test(JSON.stringify(await onServer(second))));
  await imported(second.page, 'open.json');
  ok('finished since the backup: it is not opened again', !(await saved(second.page)).active);
  await imported(second.page, 'waiting.json'); await second.page.waitForTimeout(1000);
  ok('nor is the result sent again', second.sent.length === 1 && await waiting(second.page) === 0, second.sent.join());

  console.log('\n== the first device ==');
  await page.unroute(RESULT); await page.reload();
  await until('sends the same, which the server knows', async () => `${first.sent} ${await waiting(page)}`, '200 0');
  ok('and there is still one', (await onServer(first)).workouts.filter(w => w.assignedSessionId === id).length === 1);

  console.log('\n== a result that the server refuses ==');
  // Two that wait: one of a workout the server does not know, and the one it has already.
  const known = done._backup.results[0], unknown = { ...known, sessionId: crypto.randomUUID() }, REFUSED = 'The server did not accept this workout, so your trainer does not have it. It is safe on this device.';
  const queue = items => page.evaluate(all => { localStorage[`transforma_coaching_outbox_v1_${JSON.parse(localStorage.transforma_person).user.id}`] = JSON.stringify(all); }, items);
  first.sent.length = 0; await queue([unknown, known]); await page.reload();
  await until('it stays, and the one behind it goes', async () => `${first.sent} ${await waiting(page)}`, '404,200 1');
  await page.goto('/#/history'); await shows(page.getByText(REFUSED)); ok('the history says so', await page.getByText(REFUSED).isVisible() && !await page.getByText('waiting for a server receipt').isVisible());
  for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    ok(`and fits at ${width}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && await page.getByRole('button', { name: 'Retry sync' }).isVisible());
  }
  await shot(page, 'result-refused');
  const kept = (await exported(page, 'refused.json'))._backup.results;
  ok('the file has it, without what the server said', kept.length === 1 && JSON.stringify(kept[0]) === JSON.stringify(unknown), JSON.stringify(kept).slice(0, 200));
  await page.route(RESULT, route => route.fulfill({ json: { data: {} } })); await page.goto('/#/history'); await page.getByRole('button', { name: 'Retry sync' }).click();
  await until('taken later after all: nothing waits', () => waiting(page), 0);
  await page.unroute(RESULT); await page.route(RESULT, route => route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_ERROR', message: 'No' } } }));
  first.sent.length = 0; await queue([unknown]); await page.reload(); await until('refused for good', async () => first.sent.join(), '422');
  await page.reload(); await page.waitForTimeout(2500);
  ok('it is not sent again by itself', first.sent.join() === '422' && await waiting(page) === 1, first.sent.join());
  await signOut(page); await shows(page.getByText(/Only on this device/)); ok('and signing out warns of it', await page.getByText(/Only on this device/).isVisible());
} catch (error) { ok('the run finished', false, error.message.split('\n').slice(0, 4).join(' ')); }
finally { rmSync(dir, { recursive: true, force: true }); await browser.close(); }
