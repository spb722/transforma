import { authorizeRelationship, validateMutationRequest, requireUser, requireTrainer } from './access.js';
import { dateRange, HttpError, publicError } from './validation.js';
import { withMutation } from './mutations.js';
import { FOODS } from './diets.js';

function limiter({ max, windowMs }) {
  const buckets = new Map();
  return key => {
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return;
    }
    current.count += 1;
    if (current.count > max) throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Try again shortly.');
  };
}

export function relationshipHandlers({ store, profiles, invitations, relationships, workspaces, templates, plans, occurrences, sessions, sessionFeedback, contacts, details, meals, checkIns, progress, history, fees, config, notify = () => {}, emptyLog = () => {} }) {
  const limitPreview = limiter({ max: 30, windowMs: 60_000 });
  const relationship = (user, relationshipId, permission) => authorizeRelationship(user, store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(relationshipId), permission);
  const occurrenceRelationship = (user, occurrenceId) => {
    const row = store.db.prepare('SELECT r.* FROM workout_occurrences o JOIN client_relationships r ON r.id=o.relationship_id WHERE o.id=?').get(occurrenceId);
    return authorizeRelationship(user, row, 'write-trainer');
  };
  const currentOccurrenceReplay = (user, occurrenceId) => receipt => {
    occurrenceRelationship(user, occurrenceId);
    const current = store.db.prepare('SELECT version FROM workout_occurrences WHERE id=?').get(occurrenceId);
    const saved = JSON.parse(receipt.response_json);
    if (!current || current.version !== saved.version) throw new HttpError(409, 'VERSION_CONFLICT', 'Reload this occurrence before changing it');
    return true;
  };
  // Both of a coaching can swap: the client their own days, the trainer the client's.
  const swapRelationship = (user, relationshipId) => {
    const row = store.db.prepare('SELECT * FROM client_relationships WHERE id=?').get(relationshipId);
    return authorizeRelationship(user, row, row?.client_id === user.id ? 'write-client' : 'write-trainer');
  };
  const swapReplay = user => receipt => {
    const saved = JSON.parse(receipt.response_json);
    swapRelationship(user, saved.relationshipId);
    const version = store.db.prepare('SELECT version FROM workout_occurrences WHERE id=?').pluck();
    if ((saved.occurrences || []).some(row => version.get(row.id) !== row.version)) throw new HttpError(409, 'VERSION_CONFLICT', 'Reload the schedule before changing it');
    return true;
  };
  const checkInRelationship = (user, checkInId) => {
    const row = store.db.prepare('SELECT r.* FROM weekly_check_ins c JOIN client_relationships r ON r.id=c.relationship_id WHERE c.id=?').get(checkInId);
    return authorizeRelationship(user, row, 'write-trainer');
  };
  const feeRelationship = (user, feeId) => {
    const row = store.db.prepare('SELECT r.* FROM fees f JOIN client_relationships r ON r.id=f.relationship_id WHERE f.id=?').get(feeId);
    return authorizeRelationship(user, row, 'write-trainer');
  };
  const mutate = (user, body, operation, effect, authorizeReplay = () => true) => withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation, request: body, authorizeReplay }, effect).data;
  // Tells the client, once: a repeated request with the same ID is not news.
  const announce = (user, body, operation, effect, authorizeReplay, clientOf, news) => {
    const result = withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation, request: body, authorizeReplay }, effect);
    if (!result.replay) notify(clientOf().client_id, news);
    return result.data;
  };
  const about = row => ({ name: (store.identities.findUser(row.client_id)?.name || 'Client').slice(0, 60), client: row.id });
  const ofSession = sessionId => store.db.prepare('SELECT r.*,s.state AS session_state FROM assigned_sessions s JOIN client_relationships r ON r.id=s.relationship_id WHERE s.id=?').get(sessionId);
  return {
    'GET /api/coaching/bootstrap': ({ user }) => workspaces.bootstrap(requireUser(user)),
    'PUT /api/coaching/profile': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds); return mutate(user,body,'profile.save',()=>profiles.save(user.id,body),()=>config.trainerIds.has(user.id)); },
    'POST /api/coaching/invitations': ({ user, body }) => {
      const invitation = invitations.create(requireUser(user).id, body);
      if (invitation.linkUnavailable) return { created: false, data: invitation };
      return { created: true, data: { ...invitation, shareUrl: `${config.origin}/#/join/${invitation.token}` } };
    },
    'GET /api/coaching/invitations': ({ user }) => ({ items: invitations.list(requireUser(user).id), nextCursor: null }),
    'POST /api/coaching/invitations/preview': ({ req, user, body }) => {
      const ip = req.socket?.remoteAddress || 'unknown';
      limitPreview(ip);
      return invitations.preview(body.token, user?.id);
    },
    'POST /api/coaching/invitations/revoke': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);return mutate(user,body,'invitation.revoke',()=>invitations.revoke(user.id,body.invitationId),()=>!!store.db.prepare('SELECT id FROM invitations WHERE id=? AND trainer_id=?').get(body.invitationId,user.id)); },
    'POST /api/coaching/invitations/name': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);return mutate(user,body,'invitation.name',()=>invitations.rename(user.id,body.invitationId,body.clientName),()=>!!store.db.prepare('SELECT id FROM invitations WHERE id=? AND trainer_id=?').get(body.invitationId,user.id)); },
    'POST /api/coaching/invitations/accept': ({ user, body }) => {
      user = requireUser(user);
      // Reopening a used link succeeds too, but only the first join is news to the trainer.
      const firstJoin = invitations.canAdmitHash(invitations.hashToken(body.token));
      const joined = mutate(user, body, 'invitation.accept', () => invitations.accept(body.token, user.id, body));
      if (firstJoin) notify(joined.trainerId, 'joined', invitations.joinedMessage(joined.id));
      return joined;
    },
    'POST /api/coaching/relationships/end': ({ user, body }) => {
      user = requireUser(user);
      const ended = mutate(user, body, 'relationship.end', () => relationships.end(user, body.relationshipId, body.expectedVersion));
      emptyLog();                            // the shared answers went with it (details.js)
      return ended;
    },
    'GET /api/coaching/overview': ({ user }) => workspaces.overview(requireUser(user)),
    'GET /api/coaching/contact': ({ user, url }) => contacts.get(requireUser(user),url.searchParams.get('relationshipId')),
    'POST /api/coaching/contact/preference': ({ user, body }) => contacts.savePreference(requireUser(user),body.relationshipId,body),
    'POST /api/coaching/contact/confirm': ({ user, body }) => contacts.confirm(requireTrainer(requireUser(user),config.trainerIds),body.relationshipId,body),
    'GET /api/coaching/details': ({ user }) => details.own(user),
    'PUT /api/coaching/details': ({ user, body }) => details.saveOwn(user, body),
    'GET /api/coaching/client-details': ({ user, url }) => details.shared(user, url.searchParams.get('relationshipId')),
    'PUT /api/coaching/client-details': ({ user, body }) => details.saveShared(user, body),
    'POST /api/coaching/client-details/ask': ({ user, body }) => details.ask(user, body),
    'GET /api/coaching/foods': ({ user }) => { requireUser(user); return { foods: FOODS }; },
    'PUT /api/coaching/meal-marks': ({ user, body }) => meals.mark(requireUser(user), body),
    'PUT /api/coaching/meal-reminder': ({ user, body }) => meals.setReminder(requireUser(user), body),
    'POST /api/coaching/meal-signs/seen': ({ user, body }) => meals.seen(requireUser(user), body),
    'GET /api/coaching/workspace': ({ user, url }) => workspaces.get(requireUser(user), url.searchParams.get('relationshipId')),
    'GET /api/coaching/templates': ({ user, url }) => templates.list(requireTrainer(requireUser(user),config.trainerIds).id, url.searchParams.get('kind')),
    'GET /api/coaching/plan-sources': ({ user, url }) => plans.sources(requireTrainer(requireUser(user),config.trainerIds).id, { kind: url.searchParams.get('kind') || 'workout', limit: url.searchParams.get('limit') }),
    'POST /api/coaching/templates': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);return mutate(user,body,'template.create',()=>templates.create(user.id,body),receipt=>!!store.db.prepare('SELECT id FROM plan_templates WHERE id=? AND trainer_id=?').get(receipt.resource_id,user.id)); },
    'PUT /api/coaching/templates': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);return mutate(user,body,'template.update',()=>templates.update(user.id,body),()=>!!store.db.prepare('SELECT id FROM plan_templates WHERE id=? AND trainer_id=?').get(body.templateId,user.id)); },
    'POST /api/coaching/plans/publish': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);const own=()=>relationship(user,body.relationshipId,'write-trainer');return announce(user,body,'plan.publish',()=>plans.publish(user.id,body),own,own,body.kind==='diet'?'diet':'plan'); },
    'POST /api/coaching/plans/remove': ({ user, body }) => { user=requireTrainer(requireUser(user),config.trainerIds);return mutate(user,body,'plan.remove',()=>plans.remove(user.id,body),()=>relationship(user,body.relationshipId,'write-trainer')); },
    'POST /api/coaching/occurrences/create': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.create',()=>occurrences.create(user,body),receipt=>currentOccurrenceReplay(user,receipt.resource_id)(receipt),()=>relationship(user,body.relationshipId,'write-trainer'),'workout'); },
    'POST /api/coaching/occurrences/move': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.move',()=>occurrences.move(user,body.occurrenceId,body.expectedVersion,body.scheduledDate),currentOccurrenceReplay(user,body.occurrenceId),()=>occurrenceRelationship(user,body.occurrenceId),'changed'); },
    'POST /api/coaching/occurrences/swap': ({ user, body }) => {
      user = requireUser(user);
      const { data, replay } = withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation: 'occurrence.swap', request: body, authorizeReplay: swapReplay(user) }, () => occurrences.swap(user, body));
      if (replay) return data;
      const row = swapRelationship(user, data.relationshipId);
      if (row.client_id !== user.id) { notify(row.client_id, 'changed'); return data; }
      const [today, later] = [true, false].map(now => data.occurrences.find(item => (item.scheduledDate === data.today) === now));
      const name = item => (item ? item.prescription.dayName || 'Workout' : null);
      notify(row.trainer_id, 'swapped', { ...about(row), today: name(today), later: name(later), date: later?.scheduledDate });
      return data;
    },
    'POST /api/coaching/occurrences/reset': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.reset',()=>occurrences.reset(user,body.occurrenceId,body.expectedVersion),currentOccurrenceReplay(user,body.occurrenceId),()=>occurrenceRelationship(user,body.occurrenceId),'changed'); },
    'POST /api/coaching/occurrences/customize': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.customize',()=>occurrences.customize(user,body.occurrenceId,body.expectedVersion,body.prescription),currentOccurrenceReplay(user,body.occurrenceId),()=>occurrenceRelationship(user,body.occurrenceId),'changed'); },
    'POST /api/coaching/occurrences/cancel': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.cancel',()=>occurrences.cancel(user,body.occurrenceId,body.expectedVersion),currentOccurrenceReplay(user,body.occurrenceId),()=>occurrenceRelationship(user,body.occurrenceId),'changed'); },
    'POST /api/coaching/occurrences/restore': ({ user, body }) => { user=requireUser(user);return announce(user,body,'occurrence.restore',()=>occurrences.restore(user,body.occurrenceId,body.expectedVersion,body.scheduledDate),currentOccurrenceReplay(user,body.occurrenceId),()=>occurrenceRelationship(user,body.occurrenceId),'changed'); },
    'POST /api/coaching/sessions/start': ({ user, body }) => sessions.start(requireUser(user),body),
    'PUT /api/coaching/sessions/result': ({ user, body }) => {
      user = requireUser(user);
      const before = typeof body.sessionId === 'string' ? ofSession(body.sessionId) : null, saved = sessions.finish(user, body);
      // News only the first time, and not after coaching has ended: a phone may send its result late.
      if (before?.session_state === 'started' && saved.state === 'finished' && before.status === 'active') {
        const { completedSets, targetSets } = saved.summary, { dayName, planName } = saved.prescriptionSnapshot;
        notify(before.trainer_id, 'finished', { ...about(before), workout: dayName || planName || 'Workout', done: Math.min(completedSets, targetSets), target: targetSets });
      }
      return saved;
    },
    'GET /api/coaching/sessions/feedback': ({ user, url }) => sessionFeedback.get(requireUser(user),url.searchParams.get('sessionId')),
    'PUT /api/coaching/sessions/feedback': ({ user, body }) => sessionFeedback.save(requireUser(user),body.sessionId,body),
    'POST /api/coaching/sessions/feedback/review': ({ user, body }) => {
      user = requireUser(user);
      const before = sessionFeedback.get(user, body.sessionId), saved = sessionFeedback.review(user, body.sessionId, body);
      if (saved.version > before.version && saved.response) notify(ofSession(body.sessionId).client_id, 'feedback');
      return saved;
    },
    'GET /api/coaching/sessions': ({ user, url }) => sessions.list(requireUser(user),url.searchParams.get('relationshipId')),
    'GET /api/coaching/check-ins': ({ user, url }) => checkIns.list(requireUser(user), url.searchParams.get('relationshipId')),
    'PUT /api/coaching/check-ins': ({ user, body }) => {
      user = requireUser(user);
      const own = () => relationship(user, body.relationshipId, 'write-client');
      const { data, replay } = withMutation(store, { actorId: user.id, mutationId: body.mutationId, operation: 'check-in.save', request: body, authorizeReplay: own }, () => checkIns.save(user, body));
      if (!replay && data.version === 1) { const row = own(); notify(row.trainer_id, 'checkin', about(row)); }      // a correction is not news
      return data;
    },
    'PUT /api/coaching/check-ins/response': ({ user, body }) => { user=requireUser(user);const own=()=>checkInRelationship(user,body.checkInId);return announce(user,body,'check-in.respond',()=>checkIns.respond(user,body),own,own,'reply'); },
    'GET /api/coaching/progress': ({ user, url }) => {
      const weeks = url.searchParams.get('weeks');
      const range = weeks === null ? dateRange(url.searchParams.get('from'), url.searchParams.get('to')) : {};
      return progress.get(requireUser(user), url.searchParams.get('relationshipId'), range.from, range.to, weeks);
    },
    'GET /api/coaching/history': ({ user, url }) => { const range=dateRange(url.searchParams.get('from'),url.searchParams.get('to')); return history.list(requireUser(user),url.searchParams.get('relationshipId'),range.from,range.to); },
    'GET /api/coaching/fees': ({ user, url }) => fees.list(requireUser(user),url.searchParams.get('relationshipId')),
    'POST /api/coaching/fees': ({ user, body }) => { user=requireUser(user);const own=()=>relationship(user,body.relationshipId,'write-trainer');return announce(user,body,'fee.create',()=>fees.create(user,body),own,own,'fee'); },
    'POST /api/coaching/fees/confirm': ({ user, body }) => { user=requireUser(user);return mutate(user,body,'fee.confirm',()=>fees.confirm(user,body),()=>feeRelationship(user,body.feeId)); },
    'POST /api/coaching/fees/correct': ({ user, body }) => { user=requireUser(user);return mutate(user,body,'fee.correct',()=>fees.correct(user,body),()=>feeRelationship(user,body.feeId)); },
    'POST /api/coaching/fees/void': ({ user, body }) => { user=requireUser(user);return mutate(user,body,'fee.void',()=>fees.void(user,body),()=>feeRelationship(user,body.feeId)); }
  };
}

export function coachingRoutes({ handlers = {}, json, readBody, readSession, config }) {
  const routes = {};
  for (const [key, handler] of Object.entries(handlers)) {
    routes[key] = async (req, res) => {
      try {
        if (req.method !== 'GET') validateMutationRequest(req, { origin: config.origin, maxBytes: config.maxBodyBytes });
        const session = readSession(req);
        const user = session && { ...session, trainer: config.trainerIds.has(session.id) };
        const body = req.method === 'GET' ? {} : await readBody(req, config.maxBodyBytes);
        const data = await handler({ req, user, body, url: new URL(req.url, 'http://local') });
        json(res, data?.created ? 201 : 200, { data: data?.data ?? data, serverTime: new Date().toISOString() });
      } catch (error) {
        if (!(error instanceof HttpError) && error?.message === 'body too large') error = new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large');
        if (!(error instanceof HttpError) && error?.message === 'bad json') error = new HttpError(400, 'BAD_JSON', 'Request body must be valid JSON');
        if (!(error instanceof HttpError)) console.error(`${req.method} ${new URL(req.url, 'http://local').pathname}`, error);
        const output = publicError(error);
        json(res, output.status, output.body);
      }
    };
  }
  return routes;
}
