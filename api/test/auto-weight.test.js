import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWorkoutContent } from '../coaching/plans.js';
import { sessionReport } from '../coaching/session-report.js';

const exercise = changes => ({ entryId: 'e1', exerciseId: '0025', name: 'Bench', mode: 'reps', sets: [{ reps: 12, weight: 0 }], restSec: 90, notes: '', ...changes });
const kept = changes => validateWorkoutContent({ name: 'Plan', unit: 'kg', days: [{ id: 'd1', name: 'Push', weekdays: [1], exercises: [exercise(changes)] }] }).days[0].exercises[0];

test('a plan keeps that the app finds the weight, only as a plain yes and only for reps', () => {
  assert.equal(kept({ autoWeight: true }).autoWeight, true);
  assert.equal('autoWeight' in kept({}), false);
  assert.equal('autoWeight' in kept({ autoWeight: 'yes' }), false);
  assert.equal('autoWeight' in kept({ autoWeight: true, mode: 'time', sets: [{ seconds: 30 }] }), false);
});

test('the trainer gets the answers with the result', () => {
  const report = sessionReport({ state: 'finished', prescription_json: JSON.stringify({ unit: 'kg', exercises: [exercise({ autoWeight: true })] }),
    actual_json: JSON.stringify({ unit: 'kg', entries: [{ entryId: 'e1', id: '0025', sets: [{ w: 40, r: 12, rir: 3, done: true }] }] }), summary_json: '{}', started_at: '2026-12-29T10:00:00Z', client_finished_at: '2026-12-29T11:00:00Z' });
  assert.equal(report.exercises[0].autoWeight, true);
  assert.equal(report.exercises[0].sets[0].actual.rir, 3);
});
