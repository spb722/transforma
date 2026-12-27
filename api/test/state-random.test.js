/* Random histories of two phones, an old web page and a file changed by something else, with messages that are lost, late
   or repeated, and a server that dies. Whatever happens: nothing the server took is lost, and in the
   end everybody has the same. More of them: STATE_SEEDS=2000 STATE_FIRST=1 node --test test/state-random.test.js */
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { device, startServer } from './state-helpers.mjs';
import { DEF } from '../state/state.js';

const SEEDS = Number(process.env.STATE_SEEDS || 60), FIRST = Number(process.env.STATE_FIRST || 1);
const POINTS = ['open', 'half', 'flush', 'rename', 'renamed', 'folder', 'flushed', 'answer'];

function dice(seed) {
  let a = seed * 2654435761 >>> 0;
  return n => { a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) % n; };
}
/* Every value somebody enters is a new number, so each can be found again. */
const values = state => [
  ...(state?.workouts || []).flatMap(w => (w.entries || []).flatMap(e => (e.sets || []).map(set => `w${set.r}`))),
  ...(state?.routines || []).map(r => `r${r.name}`), ...(state?.bodyweight || []).map(b => `b${b.note}`),
  ...(state?.targetNote ? [`t${state.targetNote}`] : [])
];
const comparable = ({ _ts, _rev, active, ...state }) => ({
  ...state, workouts: [...(state.workouts || [])].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ prs, ...w }) => w), exWeights: null
});

async function history(server, user, seed) {
  const roll = dice(seed), chance = percent => roll(100) < percent;
  const kind = { old: seed % 3 === 1, outside: seed % 5 === 2, replace: seed % 4 === 3, crash: server.mayDie };
  const strict = !kind.outside && !kind.replace;
  const phones = [device(server, user), device(server, user)], page = { state: null }, paged = new Set();
  const taken = new Set(), sentBodies = [], made = new Map();   // record -> { by, touched by, deleted }
  const saved = [];
  let count = 0;
  const value = () => { count += 1; return seed * 1000 + count; };

  const edit = (state, who) => {
    const list = state.workouts ||= [], n = roll(10);
    // What an old page does to a record never reaches the others.
    const touch = id => { const m = made.get(id); if (m && who !== 'page') m.by.add(who); };
    if (n < 4 || !list.length) {
      const id = `x${value()}`;
      made.set(id, { by: new Set([who]), gone: false });
      list.push({ id, d: `2026-09-0${1 + roll(9)}`, start: roll(3), name: 'A', entries: [{ id: ['bench', 'squat'][roll(2)], sets: [{ w: 20 + roll(100), r: value(), done: true }] }] });
    } else if (n < 6) { const w = list[roll(list.length)]; w.entries[0].sets[0].r = value(); touch(w.id); }
    else if (n === 6) { const [w] = list.splice(roll(list.length), 1); touch(w.id); if (made.has(w.id) && (who !== 'page' || made.get(w.id).by.has('page') && made.get(w.id).by.size === 1)) made.get(w.id).gone = true; }
    else if (n === 7) { const d = `2026-09-0${1 + roll(3)}`, note = value(); state.bodyweight = [...(state.bodyweight || []).filter(b => b.d !== d), { d, w: 70, note, t: Date.now() }]; }
    else if (n === 8) { const all = state.routines ||= []; if (all.length && chance(50)) all[roll(all.length)].name = value(); else { const id = value(); all.push({ id: `r${id}`, name: id, ex: [] }); } }
    else state.targetNote = value();
  };
  const alive = async () => { if (server.mayDie) await server.alive(); };
  /* Sends a body; `got` is what comes back, or null when the answer or the message is lost. */
  const sendOld = async state => {                              // told to reload; what it sent is kept
    let answer = null;
    try { answer = await server.old(user, state); } catch (error) { if (!server.mayDie) throw error; }
    if (answer) { assert.equal(answer.status, 426); for (const v of values(state)) paged.add(v); }
    await alive();
  };
  const send = async (body, { lost = false, unanswered = false } = {}) => {
    if (lost) return null;
    let answer = null;
    try { answer = await server.merge(user, body); }
    catch (error) { if (!server.mayDie) throw error; }
    if (answer?.status === 200) { for (const v of values(body.state)) taken.add(v); }
    else if (answer) assert.ok([409, 500].includes(answer.status), JSON.stringify(answer).slice(0, 300));
    await alive();
    return unanswered ? null : answer;
  };

  const steps = 25 + roll(20);
  for (let step = 0; step < steps; step++) {
    const at = roll(phones.length + (kind.old ? 1 : 0)), phone = phones[at], n = roll(100);
    if (server.mayDie && chance(15)) server.fault(`${POINTS[roll(POINTS.length)]}:kill`);
    if (!phone) {
      if (!page.state || n < 15) {                              // a page load, as today's website does it
        let loaded; try { loaded = await server.get(user); } catch (error) { if (!server.mayDie) throw error; await alive(); continue; }
        if (loaded.state && (!page.state || (loaded.state._ts || 0) >= (page.state._ts || 0))) page.state = structuredClone(loaded.state);
        page.state ||= { ...structuredClone(DEF), _ts: 1 };
      } else if (n < 60) { edit(page.state, 'page'); page.state._ts = Date.now(); }
      else await sendOld(structuredClone(page.state));
      continue;
    }
    if (n < 45) phone.edit(state => edit(state, at));
    else if (n < 80) {
      const body = phone.prepare(), answer = await send(body, { lost: chance(20), unanswered: chance(25) });
      sentBodies.push(body);
      if (answer) phone.answered(body, answer);
    } else if (n < 88 && sentBodies.length) await send(sentBodies[roll(sentBodies.length)]);   // a late or repeated message
    else if (n < 94) { try { await phone.load(); } catch (error) { if (!server.mayDie) throw error; await alive(); } }
    else if (kind.outside && fs.existsSync(server.file(user))) {
      if (saved.length && chance(50)) fs.writeFileSync(server.file(user), saved[roll(saved.length)]);
      else saved.push(fs.readFileSync(server.file(user)));
    } else if (kind.replace && !phone.disk.waiting && phone.disk.base) {
      const body = { ...phone.prepare(), state: { ...structuredClone(DEF), _ts: Date.now() }, replace: true };
      const answer = await send(body);
      if (answer?.status === 200) phone.disk.now = structuredClone(body.state), phone.answered(body, answer);
      else phone.disk.waiting = null;                          // the person did not ask again
    }
  }

  server.fault?.(null);
  await alive();
  if (page.state && kind.old) await sendOld(page.state);
  for (let round = 0; round < 3; round++) for (const phone of phones) { const body = phone.prepare(); phone.answered(body, await send(body)); }
  for (const phone of phones) await phone.load();
  const end = await server.get(user), found = new Set(values(end.state));
  for (const row of server.displaced(user)) for (const v of values(row.state)) found.add(v);
  assert.deepEqual([...taken].filter(v => !found.has(v)), [], 'taken by the server and not to be found');
  assert.deepEqual([...paged].filter(v => !found.has(v)), [], 'sent by the old page');
  for (const phone of phones) assert.deepEqual(comparable(phone.disk.now), comparable(end.state), 'the phones and the server have the same');
  const here = new Set((end.state?.workouts || []).map(w => w.id));
  const file = server.read(user);
  assert.deepEqual(comparable(file), comparable(end.state));
  if (!kind.replace) for (const [id, m] of made) {
    const wasSaved = [...m.by].some(who => who !== 'page');
    if (!m.gone && wasSaved) assert.ok(here.has(id), `${id} was never deleted`);
    if (strict && m.gone && m.by.size === 1 && wasSaved) assert.ok(!here.has(id), `${id} was deleted by the only one who knew it`);
  }
  return sentBodies.length;
}

const seeds = Array.from({ length: SEEDS }, (_, i) => FIRST + i);
describe('random histories', { concurrency: 8 }, () => {
  test('lost, late and repeated messages', async t => {
    const server = await startServer(t, { users: seeds.map(seed => `u${seed}`) });
    const work = [...seeds];
    let sent = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let seed = work.shift(); seed; seed = work.shift()) {
        try { sent += await history(server, `u${seed}`, seed); } catch (error) { error.message = `seed ${seed}: ${error.message}`; throw error; }
      }
    }));
    assert.ok(sent > SEEDS);
  });

  for (let part = 0; part < 4; part++) {
    test(`and a server that dies in the middle, ${part + 1} of 4`, async t => {
      const mine = seeds.slice(0, Math.ceil(SEEDS / 3)).filter(seed => seed % 4 === part), server = await startServer(t, { users: mine.map(seed => `u${seed}`) });
      server.mayDie = true;
      let deaths = 0;
      server.alive = async () => {
        server.fault(null);
        try { await server.call('nobody', 'GET', undefined, '/api/health'); } catch { deaths += 1; await server.gone(); await server.start(); }
      };
      for (const seed of mine) {
        try { await history(server, `u${seed}`, seed); } catch (error) { error.message = `seed ${seed}: ${error.message}`; throw error; }
      }
      assert.ok(deaths > 0);
    });
  }
});
