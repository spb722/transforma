/* What a person tells about themselves once: their own answers, and the answers shared inside one coaching.
   A trainer never learns whether own answers exist. No answer is copied into a mutation receipt, since those are kept
   and an answer can be removed: a repeated request reads the answers again. */
import { authorizeRelationship, requireUser } from './access.js';
import { withMutation } from './mutations.js';
import { expectedVersion, HttpError } from './validation.js';

const GOALS = ['lose', 'gain', 'fit', 'keep'];
const DIETS = ['veg', 'egg', 'all'];
export const MEALS = ['breakfast', 'mid', 'lunch', 'evening', 'after', 'dinner', 'bed'];
const ALLERGIES = ['milk', 'egg', 'peanut', 'tree-nut', 'fish', 'shellfish', 'gluten', 'soy'];
const HEALTH = ['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med', 'pain'];
const CARE = HEALTH.filter(id => id !== 'pain');           // with one of these no numbers are suggested
const HOUR = 3_600_000, ASK_AGAIN_MS = 24 * HOUR;

const invalid = (field, message) => { throw new HttpError(422, 'VALIDATION_ERROR', 'Please correct the highlighted fields', { [field]: message }); };
export const oneOf = (value, choices, field) => (value == null ? null : choices.includes(value) ? value : invalid(field, 'is not a known choice'));
export function someOf(value, choices, field) {
  if (!Array.isArray(value) || value.some(item => !choices.includes(item))) invalid(field, 'has an unknown choice');
  return choices.filter(item => value.includes(item));
}
export function numberIn(value, least, most, field) {
  if (value == null) return null;
  if (typeof value !== 'number' || !(value >= least && value <= most)) invalid(field, `must be a number from ${least} to ${most}`);
  return Math.round(value * 10) / 10;
}
const whole = (value, least, most, field) => (value == null || Number.isInteger(value) ? numberIn(value, least, most, field) : invalid(field, 'must be a whole number'));
// A page takes 60 characters. Twice that, because joining the own and the shared answers keeps both texts ("kiwi, sesame").
const short = (value, field) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > 125) invalid(field, 'must be up to 125 characters');
  return value.trim();
};

/** The answers as they are kept: every field is there, null when it is not answered. Anything else that was sent is left out. */
export function validateAnswers(value, now = new Date()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('answers', 'required');
  // The year where a day starts first, so that nobody is refused on their New Year's Day.
  const year = new Date(now.getTime() + 14 * HOUR).getUTCFullYear();
  const list = (choices, field) => (value[field] == null ? null : someOf(value[field], choices, field));
  const healthHidden = value.healthHidden === true, health = healthHidden ? null : list(HEALTH, 'health');
  const sex = oneOf(value.sex, ['f', 'm'], 'sex');
  if (sex === 'm' && health?.includes('preg')) invalid('health', 'does not fit the other answers');
  return {
    goal: oneOf(value.goal, GOALS, 'goal'), sex, birthYear: whole(value.birthYear, year - 100, year - 18, 'birthYear'),
    heightCm: numberIn(value.heightCm, 120, 220, 'heightCm'), weightKg: numberIn(value.weightKg, 30, 200, 'weightKg'),
    units: { height: oneOf(value.units?.height, ['cm', 'ft'], 'units') || 'cm', weight: oneOf(value.units?.weight, ['kg', 'lb'], 'units') || 'kg' },
    activity: whole(value.activity, 0, 3, 'activity'), diet: oneOf(value.diet, DIETS, 'diet'),
    allergies: list(ALLERGIES, 'allergies'), otherAllergy: short(value.otherAllergy, 'otherAllergy'), meals: list(MEALS, 'meals'),
    health, healthHidden, injury: health?.includes('pain') ? short(value.injury, 'injury') : ''
  };
}

// "None of these" and "rather not say" are answers. The units are not.
const anyAnswer = json => !!json && Object.entries(JSON.parse(json)).some(([key, value]) => key !== 'units' && value !== null && value !== '' && value !== false);
export const detailsFilled = (store, relationshipId) => anyAnswer(store.db.prepare('SELECT content_json FROM client_details WHERE relationship_id=?').pluck().get(relationshipId));

/** When a diet made before has to be looked at again. A condition counts when it was added, not when it was removed. */
function changesOf(row, answers, at) {
  const old = row?.content_json ? JSON.parse(row.content_json) : {}, care = answers.health?.filter(id => CARE.includes(id)) || [];
  const other = key => JSON.stringify(old[key] || null) !== JSON.stringify(answers[key] || null);
  return {
    // Nothing tells of conditions that were all removed.
    care: !care.length ? null : care.some(id => !old.health?.includes(id)) ? at : row.care_at,
    weight: other('weightKg') ? at : row?.weight_at || null,
    food: ['allergies', 'otherAllergy', 'diet'].some(other) ? at : row?.food_at || null
  };
}

/** Coaching ends: the shared answers go, and only the person's own ones stay. Somebody whose trainer typed them all has none
    yet, so these become their own. Inside the transaction that ends the coaching, after which nobody may write them any more. */
export function endSharedDetails(store, relationship) {
  store.db.prepare(`INSERT INTO own_details(user_id,content_json,version,updated_at)
    SELECT ?,content_json,1,updated_at FROM client_details WHERE relationship_id=? AND version>0
    ON CONFLICT(user_id) DO NOTHING`).run(relationship.client_id, relationship.id);
  store.db.prepare('DELETE FROM client_details WHERE relationship_id=?').run(relationship.id);
}

/** emptyLog: what a save took away is still in the log of the database until this empties it (state/store.js). */
export function detailsService(store, { now = () => new Date(), notify = () => {}, emptyLog = () => {} } = {}) {
  const ownRow = userId => store.db.prepare('SELECT * FROM own_details WHERE user_id=?').get(userId);
  const sharedRow = id => store.db.prepare('SELECT * FROM client_details WHERE relationship_id=?').get(id);
  const own = row => ({ answers: JSON.parse(row.content_json), version: row.version, updatedAt: row.updated_at });
  const shared = row => ({ answers: JSON.parse(row.content_json), version: row.version, filledBy: row.filled_by, updatedAt: row.updated_at,
    changed: { care: row.care_at, weight: row.weight_at, food: row.food_at } });
  const access = (user, id, permission) => authorizeRelationship(user, store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(id), permission);
  // The client may write, and the trainer: each with their own right.
  const writer = (user, id) => { const row = access(user, id, 'read'); return access(user, id, row.client_id === user.id ? 'write-client' : 'write-trainer'); };
  const sameVersion = (row, version) => { if ((row?.version || 0) !== version) throw new HttpError(409, 'VERSION_CONFLICT', 'These details have changed. Reload them before saving.'); };
  const saveOwn = (userId, content, at) => store.db.prepare(`INSERT INTO own_details(user_id,content_json,version,updated_at) VALUES(?,?,1,?)
    ON CONFLICT(user_id) DO UPDATE SET content_json=excluded.content_json,version=version+1,updated_at=excluded.updated_at`).run(userId, content, at);
  const tookAway = (row, content) => !!row?.content_json && row.content_json !== content;
  const savedVersion = receipt => JSON.parse(receipt.response_json).version;

  return {
    own(user) {
      const row = ownRow(requireUser(user).id);
      return { details: row ? own(row) : null };
    },
    saveOwn(user, body) {
      const old = ownRow(requireUser(user).id);
      withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation: 'details.save-own', request: body,
        authorizeReplay: receipt => { sameVersion(ownRow(user.id), savedVersion(receipt)); return true; } }, () => {
        sameVersion(ownRow(user.id), expectedVersion(body.expectedVersion));
        saveOwn(user.id, JSON.stringify(validateAnswers(body.answers, now())), now().toISOString());
        return { version: ownRow(user.id).version };
      });
      const saved = ownRow(user.id);
      if (tookAway(old, saved.content_json)) emptyLog();
      return own(saved);
    },
    shared(user, relationshipId) {
      const id = String(relationshipId ?? '');
      access(user, id, 'read');
      const row = sharedRow(id);
      return { details: row?.version ? shared(row) : null, askedAt: row?.asked_at || null };
    },
    saveShared(user, body) {
      requireUser(user);
      const id = String(body.relationshipId ?? '');
      let news = null, cleared = false;
      withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation: 'details.save-shared', request: body,
        authorizeReplay: receipt => { writer(user, id); sameVersion(sharedRow(id), savedVersion(receipt)); return true; } }, () => {
        const relationship = writer(user, id), before = sharedRow(id), by = relationship.client_id === user.id ? 'client' : 'trainer';
        // The own answers this page started from. Only their owner may name them: anybody else is refused before they are looked at.
        if (body.ownVersion !== undefined) {
          if (by !== 'client') invalid('ownVersion', 'is not known');
          sameVersion(ownRow(user.id), expectedVersion(body.ownVersion));
        }
        sameVersion(before, expectedVersion(body.expectedVersion));
        const answers = validateAnswers(body.answers, now()), content = JSON.stringify(answers), at = now().toISOString();
        const changed = changesOf(before, answers, at);
        const filledBy = !before?.filled_by || before.filled_by === by ? by : 'both';
        store.db.prepare(`INSERT INTO client_details(relationship_id,content_json,filled_by,version,updated_at,care_at,weight_at,food_at) VALUES(?,?,?,1,?,?,?,?)
          ON CONFLICT(relationship_id) DO UPDATE SET content_json=excluded.content_json,filled_by=excluded.filled_by,version=version+1,updated_at=excluded.updated_at,
          care_at=excluded.care_at,weight_at=excluded.weight_at,food_at=excluded.food_at`)
          .run(id, content, filledBy, at, changed.care, changed.weight, changed.food);
        cleared = tookAway(before, content) || (by === 'client' && tookAway(ownRow(user.id), content));
        if (by === 'client') {
          saveOwn(user.id, content, at);
          // A later correction is not news, and neither is a page of empty answers.
          if (anyAnswer(content) && (!anyAnswer(before?.content_json) || before.filled_by === 'trainer')) news = relationship;
        }
        return { id, version: sharedRow(id).version };
      });
      if (news) notify(news.trainer_id, 'details', { name: (store.identities.findUser(news.client_id)?.name || 'Client').slice(0, 60), client: news.id });
      if (cleared) emptyLog();
      return shared(sharedRow(id));
    },
    ask(user, body) {
      requireUser(user);
      const id = String(body.relationshipId ?? '');
      let news = null;
      const { data } = withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation: 'details.ask', request: body,
        authorizeReplay: () => !!access(user, id, 'write-trainer') }, () => {
        const relationship = access(user, id, 'write-trainer'), last = sharedRow(id)?.asked_at, at = now();
        if (last && at - Date.parse(last) < ASK_AGAIN_MS) return { id, askedAt: last };
        store.db.prepare(`INSERT INTO client_details(relationship_id,asked_at,updated_at) VALUES(?,?,?)
          ON CONFLICT(relationship_id) DO UPDATE SET asked_at=excluded.asked_at`).run(id, at.toISOString(), at.toISOString());
        news = relationship;
        return { id, askedAt: at.toISOString() };
      });
      if (news) {
        const name = store.db.prepare('SELECT display_name FROM trainer_profiles WHERE user_id=?').pluck().get(user.id) || store.identities.findUser(user.id)?.name || 'Trainer';
        notify(news.client_id, 'detailsAsked', { name: name.slice(0, 60), client: id });
      }
      return { askedAt: data.askedAt };
    }
  };
}
