import crypto from 'node:crypto';
import { authorizeRelationship } from './access.js';
import { addDays, dateInZone, isoWeekday, validIsoDate } from './dates.js';
import { expectedVersion, HttpError } from './validation.js';
import { validateWorkoutPrescription } from './plans.js';

const swapsOf = row => (row.swap_json ? JSON.parse(row.swap_json) : []);
export const swapOf = row => swapsOf(row)[0] || null;
// What a workout remembers on `date`: nothing on its original one. Of very many swaps, the first one and the last ones.
const KEPT = 5;
const remembered = (row, date, swaps) => (date === row.original_date || !swaps.length ? null
  : JSON.stringify(swaps.length > KEPT ? [...swaps.slice(0, KEPT - 1), swaps.at(-1)] : swaps));
// How far ahead a client can swap. The screens offer the same days.
const CLIENT_DAYS = 6;

const shape = row => {
  const overridden = row.prescription_override_json || null;
  return ({
  id: row.id, assignmentId: row.assignment_id, relationshipId: row.relationship_id,
  revisionId: row.revision_id, recurrenceKey: row.recurrence_key,
  scheduledDate: row.scheduled_date, originalDate: row.original_date,
  overrideDate: row.override_date, state: row.state,
  cancellationReason: row.cancellation_reason || null,
  prescription: JSON.parse(overridden || row.prescription_json),
  oneTime: !!row.is_one_time,
  customized: !!overridden, customizedAt: row.override_updated_at || null,
  swap: swapOf(row),
  version: row.version
  });
};

const prescription = (result, day) => JSON.stringify({
  planName: result.content.name, dayId: day.id, dayName: day.name,
  unit: result.content.unit, exercises: day.exercises
});

export function occurrenceService(store, { now = () => new Date() } = {}) {
  const event = (row, actorId, type, fromDate, toDate, at) => store.db.prepare(
    'INSERT INTO occurrence_events (id,occurrence_id,actor_id,type,from_date,to_date,created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(crypto.randomUUID(), row.id, actorId, type, fromDate, toDate, at);

  const assignmentContext = assignmentId => store.db.prepare(`SELECT a.id AS assignment_id,a.current_revision_id,r.content_json,
      c.id AS relationship_id,c.trainer_id,c.client_id,c.status,c.time_zone
    FROM plan_assignments a
    JOIN plan_revisions r ON r.id=a.current_revision_id
    JOIN client_relationships c ON c.id=a.relationship_id
    WHERE a.id=? AND a.kind='workout'`).get(assignmentId);

  // Is the weekly plan's own workout for this date still to be written there? Once it was, the date is as free as the
  // calendar says: that workout may have moved away, or be a day off.
  const naturalCollision = (assignmentId, target) => {
    const context = assignmentContext(assignmentId);
    if (!context || !JSON.parse(context.content_json).days.some(day => day.weekdays.includes(isoWeekday(target)))) return false;
    return !store.db.prepare(`SELECT id FROM workout_occurrences WHERE assignment_id=? AND original_date=? AND is_one_time=0
      AND cancellation_reason IS NOT 'plan_removed'`).get(assignmentId, target);
  };
  const onDate = (relationshipId, date) => store.db.prepare("SELECT * FROM workout_occurrences WHERE relationship_id=? AND scheduled_date=? AND state<>'canceled'").get(relationshipId, date);

  // The workout that is planned for this date is somewhere else, done, or a day off.
  const isElsewhere = (row, date) => !!store.db.prepare(`SELECT id FROM workout_occurrences WHERE assignment_id=? AND is_one_time=0
    AND original_date=? AND id<>? AND cancellation_reason IS NOT 'plan_removed'`).get(row.assignment_id, date, row.id);
  // It no longer waits where a swap had put it.
  const goHome = (row, relationship) => store.db.prepare(`UPDATE workout_occurrences SET swap_json=NULL${row.original_date < dateInZone(now(), relationship.time_zone) ? '' : ',scheduled_date=original_date,override_date=NULL'} WHERE id=?`).run(row.id);
  // Takes workouts off the schedule until a plan needs them again: each on its original date, or on the one it is on if
  // that has nothing else or the original one is past.
  const takeOff = (rows, relationship, at) => {
    for (const row of rows) {
      store.db.prepare(`UPDATE workout_occurrences SET state='canceled',cancellation_reason='plan_removed',prescription_override_json=NULL,
        override_updated_at=NULL,version=version+1,updated_at=? WHERE id=?`).run(at, row.id);
      event(row, relationship.trainer_id, 'plan_removed', row.scheduled_date, null, at);
    }
    for (const row of rows) if (row.override_date && !isElsewhere(row, row.scheduled_date)) goHome(row, relationship);
  };

  const loadWritable = (user, occurrenceId, { byClient = false } = {}) => {
    const row = store.db.prepare(`SELECT o.*,r.trainer_id,r.client_id,r.status AS relationship_status,r.time_zone
      FROM workout_occurrences o JOIN client_relationships r ON r.id=o.relationship_id WHERE o.id=?`).get(occurrenceId);
    const own = byClient && row?.client_id === user.id;
    authorizeRelationship(user, row && { ...row, id: row.relationship_id, status: row.relationship_status }, own ? 'write-client' : 'write-trainer');
    return row;
  };

  const assertMutable = (row, version, { canceled = false } = {}) => {
    const today = dateInZone(now(), row.time_zone);
    const allowedState = canceled ? row.state === 'canceled' : row.state === 'scheduled';
    if (!allowedState || row.scheduled_date < today) throw new HttpError(409, 'OCCURRENCE_LOCKED', 'Past, started, or completed sessions cannot change');
    if (row.version !== version) throw new HttpError(409, 'VERSION_CONFLICT', 'Reload this occurrence before changing it');
    return today;
  };

  const assertAvailableDate = (row, target) => {
    const duplicate = store.db.prepare("SELECT id FROM workout_occurrences WHERE assignment_id=? AND scheduled_date=? AND id<>? AND state<>'canceled'").get(row.assignment_id, target, row.id);
    if (duplicate || naturalCollision(row.assignment_id, target)) throw new HttpError(409, 'DATE_OCCUPIED', 'Another assigned session uses this date');
  };

  const service = {
    create(user, { relationshipId, scheduledDate, prescription: input }) {
      return store.transaction(() => {
        const relationship = store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(relationshipId);
        authorizeRelationship(user, relationship, 'write-trainer');
        const today = dateInZone(now(), relationship.time_zone);
        if (!validIsoDate(scheduledDate) || scheduledDate < today) throw new HttpError(422, 'VALIDATION_ERROR', 'Choose today or a future date');
        const id = crypto.randomUUID();
        const content = validateWorkoutPrescription(input, { planName: 'One-time workout', dayId: id });
        service.catchUpRelationship(relationshipId);
        let assignment = store.db.prepare("SELECT * FROM plan_assignments WHERE relationship_id=? AND kind='workout'").get(relationshipId);
        const occupied = store.db.prepare("SELECT id FROM workout_occurrences WHERE relationship_id=? AND scheduled_date=? AND state<>'canceled'").get(relationshipId, scheduledDate);
        if (occupied || (assignment && naturalCollision(assignment.id, scheduledDate))) {
          throw new HttpError(409, 'DATE_OCCUPIED', 'Another assigned session uses this date. Choose an empty date or manage that workout.');
        }
        const at = now().toISOString();
        if (!assignment) {
          const assignmentId = crypto.randomUUID();
          store.db.prepare("INSERT INTO plan_assignments (id,relationship_id,kind,created_at,updated_at) VALUES (?,?,'workout',?,?)").run(assignmentId, relationshipId, at, at);
          assignment = store.db.prepare('SELECT * FROM plan_assignments WHERE id=?').get(assignmentId);
        }
        // Sessions require an immutable revision reference. This snapshot is never made
        // current, so adding a single workout cannot turn it into a recurring plan.
        const revisionId = crypto.randomUUID();
        const revisionNumber = (store.db.prepare('SELECT max(revision_number) AS n FROM plan_revisions WHERE assignment_id=?').get(assignment.id).n || 0) + 1;
        const snapshot = { name: content.planName, unit: content.unit, days: [{ id, name: content.dayName, weekdays: [isoWeekday(scheduledDate)], exercises: content.exercises }] };
        store.db.prepare('INSERT INTO plan_revisions (id,assignment_id,revision_number,content_json,published_by,published_at) VALUES (?,?,?,?,?,?)')
          .run(revisionId, assignment.id, revisionNumber, JSON.stringify(snapshot), user.id, at);
        store.db.prepare(`INSERT INTO workout_occurrences
          (id,assignment_id,relationship_id,revision_id,recurrence_key,scheduled_date,original_date,prescription_json,is_one_time,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,1,?,?)`).run(id, assignment.id, relationshipId, revisionId, `one-time:${id}`, scheduledDate, scheduledDate, JSON.stringify(content), at, at);
        return shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(id));
      })();
    },
    // When a trainer publishes, a date that is taken by a moved workout is refused, so that they can choose another.
    // refuseTaken false: the calendar is only extended, also while somebody opens the page. Then the moved workout
    // keeps the date, as a one-time one does, and the plan's own comes once the date is free. A swapped workout always
    // keeps it: the client can swap as well, and a plan must not be refused for that.
    reconcile(result, relationship, { refuseTaken = true } = {}) {
      if (result.kind !== 'workout') return;
      const today = dateInZone(now(), relationship.time_zone);
      const through = addDays(today, 28);
      const at = now().toISOString();
      const desired = new Map();

      for (let date = today; date <= through; date = addDays(date, 1)) {
        const day = result.content.days.find(item => item.weekdays.includes(isoWeekday(date)));
        if (day) desired.set(`${day.id}:${date}`, { date, day });
      }

      const planned = date => result.content.days.find(day => day.weekdays.includes(isoWeekday(date)));
      const overrideFor = (row, day) => (row.prescription_override_json
        ? JSON.stringify({ ...JSON.parse(row.prescription_override_json), planName: result.content.name, dayId: day.id }) : null);
      const dayIdOf = row => JSON.parse(row.prescription_json).dayId;
      // Two workouts can have the same original date after swaps, but never the same key.
      const freeKey = (key, id = null) => {
        const other = store.db.prepare('SELECT id FROM workout_occurrences WHERE assignment_id=? AND recurrence_key=? AND id IS NOT ?').get(result.id, key, id);
        return other ? `${key}:${id || crypto.randomUUID()}` : key;
      };
      const kept = refuseTaken ? service.settleSwapped(result, relationship, { today, at, planned, overrideFor, dayIdOf, freeKey }) : new Set();

      const existingRows = store.db.prepare(`SELECT * FROM workout_occurrences
        WHERE assignment_id=? AND is_one_time=0 AND original_date BETWEEN ? AND ?`).all(result.id, today, through);
      const desiredDayIds = new Set(result.content.days.map(day => day.id));
      const claimed = new Set();
      const matches = new Map();
      const priority = row => row.state === 'scheduled' && row.scheduled_date >= today ? Number(!!row.override_date)
        : row.state !== 'canceled' ? 2
          : row.cancellation_reason === 'explicit' ? 3 : 4;

      // A source/template switch normally generates new day IDs. Match by the stable
      // original business date so future rows are updated in place instead of colliding
      // with the schedule they are replacing. Locked rows remain untouched. A swapped workout that
      // belongs to another training day is not the one of its original date any more.
      for (const [key, wanted] of desired) {
        const candidates = existingRows
          .filter(row => row.original_date === wanted.date && !claimed.has(row.id) && !(row.swap_json && dayIdOf(row) !== wanted.day.id))
          .sort((a, b) => priority(a) - priority(b) || Number(b.recurrence_key === key) - Number(a.recurrence_key === key));
        const match = candidates[0] || null;
        if (match) claimed.add(match.id);
        matches.set(key, match);
      }

      // Retire obsolete rows before inserting new dates. Explicit days off remain only
      // while their recurring training-day identity still exists in the revised plan.
      // Only a plan that is sent takes something away: it is still the same one when the calendar is extended.
      for (const row of refuseTaken ? existingRows : []) {
        // What is past, stays as it was: a workout may have come from a later date.
        if (claimed.has(row.id) || kept.has(row.id) || ['started', 'completed'].includes(row.state) || row.scheduled_date < today) continue;
        const retiresExplicitDayOff = row.state === 'canceled' && row.cancellation_reason === 'explicit' && !desiredDayIds.has(dayIdOf(row));
        if (row.state !== 'scheduled' && !retiresExplicitDayOff) continue;
        store.db.prepare("UPDATE workout_occurrences SET state='canceled',cancellation_reason='plan_removed',version=version+1,updated_at=? WHERE id=?").run(at, row.id);
        event(row, relationship.trainer_id, 'plan_removed', row.scheduled_date, null, at);
      }

      for (const [key, wanted] of desired) {
        const existing = matches.get(key);
        const nextPrescription = prescription(result, wanted.day);
        if (!existing) {
          const occupied = store.db.prepare("SELECT * FROM workout_occurrences WHERE assignment_id=? AND scheduled_date=? AND state<>'canceled'").get(result.id, wanted.date);
          if (occupied) {
            if (occupied.is_one_time || occupied.swap_json || !refuseTaken) continue;
            throw new HttpError(409, 'DATE_OCCUPIED', `Another assigned session uses ${wanted.date}`);
          }
          store.db.prepare(`INSERT INTO workout_occurrences
            (id,assignment_id,relationship_id,revision_id,recurrence_key,scheduled_date,original_date,prescription_json,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?)`).run(crypto.randomUUID(), result.id, relationship.id, result.revisionId, freeKey(key), wanted.date, wanted.date, nextPrescription, at, at);
          continue;
        }
        if (['started', 'completed'].includes(existing.state)) continue;
        if (existing.scheduled_date < today && existing.cancellation_reason !== 'plan_removed') continue;
        const nextOverride = overrideFor(existing, wanted.day), nextKey = freeKey(key, existing.id);
        if (existing.state === 'scheduled') {
          const changed = existing.recurrence_key !== nextKey || existing.revision_id !== result.revisionId
            || existing.prescription_json !== nextPrescription || (existing.prescription_override_json || null) !== nextOverride;
          if (changed) store.db.prepare(`UPDATE workout_occurrences
            SET recurrence_key=?,revision_id=?,prescription_json=?,prescription_override_json=?,updated_at=?,version=version+1 WHERE id=?`)
            .run(nextKey, result.revisionId, nextPrescription, nextOverride, at, existing.id);
        } else if (existing.cancellation_reason === 'plan_removed') {
          // To its own date. To the one it had been moved to, when its own is taken and that one gets no other.
          const taken = date => store.db.prepare("SELECT * FROM workout_occurrences WHERE assignment_id=? AND scheduled_date=? AND id<>? AND state<>'canceled'").get(result.id, date, existing.id);
          const target = [existing.original_date, existing.scheduled_date].find((date, moved) => date >= today && !taken(date) && !(moved && planned(date) && !isElsewhere(existing, date)));
          if (!target) {
            const other = taken(existing.original_date);
            if (other.is_one_time || other.swap_json || !refuseTaken) continue;
            throw new HttpError(409, 'DATE_OCCUPIED', `Another assigned session uses ${existing.original_date}`);
          }
          store.db.prepare(`UPDATE workout_occurrences SET state='scheduled',cancellation_reason=NULL,recurrence_key=?,revision_id=?,
            prescription_json=?,prescription_override_json=?,scheduled_date=?,override_date=?,swap_json=?,updated_at=?,version=version+1 WHERE id=?`)
            .run(nextKey, result.revisionId, nextPrescription, nextOverride, target, ...(target === existing.original_date ? [null, null] : [target, existing.swap_json]), at, existing.id);
          event(existing, relationship.trainer_id, 'plan_restored', existing.scheduled_date, target, at);
        } else if (existing.cancellation_reason === 'explicit') {
          const changed = existing.recurrence_key !== nextKey || existing.revision_id !== result.revisionId
            || existing.prescription_json !== nextPrescription || (existing.prescription_override_json || null) !== nextOverride;
          if (changed) store.db.prepare(`UPDATE workout_occurrences SET recurrence_key=?,revision_id=?,prescription_json=?,
            prescription_override_json=?,updated_at=?,version=version+1 WHERE id=?`)
            .run(nextKey, result.revisionId, nextPrescription, nextOverride, at, existing.id);
        }
      }
      store.db.prepare('UPDATE plan_assignments SET materialized_through=? WHERE id=?').run(through, result.id);
    },

    /* What a plan that is sent does to the coming swapped workouts. Each one stays on its date with the new contents of its
       training day, as long as that is in the plan. Else it becomes the workout that the plan has for the date it is on,
       and is no longer a swapped one. Else it goes, if its original date is today or later: that gets what the plan has.
       When that is past, the workout is still owed and stays as it is. So does a day off. Gives the IDs of those that stay.
       The same plan sent again changes nothing. A workout that shares its original date with another one counts as swapped as well. */
    settleSwapped(result, relationship, { today, at, planned, overrideFor, dayIdOf, freeKey }) {
      const rows = store.db.prepare(`SELECT * FROM workout_occurrences o WHERE assignment_id=? AND is_one_time=0 AND scheduled_date>=?
        AND state NOT IN ('started','completed') AND (swap_json IS NOT NULL OR (state='scheduled' AND override_date IS NOT NULL
          AND EXISTS (SELECT 1 FROM workout_occurrences x WHERE x.assignment_id=o.assignment_id AND x.is_one_time=0 AND x.id<>o.id
            AND x.original_date=o.original_date AND x.state<>'canceled'))) ORDER BY state<>'scheduled',updated_at DESC`).all(result.id, today);
      const kept = new Set(), leaving = [], removed = row => row.cancellation_reason === 'plan_removed';
      const settle = row => {
        const own = result.content.days.find(day => day.id === dayIdOf(row)), day = own || planned(row.scheduled_date);
        if (!day && row.original_date >= today) return leaving.push(row);
        kept.add(row.id);
        if (!day) return;
        const [state, reason] = removed(row) ? ['scheduled', null] : [row.state, row.cancellation_reason];
        if (own) store.db.prepare(`UPDATE workout_occurrences SET state=?,cancellation_reason=?,revision_id=?,prescription_json=?,prescription_override_json=?,
          updated_at=?,version=version+1 WHERE id=?`).run(state, reason, result.revisionId, prescription(result, day), overrideFor(row, day), at, row.id);
        else store.db.prepare(`UPDATE workout_occurrences SET state=?,cancellation_reason=?,revision_id=?,prescription_json=?,prescription_override_json=NULL,
          override_updated_at=NULL,recurrence_key=?,original_date=scheduled_date,override_date=NULL,swap_json=NULL,updated_at=?,version=version+1 WHERE id=?`)
          .run(state, reason, result.revisionId, prescription(result, day), freeKey(`${day.id}:${row.scheduled_date}`, row.id), at, row.id);
        if (removed(row)) event(row, relationship.trainer_id, 'plan_restored', row.scheduled_date, row.scheduled_date, at);
      };
      rows.filter(row => !removed(row)).forEach(settle);
      takeOff(leaving, relationship, at);
      // One that went with an earlier plan comes back only to a training day that would stay empty. Else it waits no longer,
      // or it would come when the same plan is sent again.
      for (const row of rows.filter(removed)) {
        if (!planned(row.scheduled_date)) continue;
        if (isElsewhere(row, row.scheduled_date) && !onDate(relationship.id, row.scheduled_date)) settle(row);
        else goHome(row, relationship);
      }
      return kept;
    },

    catchUpAssignment(assignmentId) {
      const row = assignmentContext(assignmentId);
      if (!row || row.status !== 'active') return false;
      service.reconcile({ id: row.assignment_id, kind: 'workout', revisionId: row.current_revision_id, content: JSON.parse(row.content_json) }, { ...row, id: row.relationship_id }, { refuseTaken: false });
      return true;
    },

    catchUpRelationship(relationshipId) {
      const rows = store.db.prepare("SELECT id FROM plan_assignments WHERE relationship_id=? AND kind='workout' AND current_revision_id IS NOT NULL").all(relationshipId);
      for (const row of rows) service.catchUpAssignment(row.id);
      return rows.length;
    },

    catchUpAll() {
      const rows = store.db.prepare(`SELECT a.id FROM plan_assignments a JOIN client_relationships c ON c.id=a.relationship_id
        WHERE a.kind='workout' AND a.current_revision_id IS NOT NULL AND c.status='active'`).all();
      // Runs at boot, on a timer and for other people's requests: one bad calendar must not stop the rest.
      for (const row of rows) {
        try { service.catchUpAssignment(row.id); }
        catch (error) { console.error('calendar catch-up failed', row.id, error.code || error.name); }
      }
      return rows.length;
    },

    removeAssignment(assignment, relationship) {
      const today = dateInZone(now(), relationship.time_zone);
      const at = now().toISOString();
      const rows = store.db.prepare(`SELECT * FROM workout_occurrences WHERE assignment_id=?
        AND is_one_time=0 AND scheduled_date>=? AND (state='scheduled' OR (state='canceled' AND cancellation_reason='explicit'))`)
        .all(assignment.id, today);
      takeOff(rows, relationship, at);
      return rows.length;
    },

    list(user, relationshipId, { from, to } = {}) {
      const relationship = store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(relationshipId);
      authorizeRelationship(user, relationship, 'read');
      service.catchUpRelationship(relationshipId);
      const start = from || '0000-01-01';
      const end = to || '9999-12-31';
      return store.db.prepare('SELECT * FROM workout_occurrences WHERE relationship_id=? AND scheduled_date BETWEEN ? AND ? ORDER BY scheduled_date').all(relationshipId, start, end).map(shape);
    },

    move(user, occurrenceId, requestedVersion, scheduledDate) {
      const version = expectedVersion(requestedVersion);
      const row = loadWritable(user, occurrenceId);
      const today = assertMutable(row, version);
      const target = scheduledDate === null ? row.original_date : scheduledDate;
      if (!validIsoDate(target) || target < today) throw new HttpError(422, 'VALIDATION_ERROR', 'Choose today or a future date');
      if (target === row.scheduled_date && (scheduledDate !== null || row.override_date === null)) return shape(row);
      assertAvailableDate(row, target);
      const at = now().toISOString();
      store.db.prepare('UPDATE workout_occurrences SET scheduled_date=?,override_date=?,swap_json=NULL,version=version+1,updated_at=? WHERE id=?')
        .run(target, target === row.original_date ? null : target, at, row.id);
      event(row, user.id, scheduledDate === null ? 'reset' : 'moved', row.scheduled_date, target, at);
      return shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(row.id));
    },

    /* Two days trade their workouts; to a free date the workout just moves. `other` is what the screen shows on that date,
       { occurrenceId, expectedVersion } or null, so that nobody swaps with something they have not seen. */
    swap(user, { occurrenceId, expectedVersion: requested, scheduledDate: target, other = null }) {
      const version = expectedVersion(requested);
      const row = loadWritable(user, occurrenceId, { byClient: true });
      const by = row.client_id === user.id ? 'client' : 'trainer';
      const today = assertMutable(row, version), from = row.scheduled_date;
      if (!validIsoDate(target) || target < today || target === from) throw new HttpError(422, 'VALIDATION_ERROR', 'Choose today or a future date');
      if (by === 'client' && ((from !== today && target !== today) || [from, target].some(date => date > addDays(today, CLIENT_DAYS)))) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'Choose today and one of the next six days');
      }
      const found = onDate(row.relationship_id, target);
      if ((found?.id || null) !== (other?.occurrenceId || null)) throw new HttpError(409, 'VERSION_CONFLICT', 'Reload the schedule before changing it');
      if (found) assertMutable({ ...found, time_zone: row.time_zone }, expectedVersion(other.expectedVersion));
      else {
        if (naturalCollision(row.assignment_id, target)) throw new HttpError(409, 'DATE_OCCUPIED', 'Another assigned session uses this date');
        const dayOff = by === 'client' && store.db.prepare("SELECT id FROM workout_occurrences WHERE relationship_id=? AND scheduled_date=? AND cancellation_reason='explicit'").get(row.relationship_id, target);
        if (dayOff) throw new HttpError(409, 'DAY_OFF', 'Your trainer gave you a day off on this date');
      }
      // Both go to where they came from: the swap is taken back, and what was known before it is known again. A client can
      // take back their own. One of the two may be on its original date, and has no swap then.
      const trade = [[row, target, found], ...(found ? [[found, from, row]] : [])];
      const back = trade.some(([item, , partner]) => swapOf(item) && swapOf(item).with === (partner?.id || null))
        && trade.every(([item, date]) => {
          const swap = swapOf(item);
          return swap ? swap.from === date && (by === 'trainer' || swap.by === by) : !item.override_date;
        });
      // Going back from its original date, it is there again because of whoever had moved it.
      const lastMover = (item, date) => {
        const actor = store.db.prepare("SELECT actor_id FROM occurrence_events WHERE occurrence_id=? AND type='moved' AND to_date=? ORDER BY rowid DESC").pluck().get(item.id, date);
        return actor && (actor === row.client_id ? 'client' : 'trainer');
      };
      const at = now().toISOString();
      const put = ([item, date, partner]) => {
        const swaps = swapsOf(item), next = back && swaps.length ? swaps.slice(1)
          : [{ by: (back && lastMover(item, date)) || by, with: partner?.id || null, from: item.scheduled_date }, ...swaps];
        store.db.prepare('UPDATE workout_occurrences SET scheduled_date=?,override_date=?,swap_json=?,version=version+1,updated_at=? WHERE id=?')
          .run(date, date === item.original_date ? null : date, remembered(item, date, next), at, item.id);
        event(item, user.id, 'moved', item.scheduled_date, date, at);
      };
      // A date holds one workout at any moment, so the other one steps aside first.
      if (found) store.db.prepare("UPDATE workout_occurrences SET scheduled_date='' WHERE id=?").run(found.id);
      trade.forEach(put);
      const saved = id => shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(id));
      return { id: row.id, relationshipId: row.relationship_id, today, occurrences: [row, ...(found ? [found] : [])].map(item => saved(item.id)) };
    },

    reset(user, occurrenceId, requestedVersion) {
      return service.move(user, occurrenceId, requestedVersion, null);
    },

    customize(user, occurrenceId, requestedVersion, override) {
      const version = expectedVersion(requestedVersion);
      const row = loadWritable(user, occurrenceId);
      assertMutable(row, version);
      const base = JSON.parse(row.prescription_json);
      const next = override === null ? null : JSON.stringify(validateWorkoutPrescription(override, base));
      if ((row.prescription_override_json || null) === next) return shape(row);
      const at = now().toISOString();
      store.db.prepare('UPDATE workout_occurrences SET prescription_override_json=?,override_updated_at=?,version=version+1,updated_at=? WHERE id=?')
        .run(next, next ? at : null, at, row.id);
      event(row, user.id, next ? 'customized' : 'customization_reset', row.scheduled_date, row.scheduled_date, at);
      return shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(row.id));
    },

    cancel(user, occurrenceId, requestedVersion) {
      const version = expectedVersion(requestedVersion);
      const row = loadWritable(user, occurrenceId);
      assertMutable(row, version);
      const at = now().toISOString();
      store.db.prepare("UPDATE workout_occurrences SET state='canceled',cancellation_reason='explicit',version=version+1,updated_at=? WHERE id=?").run(at, row.id);
      event(row, user.id, 'canceled', row.scheduled_date, null, at);
      return shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(row.id));
    },

    restore(user, occurrenceId, requestedVersion, scheduledDate) {
      const version = expectedVersion(requestedVersion);
      const row = loadWritable(user, occurrenceId);
      const today = assertMutable(row, version, { canceled: true });
      if (row.cancellation_reason !== 'explicit') throw new HttpError(409, 'OCCURRENCE_LOCKED', 'Only an explicitly canceled session can be restored');
      const target = scheduledDate || row.scheduled_date;
      if (!validIsoDate(target) || target < today) throw new HttpError(422, 'VALIDATION_ERROR', 'Choose today or a future date');
      assertAvailableDate(row, target);
      const at = now().toISOString();
      store.db.prepare("UPDATE workout_occurrences SET state='scheduled',cancellation_reason=NULL,scheduled_date=?,override_date=CASE WHEN ?=original_date THEN NULL ELSE ? END,swap_json=?,version=version+1,updated_at=? WHERE id=?")
        .run(target, target, target, target === row.scheduled_date ? row.swap_json : null, at, row.id);
      event(row, user.id, 'restored', row.scheduled_date, target, at);
      return shape(store.db.prepare('SELECT * FROM workout_occurrences WHERE id=?').get(row.id));
    },

    endRelationship(relationship) {
      const today = dateInZone(now(), relationship.time_zone);
      const at = now().toISOString();
      const rows = store.db.prepare("SELECT * FROM workout_occurrences WHERE relationship_id=? AND state='scheduled' AND scheduled_date>=?").all(relationship.id, today);
      for (const row of rows) {
        store.db.prepare("UPDATE workout_occurrences SET state='canceled',cancellation_reason='relationship_ended',version=version+1,updated_at=? WHERE id=?").run(at, row.id);
        event(row, relationship.ended_by || relationship.trainer_id, 'relationship_ended', row.scheduled_date, null, at);
      }
    }
  };
  return service;
}
