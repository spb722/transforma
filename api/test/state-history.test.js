/* The owner's command, run as its own process beside a running server. */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import Database from 'better-sqlite3';
import { API, device, ids, newOp, startServer, weight, workout } from './state-helpers.mjs';
import { DEF } from '../state/state.js';

const newest = (s, user = 'ana') => s.displaced(user).at(-1).id;

describe('the owner’s command', { concurrency: 6 }, () => {
  test('lists, shows and puts back a deleted workout; the phone gets it', async t => {
    const s = await startServer(t);
    assert.equal((await s.owner('list', 'ana')).out.trim(), 'nothing is kept');
    const first = await s.save('ana', null, { workouts: [workout('a'), workout('b', 61.5)] });
    const second = await s.save('ana', first.rev, { workouts: [workout('a')] });
    assert.match((await s.owner('list')).out, /^ana {2}ana {2}1 copies/);
    assert.match((await s.owner('list', 'ana')).out, /1 workout .*replaced or deleted by a save/);
    assert.equal(JSON.parse((await s.owner('show', 'ana', newest(s))).out).workouts[0].entries[0].sets[0].w, 61.5);
    assert.match((await s.owner('restore', 'ana', newest(s))).out, /put back: workouts:b/);
    const phone = await s.save('ana', second.rev, { ...second.state, workouts: [...second.state.workouts, workout('c')] });
    assert.deepEqual(ids(phone.state), ['a', 'b', 'c']);
    assert.match((await s.owner('restore', 'ana', newest(s))).out, /nothing was missing/);
  });

  test('the tests beside it go on while the command runs', async t => {
    const s = await startServer(t);
    let others = false;
    setImmediate(() => { others = true; });
    assert.equal((await s.owner('list', 'ana')).out.trim(), 'nothing is kept');
    assert.ok(others);
  });

  test('puts back one record over the present one, in the unit of today', async t => {
    const s = await startServer(t);
    const first = await s.save('ana', null, { unit: 'kg', workouts: [workout('a', 100)], targetW: 70, week: { 1: 'x', 2: 'y' }, routines: [{ id: 'x', ex: [] }, { id: 'y', ex: [] }] });
    const second = await s.save('ana', first.rev, { ...first.state, unit: 'lb', workouts: [workout('a', 200)], exWeights: {}, targetW: 160, week: { 1: 'y', 2: 'y' } });
    const n = newest(s), left = await s.owner('restore', 'ana', n);
    assert.match(left.out, /nothing was missing\ndifferent now, left as it is: .*workouts:a/);
    assert.equal((await s.get('ana')).rev, second.rev);
    assert.match((await s.owner('restore', 'ana', n, '--record', 'workouts:a')).out, /put back: workouts:a/);
    assert.match((await s.owner('restore', 'ana', n, '--record', 'settings:targetW')).out, /put back/);
    assert.match((await s.owner('restore', 'ana', n, '--record', 'week:1')).out, /put back/);
    const { state } = await s.get('ana');
    assert.equal(state.unit, 'lb');
    assert.ok(Math.abs(weight(state, 'a') - 220.462) < 0.01);
    assert.ok(Math.abs(state.targetW - 154.324) < 0.01);
    assert.deepEqual(state.week, { 1: 'x', 2: 'y' });
    assert.ok(s.displaced('ana').some(row => row.state.workouts && weight(row.state, 'a') === 200));
    // A phone that had not changed it takes it over.
    assert.ok(Math.abs(weight((await s.save('ana', second.rev, second.state)).state, 'a') - 220.462) < 0.01);
    assert.equal((await s.owner('restore', 'ana', n, '--record', 'workouts:nothing')).code, 1);
  });

  test('keeps and puts back a ready-made plan as one thing', async t => {
    const s = await startServer(t), plan = id => ({ id, name: id, routines: { a: `${id}-a` }, before: {} });
    const first = await s.save('ana', null, { program: plan('one'), week: { 1: 'one-a' }, routines: [{ id: 'one-a', ex: [] }] });
    const second = await s.save('ana', first.rev, { ...first.state, program: plan('two'), week: { 2: 'two-a' }, routines: [{ id: 'two-a', ex: [] }] });
    assert.deepEqual(second.state.program, plan('two'));
    const n = newest(s);
    assert.deepEqual(s.displaced('ana').at(-1).state.program, plan('one'));
    assert.match((await s.owner('restore', 'ana', n, '--record', 'settings:program')).out, /put back: settings:program/);
    assert.deepEqual((await s.get('ana')).state.program, plan('one'));
  });

  test('undoes a reset, exactly, and only a whole copy can do that', async t => {
    const s = await startServer(t);
    const first = await s.save('ana', null, { restSec: 45, workouts: [workout('a')] });
    const part = await s.save('ana', first.rev, { ...first.state, workouts: [workout('a'), workout('b')], restSec: 50 });
    assert.match((await s.owner('restore', 'ana', newest(s), '--replace')).err, /only a copy of the whole profile/);
    const reset = await s.save('ana', part.rev, DEF, { replace: true });
    await s.save('ana', reset.rev, { ...reset.state, workouts: [workout('later')] });
    const whole = s.displaced('ana').find(row => row.reason === 'replaced').id;
    assert.match((await s.owner('restore', 'ana', whole)).out, /put back: workouts:a, workouts:b/);
    assert.deepEqual(ids((await s.get('ana')).state), ['a', 'b', 'later']);
    assert.match((await s.owner('restore', 'ana', whole, '--replace')).out, /put back: everything/);
    const { state } = await s.get('ana');
    assert.deepEqual([ids(state), state.restSec], [['a', 'b'], 50]);
    assert.ok(ids(s.displaced('ana').at(-1).state).includes('later'));
  });

  test('puts back what only an old page had, and leaves results of a trainer alone', async t => {
    const s = await startServer(t);
    const first = await s.save('ana', null, { workouts: [workout('a', 60)] });
    await s.old('ana', { workouts: [workout('a', 65), workout('p'), workout('plan', 70)], restSec: 45 });
    s.assign('ana', 'plan', 100);
    assert.match((await s.owner('list', 'ana')).out, /3 workouts .*sent by an old page, owner not proven; same workouts: ana \(ana\) 2; in no profile: 1$/m);
    assert.match((await s.owner('list')).out, /^ana {2}ana {2}20\d\d-\d\d-\d\d \d\d:\d\d {2}3 workouts {2}sent by an old page, owner not proven; same workouts: ana \(ana\) 2; in no profile: 1$/m);
    const { out } = await s.owner('restore', 'ana', newest(s), '--owner', 'ana');
    assert.match(out, /put back: .*workouts:p/);
    assert.match(out, /left as it is: .*workouts:a/);
    const { state } = await s.get('ana', first.rev);
    assert.deepEqual([ids(state), weight(state, 'a'), state.restSec], [['a', 'p', 'plan'], 60, 45]);
    assert.equal(state.workouts.find(w => w.id === 'plan').entries[0].sets[0].w, 100);
    assert.match((await s.owner('restore', 'ana', newest(s), '--owner', 'ana', '--replace')).err, /only a copy of the whole profile/);
  });

  test('a restored copy brings back no withdrawn consent, and no result of a trainer', async t => {
    const s = await startServer(t);
    const coach = { cadence: 'weekly', consent: { agreedAt: new Date().toISOString() } };
    const first = await s.save('ana', null, { coach, workouts: [workout('a'), workout('plan', 70)] });
    await s.save('ana', first.rev, { coach, workouts: [] }, { replace: true });
    s.assign('ana', 'plan', 100);
    // As if the clearing of copies had failed: the time alone must be enough.
    const kept = s.sql(db => db.prepare('SELECT coach FROM state_displaced').get().coach);
    await s.call('ana', 'POST', {}, '/api/coach/forget');
    const n = s.displaced('ana').find(row => row.reason === 'replaced').id;
    s.sql(db => db.prepare('UPDATE state_displaced SET coach=? WHERE id=?').run(kept, n));
    await s.owner('restore', 'ana', n, '--replace');
    const { state } = await s.get('ana');
    assert.equal(state.coach.consent, null);
    assert.deepEqual(ids(state), ['a', 'plan']);
    assert.equal(state.workouts.find(w => w.id === 'plan').entries[0].sets[0].w, 100);
    assert.match((await s.owner('restore', 'ana', n, '--record', 'workouts:plan')).err, /result for a trainer/);
  });

  test('a restore keeps a newer consent, and one that brings none is no withdrawal', async t => {
    const s = await startServer(t), coach = at => ({ cadence: 'weekly', consent: { agreedAt: new Date(at).toISOString() } });
    const first = await s.save('ana', null, { coach: coach(Date.now() - 5000), workouts: [workout('a')] });
    await s.save('ana', first.rev, { ...DEF, workouts: [workout('b')] }, { replace: true });
    const now = await s.get('ana');
    const on = await s.save('ana', now.rev, { ...now.state, coach: coach(Date.now() + 1000) });
    const whole = s.displaced('ana').find(row => row.reason === 'replaced');
    assert.equal(whole.coach, null);
    await s.owner('restore', 'ana', whole.id, '--replace');
    const { state } = await s.get('ana');
    assert.deepEqual([ids(state), state.coach], [['a'], on.state.coach]);
  });

  test('purge deletes the copies of one person, also from the files on disk', async t => {
    const s = await startServer(t);
    // A coach column is not compressed away: look for the bytes of the stored copy itself.
    for (const user of ['ana', 'ben']) {
      const first = await s.save(user, null, { workouts: [workout(`secret-${user}`), workout('a')] });
      await s.save(user, first.rev, { workouts: [workout('a')] });
    }
    const [blob, other] = ['ana', 'ben'].map(user => s.displaced(user)[0].body);
    const onDisk = bytes => fs.readdirSync(s.dir).filter(f => f.startsWith('coaching.sqlite')).some(f => fs.readFileSync(path.join(s.dir, f)).includes(bytes));
    assert.ok(onDisk(blob));
    assert.match((await s.owner('purge', 'ana')).out, /All copies are deleted/);
    assert.ok(!onDisk(blob));
    assert.ok(onDisk(other));
    assert.equal(s.versions('ana').length, 1);
    assert.deepEqual(ids((await s.get('ana')).state), ['a']);
    await s.disable('ana');
    assert.equal((await s.owner('purge', 'ana', '--all')).code, 0);
    assert.equal(s.versions('ana').length, 0);
    await s.disable('ana', false);
    assert.equal(fs.existsSync(s.file('ana')), false);
    const empty = await s.get('ana');
    assert.deepEqual([empty.state, empty.rev], [null, null]);
    assert.equal(s.versions('ana').length, 0);
    assert.equal(s.displaced('ben').length, 1);
    assert.ok((await s.save('ana', null, { workouts: [workout('n')] })).rev);
  });

  test('deleting a profile needs a disabled account, and then a signed-in device cannot bring it back', async t => {
    const s = await startServer(t), phone = device(s, 'ana');
    phone.edit(state => { state.workouts = [workout('a')]; });
    await phone.save();
    const before = fs.readFileSync(s.file('ana'), 'utf8');
    const refused = await s.owner('purge', 'ana', '--all');
    assert.deepEqual([refused.code, refused.out], [1, '']);
    assert.match(refused.err, /disable the account first/i);
    assert.equal(fs.readFileSync(s.file('ana'), 'utf8'), before);
    assert.equal((await s.get('ana', phone.disk.base)).baseKnown, true);

    // Its upload began before the account was disabled, and ends after the purge.
    const slow = ['/api/data/merge', '/api/data'].map(route => {
      const body = JSON.stringify(route.endsWith('merge') ? { op: newOp(), owner: 'ana', base: phone.disk.base, state: phone.disk.now } : { state: phone.disk.now });
      let finish;
      const answer = new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: s.port, path: route, method: 'PUT', headers: { cookie: s.cookie('ana') } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
        req.on('error', reject);
        req.write(body.slice(0, 50));
        finish = () => req.end(body.slice(50));
      });
      return { answer, finish };
    });
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal((await s.disable('ana')).disabled, true);
    const done = await s.owner('purge', 'ana', '--all');
    assert.equal(done.code, 0, done.err);
    assert.match(done.out, /enabled again/);
    for (const { finish } of slow) finish();
    assert.deepEqual(await Promise.all(slow.map(({ answer }) => answer)), [401, 401]);
    phone.edit(state => { state.workouts.push(workout('b')); });
    assert.equal((await phone.save()).status, 401);
    assert.equal((await s.old('ana', phone.disk.now)).status, 401);
    assert.equal((await s.get('ana')).status, 401);
    assert.equal((await s.call('ana', 'POST', {}, '/api/coach/forget')).status, 401);
    assert.equal(fs.existsSync(s.file('ana')), false);
    assert.deepEqual([s.versions('ana').length, s.displaced('ana').length], [0, 0]);

    // Enabled again: the device brings its own copy, as docs/SYNC.md says.
    await s.disable('ana', false);
    assert.equal((await phone.save()).status, 200);
    assert.deepEqual(ids(s.read('ana')), ['a', 'b']);
  });

  test('list and purge unpack no copy, and show only its own', async t => {
    const s = await startServer(t);
    let last = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
    for (let i = 0; i < 3; i++) last = await s.save('ana', last.rev, { ...last.state, workouts: [workout('a', 70 + i)] });
    const n = newest(s);
    s.sql(db => { db.prepare("UPDATE state_displaced SET body=x'00' WHERE id<>?").run(n); db.prepare("UPDATE state_versions SET body=x'00' WHERE rev<>?").run(last.rev); });
    const { code, out } = await s.owner('list', 'ana');
    assert.equal(code, 0);
    assert.equal(out.trim().split('\n').length, 3);
    assert.match(out, /2 workouts/);
    assert.equal(JSON.parse((await s.owner('show', 'ana', n)).out).workouts.length, 1);
    assert.equal((await s.owner('purge', 'ana')).code, 0);
    assert.equal((await s.owner('list', 'ana')).out.trim(), 'nothing is kept');
  });

  test('a left-over temporary file goes at the next access and with a purge', async t => {
    const s = await startServer(t), temp = `${s.file('ana')}.tmp`;
    const { rev } = await s.save('ana', null, { workouts: [workout('a')] });
    fs.writeFileSync(temp, 'half');
    await s.get('ana');
    assert.equal(fs.existsSync(temp), false);
    fs.writeFileSync(temp, 'half');
    await s.owner('purge', 'ana');
    assert.equal(fs.existsSync(temp), false);
    await s.disable('ana');
    fs.writeFileSync(temp, 'half');
    await s.owner('purge', 'ana', '--all');
    assert.equal(fs.existsSync(temp), false);
    assert.ok(rev);
  });

  test('says when deleted data may still be in the log of the database', async t => {
    const s = await startServer(t);
    await s.save('ana', null, { workouts: [workout('a')] });
    assert.doesNotMatch((await s.owner('purge', 'ana')).out, /log of the database/);
    await s.old('ana', { workouts: [workout('a')], targetW: 60 });
    const reader = new Database(path.join(s.dir, 'coaching.sqlite'));
    reader.exec('BEGIN; SELECT * FROM state_files');
    const busy = await s.owner('purge', 'ana');
    assert.equal(busy.code, 0);
    assert.match(busy.out, /may still be in the log of the database/);
    await s.call('ana', 'POST', {}, '/api/coach/forget');
    assert.match(s.log, /log of the database/);
    reader.exec('COMMIT');
    reader.close();
    assert.doesNotMatch((await s.owner('purge', 'ana')).out, /log of the database/);
  });

  test('a restore that would be too large changes nothing and says what to do', async t => {
    const s = await startServer(t), note = c => ({ note: c.repeat(3_000_000) });
    const first = await s.save('ana', null, { workouts: [workout('big', 60, note('x')), workout('small')] });
    const second = await s.save('ana', first.rev, { ...first.state, workouts: [workout('new', 60, note('y'))] });
    const n = newest(s), refused = await s.owner('restore', 'ana', n);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /too large.*nothing was changed[^]*--record/i);
    assert.equal((await s.get('ana')).rev, second.rev);
    assert.equal(s.displaced('ana').length, 1);
    assert.match((await s.owner('restore', 'ana', n, '--record', 'workouts:small')).out, /put back: workouts:small/);

    const many = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: `r${from + i}`, ex: [] }));
    const all = await s.save('ben', null, { routines: many(0, 15_000) });
    await s.save('ben', all.rev, { ...all.state, routines: many(15_000, 30_000) });
    assert.match((await s.owner('restore', 'ben', newest(s, 'ben'))).err, /over 20000 entries.*nothing was changed/i);
  });

  test('also works through a symbolic link', async t => {
    const s = await startServer(t), link = path.join(s.dir, 'link');
    fs.symlinkSync(API, link);
    await s.save('ana', null, { workouts: [workout('a')] });
    const run = (...args) => spawnSync(process.execPath, [path.join(link, 'state/history.js'), ...args], { env: { PATH: process.env.PATH, DATA_DIR: s.dir }, encoding: 'utf8' });
    assert.deepEqual([run('list', 'ana').stdout.trim(), run('list', 'nobody').status], ['nothing is kept', 1]);
  });

  test('refuses what it does not understand, and waits its turn', async t => {
    const s = await startServer(t);
    await s.save('ana', null, { workouts: [workout('a')] });
    for (const args of [[], ['nonsense'], ['show', 'ana'], ['restore', 'ana', 'x'], ['list', 'nobody'], ['purge', 'ana', '--al'], ['list', 'ana', '--all'], ['restore', 'ana', '1', '--record'], ['show', 'ana', '99']]) {
      const { code, err } = await s.owner(...args);
      assert.equal(code, 1, args.join(' '));
      assert.ok(err.length && !err.includes('    at '), err);
    }
    const other = new Database(path.join(s.dir, 'state-lock.sqlite'));
    other.exec('BEGIN IMMEDIATE');
    assert.match((await s.owner('purge', 'ana')).err, /being changed/);
    other.close();
    assert.equal((await s.owner('purge', 'ana')).code, 0);
  });
});
