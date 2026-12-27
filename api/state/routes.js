/* GET /api/data and PUT /api/data/merge. The rules are in docs/SYNC.md, the work is in store.js.
   PUT /api/data is what pages from before that send: they are told to reload. */
import crypto from 'node:crypto';
import { StateError, foreignRev, shapeError } from './store.js';

const MAX_REQUEST = 6_000_000;               // below the 6m of nginx, above what a profile may have
const PER_MINUTE = 120;
const NEW_FIELDS = ['op', 'owner', 'base', 'replace'];

/* Reads the whole request also when it is refused: closing early would show the client a broken
   connection instead of the reason. What makes no sense any more is cut off. */
function readText(req, keep) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (keep && size <= MAX_REQUEST) chunks.push(chunk); else chunks = [];
      if (size > 5 * MAX_REQUEST) req.destroy();
    });
    req.on('end', () => (size > MAX_REQUEST ? reject(new StateError(413, 'TOO_LARGE', 'the request is too large')) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
    req.on('close', () => reject(new Error('the request was cut off')));
  });
}

const invalid = message => new StateError(422, 'INVALID', message);
function parsed(text) {
  let body;
  try { body = JSON.parse(text); } catch { throw invalid('not JSON'); }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw invalid('an object is needed');
  return body;
}
function checkFields(body) {
  if (typeof body.op !== 'string' || !/^[\w-]{16,64}$/.test(body.op)) throw invalid('op must be 16 to 64 letters, digits, - or _');
  if (typeof body.owner !== 'string') throw invalid('owner is needed');
  if (body.base !== null && typeof body.base !== 'string') throw invalid('base must be a version or null');
  if ('replace' in body && typeof body.replace !== 'boolean') throw invalid('replace must be true or false');
}
function checkState(state) { const wrong = shapeError(state); if (wrong) throw invalid(wrong); }

export function stateRoutes({ json, readSession, sessionOf, states, limiter }) {
  const allowLoad = limiter(PER_MINUTE, 60_000), allowSave = limiter(PER_MINUTE, 60_000);
  const tooMany = () => new StateError(429, 'TOO_MANY', 'too many requests, wait a moment');
  const checkOwner = (user, base, owner = user.id) => {
    if (owner !== user.id || (typeof base === 'string' && foreignRev(user.id, base))) throw new StateError(409, 'OTHER_ACCOUNT', 'this belongs to another account');
  };
  async function received(req, user) {
    const allowed = allowSave(user.id), text = await readText(req, allowed);
    if (!allowed) throw tooMany();
    // The account may have been disabled, or signed out everywhere, while this was on its way.
    if (readSession(req)?.id !== user.id) throw new StateError(401, undefined, 'not signed in');
    return { text, body: parsed(text) };
  }

  const answering = work => async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    try { json(res, 200, await work(req, user)); }
    catch (error) {
      if (res.headersSent) throw error;
      const full = ['ENOSPC', 'EDQUOT', 'SQLITE_FULL'].includes(error.code);
      const known = error instanceof StateError ? error
        : full ? new StateError(507, 'DISK_FULL', 'the server has no room left, nothing was changed')
        : new StateError(500, 'NOT_SAVED', 'server error, nothing was changed');
      if (known.status >= 500) console.error(`${req.method} ${req.url.split('?')[0]}`, known.code, error.cause || error);
      json(res, known.status, { error: known.message, code: known.code, ...known.more }, [429, 503].includes(known.status) ? { 'Retry-After': known.status === 429 ? '60' : '2' } : undefined);
    }
  };

  return {
    'GET /api/data': answering(async (req, user) => {
      if (!allowLoad(user.id)) throw tooMany();
      const base = new URL(req.url, 'http://x').searchParams.get('base');
      checkOwner(user, base);
      return states.load(user.id, base);
    }),

    // An address of its own: an older image answers 404 here, and does not store a copy that was
    // meant to be merged as if it were everything.
    'PUT /api/data/merge': answering(async (req, user) => {
      const { text, body } = await received(req, user);
      checkFields(body);
      checkOwner(user, body.base, body.owner);
      checkState(body.state);
      const bodyHash = crypto.createHash('sha256').update(text).digest('hex');
      const saved = states.save(user.id, { state: body.state, base: body.base, replace: body.replace === true, op: body.op, bodyHash });
      return { ok: true, ts: saved.state._ts || null, ...saved };
    }),

    'PUT /api/data': answering(async (req, user) => {
      const { body } = await received(req, user);
      if (NEW_FIELDS.some(k => k in body)) throw invalid('this belongs to PUT /api/data/merge');
      checkState(body.state);
      states.keepOldPage(user.id, sessionOf(req), body.state);
      throw new StateError(426, 'RELOAD', 'this page is out of date, reload it');
    })
  };
}
