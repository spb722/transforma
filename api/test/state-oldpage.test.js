/* What a page from before docs/SYNC.md sent: whose is it, and is it kept? */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ids, noise, startServer, store, weight, workout } from './state-helpers.mjs';

const pages = (s, user) => s.displaced(user).filter(row => row.reason === 'old page');
/* What an old page sends, kept under the account of `cookie`. */
const tab = (s, state, cookie) => s.call('x', 'PUT', { state }, '/api/data', cookie);
const real = (id, exercise, d, w = 60) => workout(id, w, { d, entries: [{ id: exercise, sets: [{ w, r: 5, done: true }] }] });

describe('whose copy is it?', { concurrency: 6 }, () => {
  const hers = [real('x1', '0001', '2026-08-03'), real('x2', 'cx1', '2026-08-20')], customEx = [{ id: 'cx1', n: 'Sandbag carry' }];
  const USERS = { users: ['ana', 'ben', 'cleo'] };

  /* Kept under one account, with a version of another one. */
  test('its version proves whose it is: never into another profile', async t => {
    const s = await startServer(t);
    const ben = await s.save('ben', null, { workouts: [hers[0], workout('b')] });
    const { state } = await s.save('ana', null, { workouts: [workout('a')] });
    assert.equal((await tab(s, { workouts: hers, customEx, _rev: state._rev }, s.cookie('ben'))).status, 426);
    const [{ id }] = pages(s, 'ben');
    assert.match((await s.owner('list')).out, /^ben {2}ben .*sent by an old page, its version is of ana \(ana\); same workouts: ben \(ben\) 1; in no profile: 1$/m);
    assert.match((await s.owner('list', 'ben')).out, /its version is of ana/);
    for (const args of [[], ['--record', 'workouts:x1'], ['--owner', 'ben'], ['--owner', 'ben', '--record', 'workouts:x1'], ['--replace'], ['--owner', 'ben', '--replace'], ['--owner', 'nobody']]) {
      const { code, err } = await s.owner('restore', 'ben', id, ...args);
      assert.equal(code, 1, args.join(' '));
      if (!args.length) for (const shown of [/of ana \(ana\)/, /2026-08-03 to 2026-08-20/, /3\/4 sit-up/, /Sandbag carry/, /--owner ana$/m]) assert.match(err, shown);
    }
    for (const user of ['ana', 'ben']) assert.ok(!JSON.stringify(await s.get(user)).includes('"x2"'), 'never answered to a client');
    assert.equal((await s.get('ben', ben.rev)).rev, ben.rev);
    const { out } = await s.owner('restore', 'ben', id, '--owner', 'ana');
    assert.match(out, /put back: .*workouts:x2/);
    assert.doesNotMatch(out, /none of its workouts/);
    assert.ok(ids((await s.get('ana')).state).includes('x2'));
    assert.equal((await s.get('ben')).rev, ben.rev);
  });

  /* Everything else is a hint: shown, with numbers, and in nobody's way. */
  for (const [what, prepare, shown, suggested] of [
    ['two profiles have some of it', async s => { await s.save('ben', null, { workouts: [hers[0]] }); s.write('ana', { workouts: hers }); }, /same workouts: ana \(ana\) 2, ben \(ben\) 1; in no profile: 1/, false],
    ['only another account has some of it, and nobody has opened that profile yet', async s => { s.write('ana', { workouts: [hers[0], workout('a')] }); }, /same workouts: ana \(ana\) 1; in no profile: 2/, false],
    ['a session of a trainer', async s => { s.assign('ana', 'plan', 100); }, /same workouts: ana \(ana\) 1; in no profile: 2/, false],
    ['a session of a trainer whose result has not arrived', async s => { s.assign('ana', 'plan', 100, { state: 'started' }); }, /same workouts: ana \(ana\) 1; in no profile: 3/, false],
    ['a damaged profile counts with its last version', async s => { await s.save('ana', null, { workouts: hers }); s.write('ana', '{"half'); }, /same workouts: ana \(ana\) 2; in no profile: 1/, false],
    ['nobody has any of it', async () => {}, /same workouts: nobody; in no profile: 3/, false],
    ['only the account it is kept under has some of it', async s => { await s.save('ben', null, { workouts: [hers[0]] }); }, /same workouts: ben \(ben\) 1; in no profile: 2/, true]
  ]) {
    test(`hints: ${what}`, async t => {
      const s = await startServer(t, USERS);
      await prepare(s);
      await tab(s, { workouts: [...hers, workout('plan', 100, { assignedSessionId: 'plan' })], customEx }, s.cookie('ben'));
      const [{ id }] = pages(s, 'ben'), refused = await s.owner('restore', 'ben', id), before = await s.get('ben');
      assert.equal(refused.code, 1);
      for (const out of [refused.err, (await s.owner('list')).out, (await s.owner('list', 'ben')).out]) { assert.match(out, /owner not proven/); assert.match(out, shown); }
      for (const text of [/Kept under ben \(ben\)/, /2026-08-03 to 2026-09-01/, /3\/4 sit-up, Sandbag carry/]) assert.match(refused.err, text);
      assert.match(refused.err, suggested ? /--owner ben$/m : /--owner <person>$/m);
      assert.equal((await s.get('ben')).rev, before.rev);
      // Any person can be named, and nothing more is needed.
      const other = await s.owner('restore', 'ben', id, '--owner', 'cleo');
      assert.deepEqual([other.code, /none of its workouts .*cleo \(cleo\)/.test(other.out), /put back: .*workouts:x1/.test(other.out)], [0, true, true], other.out + other.err);
      const own = await s.owner('restore', 'ben', id, '--owner', 'ben');
      assert.deepEqual([own.code, /none of its workouts/.test(own.out)], [0, !shown.source.includes('ben')], own.err);
      for (const user of ['cleo', 'ben']) assert.ok(ids((await s.get(user)).state).includes('x2'));
    });
  }

  test('naming: one record, no person, a person who does not exist', async t => {
    const s = await startServer(t);
    await tab(s, { workouts: hers }, s.cookie('ben'));
    const [{ id }] = pages(s, 'ben');
    assert.match((await s.owner('restore', 'ben', id, '--owner')).err, /--owner needs/);
    assert.match((await s.owner('restore', 'ben', id, '--owner', 'nobody')).err, /no person with the ID nobody/);
    assert.match((await s.owner('restore', 'ben', id, '--owner', 'ben', '--record', 'workouts:x1')).out, /put back: workouts:x1/);
    assert.deepEqual(ids((await s.get('ben')).state), ['x1']);
    // Other copies need no name, and take none.
    await s.save('ben', (await s.get('ben')).rev, { workouts: [workout('b')] });
    const n = s.displaced('ben').at(-1).id;
    assert.match((await s.owner('restore', 'ben', n, '--owner', 'ben')).err, /only for a copy of an old page/);
    assert.equal((await s.owner('restore', 'ben', n)).code, 0);
  });

  test('the store refuses by itself as well', t => {
    const { states } = store(t);
    const { state } = states.save('ana', { state: { workouts: [workout('a')] } });
    states.keepOldPage('ana', 'laptop', { ...state, workouts: [workout('a'), workout('p')] });
    const [{ id }] = states.listDisplaced('ana');
    for (const options of [undefined, {}, { record: 'workouts:p' }]) assert.throws(() => states.restore('ana', id, options), { code: 'OWNER_NOT_PROVEN' });
    assert.throws(() => states.restore('ana', id, { owner: 'ben' }), { code: 'OTHER_ACCOUNT' });
    assert.deepEqual(ids(states.load('ana').state), ['a']);
  });

  test('the version of an account that is not known here: only shown or purged', async t => {
    const s = await startServer(t);
    await tab(s, { workouts: hers, _rev: `${'x'.repeat(22)}.${'y'.repeat(8)}` }, s.cookie('ben'));
    const [{ id }] = pages(s, 'ben');
    assert.match((await s.owner('restore', 'ben', id)).err, /an account that is not known here/);
    assert.equal((await s.owner('restore', 'ben', id, '--owner', 'ben')).code, 1);
    assert.equal((await s.get('ben')).state, null);
  });

  /* Kept under Ben: something of nobody, something Ana also has, something only Ana has, and Ben's own. */
  async function several(t, all) {
    const s = await startServer(t, USERS);
    const ana = await s.save('ana', null, { workouts: [workout('a'), workout('both'), workout('a2')] });
    const ben = await s.save('ben', null, { workouts: [workout('b'), workout('both')] });
    const copies = { nobody: { workouts: [workout('b'), workout('new')] }, both: { workouts: [workout('both')], targetW: 1 }, hers: { workouts: [workout('a')] },
      own: { workouts: [workout('b')], targetW: 2 }, version: { workouts: [workout('v')], _rev: ben.state._rev }, herVersion: { workouts: [workout('w')], _rev: ana.state._rev }, plain: { targetW: 3 } };
    let n = 0;
    for (const copy of Object.values(copies)) await tab(s, copy, s.cookie('ben', n++));
    const names = new Map(pages(s, 'ben').map((row, i) => [row.id, Object.keys(copies)[i]]));
    if (all) for (const user of ['ana', 'ben']) await s.disable(user);
    return { s, left: () => pages(s, 'ben').map(row => names.get(row.id)), listed: text => [...text.matchAll(/^ben (\d+) /gm)].map(([, id]) => names.get(+id)), args: all ? ['--all'] : [] };
  }
  for (const all of [false, true]) {
    const how = all ? ' --all' : '';
    test(`purge${how} stops at copies whose owner is not certain`, async t => {
      const { s, left, listed, args } = await several(t, all), before = left(), rows = () => s.sql(db => db.prepare("SELECT count(*) FROM state_displaced WHERE user_id='ben'").pluck().get());
      s.sql(db => db.prepare("INSERT INTO state_displaced (user_id,at,reason,hash,size,body) SELECT 'ben',1,'changed','h',1,body FROM state_displaced LIMIT 1").run());
      const stopped = await s.owner('purge', 'ben', ...args);
      assert.equal(stopped.code, 1);
      assert.deepEqual(listed(stopped.err).sort(), ['both', 'herVersion', 'nobody', 'plain']);   // Ana has all of "hers"
      assert.match(stopped.err, /^Nothing was deleted/);
      assert.match(stopped.err, all ? /purge ben --all --old-pages$/m : /purge ben --old-pages$/m);
      assert.deepEqual([left(), rows(), fs.existsSync(s.file('ben'))], [before, before.length + 1, true]);
      const done = await s.owner('purge', 'ben', ...args, '--old-pages');
      assert.deepEqual([done.code, rows()], [0, 0], done.err);
      assert.match(done.out, /4 copies of old pages/);
      assert.equal(fs.existsSync(s.file('ben')), !all);
    });

    test(`purge${how} stops at copies under other accounts that match only this person`, async t => {
      const { s, left, listed, args } = await several(t, all), before = left();
      const stopped = await s.owner('purge', 'ana', ...args);
      assert.deepEqual([stopped.code, listed(stopped.err), left()], [1, ['hers'], before]);
      const done = await s.owner('purge', 'ana', ...args, '--old-pages');
      assert.deepEqual([done.code, left()], [0, ['nobody', 'both', 'own', 'version', 'plain']], done.err);
      assert.match(done.out, /3 copies of old pages .*stay/);  // nobody, both, plain: could hold something of hers
      assert.equal(fs.existsSync(s.file('ana')), !all);
    });
  }

  test('a purge without doubt needs no extra option, and one can be finished by restoring', async t => {
    const s = await startServer(t);
    const { state } = await s.save('ana', null, { workouts: [workout('a')] });
    await s.old('ana', { ...state, workouts: [workout('p')] });
    await s.old('ana', { workouts: [workout('a')], targetW: 60 });
    assert.equal((await s.owner('purge', 'ana')).code, 0);
    assert.equal(pages(s, 'ana').length, 0);
    await s.old('ana', { workouts: [workout('q')] });
    assert.equal((await s.owner('purge', 'ana')).code, 1);
    assert.equal((await s.owner('restore', 'ana', pages(s, 'ana')[0].id, '--owner', 'ana')).code, 0);
    assert.equal((await s.owner('purge', 'ana')).code, 0);
    assert.equal(pages(s, 'ana').length, 0);
  });

  for (const all of [false, true]) {
    test(`purge${all ? ' --all' : ''}: a copy that is completely in a profile that stays does not stop it`, async t => {
      const s = await startServer(t), args = all ? ['--all'] : [];
      await s.save('ben', null, { workouts: [workout('b')], targetW: 90, unit: 'lb' });
      await s.save('ana', null, { workouts: [workout('a')], restSec: 45 });
      await tab(s, { workouts: hers, targetW: 60 }, s.cookie('ben'));
      const [{ id }] = pages(s, 'ben');
      if (all) await s.disable('ben');
      assert.equal((await s.owner('purge', 'ben', ...args)).code, 1);
      assert.equal((await s.owner('restore', 'ben', id, '--owner', 'ana', '--record', 'workouts:x1')).code, 0);
      assert.equal((await s.owner('purge', 'ben', ...args)).code, 1);     // only one of two
      assert.equal((await s.owner('restore', 'ben', id, '--owner', 'ana')).code, 0);
      const { state } = await s.get('ana');
      await s.save('ana', state._rev, { ...state, workouts: state.workouts.map(w => (w.id === 'x2' ? real('x2', 'cx1', '2026-08-20', 99) : w)) });
      assert.equal((await s.owner('purge', 'ben', ...args)).code, 1);     // not what the copy has
      await s.save('ana', (await s.get('ana')).rev, state);
      const done = await s.owner('purge', 'ben', ...args);
      assert.deepEqual([done.code, pages(s, 'ben').length], [0, 0], done.err);
      assert.deepEqual(ids((await s.get('ana')).state), ['a', 'x1', 'x2']);
    });
  }

  test('what only the deleted profile has completely still stops purge --all', async t => {
    const s = await startServer(t);
    await s.save('ana', null, { workouts: [workout('both')] });
    await tab(s, { workouts: [workout('both')], targetW: 1 }, s.cookie('ben'));
    await s.save('ben', null, { workouts: [workout('both')], targetW: 1 });
    await s.disable('ben');
    assert.equal((await s.owner('purge', 'ben', '--all')).code, 1);
    assert.equal((await s.owner('purge', 'ben')).code, 0);                // that profile stays
  });

  test('a copy that cannot be read stops neither the list nor a purge', async t => {
    const s = await startServer(t);
    await s.old('ana', { workouts: hers });
    s.sql(db => db.prepare("UPDATE state_displaced SET body=x'00'").run());
    assert.match((await s.owner('list')).out, /cannot be read/);
    assert.equal((await s.owner('purge', 'ana')).code, 1);
    assert.equal((await s.owner('purge', 'ana', '--old-pages')).code, 0);
    assert.equal(pages(s, 'ana').length, 0);
    assert.equal((await s.owner('list', 'ana', '--old-pages')).code, 1);
  });
});

describe('kept until a newer one has all of it', { concurrency: 6 }, () => {
  const x = workout('x'), y = workout('y'), state = (...workouts) => ({ workouts });

  test('two old tabs of one browser, in any order', async t => {
    const s = await startServer(t), kept = () => pages(s, 'ana').map(row => [row.id, ids(row.state).join()]);
    await s.save('ana', null, { workouts: [workout('a')] });
    await s.old('ana', state(x));
    await s.old('ana', state(y));
    const [[first], [second]] = kept();
    assert.deepEqual(kept(), [[first, 'x'], [second, 'y']]);
    await s.old('ana', state(x));                             // again: the same copy, the same ID
    assert.deepEqual(kept(), [[first, 'x'], [second, 'y']]);
    await s.old('ana', state(x, y));
    const [[both]] = kept();
    assert.ok(both > second);
    for (const late of [state(x), state(y), state(x, y)]) await s.old('ana', late);
    assert.deepEqual(kept(), [[both, 'x,y']]);
  });

  test('the same IDs are not the same contents, and another browser is another matter', async t => {
    const s = await startServer(t);
    const kept = () => pages(s, 'ana').map(row => row.state);
    await s.old('ana', state(x));
    await s.old('ana', state(workout('x', 65), y));
    assert.deepEqual(kept().map(copy => weight(copy, 'x')), [60, 65]);
    await tab(s, { ...state(workout('x', 65), y), targetW: 5 }, s.cookie('ana', 1));
    assert.equal(kept().length, 3);
    await s.old('ana', { ...state(x), restSec: 45 });         // has all of the first one, not of the second
    assert.deepEqual(kept().map(copy => [weight(copy, 'x'), copy.restSec ?? copy.targetW]), [[65, undefined], [65, 5], [60, 45]]);
  });

  test('the order of routines counts, in a copy and in the profile', async t => {
    const s = await startServer(t), routine = id => ({ id, name: id, ex: [] });
    const order = () => pages(s, 'ana').map(row => row.state.routines.map(r => r.id).join(''));
    const send = text => s.old('ana', { routines: [...text].map(routine) });
    await s.save('ana', null, { routines: [...'ab'].map(routine) });
    await send('ab');
    await send('b');
    assert.deepEqual(order(), []);
    await send('ba');
    await send('ab');
    assert.deepEqual(order(), ['ba']);
    await send('abx');
    await send('bxa');                                        // has all of "ba" in its order
    assert.deepEqual(order(), ['abx', 'bxa']);
    for (const text of ['bx', 'xa', 'ba']) await send(text);
    assert.deepEqual(order(), ['abx', 'bxa']);
    await send('xba');
    assert.deepEqual(order(), ['abx', 'bxa', 'xba']);
  });

  test('a copy with a version of another account replaces none, and is replaced by none', async t => {
    const s = await startServer(t);
    const { state: ana } = await s.save('ana', null, { workouts: [workout('a')] });
    await tab(s, { ...ana, workouts: [x] }, s.cookie('ben'));
    await tab(s, state(x, y), s.cookie('ben'));
    await tab(s, { ...ana, workouts: [y] }, s.cookie('ben'));
    assert.deepEqual(pages(s, 'ben').map(row => ids(row.state).join()), ['x', 'x,y', 'y']);
  });

  test('no room left for a person: 507, and nothing is dropped', async t => {
    let time = Date.UTC(2026, 0, 1);
    const { states } = store(t, { now: () => time, limits: { oldPageBytes: 60_000 } });
    const page = (i, more) => ({ workouts: [workout(`y${i}`, 60, { note: noise(20_000) })], ...more });
    const first = page(0), rows = user => states.listDisplaced(user).map(row => row.id);
    states.keepOldPage('ana', 'laptop', first);
    states.keepOldPage('ana', 'laptop', page(1));
    const before = rows('ana');
    for (const session of ['laptop', 'phone']) assert.throws(() => { for (let i = 2; i < 9; i++) states.keepOldPage('ana', session, page(i)); }, { status: 507, code: 'DISK_FULL' });
    const full = rows('ana');
    assert.ok(before.every(id => full.includes(id)));
    states.keepOldPage('ben', 'laptop', page(1));             // others have their own room
    states.keepOldPage('ana', 'laptop', first);               // it is here already
    states.keepOldPage('ana', 'laptop', { ...first, targetW: 60 });   // takes the place of that one
    assert.equal(rows('ana').length, full.length);
    time += 30 * 86_400_000 + 1;
    await states.sweep();
    states.keepOldPage('ana', 'laptop', page(9));
    assert.equal(rows('ana').length, 1);
  });

  test('other sets for a session of the trainer are kept; a running workout is not', async t => {
    const s = await startServer(t), squat = w => ({ entries: [{ id: 'squat', sets: [{ w, r: 5, done: true }] }], assignedSessionId: 'plan' });
    s.assign('ana', 'plan', 100);
    const { state: loaded } = await s.get('ana');
    await s.old('ana', loaded);
    await s.old('ana', { ...loaded, active: { id: 'running', entries: [{ id: 'bench', sets: [{ w: 77, r: 5, done: true }] }] } });
    assert.equal(pages(s, 'ana').length, 0);
    assert.equal((await s.old('ana', state(workout('plan', 95, squat(95))))).status, 426);
    assert.deepEqual(pages(s, 'ana').map(row => weight(row.state, 'plan')), [95]);
    assert.equal(weight((await s.get('ana')).state, 'plan'), 100);
  });
});
