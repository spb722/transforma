/* The process stops, or the disk fails, at each step of writing a profile. docs/SYNC.md "Writing" */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ids, newOp, noise, startServer, store, workout } from './state-helpers.mjs';

const BEFORE = ['open', 'half', 'flush', 'rename'], AFTER = ['renamed', 'folder', 'flushed', 'answer'];

/* a and b are saved; the phone deletes a and adds p from there; a tablet has added t. */
async function prepared(t) {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
  const tablet = await s.save('ana', first.rev, { workouts: [workout('a'), workout('b'), workout('t')] });
  return { s, tablet, body: { op: newOp(), owner: 'ana', base: first.rev, state: { workouts: [workout('b'), workout('p')] } } };
}

describe('stopped or failed while writing', { concurrency: 8 }, () => {
  for (const point of [...BEFORE, ...AFTER]) {
    test(`stopped at "${point}"`, async t => {
      const { s, tablet, body } = await prepared(t);
      s.fault(`${point}:kill`);
      await assert.rejects(s.merge('ana', body));
      await s.gone();
      s.fault(null);
      await s.start();
      const arrived = AFTER.includes(point);
      const loaded = await s.get('ana');
      assert.deepEqual(ids(loaded.state), arrived ? ['b', 'p', 't'] : ['a', 'b', 't']);
      assert.equal(loaded.rev === tablet.rev, !arrived);      // never read as a change from outside
      const again = await s.merge('ana', body);
      assert.equal(again.status, 200);
      assert.equal(again.repeat, arrived ? true : undefined);
      assert.deepEqual(ids(again.state), ['b', 'p', 't']);
      assert.deepEqual(ids(s.read('ana')), ['b', 'p', 't']);
      assert.ok(s.displaced('ana').some(row => ids(row.state).includes('a')));
      // The tablet's base still counts: its deletion of b arrives.
      assert.deepEqual(ids((await s.save('ana', tablet.rev, { workouts: [workout('a'), workout('t')] })).state), ['p', 't']);
    });
  }

  for (const [point, code, status, name] of [...BEFORE.flatMap(p => [[p, 'ENOSPC', 507, 'DISK_FULL'], [p, 'EIO', 500, 'NOT_SAVED']]),
    ['renamed', 'EIO', 500, 'UNCONFIRMED'], ['folder', 'EIO', 500, 'UNCONFIRMED'], ['folder', 'ENOSPC', 500, 'UNCONFIRMED'], ['flushed', 'EIO', 500, 'UNCONFIRMED']]) {
    test(`${code} at "${point}"`, async t => {
      const { s, tablet, body } = await prepared(t);
      s.fault(`${point}:${code}`);
      const failed = await s.merge('ana', body);
      assert.deepEqual([failed.status, failed.code], [status, name]);
      assert.deepEqual(Object.keys(failed).sort(), ['code', 'error', 'headers', 'status']);   // no paths of the server
      s.fault(null);
      const changed = name === 'UNCONFIRMED';
      const loaded = await s.get('ana');
      assert.deepEqual([ids(loaded.state), loaded.rev === tablet.rev], [changed ? ['b', 'p', 't'] : ['a', 'b', 't'], !changed]);
      assert.equal(fs.existsSync(`${s.file('ana')}.tmp`), false);
      const again = await s.merge('ana', body);
      assert.deepEqual([again.repeat, ids(again.state)], [changed || undefined, ['b', 'p', 't']]);
    });
  }

  /* A trigger makes the last step fail, the mark that the write is done. */
  const failMark = s => s.sql(db => db.exec(`CREATE TRIGGER fail_mark BEFORE UPDATE ON state_files WHEN OLD.pending_hash IS NOT NULL AND NEW.pending_hash IS NULL
    BEGIN SELECT RAISE(ABORT, 'test'); END`));
  const allowMark = s => s.sql(db => db.exec('DROP TRIGGER fail_mark'));

  test('without the last mark nothing is reported as saved', async t => {
    const { s, tablet, body } = await prepared(t);
    failMark(s);
    const failed = await s.merge('ana', body);
    assert.deepEqual([failed.status, failed.code], [500, 'UNCONFIRMED']);
    allowMark(s);
    const again = await s.merge('ana', body);
    assert.deepEqual([again.repeat, ids(again.state), again.rev === tablet.rev], [true, ['b', 'p', 't'], false]);
  });

  test('without the last mark, and then the file is the one before: the same save applies again', async t => {
    const { s, tablet, body } = await prepared(t), before = fs.readFileSync(s.file('ana')), rows = s.displaced('ana').length;
    failMark(s);
    assert.equal((await s.merge('ana', body)).code, 'UNCONFIRMED');
    allowMark(s);
    fs.writeFileSync(s.file('ana'), before);
    assert.equal((await s.get('ana')).rev, tablet.rev);
    assert.equal(s.displaced('ana').length, rows);
    const again = await s.merge('ana', body);
    assert.deepEqual([again.repeat, ids(again.state)], [undefined, ['b', 'p', 't']]);
  });

  for (const [what, change, expected] of [['another file', s => s.write('ana', { workouts: [workout('old')] }), ['old']],
    ['a damaged one', s => s.write('ana', '{"wor'), ['a', 'b', 't']], ['none', s => fs.rmSync(s.file('ana')), ['a', 'b', 't']]]) {
    test(`a write on its way, and then ${what}: its state is kept whole`, async t => {
      const { s, body } = await prepared(t);
      s.fault('renamed:kill');
      await assert.rejects(s.merge('ana', body));
      await s.gone();
      s.fault(null);
      change(s);
      await s.start();
      assert.deepEqual(ids((await s.get('ana')).state), expected);
      const whole = s.displaced('ana').filter(row => row.reason === 'outside');
      assert.ok(whole.some(row => ids(row.state).join() === 'b,p,t'), JSON.stringify(whole.map(row => ids(row.state))));
      if (what === 'another file') assert.ok(whole.some(row => ids(row.state).includes('a')));
      assert.equal((await s.merge('ana', body)).repeat, undefined);
    });
  }

  test('a write that never happened leaves no copy, no receipt, and refreshes none', async t => {
    const { s, body } = await prepared(t);
    s.sql(db => db.prepare('UPDATE sync_receipts SET personal_state_received_at=?').run('before'));
    const all = () => s.sql(db => ['state_displaced', 'state_ops', 'state_versions', 'sync_receipts', 'state_files'].map(name => db.prepare(`SELECT * FROM ${name}`).all()));
    // The same record was displaced before, and is again by this save.
    s.sql(db => db.prepare("UPDATE state_displaced SET at=at-1000").run());
    const before = JSON.stringify(all());
    s.fault('rename:ENOSPC');
    assert.equal((await s.merge('ana', body)).status, 507);
    assert.equal(JSON.stringify(all()), before);
    s.fault('rename:kill');
    await assert.rejects(s.merge('ana', body));
    await s.gone();
    s.fault(null);
    assert.equal(s.displaced('ana').length, JSON.parse(before)[0].length, 'a copy counts only when its write is confirmed');
    await s.start();
    await s.get('ana');
    assert.equal(JSON.stringify(all()), before);
    assert.equal((await s.merge('ana', body)).status, 200);
    assert.equal(JSON.stringify(all()) === before, false);
  });

  test('a withdrawn consent that was not saved is not withdrawn', async t => {
    const s = await startServer(t), coach = { cadence: 'weekly', consent: { agreedAt: '2026-01-01T00:00:00Z' } };
    const first = await s.save('ana', null, { coach, workouts: [workout('a')] });
    s.fault('rename:ENOSPC');
    assert.equal((await s.save('ana', first.rev, { ...first.state, coach: { ...coach, consent: null } })).code, 'DISK_FULL');
    s.fault(null);
    const loaded = await s.get('ana');
    assert.deepEqual([loaded.rev, loaded.state.coach], [first.rev, coach]);
  });

  test('stopped while forgetting Coach: the consent is gone all the same', async t => {
    const s = await startServer(t);
    await s.save('ana', null, { coach: { consent: { agreedAt: '2026-01-01T00:00:00Z' } }, workouts: [workout('a')] });
    s.fault('rename:kill');
    await assert.rejects(s.call('ana', 'POST', {}, '/api/coach/forget'));
    await s.gone();
    s.fault(null);
    await s.start();
    assert.equal((await s.get('ana')).state.coach.consent, null);
    assert.equal(s.read('ana').coach.consent, null);
  });

  test('stopped while rebuilding a missing file', async t => {
    const s = await startServer(t);
    const first = await s.save('ana', null, { workouts: [workout('a')] });
    fs.rmSync(s.file('ana'));
    s.fault('rename:kill');
    await assert.rejects(s.get('ana'));
    await s.gone();
    s.fault(null);
    await s.start();
    const loaded = await s.get('ana');
    assert.deepEqual([ids(loaded.state), loaded.rev], [['a'], first.rev]);
  });

  test('locked by another process: 503, nothing changed, and it works again afterwards', async t => {
    const s = await startServer(t);
    const other = new Database(path.join(s.dir, 'state-lock.sqlite'));
    other.exec('BEGIN IMMEDIATE');
    const busy = await s.save('ana', null, { workouts: [workout('a')] });
    assert.deepEqual([busy.status, busy.code, busy.headers.get('retry-after')], [503, 'BUSY', '2']);
    other.exec('ROLLBACK');
    other.close();
    assert.equal((await s.save('ana', null, { workouts: [workout('a')] })).status, 200);
  });
});

/* ---------- the store itself, for what a server on a healthy disk does not show ---------- */
test('no room in the database: nothing is changed, and loading still works', t => {
  const { states, db, file } = store(t);
  const first = states.save('ana', { state: { workouts: [workout('a')] } }), bytes = fs.readFileSync(file, 'utf8');
  db.pragma(`max_page_count = ${db.pragma('page_count', { simple: true })}`);
  const big = { workouts: [workout('a'), workout('b', 60, { note: noise(200_000) })] };
  assert.throws(() => states.save('ana', { state: big, base: first.rev }), { code: 'SQLITE_FULL' });
  assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  assert.equal(states.load('ana').rev, first.rev);
  fs.writeFileSync(file, JSON.stringify(big));
  const loaded = states.load('ana');
  assert.deepEqual([ids(loaded.state), loaded.rev], [['a', 'b'], null]);
  db.pragma('max_page_count = 1000000');
  assert.ok(states.load('ana').rev);
});

test('displaced copies stay their 30 days when versions go, and beyond the limit the oldest go', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states, db } = store(t, { now: () => time, limits: { versions: 3, displacedBytes: 60_000 } });
  let last = states.save('ana', { state: { workouts: [workout('lost'), workout('a')] } });
  last = states.save('ana', { base: last.rev, state: { workouts: [workout('a')] } });
  for (let i = 0; i < 10; i++) last = states.save('ana', { base: last.rev, state: { workouts: [workout('a'), workout('n', i + 1)] } });
  assert.equal(db.prepare('SELECT count(*) AS n FROM state_versions').get().n, 3);
  const has = () => states.listDisplaced('ana').some(row => ids(states.showDisplaced('ana', row.id)).includes('lost'));
  time += 30 * 86_400_000 - 1;
  await states.sweep();
  assert.ok(has());
  assert.equal(states.load('ana').rev, last.rev);             // the current version never expires
  time += 2;
  await states.sweep();
  assert.ok(!has());
  assert.equal(db.prepare('SELECT count(*) AS n FROM state_versions').get().n, 1);
  assert.equal(states.load('ana').rev, last.rev);

  for (let i = 0; i < 8; i++) { time += 1000; last = states.save('ana', { base: last.rev, state: { workouts: [workout('a'), workout('x', i, { note: noise(20_000) })] } }); }
  const notes = states.listDisplaced('ana');
  assert.ok(notes.reduce((n, row) => n + row.size, 0) <= 60_000);
  assert.ok(notes.length >= 2);
  assert.deepEqual(notes.slice(0, 2).map(row => states.showDisplaced('ana', row.id).workouts[0].entries[0].sets[0].w), [6, 5]);
  assert.equal(notes[0].size > 5000, true);
});

test('a version dropped by age, number or size is an old one, any other is unknown', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states, db, file } = store(t, { now: () => time, limits: { versions: 3, versionBytes: 60_000, oldVersions: 6 } });
  const about = rev => { const { baseKnown, baseOld } = states.load('ana', rev); return baseKnown ? 'known' : baseOld ? 'old' : 'unknown'; };
  let last = { rev: null };
  const every = [];
  const save = more => { time += 1000; last = states.save('ana', { base: last.rev, state: { targetW: time, workouts: [], ...more } }); every.push(last.rev); return last.rev; };
  const old = () => db.prepare('SELECT rev FROM state_old_versions WHERE user_id=? ORDER BY id').pluck().all('ana');

  const byNumber = [save(), save(), save(), save()];
  assert.deepEqual(byNumber.map(about), ['old', 'known', 'known', 'known']);
  time += 31 * 86_400_000;
  await states.sweep();
  assert.deepEqual(byNumber.map(about), ['old', 'old', 'old', 'known']);
  const bySize = save({ workouts: [workout('x', 1, { note: noise(100_000) })] });
  save();
  assert.deepEqual([bySize, last.rev].map(about), ['old', 'known']);
  assert.deepEqual([null, '', 'nonsense', `${'x'.repeat(22)}.${last.rev.slice(23)}`].map(about), Array(4).fill('unknown'));
  // Of this person only. The ID is all that is left of it.
  const other = states.load('ben', byNumber[0]);
  assert.deepEqual([other.baseKnown, other.baseOld], [false, false]);
  assert.deepEqual(Object.keys(db.prepare('SELECT * FROM state_old_versions').get()), ['id', 'user_id', 'rev']);

  // Their number has a limit as well: the oldest go.
  for (let i = 0; i < 10; i++) save();
  assert.equal(old().length, 6);
  assert.equal(about(byNumber[0]), 'unknown');
  assert.deepEqual(old().map(about), Array(6).fill('old'));

  // One large version pushes out several at once: they keep their order, so the oldest still go first.
  save({ workouts: [workout('x', 2, { note: noise(100_000) })] });
  save();
  assert.deepEqual(old(), every.slice(-7, -1));

  // A file from elsewhere may lack what clients have seen, so nothing from before is old any more.
  let before = old();
  fs.writeFileSync(file, JSON.stringify({ targetW: 1 }));
  assert.deepEqual([...before, last.rev].map(about), Array(7).fill('unknown'));
  last = states.load('ana');
  for (const options of [{}, { all: true }]) {
    for (let i = 0; i < 5; i++) save();
    before = old();
    assert.ok(before.length && before.every(rev => about(rev) === 'old'));
    states.purge('ana', options);
    assert.deepEqual([old(), before.map(about)], [[], before.map(() => 'unknown')]);
    last = states.load('ana');
  }
});

test('a dropped version and its ID change together or not at all', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states, db } = store(t, { now: () => time });
  const first = states.save('ana', { state: { targetW: 1 } });
  states.save('ana', { base: first.rev, state: { targetW: 2 } });
  time += 31 * 86_400_000;
  db.exec("CREATE TRIGGER no_room BEFORE DELETE ON state_versions BEGIN SELECT RAISE(ABORT, 'test'); END");
  await assert.rejects(states.sweep());
  assert.equal(db.prepare('SELECT count(*) AS n FROM state_old_versions').get().n, 0);
  db.exec('DROP TRIGGER no_room');
  await states.sweep();
  assert.equal(states.load('ana', first.rev).baseOld, true);
});

test('copies of old pages are not pushed out by others, only after 30 days', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states } = store(t, { now: () => time, limits: { displacedBytes: 60_000, oldPageBytes: 60_000 } });
  let last = states.save('ana', { state: {} });
  states.keepOldPage('ana', 'laptop', { workouts: [workout('old')] });
  const has = () => states.listDisplaced('ana').some(row => row.reason === 'old page' && ids(states.showDisplaced('ana', row.id)).includes('old'));
  for (let i = 0; i < 12; i++) { time += 1000; last = states.save('ana', { base: last.rev, state: { workouts: [workout('x', i, { note: noise(20_000) })] } }); }
  assert.ok(has());
  time += 30 * 86_400_000 - 13_000;
  await states.sweep();
  assert.ok(has());
  time += 13_002;
  await states.sweep();
  assert.ok(!has());
});

test('no room for the copy of an old page: an error, as with other saves', t => {
  const { states, db } = store(t);
  states.save('ana', { state: {} });
  db.pragma(`max_page_count = ${db.pragma('page_count', { simple: true })}`);
  assert.throws(() => states.keepOldPage('ana', 'laptop', { workouts: [workout('a', 60, { note: noise(200_000) })] }), { code: 'SQLITE_FULL' });
});

test('the copy of a damaged first file goes after 30 days, also while the file is still there', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states, db, file } = store(t, { now: () => time });
  fs.writeFileSync(file, Buffer.alloc(100));
  states.load('ana');
  time += 20 * 86_400_000;
  states.load('ana');
  assert.equal(states.listDisplaced('ana').length, 1);
  time += 10 * 86_400_000 + 1;
  await states.sweep();
  states.load('ana');
  assert.equal(states.listDisplaced('ana').length, 0);
  // Nothing is said about a file that could not be noted: the next access does it.
  fs.writeFileSync(file, Buffer.alloc(200));
  db.exec("CREATE TRIGGER no_room BEFORE INSERT ON state_displaced BEGIN SELECT RAISE(ABORT, 'test'); END");
  assert.throws(() => states.load('ana'));
  assert.throws(() => states.save('ana', { state: {} }));
  assert.equal(fs.readFileSync(file).length, 200);
  db.exec('DROP TRIGGER no_room');
  states.load('ana');
  assert.equal(states.listDisplaced('ana').length, 1);
});

test('two large saves, the second without its last mark, and then no file: the confirmed one is still there', t => {
  // 91 different characters, by chance: 82% is left after compressing.
  const chance = () => crypto.randomBytes(4_950_000).map(byte => { const c = 35 + byte % 91; return c === 92 ? 33 : c; }).toString('latin1');
  const { states, db, file } = store(t), big = id => ({ workouts: [workout(id, 60, { note: chance() })] });
  const first = states.save('ana', { state: big('one') });
  db.exec("CREATE TRIGGER fail_mark BEFORE UPDATE ON state_files WHEN OLD.pending_hash IS NOT NULL AND NEW.pending_hash IS NULL BEGIN SELECT RAISE(ABORT, 'test'); END");
  assert.throws(() => states.save('ana', { state: big('two'), base: first.rev }), { code: 'UNCONFIRMED' });
  db.exec('DROP TRIGGER fail_mark');
  const sizes = db.prepare('SELECT size FROM state_versions').all().map(row => row.size);
  assert.ok(sizes.length === 2 && sizes[0] + sizes[1] > 8_000_000, `${sizes}`);
  fs.rmSync(file);
  const loaded = states.load('ana', first.rev);
  assert.deepEqual([ids(loaded.state), loaded.rev, loaded.baseKnown], [['one'], first.rev, true]);
  assert.ok(states.listDisplaced('ana').some(row => ids(states.showDisplaced('ana', row.id)).includes('two')));
  assert.deepEqual(ids(states.save('ana', { state: { workouts: [workout('n')] } }).state), ['n', 'one']);
  // Should it be gone after all: empty, and the next save works.
  db.exec("INSERT INTO state_old_versions (user_id,rev) VALUES ('ana','before'); DELETE FROM state_versions");
  assert.equal(states.load('ana', 'before').baseOld, true);
  fs.rmSync(file);
  assert.deepEqual([states.load('ana').state, states.load('ana').rev, states.load('ana', 'before').baseOld], [null, null, false]);
  assert.deepEqual(ids(states.save('ana', { state: { workouts: [workout('m')] } }).state), ['m']);
});

test('the clean-up lets others in between, and people have their own limits', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { states, db } = store(t, { now: () => time });
  for (const user of ['ana', 'ben']) {
    let last = states.save(user, { state: {} });
    for (let i = 0; i < 150; i++) last = states.save(user, { base: last.rev, op: `${user}-${'0'.repeat(16)}${i}`, bodyHash: 'x', state: { targetW: i + 1 } });
  }
  assert.equal(db.prepare('SELECT count(DISTINCT user_id) AS n FROM state_displaced').get().n, 2);
  time += 31 * 86_400_000;
  let turns = 0, done = false;
  const swept = states.sweep().then(() => { done = true; });
  while (!done) { turns += 1; await new Promise(resolve => setImmediate(resolve)); }
  await swept;
  assert.ok(turns > 10);
  assert.deepEqual(['state_displaced', 'state_versions', 'state_ops'].map(name => db.prepare(`SELECT count(*) AS n FROM ${name}`).get().n), [0, 2, 0]);
});
