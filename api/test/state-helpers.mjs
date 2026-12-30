/* The real server on throwaway data, and small devices that talk to it. docs/SYNC.md */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { openCoachingDb } from '../coaching/db.js';
import { canon } from '../state/displaced.js';
import { mergeStates, markEdits } from '../state/merge-states.js';
import { stateStore } from '../state/store.js';
import { tempCoachingData } from './coaching-helpers.mjs';

const TEST = path.dirname(fileURLToPath(import.meta.url));
export const API = path.resolve(TEST, '..');
const SECRET = 'c'.repeat(64);
export const newOp = () => crypto.randomBytes(18).toString('base64url');
export const unzip = blob => (blob ? JSON.parse(zlib.gunzipSync(blob)) : null);

export async function startServer(t, { users = ['ana', 'ben'], code = API, env: more = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transforma-state-'));
  fs.writeFileSync(path.join(dir, 'secret'), SECRET);
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: [...users.map(id => ({ id, name: id })), { id: 'boss', name: 'boss', admin: true }], creds: [], subs: [], invites: [] }));
  const faultFile = path.join(dir, 'fault'), portFile = path.join(dir, 'port');
  const env = { PATH: process.env.PATH, HOME: dir, DATA_DIR: dir, FAULT_FILE: faultFile, PORT: '0', PORT_FILE: portFile, ORIGIN: 'http://localhost:8080', ...more };
  const started = Date.now();
  let child, exited, log = '';
  const server = {
    dir, port: 0,
    get log() { return log; },
    file: user => path.join(dir, `state-${user}.json`),
    read: user => JSON.parse(fs.readFileSync(server.file(user), 'utf8')),
    write: (user, state) => fs.writeFileSync(server.file(user), typeof state === 'string' ? state : JSON.stringify(state)),
    fault: text => (text ? fs.writeFileSync(faultFile, text) : fs.rmSync(faultFile, { force: true })),
    gone: () => exited,
    async start(from = code) {
      // The system gives the port, and the server says which: one that is looked up first can be taken by the
      // server of another test, which answers as well but does not know these people.
      fs.rmSync(portFile, { force: true });
      child = spawn(process.execPath, ['--import', path.join(TEST, 'state-faults.mjs'), 'server.js'], { cwd: from, env });
      child.stdout.on('data', d => { log += d; });
      child.stderr.on('data', d => { log += d; });
      exited = new Promise(resolve => child.once('exit', resolve));
      for (let i = 0; ; i++) {
        try { server.port = +fs.readFileSync(portFile, 'utf8'); if ((await fetch(`http://127.0.0.1:${server.port}/api/health`)).ok) return; }
        catch (error) { if (i > 200) throw new Error(`no server: ${log}`, { cause: error }); }
        await new Promise(r => setTimeout(r, 25));
      }
    },
    async stop() { child.kill('SIGKILL'); await exited; },
    async restart(from) { await server.stop(); await server.start(from); },
    // The same `n` is the same signed-in browser.
    cookie(user, n = 0) {
      const payload = `${user}:${started + 3_600_000 + n}:0`;
      return `gymsid=${payload}.${crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
    },
    async call(user, method = 'GET', body, route = '/api/data', cookie = user && server.cookie(user), headers = {}) {
      if (child.exitCode !== null || child.signalCode) throw new Error('the server is gone');     // its port can be somebody else's by now
      const res = await fetch(`http://127.0.0.1:${server.port}${route}`, {
        method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers }
      });
      const text = await res.text();
      return { status: res.status, headers: res.headers, ...(text && !res.headers.get('content-type')?.startsWith('text/html') ? JSON.parse(text) : {}) };
    },
    get: (user, base) => server.call(user, 'GET', undefined, base ? `/api/data?base=${base}` : '/api/data'),
    // Today's website: the state and nothing else.
    old: (user, state) => server.call(user, 'PUT', { state }),
    merge: (user, body) => server.call(user, 'PUT', body, '/api/data/merge'),
    save: (user, base, state, more = {}) => server.merge(user, { op: newOp(), owner: user, base, state, ...more }),
    sql(run) {
      const db = new Database(path.join(dir, 'coaching.sqlite'));
      db.pragma('busy_timeout = 5000');
      db.pragma('foreign_keys = OFF');
      try { return run(db); } finally { db.close(); }
    },
    displaced: user => server.sql(db => db.prepare('SELECT * FROM state_displaced WHERE user_id=? AND pending=0 ORDER BY id').all(user))
      .map(row => ({ ...row, state: { ...(row.body ? unzip(row.body) : {}), ...(row.body && row.coach ? { coach: unzip(row.coach) } : {}) } })),
    versions: user => server.sql(db => db.prepare('SELECT * FROM state_versions WHERE user_id=? ORDER BY id').all(user)),
    disable: (user, disabled = true) => server.call('boss', 'POST', { id: user, disabled }, '/api/admin/user/disable'),
    // A finished workout a trainer had assigned.
    assign(user, id, w, { state = 'finished', unit = 'kg' } = {}) {
      const at = '2026-09-07T07:00:00.000Z';
      server.sql(db => db.prepare(`INSERT OR REPLACE INTO assigned_sessions
        (id,occurrence_id,relationship_id,client_id,revision_id,state,started_at,client_finished_at,received_at,scheduled_date,time_zone,unit,prescription_json,actual_json,summary_json)
        VALUES (?,'o','r',?,'v',?,?,?,?,'2026-09-07','UTC',?,?,?,'{}')`)
        .run(id, user, state, at, at, at, unit, JSON.stringify({ dayName: 'Day', unit, exercises: [] }), JSON.stringify({ entries: [{ id: 'squat', sets: [{ w, r: 5, done: true }] }] })));
    },
    // Not spawnSync: that stops every test in this process, and the server closes a connection that waits too long.
    owner: (...args) => new Promise((resolve, reject) => {
      const run = spawn(process.execPath, ['state/history.js', ...args.map(String)], { cwd: API, env });
      let out = '', err = '';
      run.stdout.setEncoding('utf8').on('data', text => { out += text; });
      run.stderr.setEncoding('utf8').on('data', text => { err += text; });
      run.once('error', reject).once('close', code => resolve({ code, out, err }));
    })
  };
  t.after(async () => { await server.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  await server.start();
  return server;
}

export const workout = (id, w = 60, more = {}) => ({ id, d: '2026-09-01', start: 1, name: 'A', entries: [{ id: 'bench', sets: [{ w, r: 5, done: true }] }], ...more });
export const ids = (state, list = 'workouts') => (state?.[list] || []).map(item => item.id ?? item.d).sort();
export const weight = (state, id) => state.workouts.find(item => item.id === id)?.entries[0].sets[0].w;

/* The store itself, for what a server on a healthy disk does not show. */
export function store(t, options) {
  const dataDir = tempCoachingData('transforma-state-'), coaching = openCoachingDb({ dataDir });
  const states = stateStore({ db: coaching.db, dataDir, ...options });
  t.after(() => { states.close(); coaching.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { states, db: coaching.db, file: path.join(dataDir, 'state-ana.json') };
}
// Hard to compress: about 4 in 5 bytes stay.
export const noise = n => Array.from({ length: n / 10 }, () => Math.random().toString(36).slice(2, 12)).join('');

/* A device that follows docs/SYNC.md. `disk` is what survives if the app stops. */
export function device(server, user) {
  const own = { disk: { now: { workouts: [] }, base: null, seen: null, waiting: null }, clashes: [] };
  const clone = value => structuredClone(value);
  own.edit = change => {
    const next = clone(own.disk.now);
    change(next);
    own.disk.now = { ...markEdits(own.disk.now, next), _ts: Date.now() };
  };
  own.take = (answer, from) => {
    own.disk.now = mergeStates(from, own.disk.now, answer.state || {}).state;
    own.disk.base = answer.rev;
    own.disk.seen = answer.state;
    own.clashes.push(...(answer.clashes || []));
  };
  own.prepare = () => {
    own.disk.waiting ||= clone({ op: newOp(), owner: user, base: own.disk.base, state: own.disk.now });
    return own.disk.waiting;
  };
  own.answered = (body, answer) => {
    if (answer.status !== 200) return answer;
    own.disk.waiting = null;
    own.take(answer, body.state);
    return answer;
  };
  own.save = async () => { const body = own.prepare(); return own.answered(body, await server.merge(user, body)); };
  const content = state => { const { _ts, _rev, active, ...rest } = state || {}; return canon(rest); };
  own.unsent = () => !!own.disk.waiting || content(own.disk.now) !== content(own.disk.seen);
  own.load = async () => {
    if (own.disk.waiting) return own.save();
    const answer = await server.get(user, own.disk.base);
    if (answer.baseOld && !own.unsent()) own.disk.now = answer.state || {};
    own.take(answer, answer.baseKnown ? own.disk.seen : null);
    return answer;
  };
  return own;
}
