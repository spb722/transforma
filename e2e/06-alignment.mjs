/* Rows of a list line up: the same part of every row shares a left edge, right edge or centre.
 * Stands alone, as a guest; nothing from the earlier phases is needed. */
import { launch, BASE, ok, seedGuest } from './lib.mjs';

const browser = await launch();
const day = back => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ex = id => ({ id, sets: 3, reps: 8, weight: 60, mode: 'reps' });
const routine = (id, name, ids) => ({ id, name, ex: ids.map(ex) });
const workout = (id, back, r, prs) => ({ id, d: day(back), start: Date.now() - back * 86400000, end: Date.now() - back * 86400000 + 3600000, name: r.name, routineId: r.id, bw: 80, prs, vol: 1440, entries: r.ex.map(e => ({ id: e.id, topW: 60, target: e, sets: [1, 2, 3].map(() => ({ w: 60, r: 8, done: true })) })) });
// Names of very different lengths: that is what makes a row that does not fill its width drift.
const routines = [routine('a', 'Legs', ['0043']), routine('b', 'Upper body and core', ['0025', '0047']), routine('c', 'Push', [])];
const seed = { unit: 'kg', bodyweight: [], exWeights: {}, routines, week: { 1: 'a', 3: 'b', 5: 'c' }, workouts: [workout('w1', 5, routines[1], ['0025']), workout('w2', 3, routines[0], []), workout('w3', 1, routines[1], [])] };

const drifting = () => {
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const root = [...document.querySelectorAll('#modal-root [role=dialog]')].pop() || document.querySelector('#root') || document.body;
  const kind = e => e.tagName + '.' + (typeof e.className === 'string' ? e.className.split(/\s+/).filter(c => !['on', 'acc', 'done'].includes(c)).sort().join('.') : 'svg');
  const spread = list => Math.max(...list) - Math.min(...list);
  const found = [];
  for (const parent of root.querySelectorAll('*')) {
    const groups = Object.groupBy([...parent.children].filter(visible), kind);
    for (const rows of Object.values(groups)) {
      const boxes = rows.map(r => r.getBoundingClientRect());
      if (rows.length < 2 || spread(boxes.map(b => b.left)) > 1 || spread(boxes.map(b => b.width)) > 1) continue;
      const parts = {};
      rows.forEach((row, i) => {
        const cells = [...row.children].filter(visible);
        for (const cell of cells) if (cells.filter(c => kind(c) === kind(cell)).length === 1) (parts[kind(cell)] ??= []).push([boxes[i], cell.getBoundingClientRect(), cell.innerText || '']);
      });
      for (const [name, list] of Object.entries(parts)) {
        if (list.length < 2 || rows[0].matches('.btn')) continue;
        const off = Math.min(spread(list.map(([a, b]) => b.left - a.left)), spread(list.map(([a, b]) => a.right - b.right)), spread(list.map(([a, b]) => (b.left + b.right) / 2 - a.left)));
        if (off > 2) found.push(`${name} ${Math.round(off)}px: ${list.slice(0, 3).map(x => x[2].replace(/\s+/g, ' ')).join(' / ')}`);
      }
    }
  }
  return [...new Set(found)];
};

const look = async width => {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height: 844 } });
  const page = await context.newPage(); page.setDefaultTimeout(6000);
  const check = async name => { const found = await page.evaluate(drifting); ok(`${name} lines up at ${width}px`, !found.length, found.join('; ')); };
  try {
    await page.goto('/'); await page.getByRole('button', { name: 'Continue without account', exact: true }).click();
    await seedGuest(page, seed);
    await page.reload(); await page.getByText('Week streak').waitFor();
    const tops = {};
    for (const [path, name] of [['/home', 'Home'], ['/plan', 'Plan'], ['/plan/r/b', 'A routine'], ['/workout', 'Start'], ['/history', 'History'], ['/library', 'Exercises'], ['/settings', 'Settings'], ['/stats', 'Stats']]) {
      await page.goto('/#' + path); await page.waitForTimeout(400); await check(name);
      if (await page.locator('.appbar').count()) tops[name] = Math.round((await page.locator('h1').first().boundingBox()).y);
    }
    ok(`the titles stand at one height at ${width}px`, 'Exercises' in tops && new Set(Object.values(tops)).size === 1, JSON.stringify(tops));
    await page.goto('/#/history'); await page.getByText('Upper body and core').first().click(); await page.waitForTimeout(500);
    await check('A finished workout');
    const [title, sets] = await page.evaluate(() => ['tt', 'ss'].map(c => { const s = getComputedStyle(document.querySelector('#modal-root .' + c)); return s.fontSize + s.color; }));
    ok(`its sets read as detail, not as a second title, at ${width}px`, title !== sets, `${title} / ${sets}`);
  } catch (error) { ok(`alignment at ${width}px`, false, error.message.split('\n')[0]); }
  await context.close();
};
await Promise.all([360, 390, 1280].map(look));
await browser.close();
