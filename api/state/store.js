/* The saved profile of each person: loading, merging a save into it, and keeping what a save
   displaces. docs/SYNC.md explains why. All of it is synchronous and runs under one lock, so
   neither another request nor the owner's command sees or changes anything in the middle. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import Database from 'better-sqlite3';
import { intactParts } from './damaged.js';
import { LISTS, MAPS, canon, keyOf, missingIn, partsOf, sameOrder, tidy, unitOf } from './displaced.js';
import { mergeStates } from './merge-states.js';
import { WHOLE as ONE_VALUE, isMap, same } from './state.js';
import { inUnit } from './units.js';

export const KEEP_DAYS = 30;
export const LIMITS = {
  entries: 20_000, stateBytes: 5_000_000,    // the request may have 6,000,000: see routes.js
  versions: 500, versionBytes: 8_000_000,    // compressed, per person, like the next two
  oldVersions: 100_000,                      // only their IDs, about 120 bytes each: years
  displacedBytes: 10_000_000,
  oldPageBytes: 10_000_000,                  // apart, and never dropped to make room: see keepOldPage
  ops: 500, opBytes: 2_000_000,
  clashes: 100, clashBytes: 200_000
};
const DAY = 86_400_000;
const PART = 24, EACH_PART = new RegExp(`.{${PART}}`, 'g');   // hex digits for one record: its hash, the first says if it is a routine
const WHOLE = ['replaced', 'outside', 'restored'];

export class StateError extends Error {
  // `more` goes to the client, `cause` only to the log.
  constructor(status, code, message, { cause, ...more } = {}) { super(message, { cause }); Object.assign(this, { status, code, more }); }
}
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
export const tagOf = userId => crypto.createHash('sha256').update(`rev:${userId}`).digest('base64url').slice(0, 8);
const zip = value => zlib.gzipSync(JSON.stringify(value));
const unzip = blob => JSON.parse(zlib.gunzipSync(blob));
const full = error => ['ENOSPC', 'EDQUOT', 'SQLITE_FULL'].includes(error?.code);
const agreedAt = state => { const at = state?.coach?.consent?.agreedAt; return at ? new Date(at).getTime() || 0 : 0; };

/* Is the version of another account? Its last part says whose it is, so nothing has to be read. */
const revTag = rev => (/^[\w-]{22}\.[\w-]{8}$/.test(rev) ? rev.slice(23) : null);
export const foreignRev = (userId, rev) => ![null, tagOf(userId)].includes(revTag(rev));

/* The Coach consent in the text of a damaged file. One that can be read as null is withdrawn, as in a
   file that is whole. Inside somebody's own words the quotes have a \\ before them. */
const withdrawnInText = text => /"(?:consent|coach)"\s*:\s*null\b/.test(text);
function agreedInText(text) {
  const start = text.search(/"coach"\s*:\s*\{/);
  const [, at] = (start >= 0 && text.slice(start).match(/"consent"\s*:\s*(?:\{[^{}]*?"agreedAt"\s*:\s*("[^"\\]*"|\d+))?/)) || [];
  return at ? agreedAt({ coach: { consent: { agreedAt: JSON.parse(at) } } }) : 0;
}
/* Has one copy of an old page everything of another one? Both as hashes, see hashesOf. */
function covers(big, small) {
  const all = new Set(big), routines = list => list.filter(part => part[0] === '1'), wanted = routines(small);
  let i = 0;
  for (const part of routines(big)) if (part === wanted[i]) i += 1;
  return i === wanted.length && small.every(part => all.has(part));
}
function hashesOf(content) {
  const { order, rest } = partsOf(content), hash = mark => text => mark + sha(text).slice(1, PART);
  return [...new Set([...order.map(hash('1')), ...rest.map(hash('0'))])];
}

/* What is wrong with a state somebody sent, or null. */
export function shapeError(state, limits = LIMITS) {
  if (!isMap(state)) return 'state must be an object';
  for (const k of LISTS) if (state[k] != null && !Array.isArray(state[k])) return `${k} must be a list`;
  for (const k of MAPS) if (state[k] != null && !isMap(state[k])) return `${k} must be an object`;
  return tooMany(state, limits);
}
function tooMany(state, limits) {
  for (const k of LISTS) if (state[k]?.length > limits.entries) return `${k} has over ${limits.entries} entries`;
  for (const [k, value] of Object.entries(state)) if (isMap(value) && Object.keys(value).length > limits.entries) return `${k} has over ${limits.entries} entries`;
  return null;
}

export function stateStore({ db, dataDir, limits: own = {}, now = Date.now }) {
  const limits = { ...LIMITS, ...own };
  const fileOf = userId => path.join(dataDir, `state-${userId.replace(/[^a-zA-Z0-9_-]/g, '')}.json`);
  const sql = Object.fromEntries(Object.entries({
    row: 'SELECT * FROM state_files WHERE user_id=?',
    people: 'SELECT user_id FROM state_files',
    addRow: 'INSERT OR IGNORE INTO state_files (user_id) VALUES (?)',
    setCurrent: 'UPDATE state_files SET rev=@rev, file_hash=@hash, pending_rev=NULL, pending_hash=NULL, pending_op=NULL, pending_off=0 WHERE user_id=@userId',
    setPending: 'UPDATE state_files SET pending_rev=@rev, pending_hash=@hash, pending_op=@op, pending_off=@offAt WHERE user_id=@userId',
    setOff: 'UPDATE state_files SET coach_off_at=max(coach_off_at, ?) WHERE user_id=?',
    version: 'SELECT body, coach FROM state_versions WHERE user_id=? AND rev=?',
    addVersion: 'INSERT INTO state_versions (user_id,rev,size,body,coach) VALUES (@userId,@rev,@size,@body,@coach)',
    replaced: 'UPDATE state_versions SET replaced_at=? WHERE user_id=? AND rev<>? AND replaced_at IS NULL',
    dropVersion: 'DELETE FROM state_versions WHERE user_id=? AND rev=?',
    dropVersions: 'DELETE FROM state_versions WHERE user_id=? AND rev IS NOT ?',
    isOld: 'SELECT 1 FROM state_old_versions WHERE user_id=? AND rev=?',
    addOld: 'INSERT OR IGNORE INTO state_old_versions (user_id,rev) SELECT user_id, rev FROM state_versions WHERE id=?',
    limitOld: 'DELETE FROM state_old_versions WHERE user_id=@userId AND id <= (SELECT id FROM state_old_versions WHERE user_id=@userId ORDER BY id DESC LIMIT 1 OFFSET @limit)',
    dropOld: 'DELETE FROM state_old_versions WHERE user_id=?',
    addOldPage: `INSERT INTO state_displaced (user_id,at,reason,hash,size,workouts,body,session,proven,parts)
      VALUES (@userId,@at,'old page',@hash,@size,@workouts,@body,@session,@proven,@parts)`,
    oldPages: "SELECT id, session, proven, size, parts FROM state_displaced WHERE user_id=? AND reason='old page' ORDER BY id DESC",
    seenAgain: 'UPDATE state_displaced SET at=? WHERE id=?',
    dropCopy: 'DELETE FROM state_displaced WHERE id=?',
    allOldPages: `SELECT id, user_id AS user, at, proven, workouts, body FROM state_displaced
      WHERE reason='old page' AND (@user IS NULL OR user_id=@user) AND (@id IS NULL OR id=@id) ORDER BY at DESC, id DESC`,
    clientOf: 'SELECT client_id, state FROM assigned_sessions WHERE id=?',
    addDisplaced: `INSERT INTO state_displaced (user_id,at,reason,hash,size,workouts,body,coach,pending) VALUES (@userId,@at,@reason,@hash,@size,@workouts,@body,@coach,@pending)
      ON CONFLICT (user_id,hash,pending) DO UPDATE SET at=excluded.at, size=excluded.size, workouts=excluded.workouts, body=excluded.body, coach=excluded.coach`,
    // A copy that was there already keeps its place in the list and gets the new time.
    againDisplaced: `UPDATE state_displaced AS old SET at=(SELECT at FROM state_displaced AS new WHERE new.user_id=old.user_id AND new.hash=old.hash AND new.pending=1)
      WHERE user_id=@userId AND pending=0 AND hash IN (SELECT hash FROM state_displaced WHERE user_id=@userId AND pending=1)`,
    dropAgain: 'DELETE FROM state_displaced WHERE user_id=@userId AND pending=1 AND hash IN (SELECT hash FROM state_displaced WHERE user_id=@userId AND pending=0)',
    confirmDisplaced: 'UPDATE state_displaced SET pending=0 WHERE user_id=@userId AND pending=1',
    dropPending: 'DELETE FROM state_displaced WHERE user_id=? AND pending=1',
    op: 'SELECT * FROM state_ops WHERE user_id=? AND op=?',
    addOp: 'INSERT INTO state_ops (user_id,op,at,body_hash,size,clashes) VALUES (@userId,@op,@at,@bodyHash,@size,@clashes)',
    dropOp: 'DELETE FROM state_ops WHERE user_id=? AND op=?',
    dropOps: 'DELETE FROM state_ops WHERE user_id=?',
    received: `INSERT INTO sync_receipts(client_id,personal_state_received_at) VALUES (?,?)
      ON CONFLICT(client_id) DO UPDATE SET personal_state_received_at=excluded.personal_state_received_at`,
    assigned: "SELECT id,scheduled_date,prescription_json,actual_json,summary_json,started_at,client_finished_at,received_at FROM assigned_sessions WHERE client_id=? AND state='finished'"
  }).map(([name, text]) => [name, db.prepare(text)]));
  const transaction = fn => db.transaction(fn).immediate();
  db.pragma('secure_delete = ON');           // what is forgotten or purged is overwritten

  /* ---------- the lock ---------- */
  // Of its own, because one save commits several times in coaching.sqlite. SQLite gives it back
  // when a process dies.
  const lock = new Database(path.join(dataDir, 'state-lock.sqlite'), { timeout: 2000 });
  function locked(fn) {
    try { lock.exec('BEGIN IMMEDIATE'); }
    catch (error) { throw error.code?.startsWith('SQLITE_BUSY') ? new StateError(503, 'BUSY', 'the profile is being changed, try again', { cause: error }) : error; }
    try { return fn(); } finally { lock.exec('ROLLBACK'); }
  }

  /* ---------- assigned results ---------- */
  // They live in coaching.sqlite; a copy sent by a client never replaces them.
  function assignedResults(userId) {
    return sql.assigned.all(userId).map(row => ({
      id: row.id, d: row.scheduled_date, start: Date.parse(row.started_at), end: Date.parse(row.client_finished_at),
      name: JSON.parse(row.prescription_json).dayName, entries: JSON.parse(row.actual_json || '{"entries":[]}').entries || [],
      assignedSessionId: row.id, assignedPrescription: JSON.parse(row.prescription_json), assignedSync: 'synced',
      assignedReceivedAt: row.received_at, summary: JSON.parse(row.summary_json || 'null')
    }));
  }
  const without = (state, results) => {
    if (!state?.workouts || !results.length) return state;
    const ids = new Set(results.map(item => item.id));
    return { ...state, workouts: state.workouts.filter(item => !ids.has(item.id)) };
  };
  const withResults = (state, results) => (state && results.length ? { ...state, workouts: [...(without(state, results).workouts || []), ...results] } : state);

  /* The sets in a copy for a session that is finished here, where they differ from the result. */
  function otherSets(state, results) {
    const byId = new Map(results.map(item => [item.id, item])), unit = unitOf(state), clashes = [];
    for (const other of (byId.size && state?.workouts) || []) {
      const kept = byId.get(other.id);
      if (!kept || same(other.entries, kept.entries)) continue;
      const { assignedReceivedAt, assignedSync, ...copy } = other;
      if (mergeStates(null, { unit, workouts: [copy] }, { unit, workouts: [kept] }).clashes.length) clashes.push({ list: 'workouts', id: other.id, kept, other });
    }
    return clashes;
  }

  /* ---------- Coach consent ---------- */
  // A consent from before Coach was last switched off never counts again, from whatever copy.
  function consented(state, offAt) {
    if (!offAt || !state?.coach?.consent || agreedAt(state) > offAt) return state;
    return { ...state, coach: isMap(state.coach) ? { ...state.coach, consent: null } : null };
  }
  /* While Coach is off, its data is in the profile itself and nowhere else: in no version, copy,
     receipt or clash. Every one of those is made with these three. */
  const withoutCoach = ({ coach, ...state }) => state;
  const coachPart = (part, ...states) => (part && !states.every(agreedAt) ? withoutCoach(part) : part);
  const coachClashes = (clashes, on) => (on ? clashes : clashes.filter(c => c.list !== 'coach' && c.id !== 'coach'));
  function forgetCopies(userId) {
    db.prepare('UPDATE state_versions SET coach=NULL WHERE user_id=?').run(userId);
    db.prepare('DELETE FROM state_displaced WHERE user_id=? AND body IS NULL').run(userId);
    db.prepare('UPDATE state_displaced SET coach=NULL WHERE user_id=?').run(userId);
    for (const row of db.prepare(`SELECT id, clashes FROM state_ops WHERE user_id=? AND clashes LIKE '%"coach"%'`).all(userId)) {
      const { clashes, more } = JSON.parse(row.clashes);
      db.prepare('UPDATE state_ops SET clashes=? WHERE id=?').run(JSON.stringify({ clashes: coachClashes(clashes, false), more }), row.id);
    }
  }

  /* ---------- copies ---------- */
  function packed({ coach, _ts, _rev, active, ...state }) {
    const body = zip(state), part = coach == null ? null : zip(coach);
    return { body, coach: part, size: body.length + (part?.length || 0) + 200 };
  }
  const unpacked = row => ({ ...(row.body ? unzip(row.body) : {}), ...(row.coach ? { coach: unzip(row.coach) } : {}) });
  function displace(userId, reason, state, pending = 0) {
    if (!state || !Object.keys(state).some(k => !['unit', '_ts', '_rev', 'active'].includes(k) && state[k] != null)) return;
    const { _ts, _rev, active, ...content } = state;
    sql.addDisplaced.run({ userId, reason, pending, at: now(), hash: sha(canon(content)), workouts: content.workouts?.length || 0, ...packed(content) });
  }
  /* A damaged file, unchanged, if a consent shows in it or in the confirmed version, or if there is no
     letter in it. Else only what is certainly not Coach data. All of it is in `coach`, so that
     forgetting Coach deletes it. Says what was kept, for the log. */
  function displaceText(userId, bytes, before) {
    const offAt = sql.row.get(userId)?.coach_off_at || 0, text = bytes.toString('utf8');
    if (!bytes.length) return 'it was empty';
    const on = [agreedAt(before), agreedInText(text)].some(at => at > offAt);
    const raw = on || !/[\p{L}\p{N}]/u.test(text), parts = raw ? null : intactParts(text);
    if (!raw && !parts) return 'nothing could be kept without a Coach consent, all of it is dropped';
    const coach = zip(!raw ? JSON.stringify(parts) : Buffer.from(text).equals(bytes) ? text : { base64: bytes.toString('base64') });
    sql.addDisplaced.run({ userId, reason: 'damaged', pending: 0, at: now(), hash: sha(bytes), workouts: 0, body: null, coach, size: coach.length + 200 });
    return raw ? 'a copy is kept unchanged' : 'its whole parts are kept, the rest is dropped: there is no Coach consent';
  }
  function addVersion(userId, state) {
    const rev = `${crypto.randomBytes(16).toString('base64url')}.${tagOf(userId)}`;
    // Without a consent, that there is none is all a later merge needs to know.
    sql.addVersion.run({ userId, rev, ...packed(state.coach && !agreedAt(state) ? { ...state, coach: { consent: null } } : state) });
    return rev;
  }
  function baseState(userId, rev) {
    const row = typeof rev === 'string' ? sql.version.get(userId, rev) : null;
    return row ? unpacked(row) : null;
  }
  /* Nothing from before says any more what was deleted, however old it is. `rev` stays. */
  function voidVersions(userId, rev = null) { sql.dropVersions.run(userId, rev); sql.dropOld.run(userId); }
  // The newest up to a number and a size. The first always stays, and so do the versions in `pinned`.
  function keepNewest(userId, table, count, bytes, { only = '1', pinned = [] } = {}) {
    let size = 0;
    const order = table === 'state_displaced' ? 'at DESC, id DESC' : 'id DESC';
    const over = db.prepare(`SELECT id, size${pinned.length ? ', rev' : ''} FROM ${table} WHERE user_id=? AND ${only} ORDER BY ${order}`).all(userId)
      .filter((row, i) => { size += row.size; return (i >= count || (i > 0 && size > bytes)) && !pinned.includes(row.rev); });
    for (const { id } of over.reverse()) {
      if (table === 'state_versions') sql.addOld.run(id);
      db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    }
  }
  function thinOut(userId) {
    // While a write is not settled, the file may have to be rebuilt from the version before it.
    const { rev, pending_rev } = sql.row.get(userId);
    keepNewest(userId, 'state_versions', limits.versions, limits.versionBytes, { pinned: [rev, pending_rev] });
    sql.limitOld.run({ userId, limit: limits.oldVersions });
    keepNewest(userId, 'state_displaced', Infinity, limits.displacedBytes, { only: "reason<>'old page'" });
    keepNewest(userId, 'state_ops', limits.ops, limits.opBytes);
  }

  /* ---------- the file ---------- */
  function readFile(userId) {
    try { return fs.readFileSync(fileOf(userId)); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  function flushFolder() {
    const fd = fs.openSync(dataDir, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  function writeFile(userId, text) {
    const file = fileOf(userId), temp = `${file}.tmp`;
    try {
      const fd = fs.openSync(temp, 'w');
      try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(temp, file);
    } catch (error) { try { fs.rmSync(temp, { force: true }); } catch { /* the next save overwrites it */ } throw error; }
    flushFolder();
  }
  const switchOff = (userId, offAt) => { sql.setOff.run(offAt, userId); forgetCopies(userId); };
  /* Everything that goes with a write counts from here on, and not before. */
  function confirm(userId, { op, offAt }) {
    for (const step of ['againDisplaced', 'dropAgain', 'confirmDisplaced']) sql[step].run({ userId });
    if (offAt) switchOff(userId, offAt);
    if (op) sql.received.run(userId, new Date(now()).toISOString());
    thinOut(userId);
  }
  function finish(userId, row) {
    transaction(() => {
      sql.setCurrent.run({ userId, rev: row.pending_rev, hash: row.pending_hash });
      sql.replaced.run(now(), userId, row.pending_rev);
      confirm(userId, { op: row.pending_op, offAt: row.pending_off });
    });
  }
  /* What became of the write that was on its way?
     - It is the file: finish it.
     - The file is the one before: it never happened, and nobody was told that it did, because a save
       is answered only after its last mark. Everything that goes with it is undone.
     - Neither: it may have been the file for a while. Its state is kept whole. */
  function settle(userId, hash, results) {
    const row = sql.row.get(userId);
    if (!row?.pending_hash) return row;
    if (hash === row.pending_hash) { flushFolder(); finish(userId, row); return sql.row.get(userId); }
    transaction(() => {
      const isNew = row.pending_rev !== row.rev;
      if (hash === row.file_hash) sql.dropPending.run(userId);
      else {
        if (isNew) displace(userId, 'outside', without(baseState(userId, row.pending_rev), results));
        confirm(userId, { offAt: row.pending_off });
      }
      if (isNew) sql.dropVersion.run(userId, row.pending_rev);
      if (row.pending_op) sql.dropOp.run(userId, row.pending_op);
      sql.setCurrent.run({ userId, rev: row.rev, hash: row.file_hash });
    });
    return sql.row.get(userId);
  }

  /* Everything that changes a profile ends here, saves and restores alike. It applies the rules for
     Coach. `copies` is given the new state and says what to keep, as [reason, part, whose]; that is in
     the first commit, before the file is touched: a copy of what is lost exists before it is lost. */
  function commit(userId, current, wanted, { copies = () => [], op = null, bodyHash, clashes = [] } = {}) {
    let next = consented(wanted, current.offAt);
    // Here it is switched off: from this time on, or from the consent if that phone's clock is ahead.
    const had = agreedAt(current.state), offAt = had && !agreedAt(next) ? Math.max(now(), had) : 0;
    next = consented(next, offAt);
    const listed = shortened(coachClashes(clashes, agreedAt(next)));
    const text = JSON.stringify(next), hash = sha(text), writes = hash !== current.hash;
    const content = state => { const { _ts, _rev, active, ...rest } = without(state, current.results); return rest; };
    const changed = !current.rev || (() => { const a = content(next), b = content(current.state); return JSON.stringify(a) !== JSON.stringify(b) && canon(a) !== canon(b); })();
    let rev = current.rev;
    transaction(() => {
      sql.addRow.run(userId);
      for (const [reason, part, whose] of copies(next)) displace(userId, reason, coachPart(part, whose, next), 1);
      if (changed) rev = addVersion(userId, next);
      if (op) { const text = JSON.stringify(listed); sql.addOp.run({ userId, op, at: now(), bodyHash, size: text.length + 200, clashes: text }); }
      if (writes) sql.setPending.run({ userId, rev, hash, op, offAt });
      else confirm(userId, { op, offAt });
    });
    const done = { rev, state: next, listed };
    if (!writes) return done;
    try { writeFile(userId, text); }
    catch (error) {
      let row;
      try { const bytes = readFile(userId); row = settle(userId, bytes && sha(bytes), current.results); } catch { /* not known: the next access finds out */ }
      if (row && row.file_hash !== hash) throw error;
      throw unconfirmed(error);
    }
    try { finish(userId, sql.row.get(userId)); } catch (error) { throw unconfirmed(error); }
    return done;
  }
  const unconfirmed = cause => new StateError(500, 'UNCONFIRMED', 'the save may have arrived, send it again', { cause });

  /* The current state, after making sure that the file is what the last save left. */
  function open(userId) {
    fs.rmSync(`${fileOf(userId)}.tmp`, { force: true });   // left by a stopped process: nobody writes now
    const bytes = readFile(userId), hash = bytes && sha(bytes), results = assignedResults(userId);
    let row = settle(userId, hash, results) || {}, value = null;
    try { value = JSON.parse(bytes); } catch { /* damaged */ }
    const read = isMap(value) ? tidy(value) : null, state = consented(read, row.coach_off_at);
    const current = (extra = {}) => ({ state, rev: row.rev || null, hash, offAt: row.coach_off_at || 0, results, ...extra });

    if (hash !== (row.file_hash || null)) {
      const before = baseState(userId, row.rev);
      if (read) takeOver(userId, { bytes, hash, value, state, before, results });
      else {
        let kept = '';
        transaction(() => {
          sql.addRow.run(userId);
          if (bytes && withdrawnInText(bytes.toString('utf8'))) switchOff(userId, Math.max(now(), agreedAt(before)));
          if (bytes) kept = displaceText(userId, bytes, before);
          // Nothing to rebuild from: noted, so that this is done and said once. The next save replaces the file.
          if (!before) { voidVersions(userId); sql.setCurrent.run({ userId, rev: null, hash }); }
          thinOut(userId);
        });
        row = sql.row.get(userId);
        if (bytes) console.error(`state: damaged file of ${userId}, ${before ? 'rebuilt from the last version' : 'the profile is empty'}; ${kept}`);
        else if (before) console.error(`state: missing file of ${userId}, rebuilt from the last version`);
        if (!before) return current();
        const last = consented(before, row.coach_off_at);
        commit(userId, current({ state: last }), withResults({ ...last, _ts: now() }, results));
        return open(userId);
      }
      row = sql.row.get(userId);
    }
    if (state !== read) {
      commit(userId, current(), state);      // Coach reads the file itself: no old consent stays in it
      return open(userId);
    }
    return current();
  }
  /* Something else wrote the file: an old image, a restored folder, or this is the first time. It
     may lack what clients have seen, so no version from before may say what was deleted. */
  function takeOver(userId, { bytes, hash, value, state, before, results }) {
    console.log(`state: ${before ? 'changed outside' : 'taken over'}`, userId);
    const offAt = agreedAt(before) && !agreedAt(state) ? Math.max(now(), agreedAt(before)) : 0;
    transaction(() => {
      sql.addRow.run(userId);
      if (offAt) switchOff(userId, offAt);       // first: it clears the copies there are
      if (shapeError(value, { entries: Infinity })) displaceText(userId, bytes, before);
      if (before && missingIn(state, before)) displace(userId, 'outside', coachPart(without(before, results), before, state));
      voidVersions(userId);
      sql.dropOps.run(userId);
      sql.setCurrent.run({ userId, rev: addVersion(userId, state), hash });
      thinOut(userId);
    });
  }
  const shown = (userId, { state, rev, results }) => {
    const all = withResults(state || (results.length ? {} : null), results);
    return { state: all && rev ? { ...all, _rev: rev } : all, rev, owner: userId };
  };

  /* ---------- load and save ---------- */
  /* `base` is the version the client has. Is it still known? After a restored backup it is not, and
     the client must not take what is missing here for deleted. `baseOld`: it was dropped only because
     of its age, number or size, so the state of now was made from it. */
  function load(userId, base = null) {
    return locked(() => {
      try {
        const current = open(userId), baseKnown = !!base && !!sql.version.get(userId, base);
        return { ...shown(userId, current), baseKnown, baseOld: !!base && !baseKnown && !!sql.isOld.get(userId, base) };
      }
      catch (error) {
        // No room to note what was found. Reading still works; without a rev the next save has no base.
        const bytes = full(error) && readFile(userId);
        if (!bytes) throw error;
        console.error('state: loaded without a version', error.message);
        const offAt = sql.row.get(userId)?.coach_off_at || 0;
        return { ...shown(userId, { state: consented(tidy(JSON.parse(bytes)), offAt), rev: null, results: assignedResults(userId) }), baseKnown: false, baseOld: false };
      }
    });
  }

  function save(userId, { state, base = null, replace = false, op = null, bodyHash = null }) {
    return locked(() => {
      const current = open(userId);
      const known = op && sql.op.get(userId, op);
      if (known) {
        if (known.body_hash !== bodyHash) throw new StateError(422, 'OP_REUSED', 'this op was used for another save');
        const { clashes, more } = JSON.parse(known.clashes);
        return { ...shown(userId, current), clashes, moreClashes: more, repeat: true };
      }
      if (replace && base !== current.rev) throw new StateError(409, 'CHANGED', 'the profile has changed since', { rev: current.rev });

      const { results } = current;
      const from = replace ? null : baseState(userId, base);
      let sent = consented(tidy(state), current.offAt);
      const clashes = otherSets(sent, results), sets = [[sent, [...clashes]], [current.state, otherSets(current.state, results)]];
      sent = without(sent, results);
      let next = { ...sent, _ts: Math.max(Number(sent._ts) || 0, Number(current.state?._ts) || 0) };
      if (!replace) {
        const merged = mergeStates(from && withResults(from, results), withResults(sent, results), withResults(current.state || {}, results));
        clashes.push(...merged.clashes);
        next = merged.state;
        // The version it was made from has no Coach data. The one side that has a consent since then
        // is the one that knows.
        const on = [sent, current.state].filter(agreedAt);
        if (from && !agreedAt(from) && on.length === 1) {
          next = { ...next, coach: on[0].coach };
          clashes.splice(0, Infinity, ...coachClashes(clashes, false));
        }
      }
      next = withResults(tidy(next), results);
      checkSize(next);
      const done = commit(userId, current, next, {
        op, bodyHash, clashes,
        copies(saved) {
          const server = without(current.state, results), result = without(saved, results), gone = missingIn(result, server);
          return [
            [replace ? 'replaced' : 'changed', gone && (replace ? server : gone), current.state],
            ['not used', missingIn(result, sent, from), sent],
            ...sets.filter(([, other]) => other.length).map(([side, other]) => ['not used', { unit: unitOf(side), workouts: other.map(clash => clash.other) }, side])
          ];
        }
      });
      return { ...shown(userId, { ...done, results }), clashes: done.listed.clashes, moreClashes: done.listed.more };
    });
  }
  const sizeError = state => tooMany(state, limits) || (Buffer.byteLength(JSON.stringify(state)) > limits.stateBytes ? `the profile has over ${limits.stateBytes} bytes` : null);
  function checkSize(state) { if (sizeError(state)) throw new StateError(413, 'TOO_LARGE', 'the profile would be too large'); }
  function shortened(clashes) {
    let bytes = 0;
    const fit = clashes.slice(0, limits.clashes).filter(clash => (bytes += Buffer.byteLength(JSON.stringify(clash))) <= limits.clashBytes);
    return { clashes: fit, more: clashes.length - fit.length };
  }

  /* ---------- old pages ---------- */
  function profileOf(person) {
    let state = null;
    try { state = JSON.parse(readFile(person)); } catch { /* damaged */ }
    return isMap(state) ? tidy(state) : baseState(person, sql.row.get(person)?.rev);
  }
  /* Whose data is it? Only the version a page was loaded from proves that: `proven`, the tag in its
     _rev. Who has the same workouts is a hint. So it is not stored, but looked up for the owner: in
     how many workouts each profile, or a session of a trainer, agrees, and how many are in no profile
     at all. */
  function oldPages({ user = null, id = null } = {}) {
    const owners = new Map(), rows = sql.allOldPages.all({ user, id });
    if (!rows.length) return [];
    const files = fs.readdirSync(dataDir).map(name => /^state-([\w-]+)\.json$/.exec(name)?.[1]).filter(Boolean);
    for (const person of new Set([...files, ...sql.people.pluck().all()])) {
      for (const w of profileOf(person)?.workouts || []) {
        const key = keyOf('workouts', w);
        if (!owners.has(key)) owners.set(key, new Set());
        owners.get(key).add(person);
      }
    }
    return rows.map(({ body, ...row }) => {
      const matches = new Map();
      let content = null, nowhere = 0;
      try { content = unzip(body); } catch { /* shown as such */ }
      for (const w of content?.workouts || []) {
        const here = new Set(owners.get(keyOf('workouts', w)));
        let found = here.size > 0;
        for (const id of new Set([w.assignedSessionId, w.id])) {
          const session = typeof id === 'string' && sql.clientOf.get(id);
          if (session) { here.add(session.client_id); found ||= session.state === 'finished'; }
        }
        for (const person of here) matches.set(person, (matches.get(person) || 0) + 1);
        if (!found) nowhere += 1;
      }
      return { ...row, content, nowhere, matches: new Map([...matches].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1))) };
    });
  }
  const hasAll = (state, results, content) => !missingIn(withResults(state || {}, results), without(content, results)) && sameOrder(state, content) && !otherSets(content, results).length;
  /* The page is told to reload, but signing out there deletes its data, so this can become the only
     copy: it is on disk before the page is answered. Nothing is kept if the profile has all of it. A
     copy never changes. It goes only when another one of the same signed-in browser, loaded from the
     same account, has everything in it, whichever came first: two tabs can send different work. */
  function keepOldPage(userId, cookie, state) {
    const { coach, ...content } = tidy(state);
    checkSize(content);
    locked(() => {
      const { state: server, results } = open(userId);
      if (hasAll(server, results, content)) return;
      const session = sha(`old page:${cookie}`), proven = revTag(state._rev) || '';
      const mine = hashesOf(content), rows = sql.oldPages.all(userId), covered = [];
      for (const row of rows) {
        if (row.session !== session || row.proven !== proven) continue;
        const theirs = row.parts.toString('hex').match(EACH_PART);
        if (covers(theirs, mine)) return sql.seenAgain.run(now(), row.id);
        if (covers(mine, theirs)) covered.push(row);
      }
      const parts = Buffer.from(mine.join(''), 'hex'), copy = packed(content), sum = list => list.reduce((n, { size }) => n + size, 0);
      const row = { userId, at: now(), session, proven, parts, workouts: content.workouts?.length || 0, ...copy, size: copy.size + parts.length, hash: sha(`${session}:${proven}:${mine.join()}`) };
      if (sum(rows) - sum(covered) + row.size > limits.oldPageBytes) throw new StateError(507, 'DISK_FULL', 'there is no room for another copy of an old page, nothing was changed');
      transaction(() => {
        for (const { id } of covered) sql.dropCopy.run(id);
        sql.addOldPage.run(row);
      });
    });
  }

  /* Consent withdrawn or Coach forgotten: also out of every copy. */
  function forgetCoach(userId) {
    return locked(() => {
      const offAt = Math.max(now(), agreedAt(open(userId).state));
      transaction(() => { sql.addRow.run(userId); switchOff(userId, offAt); });
      open(userId);                          // takes it out of the file as well
      if (!emptyLog()) console.error('state: forgotten data may still be in the log of the database until the next clean-up', userId);
    });
  }
  /* What was deleted is still in the log of the database until this empties it. That fails while
     somebody else reads; the hourly clean-up tries again. */
  function emptyLog() {
    const wait = db.pragma('busy_timeout', { simple: true });
    try {
      db.pragma('busy_timeout = 200');
      return db.pragma('wal_checkpoint(TRUNCATE)')[0].busy === 0;
    } catch { return false; } finally { db.pragma(`busy_timeout = ${wait}`); }
  }

  /* ---------- clean-up ---------- */
  // A few rows at a time, so that nobody waits for it.
  async function sweep() {
    const old = now() - KEEP_DAYS * DAY;
    for (const [table, column] of [['state_displaced', 'at'], ['state_versions', 'replaced_at'], ['state_ops', 'at']]) {
      const some = db.prepare(`SELECT id FROM ${table} WHERE ${column} < ? ORDER BY ${column} LIMIT 50`).pluck(), drop = db.prepare(`DELETE FROM ${table} WHERE id=?`);
      const few = () => transaction(() => some.all(old).map(id => { if (table === 'state_versions') sql.addOld.run(id); drop.run(id); }).length);
      while (locked(few)) await new Promise(resolve => setImmediate(resolve));
    }
    locked(emptyLog);
  }

  /* ---------- the owner's command ---------- */
  // Each first looks at what became of the last write: its copies count only when it is confirmed.
  function listDisplaced(userId) {
    return locked(() => {
      open(userId);
      return db.prepare('SELECT id, at, reason, size, workouts, proven FROM state_displaced WHERE user_id=? AND pending=0 ORDER BY at DESC, id DESC').all(userId);
    });
  }
  function displacedCopy(userId, id) {
    const row = db.prepare('SELECT * FROM state_displaced WHERE user_id=? AND id=? AND pending=0').get(userId, id);
    if (!row) throw new Error('no such copy');
    return row;
  }
  // The content, or a damaged file: as text, or as bytes if it is none.
  function showDisplaced(userId, id) {
    const row = locked(() => { open(userId); return displacedCopy(userId, id); });
    if (row.body) return unpacked(row);
    const text = unzip(row.coach);
    return typeof text === 'string' ? text : Buffer.from(text.base64, 'base64');
  }
  /* Whose profile a copy may go into. That of an old page only into the one the owner of this server
     names, and never into another one than that of the version in it. */
  function restoreInto(userId, row, owner) {
    if (row.reason !== 'old page') {
      if (owner) throw new StateError(422, 'NOT_AN_OLD_PAGE', '--owner is only for a copy of an old page');
      return userId;
    }
    if (!owner) throw new StateError(409, 'OWNER_NOT_PROVEN', 'it is not proven whose copy this is');
    if (row.proven && row.proven !== tagOf(owner)) throw new StateError(409, 'OTHER_ACCOUNT', `this copy is not of ${owner}: the version in it is of another account`);
    return owner;
  }

  /* Puts back what is missing now. `record` ("workouts:<id>", "week:1", "settings:targetW") puts one
     thing back over the present one, `replace` everything. Gives what is still different. */
  function restore(listedUnder, id, { record = null, replace = false, owner = null } = {}) {
    return locked(() => {
      const first = open(listedUnder), row = displacedCopy(listedUnder, id), userId = restoreInto(listedUnder, row, owner);
      const current = userId === listedUnder ? first : open(userId);
      if (!row.body) throw new Error('this is the text of a damaged file, it can only be shown');
      if (replace && !WHOLE.includes(row.reason)) throw new Error('only a copy of the whole profile can replace everything');
      const { results } = current, server = without(current.state, results) || {}, at = now();
      let copy = consented(inUnit(tidy(unpacked(row)), current.state ? unitOf(server) : unitOf(unpacked(row))), current.offAt);
      // A result for a trainer stays what it is, also when an old copy has it.
      if (record && results.some(result => record === `workouts:${result.id}`)) throw new Error('this is a result for a trainer, it cannot be replaced');
      copy = without(copy, results);
      // A copy says nothing about Coach if that was off, or forgotten since: then it stays as it is.
      const next = replace ? { coach: server.coach ?? null, ...copy } : { unit: unitOf(copy), ...server }, differs = missingIn(server, copy) || {}, still = [], put = [];
      if (!replace) {
        const wanted = name => record === name;
        for (const [k, value] of Object.entries(copy)) {
          if (k === 'unit') continue;
          if (LISTS.includes(k)) {
            const items = new Map((next[k] || []).map(item => [keyOf(k, item), item]));
            for (const item of value) {
              const key = keyOf(k, item), name = `${k}:${key}`;
              if (record ? !wanted(name) : items.has(key)) { if (!record && differs[k]?.includes(item)) still.push(name); continue; }
              items.set(key, { ...item, edited: at });
              put.push(name);
            }
            next[k] = [...items.values()];
          } else if (isMap(value) && !ONE_VALUE.includes(k) && (next[k] == null || isMap(next[k]))) {
            const part = { ...next[k] };
            for (const [key, v] of Object.entries(value)) {
              const name = `${k}:${key}`;
              if (record ? !wanted(name) : part[key] != null) { if (!record && !same(part[key], v)) still.push(name); continue; }
              part[key] = v;
              put.push(name);
            }
            next[k] = part;
          } else if (record ? wanted(`settings:${k}`) : next[k] == null) { next[k] = value; if (value != null) put.push(`settings:${k}`); }
          else if (!record && !same(next[k], value)) still.push(`settings:${k}`);
        }
        if (!put.length) return { put, still };
        next.workouts?.sort((a, b) => (String(a.d) < String(b.d) ? -1 : String(a.d) > String(b.d) ? 1 : (a.start || 0) - (b.start || 0)));
      }
      next._ts = Math.max(at, Number(current.state?._ts) || 0);
      const whole = withResults(next, results), tooLarge = sizeError(whole);
      if (tooLarge) throw new Error(`Too large with this copy: ${tooLarge}. Nothing was changed.\nPut back single records with --record <list>:<id>, or ask the person to delete something first.`);
      commit(userId, current, whole, { copies: saved => [[replace ? 'restored' : 'changed', replace ? server : missingIn(saved, server), current.state]] });
      return { put: replace ? ['everything'] : put, still };
    });
  }

  /* A copy of an old page does not name its owner. Those that this would delete, or that would keep
     data of this person, without it being certain, are `asked`: with any of them it
     deletes nothing, unless `oldPages` says that they go as well. `stay`: how many copies of others
     could still have something of this person. `emptied`: is the log of the database empty, too?
     `keepOthers`: a copy that is shown to be of another account goes to that account, and one kept for
     somebody else stays if it has workouts that no profile has. Those could be theirs.
     Nobody is asked about a copy if one profile that stays has all of it: then nothing is lost. */
  function purge(userId, { all = false, oldPages: also = false, keepOthers = false } = {}) {
    return locked(() => {
      const rev = all ? null : open(userId).rev, asked = [], theirs = [];
      const profiles = new Map(), profile = person => {
        if (!profiles.has(person)) profiles.set(person, { state: profileOf(person), results: assignedResults(person) });
        return profiles.get(person);
      };
      const elsewhere = ({ content, matches }) => [...matches].some(([person, n]) => {
        if (n < content.workouts.length || (all && person === userId)) return false;
        const { state, results } = profile(person);
        return !!state && hasAll(state, results, content);
      });
      let stay = 0;
      for (const copy of oldPages()) {
        const own = copy.user === userId, only = copy.matches.size === 1 && copy.matches.has(userId);
        if (copy.proven === tagOf(userId)) theirs.push(copy);
        else if (own ? (copy.proven || !only || copy.nowhere) && !elsewhere(copy) : !copy.proven && only) asked.push(copy);
        else if (!own && !copy.proven && (copy.matches.has(userId) || copy.nowhere || !copy.matches.size)) stay += 1;
      }
      if (asked.length && !also) return { asked, stay };
      const moved = new Map(), everyone = keepOthers ? sql.people.pluck().all() : [];
      const kept = copy => {
        if (!keepOthers) return false;
        const owner = copy.proven && everyone.find(person => tagOf(person) === copy.proven);
        if (owner) moved.set(copy.id, owner);
        return !!owner || (copy.user !== userId && copy.nowhere > 0);
      };
      const going = [...theirs, ...asked.filter(copy => !kept(copy))];
      transaction(() => {
        for (const [id, owner] of moved) db.prepare('UPDATE OR IGNORE state_displaced SET user_id=? WHERE id=?').run(owner, id);
        db.prepare('DELETE FROM state_displaced WHERE user_id=?').run(userId);
        for (const { id } of going) sql.dropCopy.run(id);
        sql.dropOps.run(userId);
        voidVersions(userId, rev);
        // The time Coach was switched off stays: a phone may still hold the old consent.
        if (all) sql.setCurrent.run({ userId, rev: null, hash: null });
      });
      if (all) { for (const end of ['', '.tmp']) fs.rmSync(fileOf(userId) + end, { force: true }); flushFolder(); }
      return { done: true, asked, stay, emptied: emptyLog() };
    });
  }

  const coachOffAt = userId => sql.row.get(userId)?.coach_off_at || 0;

  return { load, save, coachOffAt, keepOldPage, forgetCoach, sweep, listDisplaced, showDisplaced, oldPages, restore, purge, emptyLog, close: () => lock.close() };
}
