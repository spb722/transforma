/* What is kept of a damaged file without a proven consent: whole known parts, and nothing of Coach. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { intactParts } from '../state/damaged.js';
import { ids, workout } from './state-helpers.mjs';

const MARK = 'MARKER', routine = id => ({ id, name: 'Push "A" {', ex: [{ id: '0001', sets: 3 }] });
const coach = { consent: null, profile: { goal: `${MARK} {"} \\ ],` , days: [1, 2] }, cadence: 'weekly', lastReview: null,
  log: [{ id: 'l', summary: MARK }], snapshots: [{ at: 1, label: MARK, routines: [routine(MARK)], week: { 1: MARK } }] };
const rest = { unit: 'kg', restSec: 90, routines: [routine('r1')], week: { 1: 'r1' }, extra: { a: 1 }, workouts: [workout('a', 60, { note: 'tab\t"}]' }), workout('b')],
  customEx: [{ id: 'c', n: 'Carry' }], bodyweight: [{ d: '2026-01-01', w: 70 }], targetW: 61.5, lang: 'en',
  program: { id: 'p', name: 'Plan "A"', days: 2, weeks: 8, minutes: 40, start: '2027-01-04', alternate: [['a', 'b'], ['b', 'a']], lighter: [4], phases: [{ weeks: [1, 8], name: 'All', say: 'Go, slowly.', sets: 0, left: 3 }],
    next: ['q'], routines: { a: 'r1', b: 'r2' }, row: ['a', 'b'], before: { 1: 'r1' }, moved: { '2027-01-05': 'rest' } }, planAnswers: { level: 'new', place: 'gym', days: 2 } };
const at = n => { const all = Object.entries(rest); all.splice(n, 0, ['coach', coach]); return JSON.stringify(Object.fromEntries(all)); };
const PLACES = { first: 0, middle: 4, last: 99 };

for (const [name, place] of Object.entries(PLACES)) {
  test(`Coach ${name}: one character changed, added or cut off, at every place`, () => {
    const text = at(place), parts = Object.entries(rest).filter(([key]) => key !== 'extra').map(([key, value]) => {
      const whole = `"${key}":${JSON.stringify(value)}`, from = text.lastIndexOf(whole);   // Coach has routines, too
      assert.ok(from > 0);
      return { key, value, from, to: from + whole.length };
    });
    let runs = 0;
    const check = (damaged, what, touched) => {
      runs += 1;
      const kept = intactParts(damaged) || {}, shown = JSON.stringify(kept);
      assert.ok(!shown.includes(MARK), `${what}: ${shown}`);
      assert.ok(Object.keys(kept).every(key => key in rest && key !== 'extra'), `${what}: ${shown}`);
      const { key, value } = parts.find(part => part.key === 'workouts');
      if (!touched(parts.find(part => part.key === key))) assert.deepEqual(kept[key], value, what);
    };
    for (let i = 0; i <= text.length; i++) {
      check(text.slice(0, i), `cut at ${i}`, part => i < part.to);
      for (const c of '"{}[],:\\ x1') {
        if (i < text.length) check(text.slice(0, i) + c + text.slice(i + 1), `${c} instead of ${text[i]} at ${i}`, part => i >= part.from && i < part.to);
        check(text.slice(0, i) + c + text.slice(i), `${c} added at ${i}`, part => i > part.from && i < part.to);
      }
    }
    assert.ok(runs > 10_000);
  });

  test(`Coach ${name}: one piece missing, from anywhere to anywhere`, () => {
    const text = at(place), step = 1 + Math.floor(Math.random() * 2);
    /* Not in the last place where the piece begins inside a record: what comes after can then complete it,
       and the text is that of a whole file with one bracket too many, whose workouts have to be kept. */
    const records = name !== 'last' ? [] : ['workouts', 'routines', 'customEx', 'bodyweight'].map(key => {
      const from = text.lastIndexOf(`"${key}":${JSON.stringify(rest[key])}`) + key.length + 3;
      return [from, from + JSON.stringify(rest[key]).length];
    });
    for (let i = 0; i < text.length; i += step) if (!records.some(([from, to]) => i > from && i < to)) for (let j = i + 1; j <= text.length; j += 1 + ((i + j) % 5)) {
      const shown = JSON.stringify(intactParts(text.slice(0, i) + text.slice(j)));
      assert.ok(!shown?.includes(MARK), `${text.slice(0, i)} | ${text.slice(j)}\n${shown}`);
    }
  });

  test(`Coach ${name}: random characters, also two at a time`, () => {
    const text = at(place), any = n => Math.floor(Math.random() * n);
    for (let run = 0; run < 20_000; run++) {
      let damaged = text;
      for (let n = 1 + any(2); n > 0; n--) {
        const i = any(damaged.length), c = String.fromCharCode(any(2) ? 32 + any(95) : any(65536));
        damaged = [damaged.slice(0, i), damaged.slice(0, i) + c + damaged.slice(i), damaged.slice(0, i) + c + damaged.slice(i + 1)][any(3)];
      }
      const shown = JSON.stringify(intactParts(damaged));
      assert.ok(!shown?.includes(MARK), `${damaged}\n${shown}`);
    }
  });
}

test('everything else that is whole is kept, before and after the damage', () => {
  const { extra, ...known } = rest;
  for (const place of Object.values(PLACES)) {
    assert.deepEqual(intactParts(at(place).replace('"goal":"', '"goal":')), known);
    assert.deepEqual(intactParts(at(place).replace(/.$/, '')), known);
  }
  // Damaged itself, or cut off, while Coach is whole or not there: the workouts before that place.
  const cut = JSON.stringify(rest);
  assert.deepEqual(ids(intactParts(cut.slice(0, cut.indexOf('"id":"b"') + 5))), ['a']);
  assert.deepEqual(ids(intactParts(at(0).replace('"id":"b"', '"id":"b'))), ['a']);
  // The key of Coach is damaged, too: the routines in its snapshots are not taken for those of the profile.
  const two = JSON.stringify({ workouts: rest.workouts, coxch: { ...coach, snapshots: [{ routines: [routine(MARK), routine('s2')], week: {} }] } });
  assert.deepEqual(intactParts(two.replace('"id":"s2"', '"id":"s2')), { workouts: rest.workouts });
  assert.deepEqual(intactParts(two.slice(0, two.indexOf('"id":"s2"') + 5)), { workouts: rest.workouts });
  // A record that swallowed the Coach part is no record.
  const swallowed = `{"coach":{"consent":null},"workouts":[{"id":"a","coach":${JSON.stringify(coach)}},{"id":"b`;
  assert.ok(!JSON.stringify(intactParts(swallowed) || {}).includes(MARK));
  assert.equal(intactParts(`{"unit":"${MARK}","theme":"my knee","reminder":{"time":"${MARK}"}}`), null);
  // Routines of a snapshot after two places of damage, and the log of Coach under the key of another list.
  assert.deepEqual(intactParts(`{"coach":{"goal":"x"y,"snapshots":[{"label":"x"},"routines":${JSON.stringify([routine(MARK)])}=,"week":{}}]},"targetW":60,"workouts":[]}`), { targetW: 60, workouts: [] });
  assert.deepEqual(intactParts(`{"targetW":60,"routines":[{"id":"l","summary":"${MARK}"}],"lang":"en"`), { targetW: 60 });
  // With damage in Coach as well: only whole parts.
  assert.equal(intactParts(at(0).replace('"goal":"', '"goal":').replace('"id":"b"', '"id":"b')).workouts, undefined);
  for (const nothing of ['', '[1,2]', 'null', '{', '{"coach":{"profile":{"goal":"MARKER"']) assert.equal(intactParts(nothing), null);
});

test('no text can keep the server busy', () => {
  for (const [name, text] of Object.entries({ escapes: '{"workouts":"' + '\\"'.repeat(2e6), nested: '{"x":' + '{"week":'.repeat(5e5), lists: '{"x"' + '"workouts":[{"a":1},'.repeat(2e5),
    keys: '{"x"' + '"week":{},'.repeat(4e5), spaces: '{"week":' + ' '.repeat(4e6), quotes: '{' + '"'.repeat(4e6), brackets: '{"workouts":' + '['.repeat(4e6) })) {
    const start = Date.now();
    intactParts(text);
    assert.ok(Date.now() - start < 3000, `${name}: ${Date.now() - start} ms`);
  }
});
