/* Every sequence of docs/SYNC.md, against the real server process on throwaway data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import Database from 'better-sqlite3';
import { DEF } from '../state/state.js';
import { API, device, ids, newOp, startServer, unzip, weight, workout } from './state-helpers.mjs';

const kept = (server, user, id) => server.displaced(user).flatMap(row => row.state.workouts || []).filter(w => w.id === id).map(w => w.entries[0].sets[0].w);

/* ---------- shapes ---------- */
test('an empty profile, the first save, and what a load answers', async t => {
  const s = await startServer(t);
  assert.deepEqual(Object.fromEntries(Object.entries(await s.get('ana')).filter(([k]) => k !== 'headers')), { status: 200, state: null, rev: null, owner: 'ana', baseKnown: false, baseOld: false });
  const saved = await s.save('ana', null, { unit: 'lb', restSec: 45, workouts: [workout('a')], active: { id: 'now' }, _ts: 5 });
  assert.equal(saved.status, 200);
  assert.equal(saved.owner, 'ana');
  assert.equal(saved.ts, 5);
  assert.deepEqual(saved.clashes, []);
  assert.equal(saved.moreClashes, 0);
  assert.ok(!('repeat' in saved));
  assert.equal(saved.state._rev, saved.rev);
  assert.ok(!('active' in saved.state));
  assert.equal(saved.state.unit, 'lb');
  assert.equal(saved.state.restSec, 45);
  const loaded = await s.get('ana');
  assert.equal(loaded.rev, saved.rev);
  assert.deepEqual(loaded.state, saved.state);
  assert.ok(!('_rev' in s.read('ana')));
  assert.ok(!('active' in s.read('ana')));
  assert.equal((await s.call(null)).status, 401);
  assert.equal((await s.call(null, 'PUT', {})).status, 401);
});

test('an incomplete save is refused, and so is a new one on the old address', async t => {
  const s = await startServer(t);
  const good = { op: newOp(), owner: 'ana', base: null, state: { workouts: [] } };
  for (const [name, value] of [['op', undefined], ['op', 'short'], ['op', 'x'.repeat(65)], ['op', 'has spaces in the middle'], ['op', 5], ['owner', undefined], ['owner', 5],
    ['base', undefined], ['base', 5], ['base', {}], ['replace', 'yes'], ['state', undefined], ['state', null], ['state', []], ['state', 'x'],
    ['state', { workouts: {} }], ['state', { workouts: 'x' }], ['state', { week: [] }], ['state', { dayPlan: 'x' }], ['state', { exWeights: 5 }],
    ['state', { bodyweight: Array(20_001).fill({}) }], ['state', { dayPlan: Object.fromEntries(Array.from({ length: 20_001 }, (_, i) => [i, 'rest'])) }]]) {
    const answer = await s.merge('ana', { ...good, [name]: value });
    assert.equal(answer.status, 422, `${name}: ${JSON.stringify(value)?.slice(0, 40)}`);
    assert.equal(answer.code, 'INVALID');
  }
  assert.equal((await s.merge('ana', '{"op":')).status, 422);
  assert.equal((await s.merge('ana', '[]')).status, 422);
  assert.equal((await s.merge('ana', 'null')).status, 422);
  for (const field of ['op', 'owner', 'base', 'replace']) {
    const answer = await s.call('ana', 'PUT', { state: { workouts: [] }, [field]: null });
    assert.deepEqual([answer.status, answer.code], [422, 'INVALID'], field);
  }
  assert.equal((await s.call('ana', 'PUT', { state: null })).status, 422);
  assert.equal((await s.call(null, 'PUT', good, '/api/data/merge')).status, 401);
  assert.equal(fs.existsSync(s.file('ana')), false);
  assert.equal((await s.merge('ana', good)).status, 200);
});

/* ---------- merging ---------- */
test('an old copy erases nothing, and a deletion counts only with its base', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
  const second = await s.save('ana', first.rev, { workouts: [workout('a'), workout('b'), workout('c')] });
  // From the first version: b was deleted there, c never seen.
  const third = await s.save('ana', first.rev, { workouts: [workout('a'), workout('d')] });
  assert.deepEqual(ids(third.state), ['a', 'c', 'd']);
  assert.notEqual(third.rev, second.rev);
  assert.deepEqual(kept(s, 'ana', 'b'), [60]);
  // No base, or one nobody knows: b is back, nothing is deleted.
  for (const base of [null, `${'x'.repeat(22)}.${first.rev.split('.')[1]}`, 'nonsense']) {
    assert.deepEqual(ids((await s.save('ana', base, { workouts: [workout('b')] })).state), ['a', 'b', 'c', 'd']);
  }
});

test('both sides changed one record: the later edit stays, the other is kept and listed', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a', 60)] });
  await s.save('ana', first.rev, { workouts: [workout('a', 70, { edited: 200 })] });
  const lost = await s.save('ana', first.rev, { workouts: [workout('a', 65, { edited: 100 })] });
  assert.equal(weight(lost.state, 'a'), 70);
  assert.deepEqual(lost.clashes.map(c => [c.list, c.id, c.kept.entries[0].sets[0].w, c.other.entries[0].sets[0].w]), [['workouts', 'a', 70, 65]]);
  assert.deepEqual(kept(s, 'ana', 'a').sort(), [60, 65]);      // also although the state did not change
  const won = await s.save('ana', first.rev, { workouts: [workout('a', 75, { edited: 300 })] });
  assert.equal(weight(won.state, 'a'), 75);
  assert.deepEqual(kept(s, 'ana', 'a').sort(), [60, 65, 70]);
});

test('clashes of every kind are recoverable, and a long list is cut', async t => {
  const s = await startServer(t);
  const start = { week: { 1: 'x' }, dayPlan: { '2026-09-01': 'x' }, targetW: 70, reminder: { on: true, time: '08:00' }, routines: ['x', 'y', 'z'].map(id => ({ id, ex: [] })), customEx: [{ id: 'c', n: 1 }], bodyweight: [{ d: '2026-09-01', w: 70 }], coach: { cadence: 'off', consent: { agreedAt: '2026-01-01T00:00:00Z' } } };
  const side = (id, n) => ({ ...start, week: { 1: id }, dayPlan: { '2026-09-01': id }, targetW: n, reminder: { on: true, time: `0${n % 10}:00` }, routines: ['x', 'y', 'z'].map(key => ({ id: key, ex: [], name: key === 'x' ? id : key })), customEx: [{ id: 'c', n }], bodyweight: [{ d: '2026-09-01', w: n }], coach: { ...start.coach, cadence: id }, _ts: n });
  const first = await s.save('ana', null, start);
  await s.save('ana', first.rev, side('y', 71));
  const late = await s.save('ana', first.rev, side('z', 69));
  assert.deepEqual(late.clashes.map(c => c.list).sort(), ['bodyweight', 'coach', 'customEx', 'dayPlan', 'reminder', 'routines', 'settings', 'week']);
  const found = s.displaced('ana').map(row => JSON.stringify(row.state)).join('\n');
  for (const clash of late.clashes) assert.ok(found.includes(JSON.stringify(clash.other)), `${clash.list} ${JSON.stringify(clash.other)}`);

  const many = n => ({ workouts: Array.from({ length: 150 }, (_, i) => workout(`w${i}`, n)) });
  const base = await s.save('ben', null, many(50));
  await s.save('ben', base.rev, many(51));
  const cut = await s.save('ben', base.rev, many(52));
  assert.equal(cut.clashes.length, 100);
  assert.equal(cut.moreClashes, 50);
  assert.equal(s.displaced('ben').at(-1).state.workouts.length, 150);
});

test('ticking sets and saving again without a change makes no version', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a')], _ts: 1 });
  const again = await s.save('ana', first.rev, { ...first.state, active: { id: 'x' }, _ts: 9 });
  assert.equal(again.rev, first.rev);
  assert.equal(again.ts, 9);
  assert.equal(s.read('ana')._ts, 9);                         // today's website compares it at a page load
  assert.equal(s.versions('ana').length, 1);
  assert.equal(s.displaced('ana').length, 0);
  assert.equal((await s.get('ana')).rev, first.rev);
});

/* ---------- repeats ---------- */
test('the same save again changes nothing and gives the first outcome with the state of now', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a', 60)] });
  await s.save('ana', first.rev, { workouts: [workout('a', 70, { edited: 200 })] });
  const body = { op: newOp(), owner: 'ana', base: first.rev, state: { workouts: [workout('a', 65, { edited: 100 }), workout('b')] } };
  const done = await s.merge('ana', body);
  const other = await s.save('ana', done.rev, { workouts: [workout('a', 80, { edited: 300 }), workout('c')] });
  const again = await s.merge('ana', body);
  assert.equal(again.repeat, true);
  assert.deepEqual(again.clashes, done.clashes);
  assert.equal(done.clashes.length, 1);
  assert.deepEqual(ids(again.state), ['a', 'c']);             // b was deleted since, and stays deleted
  assert.equal(again.rev, other.rev);                         // the rev of this state: see the next test
  assert.equal(s.read('ana')._ts, other.ts || 0);
  const reused = await s.merge('ana', { ...body, base: null });
  assert.deepEqual([reused.status, reused.code], [422, 'OP_REUSED']);
  assert.equal((await s.merge('ben', { ...body, owner: 'ben', base: null })).repeat, undefined);  // an op belongs to a person
});

test('after a repeat the client can delete what another device had added', async t => {
  const s = await startServer(t);
  const body = { op: newOp(), owner: 'ana', base: null, state: { workouts: [workout('a')] } };
  const lost = await s.merge('ana', body);
  await s.save('ana', lost.rev, { workouts: [workout('a'), workout('y')] });
  const again = await s.merge('ana', body);
  assert.deepEqual(ids(again.state), ['a', 'y']);
  assert.deepEqual(ids((await s.save('ana', again.rev, { workouts: [workout('a')] })).state), ['a']);
});

test('edits made while the answer was lost arrive once, also with other work in between', async t => {
  const s = await startServer(t);
  const phone = device(s, 'ana'), tablet = device(s, 'ana');
  phone.edit(state => { state.workouts = [workout('a', 60), workout('b', 60)]; });
  await phone.save();
  await tablet.load();
  phone.edit(state => { state.workouts[0].entries[0].sets[0].w = 65; });
  await s.merge('ana', phone.prepare());                // arrives, the answer does not
  phone.edit(state => { state.workouts = state.workouts.filter(w => w.id !== 'b'); });
  tablet.edit(state => { state.workouts.push(workout('t')); });
  await tablet.save();
  await phone.save();
  assert.deepEqual(ids(phone.disk.now), ['a', 't']);
  await phone.save();
  assert.deepEqual(ids(s.read('ana')), ['a', 't']);
  assert.equal(weight(s.read('ana'), 'a'), 65);
  assert.deepEqual(phone.clashes, []);
});

/* ---------- owners ---------- */
test('a save meant for another account is refused before anything is read or written', async t => {
  const s = await startServer(t);
  const ana = await s.save('ana', null, { workouts: [workout('secret')] });
  s.write('ben', 'damaged');                                  // reading it would put it aside
  for (const body of [{ op: newOp(), owner: 'ana', base: null, state: {} }, { op: newOp(), owner: 'ben', base: ana.rev, state: {} }]) {
    const answer = await s.merge('ben', body);
    assert.deepEqual([answer.status, answer.code, answer.state], [409, 'OTHER_ACCOUNT', undefined]);
  }
  assert.equal((await s.get('ben', ana.rev)).code, 'OTHER_ACCOUNT');
  assert.equal(fs.readFileSync(s.file('ben'), 'utf8'), 'damaged');
  assert.equal(s.displaced('ben').length, 0);
});

/* ---------- replace ---------- */
test('replacing needs the current version, and keeps the whole state before it', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')], restSec: 45 });
  const second = await s.save('ana', first.rev, { workouts: [workout('a'), workout('b'), workout('c')], restSec: 45 });
  for (const base of [first.rev, null]) {
    const refused = await s.save('ana', base, DEF, { replace: true });
    assert.deepEqual([refused.status, refused.code, refused.rev, refused.state], [409, 'CHANGED', second.rev, undefined]);
  }
  const body = { op: newOp(), owner: 'ana', base: second.rev, state: { ...DEF, _ts: 3 }, replace: true };
  const reset = await s.merge('ana', body);
  assert.deepEqual(ids(reset.state), []);
  assert.equal(reset.state.restSec, 90);
  assert.deepEqual(ids(s.displaced('ana').at(-1).state), ['a', 'b', 'c']);
  assert.equal(s.displaced('ana').at(-1).state.restSec, 45);
  assert.equal((await s.merge('ana', body)).repeat, true);
  // A device that was away: what it had not changed is gone there too, its new work arrives.
  assert.deepEqual(ids((await s.save('ana', second.rev, { workouts: [workout('a'), workout('b'), workout('c'), workout('new')] })).state), ['new']);
});

const agreed = at => ({ cadence: 'weekly', profile: { goal: 'PRIVATE' }, consent: { agreedAt: new Date(at).toISOString(), version: 1 } });

/* ---------- old pages ---------- */
test('an old page is told to reload; its copy is kept, and nothing else changes', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a')], coach: { consent: { agreedAt: '2026-01-01T00:00:00Z' } } });
  const file = fs.readFileSync(s.file('ana'), 'utf8'), theirs = (await s.save('ben', null, { workouts: [workout('b')] })).rev;
  const page = (n, more) => ({ ...first.state, workouts: [workout('a'), workout(`p${n}`)], coach: { consent: { agreedAt: '2026-01-01T00:00:00Z' }, profile: { goal: 'PRIVATE' } }, _ts: n, ...more });
  const laptop = s.cookie('ana', 1), tablet = s.cookie('ana', 2);
  for (const [cookie, state] of [[laptop, page(1)], [laptop, page(2)], [tablet, page(3)], [laptop, page(4)], [tablet, page(3, { _rev: theirs })]]) {
    const answer = await s.call('ana', 'PUT', { state }, '/api/data', cookie);
    assert.deepEqual([answer.status, answer.code, Object.keys(answer).sort()], [426, 'RELOAD', ['code', 'error', 'headers', 'status']]);
  }
  assert.equal(fs.readFileSync(s.file('ana'), 'utf8'), file);
  assert.equal((await s.get('ana', first.rev)).rev, first.rev);
  const rows = s.displaced('ana');
  assert.deepEqual(rows.map(row => [row.reason, ids(row.state)]).sort(), [1, 2, 3, 3, 4].map(n => ['old page', ['a', `p${n}`]]));
  assert.ok(rows.every(row => row.coach === null && !('_rev' in row.state)));
  assert.equal(s.displaced('ben').length, 0);
  // After a reload the new page sends its work itself.
  assert.deepEqual(ids((await s.save('ana', null, page(4))).state), ['a', 'p4']);
});

test('the copy of an old page is safe before the page is told to reload', async t => {
  const s = await startServer(t), sent = { workouts: [workout('p')] };
  await s.save('ana', null, { workouts: [workout('a')], targetW: 70 });
  s.sql(db => db.exec("CREATE TRIGGER no_room BEFORE INSERT ON state_displaced BEGIN SELECT RAISE(ABORT, 'test'); END"));
  assert.deepEqual([(await s.old('ana', sent)).status, s.displaced('ana').length], [500, 0]);   // the page keeps its data
  s.sql(db => db.exec('DROP TRIGGER no_room'));
  // Nothing in it that the profile does not have: nothing to keep.
  const { state } = await s.get('ana');
  for (const same of [state, { ...state, _ts: 5, active: { id: 'x' } }, { workouts: [workout('a')] }]) assert.equal((await s.old('ana', same)).status, 426);
  assert.equal(s.displaced('ana').length, 0);
  assert.equal((await s.old('ana', sent)).status, 426);
  await s.stop();                                             // at once, without a chance to write more
  assert.deepEqual(ids(s.displaced('ana')[0].state), ['p']);
  await s.start();
  assert.deepEqual(ids(s.displaced('ana')[0].state), ['p']);
});

/* ---------- bases that are gone ---------- */
test('a version that is gone is no base, and a displaced copy stays when versions go', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
  await s.save('ana', first.rev, { workouts: [workout('a')] });
  s.sql(db => db.prepare('DELETE FROM state_versions WHERE rev=?').run(first.rev));
  assert.deepEqual(ids((await s.save('ana', first.rev, { workouts: [workout('a'), workout('b')] })).state), ['a', 'b']);
  assert.deepEqual(kept(s, 'ana', 'b'), [60]);
});

test('a version that is only too old: a device with nothing unsent takes the state, one with unsent work joins', async t => {
  const s = await startServer(t);
  const laptop = device(s, 'ana'), tablet = device(s, 'ana'), phone = device(s, 'ana');
  phone.edit(state => { state.workouts = [workout('a'), workout('gone')]; });
  await phone.save();
  for (const own of [laptop, tablet]) await own.load();
  phone.edit(state => { state.workouts = [workout('a'), workout('new')]; });
  await phone.save();
  // A month later: the clean-up runs when the server starts.
  s.sql(db => db.prepare('UPDATE state_versions SET replaced_at=replaced_at-? WHERE replaced_at IS NOT NULL').run(31 * 86_400_000));
  await s.restart();

  const loaded = await laptop.load();
  assert.deepEqual([loaded.baseKnown, loaded.baseOld], [false, true]);
  assert.deepEqual(ids(laptop.disk.now), ['a', 'new']);
  await laptop.save();
  assert.deepEqual(ids(s.read('ana')), ['a', 'new']);

  tablet.edit(state => { state.workouts.push(workout('offline')); });
  assert.equal((await tablet.load()).baseOld, true);
  assert.deepEqual(ids(tablet.disk.now), ['a', 'gone', 'new', 'offline']);
  await tablet.save();
  assert.deepEqual(ids(s.read('ana')), ['a', 'gone', 'new', 'offline']);
  // The version of somebody else is still refused, however old it is.
  assert.equal((await s.get('ben', loaded.rev)).code, 'OTHER_ACCOUNT');
});

/* ---------- the file was changed by something else ---------- */
test('a restored folder: what clients had seen is not taken for deleted', async t => {
  const s = await startServer(t);
  const early = await s.save('ana', null, { workouts: [workout('a')] });
  const backup = fs.readFileSync(s.file('ana'));
  const body = { op: newOp(), owner: 'ana', base: early.rev, state: { workouts: [workout('a'), workout('z')] } };
  const late = await s.merge('ana', body);
  fs.writeFileSync(s.file('ana'), JSON.stringify({ ...JSON.parse(backup), _rev: 'left by an old image' }));
  const loaded = await s.get('ana');
  assert.ok(loaded.rev && loaded.rev !== early.rev && loaded.rev !== late.rev);
  assert.deepEqual(ids(loaded.state), ['a']);
  assert.deepEqual(ids(s.displaced('ana').at(-1).state), ['a', 'z']);
  assert.equal(s.displaced('ana').at(-1).reason, 'outside');
  const repeated = await s.merge('ana', body);          // its work is not in the file any more
  assert.equal(repeated.repeat, undefined);
  assert.deepEqual(ids(repeated.state), ['a', 'z']);
});

test('a phone that loads after a restored backup keeps what the backup lacks', async t => {
  const s = await startServer(t);
  const phone = device(s, 'ana');
  phone.edit(state => { state.workouts = [workout('a'), workout('b')]; });
  await phone.save();
  assert.equal((await s.get('ana', phone.disk.base)).baseKnown, true);
  // The whole folder, as deploy.sh keeps it: the database knows nothing of the later versions.
  for (const files of [['state-ana.json', 'coaching.sqlite'], ['state-ana.json']]) {
    s.sql(db => db.pragma('wal_checkpoint(TRUNCATE)'));
    await s.stop();
    for (const file of files) fs.copyFileSync(`${s.dir}/${file}`, `${s.dir}/${file}.backup`);
    await s.start();
    phone.edit(state => { state.workouts = [...state.workouts.filter(w => w.id !== 'b'), workout(`later${files.length}`)]; });
    await phone.save();
    await s.stop();
    for (const end of ['-wal', '-shm']) fs.rmSync(`${s.dir}/coaching.sqlite${end}`, { force: true });
    for (const file of files) fs.copyFileSync(`${s.dir}/${file}.backup`, `${s.dir}/${file}`);
    await s.start();
    const loaded = await phone.load();
    assert.deepEqual([loaded.baseKnown, loaded.baseOld], [false, false]);
    assert.ok(!ids(loaded.state).includes(`later${files.length}`));
    assert.ok(ids(phone.disk.now).includes(`later${files.length}`));
    await phone.save();
    assert.ok(ids(s.read('ana')).includes(`later${files.length}`));
  }
});

test('the old image ran in between: its file is taken over, from then on nothing is lost', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
  s.write('ana', { workouts: [workout('b'), workout('old')], _rev: first.rev, _ts: 8 });
  const next = await s.save('ana', first.rev, { workouts: [workout('a'), workout('b'), workout('new')] });
  assert.deepEqual(ids(next.state), ['a', 'b', 'new', 'old']);
  assert.ok(!('_rev' in s.read('ana')));
});

test('a missing or damaged file is rebuilt, and the damaged text kept until Coach is forgotten', async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a')], coach: { cadence: 'off' } });
  fs.rmSync(s.file('ana'));
  const again = await s.get('ana');
  assert.deepEqual([ids(again.state), again.state.coach, again.rev], [['a'], { consent: null }, first.rev]);
  assert.deepEqual(ids(s.read('ana')), ['a']);
  for (const [damage, kept] of [[`{"workouts":[${JSON.stringify(workout('w'))},{"id":"half`, [workout('w')]], ['[1,2]'], ['']]) {
    const rows = s.displaced('ana').length;
    s.write('ana', damage);
    assert.deepEqual(ids((await s.get('ana')).state), ['a']);
    assert.equal(s.displaced('ana').length, rows + (kept ? 1 : 0));
    if (kept) assert.deepEqual(JSON.parse(unzip(s.displaced('ana').at(-1).coach)).workouts, kept);
    assert.deepEqual(ids(s.read('ana')), ['a']);
  }
  await s.call('ana', 'POST', {}, '/api/coach/forget');
  assert.equal(s.displaced('ana').length, 0);
  // With nothing to rebuild from, as today: empty.
  s.write('ben', '{"targetW":70,"half');
  assert.equal((await s.get('ben')).state, null);
  assert.deepEqual(ids((await s.save('ben', null, { workouts: [workout('b')] })).state), ['b']);
  assert.equal(unzip(s.displaced('ben')[0].coach), '{"targetW":70}');
});

test('a damaged file: all of it only where a consent shows, else the whole parts without Coach', async t => {
  const users = ['none', 'cut', 'empty', 'inside', 'before', 'both', 'broken', 'key', 'closed'], s = await startServer(t, { users });
  const coach = consent => ({ cadence: 'weekly', profile: { goal: 'PRIVATE {"} \\' }, consent }), yes = { agreedAt: '2026-01-01T00:00:00Z' };
  const text = value => JSON.stringify({ week: { 1: 'r' }, ...value, workouts: [workout('w')], lang: 'en' }).slice(0, -2);
  const damaged = async (user, bytes) => { s.write(user, bytes); await s.get(user); const row = s.displaced(user).at(-1); return row && unzip(row.coach); };
  // The first access ever: no version, and nothing was switched off here.
  const none = text({ coach: coach(null) }), all = { week: { 1: 'r' }, workouts: [workout('w')] };
  for (const [user, bytes, kept = all] of [['none', none], ['empty', text({ coach: coach({}) })], ['broken', none.replace('PRIVATE', 'PRI"VATE')],
    ['key', none.replace('"coach"', '"co"ach"')], ['closed', none.replace('"weekly"', '"weekly"}')], ['cut', text({ coach: coach(yes) }).split('"consent"')[0], { week: { 1: 'r' } }]]) {
    assert.deepEqual(JSON.parse(await damaged(user, bytes)), kept, user);
  }
  assert.ok((await damaged('inside', text({ coach: coach(yes) }))).includes('PRIVATE'));
  await s.save('before', null, { coach: coach(yes), workouts: [] });
  assert.ok((await damaged('before', text({ coach: coach(yes) }).split('"consent"')[0])).includes('PRIVATE'));
  // Withdrawn here: what the file says is from before that.
  await s.save('both', null, { coach: coach(yes) });
  await s.call('both', 'POST', {}, '/api/coach/forget');
  assert.deepEqual(JSON.parse(await damaged('both', text({ coach: coach(yes) }))), all);
});

test('a damaged file that says "consent": null: withdrawn, whatever the last version or a phone has', async t => {
  const s = await startServer(t, { users: ['none', 'gone', 'first', 'typed'] }), secret = user => JSON.stringify([s.versions(user).map(row => unzip(row.coach)), s.displaced(user).map(row => unzip(row.coach))]);
  const on = agreed(Date.now() - 5000), off = { ...on, consent: null }, w = [workout('w')];
  const damage = state => JSON.stringify({ workouts: w, ...state, lang: 'en' }).slice(0, -2);
  const old = {};
  for (const [user, coach] of [['none', off], ['gone', null]]) {
    old[user] = await s.save(user, null, { coach: on, workouts: [workout('a')] });
    s.write(user, damage({ coach }));                        // the old image ran in between
    const now = await s.get(user);
    assert.deepEqual([ids(now.state), now.state.coach.consent, s.read(user).coach.consent], [['a'], null, null], user);
    assert.ok(!secret(user).includes('PRIVATE'), user);
    const n = s.displaced(user).find(row => row.reason === 'damaged').id, { out } = await s.owner('show', user, n);
    assert.deepEqual([JSON.parse(out).workouts, out.includes('PRIVATE')], [w, false]);
    // A phone from before that does not bring it back; agreeing again counts.
    const late = await s.save(user, old[user].rev, { ...old[user].state, workouts: [workout('a'), workout('b')] });
    assert.deepEqual([late.state.coach.consent, ids(late.state)], [null, ['a', 'b']]);
    assert.ok((await s.save(user, late.rev, { ...late.state, coach: agreed(Date.now() + 1000) })).state.coach.consent);
  }
  s.write('first', damage({ coach: off }));                    // no version yet
  assert.equal((await s.get('first')).state, null);
  assert.ok(!secret('first').includes('PRIVATE'));
  assert.equal((await s.save('first', null, { coach: on, workouts: w })).state.coach.consent, null);
  // Somebody's own words are no withdrawal.
  await s.save('typed', null, { coach: on, workouts: w });
  s.write('typed', damage({ coach: on, workouts: [workout('w', 60, { note: 'x "consent": null, "coach":null' })] }));
  assert.ok((await s.get('typed')).state.coach.consent);
});

test('a damaged file on the first start: one line in the log, and a copy', async t => {
  const users = ['zeros', 'cut', 'coach', 'bytes', 'nothing', 'empty', 'agreed'], s = await startServer(t, { users });
  const text = JSON.stringify({ workouts: [workout('w')], coach: { consent: null, profile: { goal: 'PRIVATE' } } });
  const files = { zeros: Buffer.alloc(5000), cut: Buffer.from(text.slice(0, text.indexOf('"coach"') - 1)), coach: Buffer.from(text.slice(0, -4)),
    bytes: Buffer.from([0xff, 0xfe, 0x00, 0x0a, 0x7b, 0xc3]), nothing: Buffer.from('knee pain PRIVATE'), empty: Buffer.alloc(0),
    agreed: Buffer.concat([Buffer.from(JSON.stringify({ coach: agreed(Date.now()) }).slice(0, -3)), Buffer.from([0xff])]) };
  const lines = user => s.log.split('\n').filter(line => line.startsWith('state: ') && line.includes(` ${user},`));
  for (const [user, bytes] of Object.entries(files)) {
    fs.writeFileSync(s.file(user), bytes);
    for (let i = 0; i < 3; i++) assert.deepEqual([(await s.get(user)).state, (await s.get(user)).rev], [null, null], user);
    assert.equal(lines(user).length, 1, `${user}: ${lines(user)}`);
    assert.match(lines(user)[0], /damaged/);
    assert.deepEqual(fs.readFileSync(s.file(user)), bytes);     // and the file stays until the next save
  }
  assert.ok(!/PRIVATE|knee/.test(s.log));
  const show = user => execFileSync(process.execPath, ['state/history.js', 'show', user, String(s.displaced(user)[0].id)], { cwd: API, env: { PATH: process.env.PATH, DATA_DIR: s.dir } });
  for (const user of ['zeros', 'bytes', 'agreed']) {
    assert.deepEqual(show(user), files[user], user);            // unchanged, to the last byte
    assert.match(lines(user)[0], /unchanged/);
  }
  for (const user of ['cut', 'coach']) assert.deepEqual(JSON.parse(show(user)), { workouts: [workout('w')] });
  for (const user of ['cut', 'coach', 'nothing']) assert.match(lines(user)[0], /dropped/);
  for (const user of ['nothing', 'empty']) assert.equal(s.displaced(user).length, 0);
  assert.match((await s.owner('list')).out, /^zeros {2}zeros {2}1 copies/m);
  assert.match((await s.owner('list', 'zeros')).out, /text of a damaged file/);
  // The next save takes its place; the copy stays, and goes with a purge.
  assert.deepEqual(ids((await s.save('zeros', null, { workouts: [workout('n')] })).state), ['n']);
  assert.equal(s.displaced('zeros').length, 1);
  assert.equal((await s.owner('purge', 'zeros')).code, 0);
  assert.equal(s.displaced('zeros').length, 0);
  // Another damage is another line and another copy.
  s.write('cut', '\0\0');
  await s.get('cut');
  assert.deepEqual([lines('cut').length, s.displaced('cut').length], [2, 2]);
});

test('a file that cannot be read is an error, not an empty profile', { skip: process.getuid?.() === 0 }, async t => {
  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a')] });
  fs.chmodSync(s.file('ana'), 0);
  assert.equal((await s.get('ana')).status, 500);
  assert.equal((await s.save('ana', first.rev, { workouts: [] })).status, 500);
  fs.chmodSync(s.file('ana'), 0o600);
  assert.deepEqual(ids((await s.get('ana')).state), ['a']);
});

/* ---------- assigned results ---------- */
test('assigned results are in every answer and are never an edit', async t => {
  const s = await startServer(t);
  s.assign('ana', 'plan', 100);
  const empty = await s.get('ana');
  assert.deepEqual([ids(empty.state), empty.rev], [['plan'], null]);
  const first = await s.save('ana', null, { workouts: [workout('a')] });
  assert.deepEqual(ids(first.state), ['a', 'plan']);
  s.assign('ana', 'plan2', 90);
  const loaded = await s.get('ana');
  assert.deepEqual([ids(loaded.state), loaded.rev], [['a', 'plan', 'plan2'], first.rev]);
  const same = await s.save('ana', first.rev, first.state);
  assert.deepEqual([ids(same.state), same.rev], [['a', 'plan', 'plan2'], first.rev]);
  assert.deepEqual(ids(s.read('ana')), ['a', 'plan', 'plan2']);   // Coach reads the file
  const without = await s.save('ana', first.rev, { ...first.state, workouts: first.state.workouts.filter(w => w.id === 'a') });
  assert.deepEqual([ids(without.state), without.clashes, without.rev], [['a', 'plan', 'plan2'], [], first.rev]);
  assert.equal(s.displaced('ana').length, 0);
  const body = { op: newOp(), owner: 'ana', base: first.rev, state: DEF, replace: true };
  assert.deepEqual(ids((await s.merge('ana', body)).state), ['plan', 'plan2']);
  assert.deepEqual(ids((await s.merge('ana', body)).state), ['plan', 'plan2']);
});

test('other sets on the phone for a finished session are kept and reported', async t => {
  const s = await startServer(t);
  const mine = (w, more) => workout('plan', w, { entries: [{ id: 'squat', sets: [{ w, r: 5, done: true }] }], assignedSessionId: 'plan', ...more });
  const first = await s.save('ana', null, { workouts: [mine(80, { assignedSync: 'pending' })] });
  s.assign('ana', 'plan', 100);
  const second = await s.save('ana', first.rev, { workouts: [mine(80, { assignedSync: 'pending' }), workout('a')] });
  assert.equal(weight(second.state, 'plan'), 100);
  assert.deepEqual(second.clashes.map(c => [c.list, c.id, c.kept.entries[0].sets[0].w, c.other.entries[0].sets[0].w]), [['workouts', 'plan', 100, 80]]);
  assert.ok(kept(s, 'ana', 'plan').includes(80));
  // Corrected on the phone after the server had it: also with the mark that it was received.
  const edited = structuredClone(second.state);
  edited.workouts.find(w => w.id === 'plan').entries[0].sets[0].w = 95;
  const third = await s.save('ana', second.rev, edited);
  assert.equal(weight(third.state, 'plan'), 100);
  assert.equal(third.clashes.length, 1);
  assert.ok(kept(s, 'ana', 'plan').includes(95));
  assert.equal((await s.save('ana', third.rev, third.state)).clashes.length, 0);
  const replaced = await s.save('ana', third.rev, { workouts: [mine(70)] }, { replace: true });
  assert.equal(replaced.clashes.length, 1);
  assert.ok(kept(s, 'ana', 'plan').includes(70));
});

/* ---------- Coach consent ---------- */
const leaks = (s, user) => s.sql(db => ['state_versions', 'state_displaced'].flatMap(table => db.prepare(`SELECT body, coach FROM ${table} WHERE user_id=?`).all(user)))
  .flatMap(row => [row.body, row.coach]).filter(blob => blob && JSON.stringify(unzip(blob)).includes('PRIVATE')).length;

test('a withdrawn consent does not come back from any copy', async t => {
  const s = await startServer(t);
  const now = Date.now();
  const first = await s.save('ana', null, { coach: agreed(now - 5000), workouts: [workout('a')] });
  assert.ok(first.state.coach.consent.agreedAt);
  const off = await s.save('ana', first.rev, { coach: { cadence: 'off', consent: null }, workouts: [workout('a')] });
  assert.equal(off.state.coach.consent, null);
  assert.equal(leaks(s, 'ana'), 0);
  for (const save of [s.save('ana', first.rev, first.state), s.save('ana', null, first.state)]) {
    await save;
    assert.equal(s.read('ana').coach.consent, null);
  }
  s.write('ana', { ...first.state });                         // a restored folder
  assert.equal((await s.get('ana')).state.coach.consent, null);
  assert.equal(s.read('ana').coach.consent, null);            // Coach reads the file directly
  const back = await s.save('ana', (await s.get('ana')).rev, { coach: agreed(Date.now() + 1000), workouts: [workout('a')] });
  assert.ok(back.state.coach.consent.agreedAt);
});

test('forgetting Coach clears every copy, for one person, and beats a clock that runs fast', async t => {
  const s = await startServer(t);
  const soon = Date.now() + 600_000;
  for (const user of ['ana', 'ben']) {
    const first = await s.save(user, null, { coach: agreed(soon), week: { 1: 'x' }, workouts: [workout('a')] });
    await s.save(user, first.rev, { coach: { ...agreed(soon), cadence: 'monthly', profile: { goal: 'PRIVATE 2' } }, workouts: [workout('a')] });
    const clash = await s.save(user, first.rev, { coach: { ...agreed(soon), profile: { goal: 'PRIVATE 3' } }, workouts: [workout('a')] });
    assert.ok(clash.clashes.some(c => c.list === 'coach'));
  }
  assert.ok(leaks(s, 'ana') > 0);
  assert.equal((await s.call('ana', 'POST', {}, '/api/coach/forget')).status, 200);
  const after = await s.get('ana');
  assert.equal(after.state.coach.consent, null);
  assert.equal(s.read('ana').coach.consent, null);
  assert.equal(s.sql(db => db.prepare("SELECT count(*) AS n FROM state_ops WHERE user_id='ana' AND clashes LIKE '%PRIVATE%'").get().n), 0);
  const copies = s.versions('ana');
  assert.equal(leaks(s, 'ana'), 0);
  assert.ok(copies.slice(0, -1).every(row => row.coach === null) && s.displaced('ana').every(row => row.coach === null));
  assert.ok(leaks(s, 'ben') > 2);
  assert.ok(s.read('ben').coach.consent.agreedAt);
  const stale = await s.save('ana', after.rev, { ...after.state, coach: agreed(soon) });
  assert.equal(stale.state.coach.consent, null);
});

test('while Coach is off, nothing of it is in any copy, clash or receipt', async t => {
  const s = await startServer(t);
  const off = n => ({ cadence: 'off', consent: null, profile: { goal: `PRIVATE ${n}` } });
  const first = await s.save('ana', null, { coach: off(1), workouts: [workout('a')] });
  await s.save('ana', first.rev, { ...first.state, coach: off(2), _ts: 5 });
  const late = await s.save('ana', first.rev, { ...first.state, coach: off(3), _ts: 4 });
  assert.deepEqual(late.clashes, []);
  const reset = await s.save('ana', late.rev, { ...DEF, coach: off(4) }, { replace: true });
  s.write('ana', { ...first.state, coach: off(5) });          // from outside
  const outside = await s.get('ana');
  s.write('ana', JSON.stringify({ coach: off(6) }).slice(0, -2));   // damaged
  await s.get('ana');
  await s.old('ana', { ...first.state, coach: off(7) });
  assert.equal(leaks(s, 'ana'), 0);
  assert.equal(s.sql(db => db.prepare("SELECT count(*) AS n FROM state_ops WHERE clashes LIKE '%PRIVATE%'").get().n), 0);
  assert.ok(reset.rev && outside.rev);

  // Switched on by one device, from a version that has no Coach data: all of it arrives, whoever was last.
  for (const [user, ts] of [['ben', 1], ['ana', 9e12]]) {
    const base = user === 'ana' ? await s.get('ana') : await s.save('ben', null, { coach: off(1) });
    const on = await s.save(user, base.rev, { ...base.state, coach: agreed(Date.now() + 1000), _ts: ts });
    assert.deepEqual([on.state.coach.cadence, on.state.coach.profile.goal, on.clashes], ['weekly', 'PRIVATE', []]);
    // Another device, still from before that, changes something else: Coach stays on.
    const other = await s.save(user, base.rev, { ...base.state, targetW: 61, _ts: 9.1e12 });
    assert.deepEqual([other.state.coach, other.clashes, other.state.targetW], [on.state.coach, [], 61]);
  }
});

test('a restored folder with an old consent starts no Coach job', async t => {
  const s = await startServer(t);
  fs.writeFileSync(`${s.dir}/coach.json`, JSON.stringify({ enabled: true, provider: 'fixture' }));
  await s.restart();
  const first = await s.save('ana', null, { coach: agreed(Date.now() - 5000), workouts: [workout('a')] });
  const ask = () => s.call('ana', 'POST', {}, '/api/coach/review', s.cookie('ana'), { 'X-Transforma-Person': 'ana' });
  const backup = fs.readFileSync(s.file('ana'));
  assert.equal((await s.call('ana', 'POST', {}, '/api/coach/forget')).status, 200);
  fs.writeFileSync(s.file('ana'), backup);
  assert.deepEqual([(await ask()).code, JSON.parse(backup).coach.consent.agreedAt], ['consent', first.state.coach.consent.agreedAt]);
  await s.save('ana', null, { coach: agreed(Date.now() + 1000) });
  assert.equal((await ask()).status, 202);
});

test('forgetting that has to wait says so', async t => {
  const s = await startServer(t), other = new Database(`${s.dir}/state-lock.sqlite`);
  await s.save('ana', null, { coach: agreed(Date.now()) });
  other.exec('BEGIN IMMEDIATE');
  const busy = await s.call('ana', 'POST', {}, '/api/coach/forget');
  assert.deepEqual([busy.status, busy.code], [503, 'BUSY']);
  other.close();
  assert.equal((await s.call('ana', 'POST', {}, '/api/coach/forget')).status, 200);
});

/* ---------- limits ---------- */
test('sizes: a clear 413 above, saved below', async t => {
  const s = await startServer(t);
  const text = n => ({ workouts: [workout('a', 60, { note: 'x'.repeat(n) })] });
  assert.equal((await s.save('ana', null, text(4_900_000))).status, 200);
  const profile = await s.save('ben', null, text(5_100_000));
  assert.deepEqual([profile.status, profile.code], [413, 'TOO_LARGE']);
  const request = await s.save('ana', null, text(6_100_000));
  assert.deepEqual([request.status, request.code], [413, 'TOO_LARGE']);
  // Two copies that fit, and a result that does not.
  const merged = await s.save('ana', null, { workouts: [workout('b', 60, { note: 'y'.repeat(4_900_000) })] });
  assert.deepEqual([merged.status, merged.code], [413, 'TOO_LARGE']);
  // Without a length up front.
  const chunked = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/data', method: 'PUT', headers: { cookie: cookie('ana') } }, res => { let body = ''; res.on('data', d => { body += d; }); res.on('end', () => resolve([res.statusCode, JSON.parse(body).code])); });
    req.on('error', reject);
    for (let i = 0; i < 70; i++) req.write('x'.repeat(100_000));
    req.end();
  });
  assert.deepEqual(chunked, [413, 'TOO_LARGE']);
  assert.deepEqual(ids(s.read('ana')), ['a']);
});
const cookie = user => { const p = `${user}:${Date.now() + 60_000}:0`; return `gymsid=${p}.${crypto.createHmac('sha256', 'c'.repeat(64)).update(p).digest('base64url')}`; };

test('a profile that is over the limit already can still be loaded and repaired', async t => {
  const s = await startServer(t), big = { workouts: [workout('a', 60, { note: 'x'.repeat(5_100_000) })] };
  await s.save('ana', null, { coach: agreed(Date.now()) });
  await s.call('ana', 'POST', {}, '/api/coach/forget');
  s.write('ana', { ...big, coach: agreed(Date.now() - 5000) });   // from before, with an old consent
  const loaded = await s.get('ana');
  assert.deepEqual([loaded.status, ids(loaded.state), loaded.state.coach.consent], [200, ['a'], null]);
  fs.rmSync(s.file('ana'));
  assert.deepEqual(ids((await s.get('ana')).state), ['a']);
  assert.equal((await s.save('ana', loaded.rev, { workouts: [] })).status, 200);   // and made smaller
});

test('only the days of the week stay in `week`, and a large one is quick', async t => {
  const s = await startServer(t), many = f => Object.fromEntries(Array.from({ length: 3000 }, (_, i) => f(i)));
  const state = n => ({ week: { 1: 'r1', ...many(i => [`k${i}`, `none${i}${n}`]) }, routines: Array.from({ length: 20_000 }, (_, i) => ({ id: `r${i}`, ex: [], name: `${n}${i}` })) });
  const first = await s.save('ana', null, state('a')), start = Date.now();
  assert.deepEqual(first.state.week, { 1: 'r1' });
  assert.equal((await s.save('ana', first.rev, state('b'))).status, 200);
  assert.equal((await s.save('ana', null, state('c'))).status, 200);
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

test('over 120 saves a minute: 429, for that person only, and loads are counted apart', async t => {
  const s = await startServer(t);
  const answers = await Promise.all(Array.from({ length: 125 }, (_, i) => s.call('ana', 'PUT', '{bad', i % 2 ? '/api/data' : '/api/data/merge')));
  const refused = answers.filter(a => a.status === 429);
  assert.equal(refused.length, 5);
  assert.equal(refused[0].code, 'TOO_MANY');
  assert.ok(+refused[0].headers.get('retry-after') > 0);
  assert.equal((await s.get('ana')).status, 200);
  assert.equal((await s.old('ben', { workouts: [] })).status, 426);
});

test('odd data is refused or put in order', async t => {
  const s = await startServer(t);
  const deep = '['.repeat(200_000) + ']'.repeat(200_000);
  const nested = await s.merge('ana', `{"op":"${newOp()}","owner":"ana","base":null,"state":{"workouts":[{"id":"a","x":${deep}}],"__proto__":{"polluted":1},"constructor":{"a":1}}}`);
  assert.equal(nested.status, 200, s.log);
  assert.ok(!JSON.stringify(nested.state).includes('polluted'));
  const odd = { workouts: [null, 5, 'x', { id: null }, { id: 'a', entries: 'no' }, { id: 'a', entries: [null, { sets: 5 }] }, { id: { a: 1 } }], routines: [{ id: 'r' }, { ex: [null] }], week: { 1: { a: 1 } }, exWeights: { x: null, y: 5 }, bodyweight: [{ d: 5, w: 'x' }], unit: 'stone', coach: 'x', reminder: [], _ts: 'soon', targetW: { a: 1 } };
  let base = null;
  for (const unit of ['lb', 'kg', 'stone', null]) {
    const answer = await s.save('ben', base, { ...odd, unit });
    assert.equal(answer.status, 200, s.log.slice(-1500));
    base = answer.rev;
  }
  const same = Array.from({ length: 20_000 }, (_, i) => ({ id: 'same', n: i }));
  const start = Date.now();
  const four = await s.save('ben', null, { workouts: same, routines: same, customEx: same, bodyweight: same.map(x => ({ d: 'same', n: x.n })) });
  assert.ok([200, 413].includes(four.status));
  const other = Array.from({ length: 20_000 }, (_, i) => ({ id: `w${i}` }));
  assert.equal((await s.save('ben', null, { customEx: other, routines: other, workouts: same.map(x => ({ ...x, id: `v${x.n}` })) })).status, 413);
  assert.ok(Date.now() - start < 15_000, `${Date.now() - start} ms`);
  assert.equal(({}).polluted, undefined);
});

test('a Coach review with an empty place in a workout', async t => {
  const s = await startServer(t), today = new Date().toISOString().slice(0, 10);
  await s.save('ana', null, { workouts: [workout('a', 60, { d: today, entries: [null, { id: 'bench', sets: [{ w: 60, r: 5, done: true }] }] })] });
  process.env.DATA_DIR = s.dir;
  const { build } = await import('../coach/payload.js');
  assert.ok(JSON.stringify(build(s.read('ana'), 'ana', { kind: 'review' })).includes('bench'));
});
