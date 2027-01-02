/* transforma-api — passkey (WebAuthn) auth + per-user state storage for transforma
   No framework, JSON-file storage, signed session cookies.               */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} from '@simplewebauthn/server';
import webpush from 'web-push';
import { pushAddress } from './push-services.js';
import { phoneService, readPhoneKey } from './push-phones.js';
import { newsPage, newsText, phoneWords } from './phone-words.js';
import * as coachConfig from './coach/config.js';
import * as coachJobs from './coach/jobs.js';
import { coachRoutes } from './coach/routes.js';
import { startCadence } from './coach/cadence.js';
import { loadCoachingConfig } from './coaching/config.js';
import { openCoachingDb } from './coaching/db.js';
import { coachingRoutes, relationshipHandlers } from './coaching/routes.js';
import { profileService } from './coaching/profiles.js';
import { invitationService } from './coaching/invitations.js';
import { relationshipService } from './coaching/relationships.js';
import { workspaceService } from './coaching/workspaces.js';
import { templateService } from './coaching/templates.js';
import { planService, validateWorkoutContent } from './coaching/plans.js';
import { occurrenceService } from './coaching/occurrences.js';
import { sessionService } from './coaching/sessions.js';
import { sessionFeedbackService } from './coaching/session-feedback.js';
import { contactService } from './coaching/contact.js';
import { detailsService } from './coaching/details.js';
import { mealService } from './coaching/meals.js';
import { validateDietContent } from './coaching/diets.js';
import { checkInService } from './coaching/check-ins.js';
import { progressService } from './coaching/progress.js';
import { historyService } from './coaching/history.js';
import { feeService } from './coaching/fees.js';
import { missedService } from './coaching/missed.js';
import { accountService } from './account.js';
import { HttpError } from './coaching/validation.js';
import { legalService } from './legal.js';
import { programRoutineId, programState } from './state/ready-plans.js';
import { stateRoutes } from './state/routes.js';
import { stateStore } from './state/store.js';

const PORT = +(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || '/data';
const RP_ID = process.env.RP_ID || 'localhost';
const ORIGIN = process.env.ORIGIN || 'http://localhost:8080';
const RP_NAME = process.env.RP_NAME || 'transforma';
// The phone app (docs/NATIVE_APP.md). All unset by default, which leaves the server website-only.
// A typo here would only show up as "sign in fails on some phones", so refuse to start instead.
function appSetting(name, pattern, example) {
  const entries = (process.env[name] || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const entry of entries) if (!pattern.test(entry)) throw new Error(`Invalid ${name} entry: ${entry} (expected ${example})`);
  return entries;
}
const APP_ORIGINS = appSetting('APP_ORIGINS', /^android:apk-key-hash:[A-Za-z0-9_-]{43}$/, 'android:apk-key-hash:<43 base64url characters>');
const IOS_APP_IDS = appSetting('IOS_APP_IDS', /^[A-Z0-9]{10}(\.[A-Za-z0-9-]+)+$/, 'TEAMID1234.com.example.app');
const ANDROID_PACKAGE = appSetting('ANDROID_PACKAGE', /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/, 'com.example.app');
if (ANDROID_PACKAGE.length > 1) throw new Error('ANDROID_PACKAGE takes one package name');
const ANDROID_CERTS = appSetting('ANDROID_CERT_SHA256', /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/i, '32 hex pairs separated by colons').map(s => s.toUpperCase());
if (!ANDROID_PACKAGE.length !== !ANDROID_CERTS.length) console.warn('ANDROID_PACKAGE and ANDROID_CERT_SHA256 only work together: assetlinks.json stays off until both are set.');
// Where a passkey may have been used. Only for passkeys: the origin check on coaching changes
// (coaching/access.js) still accepts the website alone.
const PASSKEY_ORIGINS = APP_ORIGINS.length ? [ORIGIN, ...APP_ORIGINS] : ORIGIN;
// Admin dashboard (issue): admins are matched by uid; INVITE_ONLY gates new signups behind a
// code the admin generates. Both default off so a fresh self-hosted instance stays open.
const ADMIN_UIDS = (process.env.ADMIN_UIDS || '').split(',').map(s => s.trim()).filter(Boolean);
// Username/password sign-in for the admin page. Off unless both are set; there is no default.
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || '').trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ADMIN_LOGIN = !!(ADMIN_USERNAME && ADMIN_PASSWORD);
const ADMIN_SESSION_HOURS = 12;
const INVITE_ONLY = /^(1|true|yes|on)$/i.test(process.env.INVITE_ONLY || '');
// 90 days keeps someone who trains a few times a week permanently signed in without a stolen
// cookie staying good for a year. Overridable because a family instance and one on the open
// internet don't want the same number. Only affects cookies minted from now on — the expiry is
// baked into each cookie when it's issued, so lowering this never cuts an existing session short.
const SESSION_DAYS = Math.max(1, +(process.env.SESSION_DAYS || 90) || 90);
const MAX_BODY = 5 * 1024 * 1024;
// Secure cookies require HTTPS; over plain http://localhost the flag would drop the cookie
const SECURE = /^https:/i.test(ORIGIN) ? ' Secure;' : '';

// Privacy policy, terms and who runs this server. Without that nobody is asked to agree.
const legal = legalService(process.env);

function fixedWindowLimiter(max, windowMs) {
  const entries = new Map();
  return key => {
    const now = Date.now();
    const entry = entries.get(key);
    if (!entry || entry.resetAt <= now) { entries.set(key, { count: 1, resetAt: now + windowMs }); return true; }
    entry.count += 1;
    return entry.count <= max;
  };
}
const allowRegistrationIp = fixedWindowLimiter(10, 10 * 60_000);
const allowRegistrationToken = fixedWindowLimiter(5, 10 * 60_000);
// Behind the bundled nginx every visitor shares one address, so this is an instance-wide limit.
const allowAdminLogin = fixedWindowLimiter(10, 10 * 60_000);
// The direct socket is authoritative. Reverse proxies should enforce their own edge limits;
// arbitrary forwarded headers are deliberately ignored here.
const requestIp = req => req.socket?.remoteAddress || 'unknown';

fs.mkdirSync(DATA, { recursive: true });
// 0700 is what stops the unprivileged user that Coach jobs run as from reading any of this —
// state files, db.json, the session secret, the provider credential. The Agent SDK process gets
// its job payload in a temp directory and nothing else. Best-effort: a bind-mounted host directory
// may refuse the chmod, and that is not a reason to refuse to boot.
try { fs.chmodSync(DATA, 0o700); } catch { /* host filesystem says no — carry on */ }

/* ---------- secret + db ---------- */
const secretFile = path.join(DATA, 'secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(secretFile, 'utf8').trim();

const dbFile = path.join(DATA, 'db.json');
let db = { users: [], creds: [], subs: [], invites: [] };
try { db = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch {}
db.subs = db.subs || [];
db.invites = db.invites || [];
db.coachingAdmissions = db.coachingAdmissions || [];
const isAdmin = user => !!user && (user.admin === true || ADMIN_UIDS.includes(user.id));
function saveDb() { atomicWrite(dbFile, JSON.stringify(db, null, 2)); }
function atomicWrite(file, content) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}
const stateFile = uid => path.join(DATA, 'state-' + uid.replace(/[^a-zA-Z0-9_-]/g, '') + '.json');
function readState(uid) {
  try { return JSON.parse(fs.readFileSync(stateFile(uid), 'utf8')); } catch { return null; }
}

/* ---------- trainer–client coaching ---------- */
const coachingConfig = loadCoachingConfig(process.env);
// Trainers are managed on the admin page and stored in db.json. TRAINER_UIDS only fills the list
// until it has been saved once. Every coaching service checks this same Set, so a change made
// here applies to the next request without a restart.
const envTrainers = [...coachingConfig.trainerIds];
if (!Array.isArray(db.trainers)) db.trainers = envTrainers;
coachingConfig.trainerIds.clear();
for (const id of db.trainers) coachingConfig.trainerIds.add(id);
const ignoredTrainers = envTrainers.filter(id => !coachingConfig.trainerIds.has(id));
if (ignoredTrainers.length) console.warn(`TRAINER_UIDS is no longer used for: ${ignoredTrainers.join(', ')}. Manage trainers on the admin page.`);
const coachingStore = openCoachingDb({
  dataDir: DATA,
  identities: {
    findUser: id => db.users.find(user => user.id === id) || null,
    isEnabled: id => {
      const user = db.users.find(candidate => candidate.id === id);
      return !!user && !user.disabled;
    }
  }
});
const isTrainer = user => !!user && coachingConfig.trainerIds.has(user.id);
const activeClients = uid => coachingStore.db.prepare("SELECT count(*) AS n FROM client_relationships WHERE trainer_id=? AND status='active'").get(uid).n;
const coachingProfiles = profileService(coachingStore, { config: coachingConfig });
const coachingInvitations = invitationService(coachingStore, { config: coachingConfig });
const coachingOccurrences = occurrenceService(coachingStore);
coachingOccurrences.catchUpAll();
setInterval(() => coachingOccurrences.catchUpAll(), 6 * 60 * 60 * 1000).unref();
const coachingRelationships = relationshipService(coachingStore, { beforeEnd: coachingOccurrences.endRelationship });
const validatePlanContent = (kind, value) => kind === 'workout' ? validateWorkoutContent(value) : validateDietContent(value);
const coachingTemplates = templateService(coachingStore, { validateContent: validatePlanContent });
const coachingPlans = planService(coachingStore, { validateContent: validatePlanContent, beforePublish: (relationshipId, kind) => { if (kind === 'workout') coachingOccurrences.catchUpRelationship(relationshipId) }, afterPublish: coachingOccurrences.reconcile, afterRemove: coachingOccurrences.removeAssignment });
const coachingSessions = sessionService(coachingStore, { beforeStart: coachingOccurrences.catchUpAll });
const coachingCheckIns = checkInService(coachingStore);
const coachingProgress = progressService(coachingStore, { readPersonalState: readState });
const coachingHistory = historyService(coachingStore, { readPersonalState: readState });
const coachingFees = feeService(coachingStore, { config: coachingConfig });
const coachingWorkspaces = workspaceService(coachingStore, {
  config: coachingConfig,
  identities: coachingStore.identities,
  readPersonalState: readState,
  occurrences: coachingOccurrences
});
// Shown on a locked phone, so a client reads what changed and nothing about it. Only the trainer's own news carry a client's name.
function coachingNews(userId, news, details) {
  const { title, body, tag } = newsText('en', news, details);
  sendPush(userId, { title, body, tag: `coaching-${tag}`, url: newsPage(news, details) }).catch(error => console.error('coaching push failed', error.message));
  phones.send(userId, news, details).catch(error => console.error('phone push failed', error.message));
}
const coachingMeals = mealService(coachingStore, { notify: coachingNews });
setInterval(coachingMeals.remind, 60 * 1000).unref();
const coachingHandlers = relationshipHandlers({
  store: coachingStore,
  profiles: coachingProfiles,
  invitations: coachingInvitations,
  relationships: coachingRelationships,
  workspaces: coachingWorkspaces,
  templates: coachingTemplates,
  plans: coachingPlans,
  occurrences: coachingOccurrences,
  sessions: coachingSessions,
  sessionFeedback: sessionFeedbackService(coachingStore),
  contacts: contactService(coachingStore),
  details: detailsService(coachingStore, { notify: coachingNews, emptyLog: () => states.emptyLog() }),
  meals: coachingMeals,
  checkIns: coachingCheckIns,
  progress: coachingProgress,
  history: coachingHistory,
  fees: coachingFees,
  notify: coachingNews,
  emptyLog: () => states.emptyLog(),
  config: coachingConfig
});
const readCoachingSession = req => {
  const user = readSession(req);
  return user ? { ...user, admin: isAdmin(user) } : null;
};

/* ---------- saved profiles ---------- */
const states = stateStore({ db: coachingStore.db, dataDir: DATA });
coachJobs.setCoachOff(states.coachOffAt);
const sweepStates = () => states.sweep().catch(error => console.error('state: clean-up', error.message));
setInterval(sweepStates, 60 * 60 * 1000).unref();
sweepStates();

/* ---------- notifications of the phone app (Firebase) ---------- */
const phones = phoneService({ db, save: saveDb, key: readPhoneKey(process.env.FIREBASE_KEY_FILE) });

/* ---------- missed workouts, for the trainer ---------- */
db.missedTold ||= {};
const missedWorkouts = missedService(coachingStore, { trainerIds: coachingConfig.trainerIds, told: db.missedTold, save: saveDb, notify: coachingNews });
setInterval(missedWorkouts.check, 10 * 60 * 1000).unref();

/* ---------- push notifications (Web Push / VAPID) ---------- */
const vapidFile = path.join(DATA, 'vapid.json');
let vapid;
try { vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8')); }
catch { vapid = webpush.generateVAPIDKeys(); fs.writeFileSync(vapidFile, JSON.stringify(vapid), { mode: 0o600 }); }
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || (SECURE ? ORIGIN : 'mailto:admin@localhost');
webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

const unknownSubs = db.subs.filter(s => !pushAddress(s?.endpoint)).length;
if (unknownSubs) console.error(`push: stored addresses skipped, not of a known push service: ${unknownSubs}`);

// web-push's own timeout only sees a silent connection: an answer that is cut off or never ends needs the second one.
const PUSH_LIMIT_MS = 10_000;
async function deliver(to, keys, body) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no complete answer in time')), PUSH_LIMIT_MS); });
  // urgency 'high' is the one lever we have over delivery speed — iOS/Android throttle
  // low-urgency background push more aggressively under battery-saving modes. TTL is left
  // at the library default (long) so a briefly-offline device still gets it once reconnected,
  // rather than risking it being dropped for the sake of shaving off latency that TTL doesn't
  // actually control anyway.
  try { await Promise.race([webpush.sendNotification({ endpoint: to, keys }, body, { urgency: 'high', timeout: PUSH_LIMIT_MS }), limit]); }
  finally { clearTimeout(timer); }
}

async function sendPush(userId, payload) {
  const subs = db.subs.filter(s => s.userId === userId);
  if (!subs.length) return;
  const body = JSON.stringify(payload);
  let dirty = false;
  await Promise.all(subs.map(async sub => {
    const to = pushAddress(sub.endpoint);
    if (!to) return;
    try { await deliver(to, sub.keys, body); }
    catch (e) {
      console.error('push send failed', userId, e.statusCode, e.body || e.message);
      if (e.statusCode === 404 || e.statusCode === 410) {
        db.subs = db.subs.filter(s => s.endpoint !== sub.endpoint); dirty = true;
      }
    }
  }));
  if (dirty) saveDb();
}

// For alerts nobody waits for: without a catch, a failed one would end the process.
const pushFailed = error => console.error('push failed', error.code || error.name);

// Rest-timer alerts: client schedules on start/extend, cancels on skip or on-screen completion —
// this only fires when the tab was backgrounded/suspended and never got to cancel it itself.
const restTimers = new Map(); // userId -> Timeout
function scheduleRestTimer(userId, sec) {
  const t = restTimers.get(userId);
  if (t) clearTimeout(t);
  restTimers.set(userId, setTimeout(() => {
    restTimers.delete(userId);
    const words = phoneWords(readState(userId)?.lang);
    sendPush(userId, { title: words.restOver, body: words.nextSet, tag: 'rest-timer' }).catch(pushFailed);
  }, sec * 1000));
}
function cancelRestTimer(userId) {
  const t = restTimers.get(userId);
  if (t) { clearTimeout(t); restTimers.delete(userId); }
}

// "Workout planned today" reminder — one per user per day, at their chosen time.
// Duplicated (not imported) from frontend/src/lib/history.js effectiveRoutineId — tiny pure helper, not worth sharing across the two runtimes.
function effectiveRoutineId(S, iso) {
  const ov = S.dayPlan?.[iso];
  if (ov === 'rest') return null;
  if (ov && S.routines?.some(r => r.id === ov)) return ov;
  const planned = programRoutineId(S, iso, iso);   // a ready-made plan, by the date of the person
  if (planned !== undefined) return planned;
  const wd = new Date(iso + 'T12:00:00').getDay();
  return S.week?.[wd] || null;
}
// Computes "now" in an arbitrary IANA zone (e.g. "Europe/Lisbon") instead of the server's own —
// each user's reminder fires by their own clock, wherever they and their phone actually are.
function userNow(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date());
    const g = t => parts.find(p => p.type === t)?.value;
    const date = `${g('year')}-${g('month')}-${g('day')}`;
    // Weekday is derived from the zone's own date, not the server's — a Sunday-evening review
    // has to be Sunday where the user is, which is what the reminder already assumes for time.
    return { date, hhmm: `${g('hour')}:${g('minute')}`, weekday: new Date(date + 'T12:00:00Z').getUTCDay() };
  } catch { return null; } // unknown/invalid tz string — skip this user rather than guess
}
setInterval(() => {
  for (const user of db.users) try {
    if (!db.subs.some(s => s.userId === user.id)) continue;
    const S = readState(user.id);
    if (!S?.reminder?.on) continue;
    const now = userNow(S.reminder.tz || 'UTC');
    if (!now || S.reminder.time !== now.hhmm) continue;
    if (user.lastReminder === now.date) continue;
    if ((S.workouts || []).some(w => w.d === now.date)) continue;
    const assigned = coachingStore.db.prepare(`SELECT o.prescription_json FROM workout_occurrences o JOIN client_relationships r ON r.id=o.relationship_id WHERE r.client_id=? AND r.status='active' AND o.scheduled_date=? AND o.state='scheduled' LIMIT 1`).get(user.id,now.date);
    const rid = assigned ? null : effectiveRoutineId(S, now.date);
    if (!assigned && !rid) continue;
    // A ready-made plan waits while a trainer has workouts planned.
    if (!assigned && programState(S, now.date, now.date) && coachingStore.db.prepare(`SELECT 1 FROM workout_occurrences o JOIN client_relationships r ON r.id=o.relationship_id WHERE r.client_id=? AND r.status='active' AND o.scheduled_date>=? AND o.state='scheduled' LIMIT 1`).get(user.id,now.date)) continue;
    const routine = (S.routines || []).find(r => r.id === rid);
    const assignedPlan = assigned ? JSON.parse(assigned.prescription_json) : null;
    console.log('reminder firing', user.id, assigned ? 'assigned' : rid);
    user.lastReminder = now.date;
    saveDb();
    sendPush(user.id, {
      title: (assignedPlan ? assignedPlan.dayName : routine?.name) || phoneWords(S.lang).training,
      body: phoneWords(S.lang).planned,
      tag: 'day-reminder'
    }).catch(pushFailed);
  } catch (e) { console.error('reminder failed', user.id, e.name); }   // name only: the message can quote saved data
// Checked every 10s (not 60s) — ticks aren't aligned to the top of the minute, so a 60s
// interval could sit on your target minute for up to 59s before noticing. 10s caps that at ~9s.
}, 10000).unref();

/* ---------- sessions (signed cookie) ---------- */
function sign(payload) {
  const mac = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + mac;
}
function verifySig(token) {
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const payload = token.slice(0, i), mac = token.slice(i + 1);
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  } catch { return null; }
  return payload;
}
// Session payload is `<uid>:<expiry>:<version>`, where the version is the user's `sv` counter.
// Bumping `sv` (POST /api/logout/all) makes every cookie ever handed out for that account stop
// verifying, which is the only revocation there was before short of deleting ./data/secret and
// signing out the whole instance. Cookies minted before `sv` existed have no third field and are
// read as version 0, matching a user who has never bumped — they stay valid until they expire.
const sessionVersion = user => user.sv || 0;
function makeSession(user) {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  return sign(user.id + ':' + exp + ':' + sessionVersion(user));
}
function readCookie(req, name) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(c => {
    const i = c.indexOf('='); return i < 0 ? ['', ''] : [c.slice(0, i).trim(), c.slice(i + 1).trim()];
  }))[name];
}
function readSession(req) {
  const tok = readCookie(req, 'gymsid');
  if (!tok) return null;
  const payload = verifySig(tok);
  if (!payload) return null;
  const [uid, exp, ver] = payload.split(':');
  if (!uid || +exp < Date.now()) return null;
  const user = db.users.find(u => u.id === uid) || null;
  if (!user) return null;
  if (user.disabled) return null;           // disabled accounts are locked out everywhere
  // Missing third field = pre-versioning cookie = version 0. Anything non-numeric is a malformed
  // payload (it still had to pass the HMAC, so this is belt-and-braces) and is refused outright.
  const claimed = ver === undefined ? 0 : Number(ver);
  if (!Number.isInteger(claimed) || claimed !== sessionVersion(user)) return null;
  req.person = user.id;
  return user;
}
// Username/password admin session: `admin-session:<expiry>:<credential fingerprint>`. It is not a
// member account, and the fingerprint makes every session end when the login settings change.
const mac = value => crypto.createHmac('sha256', SECRET).update(value).digest();
const adminFingerprint = mac(`admin-login\0${ADMIN_USERNAME}\0${ADMIN_PASSWORD}`).toString('base64url');
const sameText = (a, b) => crypto.timingSafeEqual(mac(a), mac(b));
const adminCookie = (token, maxAge) => `gymadmin=${token}; Path=/api/admin; Max-Age=${maxAge}; HttpOnly;${SECURE} SameSite=Strict`;
function hasAdminSession(req) {
  const payload = ADMIN_LOGIN && verifySig(readCookie(req, 'gymadmin') || '');
  if (!payload) return false;
  const [kind, exp, fingerprint] = payload.split(':');
  return kind === 'admin-session' && +exp > Date.now() && fingerprint === adminFingerprint;
}
if (ADMIN_LOGIN && SECURE && ADMIN_PASSWORD.length < 12) console.warn('ADMIN_PASSWORD is short. The admin page can read every member\'s data: use a long random password on a public site.');

// Guard for /api/admin/* — resolves the caller and 401/403s if they aren't an admin.
function requireAdmin(req, res) {
  if (hasAdminSession(req)) return { id: 'admin' };
  const user = readSession(req);
  if (!user) { json(res, 401, { error: 'not signed in' }); return null; }
  if (!isAdmin(user)) { json(res, 403, { error: 'forbidden' }); return null; }
  return user;
}
function sessionCookie(user) {
  return `gymsid=${makeSession(user)}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly;${SECURE} SameSite=Lax`;
}
const clearCookie = `gymsid=; Path=/; Max-Age=0; HttpOnly;${SECURE} SameSite=Lax`;

// What a member's own page and app know about them. `agreed`: the version of the terms, or null.
const shownUser = user => ({
  id: user.id, name: user.name, admin: isAdmin(user), capabilities: { trainer: isTrainer(user), client: true }, agreed: user.agreed?.version || null
});

/* ---------- challenge store (in-memory, 5 min TTL) ---------- */
const challenges = new Map(); // cid -> {challenge, name?, uid?, exp}
function putChallenge(data) {
  const cid = crypto.randomBytes(16).toString('base64url');
  challenges.set(cid, { ...data, exp: Date.now() + 5 * 60000 });
  return cid;
}
function takeChallenge(cid) {
  const c = challenges.get(cid);
  challenges.delete(cid);
  if (!c || c.exp < Date.now()) return null;
  return c;
}
setInterval(() => { for (const [k, v] of challenges) if (v.exp < Date.now()) challenges.delete(k); }, 60000).unref();

/* ---------- helpers ---------- */
function json(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(extraHeaders || {}) });
  res.end(body);
}
function readBody(req, maxBytes = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', d => {
      size += d.length;
      if (size > maxBytes) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(d);
    });
    req.on('end', () => {
      // The account may have been deleted, disabled or signed out while the request was on its way.
      const { person } = req;
      if (person && readSession(req)?.id !== person) return reject(new HttpError(401, 'NOT_SIGNED_IN', 'not signed in'));
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}
const b64uToBuf = s => Buffer.from(s, 'base64url');
const verifyPasskey = (cred, c, response) => verifyAuthenticationResponse({
  response,
  expectedChallenge: c.challenge,
  expectedOrigin: PASSKEY_ORIGINS,
  expectedRPID: RP_ID,
  requireUserVerification: false,
  credential: { id: cred.id, publicKey: b64uToBuf(cred.publicKey), counter: cred.counter, transports: cred.transports }
});
// Only the version of now can be agreed to.
const agreedNow = version => (legal.version && version === legal.version ? { version, at: new Date().toISOString() } : null);
const ADMIN_STAYS = 'an account that manages this server cannot be deleted: take it out of ADMIN_UIDS first';

/* ---------- live presence (in-memory) ---------- */
// Clients heartbeat /api/activity while a workout is on screen; the admin dashboard reads who's
// live. Purely ephemeral — never persisted. Expires shortly after the last ping.
const presence = new Map();               // uid -> { name, exIdx, exTotal, setsDone, setsTotal, startedAt, updatedAt }
const PRESENCE_TTL = 70000;               // ~3.5× the 20s client heartbeat
function livePresence(uid) {
  const p = presence.get(uid);
  if (!p) return null;
  if (Date.now() - p.updatedAt > PRESENCE_TTL) { presence.delete(uid); return null; }
  return p;
}
/* ---------- deleting an account (account.js) ---------- */
const accounts = accountService({
  db, save: saveDb, store: coachingStore, states, endCoaching: coachingRelationships.end,
  forget: [coachJobs.clearUser, cancelRestTimer, uid => presence.delete(uid), uid => coachingConfig.trainerIds.delete(uid)]
});
// False: it did not work and the answer is given. Whoever asked can try again.
function removeAccount(uid, res) {
  try { accounts.remove(uid); return true; }
  catch (e) {
    console.error('account: deleting stopped', uid, e);
    json(res, 503, { error: 'the account could not be deleted completely — try again', code: 'NOT_DELETED' }, { 'Retry-After': '2' });
    return false;
  }
}
setInterval(() => { for (const [k, v] of presence) if (Date.now() - v.updatedAt > PRESENCE_TTL) presence.delete(k); }, 30000).unref();

// The ready-made workout plans. The app has them inside and takes these when their version is higher.
const READY_PLANS = fs.readFileSync(new URL('./state/ready-plans.json', import.meta.url));
const READY_PLANS_TAG = `"${crypto.createHash('sha256').update(READY_PLANS).digest('base64url').slice(0, 22)}"`;

/* ---------- routes ---------- */
const routes = {
  'GET /api/health': async (req, res) => json(res, 200, { ok: true, users: db.users.length }),

  // Phones fetch these to check that the app and this domain belong together.
  // Plain pages, for the website and the app (legal.js).
  ...Object.fromEntries(legal.paths.map(path => ['GET ' + path, async (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
    });
    res.end(legal.page(path));
  }])),

  'GET /.well-known/apple-app-site-association': async (req, res) => {
    if (!IOS_APP_IDS.length) return json(res, 404, { error: 'not found' });
    json(res, 200, { webcredentials: { apps: IOS_APP_IDS } });
  },
  'GET /.well-known/assetlinks.json': async (req, res) => {
    if (!ANDROID_PACKAGE.length || !ANDROID_CERTS.length) return json(res, 404, { error: 'not found' });
    json(res, 200, [{
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: ANDROID_PACKAGE[0], sha256_cert_fingerprints: ANDROID_CERTS }
    }]);
  },

  // Public config the login screen needs before anyone is signed in. `coach` is absent unless
  // the instance has both switched the Coach on and successfully connected a provider — the
  // single flag every piece of Coach UI hangs off, so an unconfigured instance is byte-for-byte
  // the app it was before the feature existed.
  'GET /api/config': async (req, res) => {
    const coach = coachConfig.publicConfig();
    json(res, 200, { invite_only: INVITE_ONLY, ...(coach ? { coach } : {}), ...(phones.on ? { phoneNews: true } : {}), ...(legal.version ? { terms: legal.version } : {}) });
  },

  'GET /api/ready-plans': async (req, res) => {
    const known = (req.headers['if-none-match'] || '').split(',').some(tag => tag.trim().replace(/^W\//, '') === READY_PLANS_TAG);
    res.writeHead(known ? 304 : 200, { ETag: READY_PLANS_TAG, 'Cache-Control': 'no-cache', ...(!known && { 'Content-Type': 'application/json' }) });
    res.end(known ? undefined : READY_PLANS);
  },

  'GET /api/me': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    json(res, 200, { user: shownUser(user) });
  },

  'POST /api/register/options': async (req, res) => {
    const body = await readBody(req);
    if (!allowRegistrationIp(requestIp(req))) return json(res, 429, { error: 'too many registration attempts — try again shortly' }, { 'Retry-After': '600' });
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) return json(res, 400, { error: 'name required' });
    const code = String(body.code || '').trim().toUpperCase();
    const coachingTokenHash = body.coachingToken ? coachingInvitations.hashToken(body.coachingToken) : null;
    if (coachingTokenHash && !allowRegistrationToken(coachingTokenHash)) return json(res, 429, { error: 'too many attempts for this invitation — try again shortly' }, { 'Retry-After': '600' });
    const adminAdmission = db.invites.some(i => i.code === code && !i.usedBy && !i.revoked);
    const coachingAdmission = coachingTokenHash && coachingInvitations.canAdmitHash(coachingTokenHash)
      && !db.coachingAdmissions.some(item => item.tokenHash === coachingTokenHash);
    if (INVITE_ONLY && !adminAdmission && !coachingAdmission)
      return json(res, 403, { error: 'a valid invite code is required' });
    const uid = crypto.randomBytes(12).toString('base64url');
    const options = await generateRegistrationOptions({
      rpName: RP_NAME, rpID: RP_ID,
      userID: Buffer.from(uid), userName: name, userDisplayName: name,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      excludeCredentials: []
    });
    const cid = putChallenge({ challenge: options.challenge, name, uid, code, agreed: agreedNow(body.agreed), coachingTokenHash: coachingAdmission ? coachingTokenHash : null });
    json(res, 200, { cid, options });
  },

  'POST /api/register/verify': async (req, res) => {
    const body = await readBody(req);
    const c = takeChallenge(body.cid);
    if (!c || !c.uid) return json(res, 400, { error: 'challenge expired — try again' });
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body.credential,
        expectedChallenge: c.challenge,
        expectedOrigin: PASSKEY_ORIGINS,
        expectedRPID: RP_ID,
        requireUserVerification: false
      });
    } catch (e) { return json(res, 400, { error: 'verification failed: ' + e.message }); }
    if (!verification.verified) return json(res, 400, { error: 'not verified' });
    const { credential } = verification.registrationInfo;
    if (db.creds.find(x => x.id === credential.id)) return json(res, 409, { error: 'credential already registered' });
    // Re-check the invite at the last moment (it may have been used/revoked since options), then burn it.
    let invite = null;
    if (INVITE_ONLY && !c.coachingTokenHash) {
      invite = db.invites.find(i => i.code === c.code && !i.usedBy && !i.revoked);
      if (!invite) return json(res, 403, { error: 'invite code is no longer valid — ask for a new one' });
    }
    if (c.coachingTokenHash && (!coachingInvitations.canAdmitHash(c.coachingTokenHash)
      || db.coachingAdmissions.some(item => item.tokenHash === c.coachingTokenHash))) {
      return json(res, 403, { error: 'coaching invitation is no longer valid — sign in or ask for a new one' });
    }
    const user = { id: c.uid, name: c.name, created: new Date().toISOString(), ...(c.agreed && { agreed: c.agreed }) };
    if (invite) { user.invitedBy = invite.code; invite.usedBy = user.id; invite.usedAt = user.created; }
    db.users.push(user);
    db.creds.push({
      id: credential.id, userId: user.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter || 0,
      transports: body.credential?.response?.transports || []
    });
    if (c.coachingTokenHash) db.coachingAdmissions.push({ tokenHash: c.coachingTokenHash, createdUserId: user.id, createdAt: user.created });
    saveDb();
    json(res, 200, { user: shownUser(user) }, { 'Set-Cookie': sessionCookie(user) });
  },

  'POST /api/login/options': async (req, res) => {
    const options = await generateAuthenticationOptions({
      rpID: RP_ID, userVerification: 'preferred', allowCredentials: []
    });
    const cid = putChallenge({ challenge: options.challenge });
    json(res, 200, { cid, options });
  },

  'POST /api/login/verify': async (req, res) => {
    const body = await readBody(req);
    const c = takeChallenge(body.cid);
    if (!c || c.remove) return json(res, 400, { error: 'challenge expired — try again' });
    const cred = db.creds.find(x => x.id === body.credential?.id);
    if (!cred) return json(res, 404, { error: 'unknown passkey — create a profile first' });
    let verification;
    try { verification = await verifyPasskey(cred, c, body.credential); } catch (e) { return json(res, 400, { error: 'verification failed: ' + e.message }); }
    if (!verification.verified) return json(res, 400, { error: 'not verified' });
    cred.counter = verification.authenticationInfo.newCounter;
    saveDb();
    const user = db.users.find(u => u.id === cred.userId);
    if (!user) return json(res, 500, { error: 'user missing' });
    if (user.disabled) return json(res, 403, { error: 'this account has been disabled' });
    json(res, 200, { user: shownUser(user) }, { 'Set-Cookie': sessionCookie(user) });
  },

  // Terms and privacy policy, for members from before them or before their newest version.
  'POST /api/agree': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const agreed = agreedNow((await readBody(req)).version);
    if (!agreed) return json(res, 409, { error: 'there is a newer version', code: 'TERMS_CHANGED' });
    user.agreed = agreed;
    saveDb();
    json(res, 200, { user: shownUser(user) });
  },

  // Deleting an account needs the passkey again: a phone that lies around signed in is not enough.
  'POST /api/account/delete/options': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    if (isAdmin(user)) return json(res, 403, { error: ADMIN_STAYS, code: 'ADMIN_ACCOUNT' });
    const options = await generateAuthenticationOptions({
      rpID: RP_ID, userVerification: 'preferred', allowCredentials: db.creds.filter(x => x.userId === user.id).map(x => ({ id: x.id, transports: x.transports }))
    });
    json(res, 200, { cid: putChallenge({ challenge: options.challenge, remove: user.id }), options });
  },

  'POST /api/account/delete': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req), c = takeChallenge(body.cid);
    if (!c || c.remove !== user.id) return json(res, 400, { error: 'challenge expired — try again' });
    if (isAdmin(user)) return json(res, 403, { error: ADMIN_STAYS, code: 'ADMIN_ACCOUNT' });
    const cred = db.creds.find(x => x.id === body.credential?.id && x.userId === user.id);
    if (!cred) return json(res, 400, { error: 'this passkey belongs to another profile', code: 'OTHER_PASSKEY' });
    try { if (!(await verifyPasskey(cred, c, body.credential)).verified) return json(res, 400, { error: 'not verified' }); }
    catch (e) { return json(res, 400, { error: 'verification failed: ' + e.message }); }
    if (!removeAccount(user.id, res)) return;
    json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
  },

  'POST /api/logout': async (req, res) => json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie }),

  // "Sign out everywhere" — bumps this user's session version, which invalidates every cookie
  // ever issued for the account, on every device, including a copy someone else walked off with.
  // The caller's own cookie is cleared here too, so the browser doing it doesn't sit on a token
  // it no longer accepts. Passkeys are untouched: signing back in works immediately.
  'POST /api/logout/all': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    user.sv = sessionVersion(user) + 1;
    phones.removeAll(user.id);
    saveDb();
    json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
  },

  ...stateRoutes({ json, readSession, sessionOf: req => readCookie(req, 'gymsid'), states, limiter: fixedWindowLimiter }),

  'GET /api/push/public-key': async (req, res) => json(res, 200, { key: vapid.publicKey }),

  // A phone with the app, by the address Firebase gave it.
  'POST /api/push/phone': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    if (!phones.add(user.id, await readBody(req) || {})) return json(res, 400, { error: 'invalid token' });
    json(res, 200, { ok: true });
  },
  'POST /api/push/phone/remove': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    phones.remove(user.id, (await readBody(req))?.token);
    json(res, 200, { ok: true });
  },

  'POST /api/push/subscribe': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req);
    const sub = body.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json(res, 400, { error: 'invalid subscription' });
    if (!pushAddress(sub.endpoint)) return json(res, 422, { error: 'push service not supported', code: 'PUSH_SERVICE_NOT_SUPPORTED' });
    db.subs = db.subs.filter(s => s.endpoint !== sub.endpoint);
    db.subs.push({ userId: user.id, endpoint: sub.endpoint, keys: sub.keys, created: new Date().toISOString() });
    saveDb();
    json(res, 200, { ok: true });
  },

  'POST /api/push/unsubscribe': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req);
    db.subs = db.subs.filter(s => !(s.userId === user.id && s.endpoint === body.endpoint));
    saveDb();
    json(res, 200, { ok: true });
  },

  'POST /api/push/test': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    await sendPush(user.id, { title: 'transforma', body: 'Test notification ✅ — this is what alerts look like.', tag: 'test' });
    json(res, 200, { ok: true });
  },

  'POST /api/push/rest-timer': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req);
    const sec = Math.max(1, Math.min(3600, Math.round(+body.seconds || 0)));
    if (!sec) return json(res, 400, { error: 'seconds required' });
    scheduleRestTimer(user.id, sec);
    json(res, 200, { ok: true });
  },

  'POST /api/push/rest-timer/cancel': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    cancelRestTimer(user.id);
    json(res, 200, { ok: true });
  },

  // Live-workout heartbeat: client pings while a workout is on screen; { active:false } drops it.
  'POST /api/activity': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    const body = await readBody(req);
    if (body.active) {
      presence.set(user.id, {
        name: String(body.name || '').slice(0, 60),
        exIdx: +body.exIdx || 0, exTotal: +body.exTotal || 0,
        setsDone: +body.setsDone || 0, setsTotal: +body.setsTotal || 0,
        startedAt: +body.startedAt || Date.now(),
        updatedAt: Date.now()
      });
    } else presence.delete(user.id);
    json(res, 200, { ok: true });
  },

  /* ---------- admin dashboard ---------- */
  'GET /api/admin/session': async (req, res) =>
    json(res, 200, { admin: hasAdminSession(req) || isAdmin(readSession(req)), passwordLogin: ADMIN_LOGIN }),

  'POST /api/admin/login': async (req, res) => {
    if (!ADMIN_LOGIN) return json(res, 403, { error: 'admin password login is not set up on this server' });
    if (!allowAdminLogin(requestIp(req))) return json(res, 429, { error: 'too many attempts — try again in 10 minutes' }, { 'Retry-After': '600' });
    const body = await readBody(req, 10_000);
    // Both are always compared, so the reply never tells which one was wrong.
    const nameOk = sameText(String(body.username || '').trim().toLowerCase(), ADMIN_USERNAME.toLowerCase());
    const passwordOk = sameText(String(body.password || ''), ADMIN_PASSWORD);
    if (!nameOk || !passwordOk) return json(res, 401, { error: 'wrong username or password' });
    const seconds = ADMIN_SESSION_HOURS * 3600;
    json(res, 200, { ok: true }, { 'Set-Cookie': adminCookie(sign(`admin-session:${Date.now() + seconds * 1000}:${adminFingerprint}`), seconds) });
  },

  'POST /api/admin/logout': async (req, res) => json(res, 200, { ok: true }, { 'Set-Cookie': adminCookie('', 0) }),

  // One row per user, cheap enough for a personal instance (reads each state file once).
  'GET /api/admin/users': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const users = db.users.map(u => {
      const S = readState(u.id) || {};
      const workouts = S.workouts || [];
      const last = workouts[workouts.length - 1];
      return {
        id: u.id, name: u.name, created: u.created || null,
        disabled: !!u.disabled, admin: isAdmin(u), invitedBy: u.invitedBy || null,
        trainer: isTrainer(u), clients: activeClients(u.id),
        workouts: workouts.length,
        lastWorkout: last ? last.d : null,
        lastSync: S._ts || null,
        hasPush: db.subs.some(s => s.userId === u.id),
        live: livePresence(u.id)
      };
    });
    json(res, 200, { users, invite_only: INVITE_ONLY, now: Date.now() });
  },

  // Drill-down: full workout history + body-weight log for one user.
  'GET /api/admin/user': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    const u = db.users.find(x => x.id === id);
    if (!u) return json(res, 404, { error: 'no such user' });
    const S = readState(u.id) || {};
    json(res, 200, {
      user: { id: u.id, name: u.name, created: u.created || null, disabled: !!u.disabled, admin: isAdmin(u), invitedBy: u.invitedBy || null, trainer: isTrainer(u), clients: activeClients(u.id) },
      unit: S.unit || 'kg',
      lastSync: S._ts || null,
      routines: (S.routines || []).map(r => ({ id: r.id, name: r.name, emoji: r.emoji, count: (r.ex || []).length })),
      bodyweight: S.bodyweight || [],
      workouts: (S.workouts || []).slice().reverse()   // newest first for display
    });
  },

  'POST /api/admin/user/disable': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'no such user' });
    if (isAdmin(u)) return json(res, 400, { error: 'cannot disable an admin' });
    u.disabled = !!body.disabled;
    if (u.disabled) { presence.delete(u.id); phones.removeAll(u.id); }   // drop them off "training now" at once
    saveDb();
    json(res, 200, { ok: true, id: u.id, disabled: u.disabled });
  },

  // For somebody who lost their passkey and asks for it. The name has to be sent with it, so that a slip cannot do this.
  'POST /api/admin/user/delete': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'no such user' });
    if (isAdmin(u)) return json(res, 400, { error: ADMIN_STAYS });
    if (body.name !== u.name) return json(res, 400, { error: 'the name is not the same' });
    if (removeAccount(u.id, res)) json(res, 200, { ok: true, id: u.id });
  },

  // Make a member a trainer, or a normal member again. Their profile, plans and coaching
  // relationships are kept, so switching them back on restores everything.
  'POST /api/admin/user/trainer': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'no such user' });
    if (typeof body.trainer !== 'boolean') return json(res, 400, { error: 'trainer must be true or false' });
    db.trainers = db.trainers.filter(id => id !== u.id);
    if (body.trainer) db.trainers.push(u.id);
    saveDb();
    coachingConfig.trainerIds[body.trainer ? 'add' : 'delete'](u.id);
    json(res, 200, { ok: true, id: u.id, trainer: body.trainer });
  },

  'GET /api/admin/invites': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    // resolve usedBy uid → name for display
    const invites = db.invites.map(i => ({
      ...i, usedByName: i.usedBy ? (db.users.find(u => u.id === i.usedBy) || {}).name || null : null
    }));
    json(res, 200, { invites, invite_only: INVITE_ONLY });
  },

  'POST /api/admin/invites/new': async (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const body = await readBody(req);
    let code;
    // 16 hex chars = 64 bits, up from 8 chars / 32 bits. The app has no rate limiting by design
    // (that's the reverse proxy's job) and /api/register/options tells a caller whether a code is
    // good, so the code itself has to be the thing that isn't worth guessing. Codes already in
    // db.json keep working — validation is an exact string compare, never a length or format check.
    do { code = crypto.randomBytes(8).toString('hex').toUpperCase(); } while (db.invites.some(i => i.code === code));
    const invite = { code, note: String(body.note || '').slice(0, 60), createdBy: admin.id, created: new Date().toISOString() };
    db.invites.push(invite);
    saveDb();
    json(res, 200, { invite });
  },

  'POST /api/admin/invites/revoke': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const inv = db.invites.find(i => i.code === String(body.code || '').toUpperCase());
    if (!inv) return json(res, 404, { error: 'no such code' });
    if (inv.usedBy) return json(res, 400, { error: 'already used — cannot revoke' });
    db.invites = db.invites.filter(i => i.code !== inv.code);
    saveDb();
    json(res, 200, { ok: true });
  },

  /* ---------- AI Coach ---------- */
  // Routes live in coach/routes.js and are handed the helpers above rather than importing
  // them: they are closures over db and SECRET, and passing them in keeps that module free of
  // a cycle. Every one of them is inert while the feature is unconfigured.
  ...coachRoutes({ json, readBody, readSession, requireAdmin, forget: states.forgetCoach }),
  ...coachingRoutes({ handlers: coachingHandlers, json, readBody, readSession: readCoachingSession, config: coachingConfig, store: coachingStore })
};

/* ---------- Coach: boot recovery, notifications, scheduled reviews ---------- */
// A job that was running when the process died is not coming back; say so rather than leaving
// a spinner that never resolves.
coachJobs.recoverOnBoot();
// A ready proposal is the one Coach event worth a notification. Failures and "nothing to
// change" stay silent on purpose (FR-38/E4).
coachJobs.setProposalHook((uid, pending) => {
  const n = (pending?.changes || []).length;
  if (!n) return;
  sendPush(uid, {
    title: 'Your Coach has been reading',
    body: n === 1 ? '1 suggestion after this week' : `${n} suggestions after this week`,
    tag: 'coach-proposal', url: '#/coach'
  }).catch(pushFailed);
});
startCadence({ users: () => db.users, userNow });

/* X-Transforma-Person: a request says whose page it comes from; the server answers 409 when somebody
   else is signed in. Checked for every route but these, which do not use the sign-in. docs/SYNC.md */
const FOR_ANYBODY = new Set(['GET /api/health', 'GET /api/config', 'GET /api/ready-plans', 'POST /api/register/options', 'POST /api/register/verify',
  'POST /api/login/options', 'POST /api/login/verify', 'POST /api/admin/login']);
function ofAnotherPerson(req) {
  const person = req.headers['x-transforma-person'];
  if (person === undefined) return false;
  const user = readSession(req);
  return !!user && user.id !== person;
}

http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); }
  catch { return json(res, 400, { error: 'bad request' }); }   // e.g. "//"; thrown here it would end the process
  const key = req.method + ' ' + url.pathname;
  const handler = routes[key];
  if (!handler) return json(res, 404, { error: 'not found' });
  if (!FOR_ANYBODY.has(key) && ofAnotherPerson(req)) return json(res, 409, { error: 'this belongs to another account', code: 'OTHER_ACCOUNT' });
  try { await handler(req, res); }
  catch (e) {
    if (e instanceof HttpError && !res.headersSent) return json(res, e.status, { error: e.message, code: e.code });
    console.error(key, e);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
  }
}).listen(PORT, () => console.log(`gym-api on :${PORT} (rpID=${RP_ID}, origin=${ORIGIN})`));
