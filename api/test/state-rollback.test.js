/* The server from before docs/SYNC.md, taken from git, on the same data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { API, ids, newOp, startServer, workout } from './state-helpers.mjs';

const BEFORE = '3f08f36';                    // the last version whose PUT replaces the whole file
const there = spawnSync('git', ['cat-file', '-e', `${BEFORE}^{commit}`], { cwd: API }).status === 0;

test('back to the old image and forward again', { skip: !there && 'the old version is not in this clone' }, async t => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'transforma-old-'));
  t.after(() => fs.rmSync(old, { recursive: true, force: true }));
  // Through a file: tar may stop reading before the end, and then writing to it fails.
  const archive = path.join(old, 'api.tar');
  execFileSync('git', ['archive', '-o', archive, `${BEFORE}:api`], { cwd: path.dirname(API) });
  execFileSync('tar', ['-xf', archive, '-C', old]);
  fs.symlinkSync(path.join(API, 'node_modules'), path.join(old, 'node_modules'));

  const s = await startServer(t);
  const first = await s.save('ana', null, { workouts: [workout('a'), workout('b')] });
  const file = fs.readFileSync(s.file('ana'), 'utf8');

  await s.restart(old);
  // A new client can always ask with its version: it is ignored, and `rev` is not in the answer.
  for (const base of [first.rev, 'nonsense', null]) {
    const loaded = await s.get('ana', base);
    assert.deepEqual([loaded.status, ids(loaded.state), 'rev' in loaded, 'baseKnown' in loaded], [200, ['a', 'b'], false, false]);
  }
  assert.deepEqual([(await s.get('ben', first.rev)).status, (await s.get('ben', first.rev)).state], [200, null]);
  // The old image came back between the GET and the save.
  const body = { op: newOp(), owner: 'ana', base: first.rev, state: { workouts: [workout('c')] } };
  assert.equal((await s.merge('ana', body)).status, 404);
  assert.equal(fs.readFileSync(s.file('ana'), 'utf8'), file);
  // While it runs it replaces everything, and stores a _rev without understanding it.
  await s.old('ana', { workouts: [workout('b')], _rev: first.rev });
  await s.old('ana', { workouts: [workout('old')], _rev: first.rev });
  assert.equal((await s.get('ana')).state._rev, first.rev);

  await s.restart(API);
  const loaded = await s.get('ana', first.rev);
  assert.deepEqual([ids(loaded.state), loaded.baseKnown, loaded.state._rev === loaded.rev, loaded.rev === first.rev], [['old'], false, true, false]);
  assert.deepEqual(ids(s.displaced('ana').at(-1).state), ['a', 'b']);
  assert.deepEqual(ids((await s.merge('ana', body)).state), ['c', 'old']);
});
