/* Deletes an account with everything that is kept about the person. What stays, and why, is told on
   /delete-account and in the privacy policy (legal.js): keep the three the same.
   Every step can be repeated, and the member entry goes last: if something stops in between, the
   person can still sign in and try again. */
import crypto from 'node:crypto';

const GHOST = 'deleted-';                // stands where the ID of somebody deleted was
const OF_COACHING = [
  'client_contact_confirmations', 'client_contact_preferences', 'invitations',
  ['check_in_responses', 'check_in_id', 'weekly_check_ins'], 'weekly_check_ins',
  'assigned_sessions', ['occurrence_events', 'occurrence_id', 'workout_occurrences'], 'workout_occurrences',
  ['plan_revisions', 'assignment_id', 'plan_assignments'], 'plan_assignments'
];
const PAYMENTS = [['fee_events', 'fee_id', 'fees'], 'fees'];

export function accountService({ db, save, store, states, endCoaching, forget = [] }) {
  const sql = store.db, run = (text, ...values) => sql.prepare(text).run(...values);
  const ids = (text, ...values) => sql.prepare(text).pluck().all(...values);

  function dropRows(tables, relationshipId) {
    for (const entry of tables) {
      if (typeof entry === 'string') run(`DELETE FROM ${entry} WHERE relationship_id=?`, relationshipId);
      else run(`DELETE FROM ${entry[0]} WHERE ${entry[1]} IN (SELECT id FROM ${entry[2]} WHERE relationship_id=?)`, relationshipId);
    }
  }
  /* An answer that was kept in case a request comes twice can hold a copy of what is deleted. */
  function dropReceipts(gone) {
    const drop = sql.prepare('DELETE FROM mutation_receipts WHERE actor_id=? AND mutation_id=?');
    for (const row of sql.prepare('SELECT actor_id, mutation_id, response_json FROM mutation_receipts').all()) {
      if (gone.some(id => row.actor_id === id || row.response_json.includes(id))) drop.run(row.actor_id, row.mutation_id);
    }
  }

  function removeCoaching(userId) {
    const ghost = GHOST + crypto.randomBytes(9).toString('base64url'), at = new Date().toISOString();
    const own = sql.prepare('SELECT * FROM client_relationships WHERE client_id=?').all(userId);
    const clients = sql.prepare('SELECT * FROM client_relationships WHERE trainer_id=?').all(userId);
    // As if they had ended it themselves: what was planned for their clients is taken back.
    for (const row of clients) if (row.status === 'active') endCoaching({ id: userId, trainer: true }, row.id, row.version);

    const gone = [userId], here = table => ids(`SELECT id FROM ${table} WHERE relationship_id IN (SELECT id FROM client_relationships WHERE client_id=?)`, userId);
    for (const table of ['weekly_check_ins', 'assigned_sessions', 'workout_occurrences', 'plan_assignments']) gone.push(...here(table));
    dropReceipts(gone.concat(own.map(row => row.id)));

    for (const row of own) {
      dropRows(OF_COACHING, row.id);
      // The trainer may need the amounts and dates. Nobody needs them once the trainer is gone, too.
      const kept = !row.trainer_id.startsWith(GHOST) && ids('SELECT count(*) FROM fees WHERE relationship_id=?', row.id)[0] > 0;
      if (!kept) { dropRows(PAYMENTS, row.id); run('DELETE FROM client_relationships WHERE id=?', row.id); continue; }
      run(`UPDATE client_relationships SET client_id=?, status='ended', ended_at=coalesce(ended_at,?), ended_by=coalesce(ended_by,?), version=version+1 WHERE id=?`, ghost, at, ghost, row.id);
      run("UPDATE fees SET payment_url='https://' || payment_host || '/' WHERE relationship_id=?", row.id);
      run('UPDATE fee_events SET reason=NULL WHERE fee_id IN (SELECT id FROM fees WHERE relationship_id=?)', row.id);
    }

    for (const row of clients) {
      if (row.client_id.startsWith(GHOST)) { dropRows(PAYMENTS, row.id); run('DELETE FROM client_relationships WHERE id=?', row.id); continue; }
      dropRows(['client_contact_confirmations', 'client_contact_preferences', 'invitations'], row.id);
      run("UPDATE fees SET payment_url='https://' || payment_host || '/' WHERE relationship_id=?", row.id);
    }
    run('DELETE FROM invitations WHERE trainer_id=? OR accepted_by=?', userId, userId);
    run('UPDATE plan_assignments SET source_template_id=NULL WHERE source_template_id IN (SELECT id FROM plan_templates WHERE trainer_id=?)', userId);
    run('DELETE FROM plan_templates WHERE trainer_id=?', userId);
    run('DELETE FROM trainer_profiles WHERE user_id=?', userId);
    for (const [table, column] of [['client_relationships', 'trainer_id'], ['client_relationships', 'ended_by'], ['plan_revisions', 'published_by'],
      ['occurrence_events', 'actor_id'], ['fees', 'created_by'], ['fee_events', 'actor_id']]) run(`UPDATE ${table} SET ${column}=? WHERE ${column}=?`, ghost, userId);
    run('DELETE FROM sync_receipts WHERE client_id=?', userId);
    run('DELETE FROM state_files WHERE user_id=?', userId);
  }

  return {
    remove(userId) {
      store.transaction(() => removeCoaching(userId))();
      // Copies of old pages whose owner is not certain go as well: they are only shown to be this person's.
      states.purge(userId, { all: true, oldPages: true });
      for (const fn of forget) fn(userId);
      const others = list => (list || []).filter(item => item.userId !== userId);
      db.creds = others(db.creds); db.subs = others(db.subs); db.phones = others(db.phones);
      db.trainers = (db.trainers || []).filter(id => id !== userId);
      db.coachingAdmissions = (db.coachingAdmissions || []).filter(item => item.createdUserId !== userId);
      for (const invite of db.invites || []) if (invite.usedBy === userId) invite.usedBy = 'deleted';   // still used up
      if (db.missedTold) delete db.missedTold[userId];
      db.users = db.users.filter(user => user.id !== userId);
      save();
    }
  };
}
