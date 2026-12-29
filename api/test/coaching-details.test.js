/* What a person tells about themselves: who reads it, who writes it, and what a trainer never learns. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { accountService } from '../account.js';
import { openCoachingDb } from '../coaching/db.js';
import { detailsService, validateAnswers } from '../coaching/details.js';
import { occurrenceService } from '../coaching/occurrences.js';
import { relationshipService } from '../coaching/relationships.js';
import { relationshipHandlers } from '../coaching/routes.js';
import { workspaceService } from '../coaching/workspaces.js';
import { newsPage, newsText, PHONE_WORDS } from '../phone-words.js';
import { identityAuthority, tempCoachingData, testMutationId, testUsers } from './coaching-helpers.mjs';
import { stateStore } from '../state/store.js';
import { boot, phone, register } from './server-helpers.mjs';

const { trainerA: trainer, trainerB, clientA: client, clientB, unlinked } = testUsers;
const NOW = '2026-12-29T09:00:00.000Z', HOUR = 3_600_000;
const code = expected => error => error.code === expected || assert.fail(`${error.code}: ${error.message}`);
const ANSWERS = { goal: 'lose', sex: 'f', birthYear: 1997, heightCm: 163, weightKg: 60.5, units: { height: 'cm', weight: 'kg' }, activity: 1, diet: 'egg', allergies: ['peanut'],
  otherAllergy: 'kiwi', meals: ['breakfast', 'lunch'], health: ['diabetes', 'pain'], healthHidden: false, injury: 'left knee' };
const BLANK = { goal: null, sex: null, birthYear: null, heightCm: null, weightKg: null, units: { height: 'cm', weight: 'kg' }, activity: null, diet: null, allergies: null,
  otherAllergy: '', meals: null, health: null, healthHidden: false, injury: '' };

function setup(t) {
  let instant = new Date(NOW), count = 0;
  const now = () => new Date(instant), identities = identityAuthority(), config = { trainerIds: new Set([trainer.id, trainerB.id]) }, sent = [];
  const store = openCoachingDb({ dataDir: tempCoachingData(), identities });
  t.after(() => store.close());
  for (const [id, trainerId, clientId] of [['rel', trainer.id, client.id], ['other-rel', trainerB.id, clientB.id]]) store.insertRelationship({ id, trainerId, clientId, timeZone: 'UTC', consentText: 'yes', now: NOW });
  const occurrences = occurrenceService(store, { now }), relationships = relationshipService(store, { now, beforeEnd: occurrences.endRelationship });
  const workspaces = workspaceService(store, { config, identities, occurrences, now }), details = detailsService(store, { now, notify: (...news) => sent.push(news) });
  const handlers = relationshipHandlers({ store, workspaces, details, config });
  const call = (user, route, body = {}, key) => handlers[route]({ user: user && { ...user, trainer: config.trainerIds.has(user.id) }, url: new URL(`http://x/?relationshipId=${body.relationshipId || 'rel'}`), body: { mutationId: testMutationId(key || `m${count += 1}`), ...body } });
  return {
    store, sent, call, identities, relationships, config,
    later: ms => { instant = new Date(instant.getTime() + ms); },
    own: user => call(user, 'GET /api/coaching/details').details,
    saveOwn: (user, expectedVersion, answers = ANSWERS, key) => call(user, 'PUT /api/coaching/details', { expectedVersion, answers }, key),
    shared: (user, relationshipId = 'rel') => call(user, 'GET /api/coaching/client-details', { relationshipId }),
    save: (user, expectedVersion, answers = ANSWERS, key, relationshipId = 'rel') => call(user, 'PUT /api/coaching/client-details', { relationshipId, expectedVersion, answers }, key),
    ask: (user, key, relationshipId = 'rel') => call(user, 'POST /api/coaching/client-details/ask', { relationshipId }, key),
    end: () => relationships.end(client, 'rel', 1),
    all: table => store.db.prepare(`SELECT * FROM ${table}`).all()
  };
}
// Everything a trainer can open about a client.
const seenBy = (f, user) => JSON.stringify([f.shared(user), f.call(user, 'GET /api/coaching/workspace'), f.call(user, 'GET /api/coaching/overview'), f.call(user, 'GET /api/coaching/bootstrap')]);

test('the shared answers go with their coaching, also for a server from before they existed', t => {
  const f = setup(t);
  f.save(client, 0);
  f.store.db.prepare("DELETE FROM client_relationships WHERE id='rel'").run();
  assert.deepEqual(f.all('client_details'), []);
});

test('own answers: nothing at first, then saved, changed and emptied, each time on the newest version', t => {
  const f = setup(t);
  assert.equal(f.own(unlinked), null);
  assert.deepEqual(f.saveOwn(unlinked, 0), { answers: ANSWERS, version: 1, updatedAt: NOW });
  assert.deepEqual(f.own(unlinked), { answers: ANSWERS, version: 1, updatedAt: NOW });
  for (const version of [0, 2]) assert.throws(() => f.saveOwn(unlinked, version, {}), code('VERSION_CONFLICT'));
  assert.deepEqual(f.saveOwn(unlinked, 1, BLANK).answers, BLANK);
  assert.equal(f.own(client), null, 'nobody else reads them');
  assert.throws(() => f.own(null), code('NOT_SIGNED_IN'));
  assert.throws(() => f.saveOwn(null, 0), code('NOT_SIGNED_IN'));
});

test('a trainer sees the same whether or not a client has own answers that were not sent', t => {
  const f = setup(t), before = seenBy(f, trainer);
  f.saveOwn(client, 0); f.saveOwn(client, 1, { ...ANSWERS, injury: 'back' });
  assert.equal(seenBy(f, trainer), before);
  assert.deepEqual(f.shared(trainer), { details: null, askedAt: null });
  assert.deepEqual(f.shared(client), { details: null, askedAt: null });
  assert.deepEqual(f.sent, []);
  // Filling them in does not tell it either, and leaves the own answers alone.
  assert.deepEqual(f.save(trainer, 0, { goal: 'gain' }), { answers: { ...BLANK, goal: 'gain' }, version: 1, filledBy: 'trainer', updatedAt: NOW, changed: { care: null, weight: null, food: null } });
  assert.deepEqual([f.own(client).answers.injury, f.own(client).version], ['back', 2]);
  assert.deepEqual(f.sent, []);
});

test('sent answers: the trainer reads them, the own ones follow, and everybody sees who filled them in', t => {
  const f = setup(t);
  f.saveOwn(client, 0, { goal: 'fit' });
  const filled = user => [f.call(user, 'GET /api/coaching/workspace').detailsFilled];
  assert.deepEqual([filled(client), filled(trainer), f.call(client, 'GET /api/coaching/bootstrap').relationships[0].detailsFilled, f.call(trainer, 'GET /api/coaching/overview').items[0].detailsFilled], [[false], [false], false, false]);
  assert.equal(f.save(client, 0).filledBy, 'client');
  assert.deepEqual(f.shared(trainer).details, { answers: ANSWERS, version: 1, filledBy: 'client', updatedAt: NOW, changed: { care: NOW, weight: NOW, food: NOW } });
  assert.deepEqual([f.own(client).answers, f.own(client).version], [ANSWERS, 2]);
  assert.deepEqual([filled(client), filled(trainer), f.call(client, 'GET /api/coaching/bootstrap').relationships[0].detailsFilled, f.call(trainer, 'GET /api/coaching/overview').items[0].detailsFilled], [[true], [true], true, true]);
  assert.equal(f.save(trainer, 1, { ...ANSWERS, weightKg: 62 }).filledBy, 'both');
  assert.equal(f.own(client).answers.weightKg, 60.5);
  assert.equal(f.save(client, 2).filledBy, 'both');
});

test('answers that were all removed are not filled in, and "none" or "rather not say" is an answer', t => {
  const f = setup(t), filled = () => [f.call(client, 'GET /api/coaching/bootstrap').relationships[0], f.call(trainer, 'GET /api/coaching/overview').items[0], f.call(client, 'GET /api/coaching/workspace'), f.call(trainer, 'GET /api/coaching/workspace')].map(it => it.detailsFilled);
  f.save(client, 0, { units: { height: 'ft', weight: 'lb' } });
  assert.deepEqual([filled(), f.sent], [Array(4).fill(false), []], 'nothing was answered, so there is no news');
  f.save(client, 1);
  assert.deepEqual([filled(), f.sent.length], [Array(4).fill(true), 1]);
  f.save(client, 2, { units: { height: 'ft', weight: 'lb' } });
  assert.deepEqual(filled(), Array(4).fill(false));
  assert.equal(f.shared(trainer).details.version, 3, 'the row and its version stay');
  for (const [n, answers] of [{ allergies: [] }, { health: [] }, { healthHidden: true }, { activity: 0 }, { otherAllergy: 'kiwi' }].entries()) {
    f.save(trainer, 3 + n, answers);
    assert.deepEqual(filled(), Array(4).fill(true), JSON.stringify(answers));
  }
});

test('a page that started from older own answers does not replace newer ones', t => {
  const f = setup(t), send = (user, change, key) => f.call(user, 'PUT /api/coaching/client-details', { relationshipId: 'rel', expectedVersion: 0, answers: { goal: 'gain' }, ...change }, key);
  f.saveOwn(client, 0); f.saveOwn(client, 1, { ...ANSWERS, injury: 'back' });
  for (const ownVersion of [0, 1, 3]) assert.throws(() => send(client, { ownVersion }), code('VERSION_CONFLICT'));
  assert.throws(() => send(client, { ownVersion: 'x' }), code('INVALID_VERSION'));
  assert.deepEqual([f.shared(client).details, f.own(client).answers.injury, f.own(client).version, f.sent], [null, 'back', 2, []]);
  const saved = send(client, { ownVersion: 2 }, 'send');
  assert.deepEqual(send(client, { ownVersion: 2 }, 'send'), saved, 'repeated: the own answers are newer now, by this very save');
  assert.deepEqual([f.own(client).answers.goal, f.own(client).version], ['gain', 3]);
  const g = setup(t);
  assert.equal(send(client, { ownVersion: 3, expectedVersion: 1 }).version, 2);
  assert.equal(g.call(client, 'PUT /api/coaching/client-details', { relationshipId: 'rel', expectedVersion: 0, ownVersion: 0, answers: ANSWERS }).version, 1, '0 for none');
});

test('a trainer who names a version of the own answers gets the same refusal, whether there are any or not', t => {
  const answers = [false, true].map(some => {
    const f = setup(t), said = [];
    if (some) f.saveOwn(client, 0);
    for (const ownVersion of [0, 1, 2, null, 'x']) {
      assert.throws(() => f.call(trainer, 'PUT /api/coaching/client-details', { relationshipId: 'rel', expectedVersion: 0, ownVersion, answers: ANSWERS }), error => !!said.push([error.status, error.code, error.message, error.fields]));
    }
    assert.equal(f.shared(trainer).details, null);
    return said;
  });
  assert.deepEqual(answers[0], answers[1]);
  assert.ok(answers[0].every(([status]) => status === 422));
});

test('when a condition was added, the weight changed and the food changed, for both to read', t => {
  const f = setup(t), day = n => new Date(Date.parse(NOW) + n * 24 * HOUR).toISOString();
  let version = 0, answers = {};
  const save = (user, change) => { answers = { ...answers, ...change }; f.save(user, version, answers); version += 1; const { changed } = f.shared(trainer).details; assert.deepEqual(f.shared(client).details.changed, changed); f.later(24 * HOUR); return changed; };
  const steps = [
    [client, { goal: 'lose', health: ['pain'] }, [null, null, null]],
    [trainer, { weightKg: 60 }, [null, 1, null]],
    [client, { allergies: [] }, [null, 1, 2]],
    [client, { health: ['pain', 'diabetes'] }, [3, 1, 2]],
    [trainer, { otherAllergy: 'kiwi' }, [3, 1, 4]],
    [client, { health: ['diabetes', 'med'], weightKg: 61 }, [5, 5, 4]],
    [client, { health: ['med'], diet: 'veg' }, [5, 5, 6]],        // one less is not one more
    [client, { goal: 'keep', activity: 2 }, [5, 5, 6]],
    [client, { health: [] }, [null, 5, 6]],                        // none is left, so nothing tells that there was one
    [client, { health: ['med'], weightKg: null }, [9, 9, 6]]
  ];
  for (const [user, change, days] of steps) {
    const [care, weight, food] = days.map(n => (n === null ? null : day(n)));
    assert.deepEqual(save(user, change), { care, weight, food }, JSON.stringify(change));
  }
  const g = setup(t);
  assert.deepEqual(g.save(client, 0).changed, { care: NOW, weight: NOW, food: NOW });
});

test('two who save at the same moment: the second is told, and nothing is lost', t => {
  const f = setup(t);
  f.save(trainer, 0, { goal: 'gain' });
  assert.throws(() => f.save(client, 0), code('VERSION_CONFLICT'));
  assert.equal(f.shared(client).details.answers.goal, 'gain');
  assert.equal(f.own(client), null, 'a refused save writes nothing at all');
  assert.deepEqual(f.sent, []);
});

test('only the two of the coaching may read and write', t => {
  const f = setup(t);
  f.save(client, 0);
  for (const user of [trainerB, clientB, unlinked]) for (const act of [f.shared, user => f.save(user, 1), f.ask]) assert.throws(() => act(user), code('NOT_FOUND'), user.id);
  for (const act of [f.shared, user => f.save(user, 1), f.ask]) assert.throws(() => act(null), code('NOT_SIGNED_IN'));
  assert.throws(() => f.ask(client), code('NOT_FOUND'), 'a client asks nobody');
  assert.throws(() => f.save(client, 1, ANSWERS, null, null), code('NOT_FOUND'));
  assert.throws(() => f.save(client, 1, ANSWERS, null, ['rel', 'x']), code('NOT_FOUND'));
  f.config.trainerIds.delete(trainer.id);
  for (const act of [f.shared, user => f.save(user, 1), f.ask]) assert.throws(() => act(trainer), code('NOT_FOUND'), 'no trainer any more');
});

test('after coaching has ended the shared answers are gone, the own ones stay, and nobody writes', t => {
  const f = setup(t);
  f.save(client, 0); f.save(trainer, 1, { goal: 'gain' }); f.ask(trainer); f.end();
  assert.deepEqual(f.all('client_details'), []);
  assert.deepEqual(f.shared(client), { details: null, askedAt: null });
  assert.deepEqual([f.own(client).answers, f.own(client).version], [ANSWERS, 1], 'the own answers are as they were');
  assert.throws(() => f.shared(trainer), code('NOT_FOUND'));
  for (const user of [client, trainer]) assert.throws(() => f.save(user, 1), code('NOT_FOUND'));
  assert.throws(() => f.ask(trainer), code('NOT_FOUND'));
  // The same trainer again: a new coaching starts without answers.
  f.store.insertRelationship({ id: 'again', trainerId: trainer.id, clientId: client.id, timeZone: 'UTC', consentText: 'yes', now: NOW });
  assert.deepEqual(f.shared(trainer, 'again'), { details: null, askedAt: null });
  assert.equal(f.call(trainer, 'GET /api/coaching/overview').items[0].detailsFilled, false);
});

test('answers that only the trainer typed become the own ones when coaching ends, whoever ends it', t => {
  for (const user of [client, trainer]) {
    const f = setup(t);
    f.save(trainer, 0);
    assert.equal(f.own(client), null);
    f.relationships.end(user, 'rel', 1); f.relationships.end(client, 'rel', 1);
    assert.deepEqual(f.own(client), { answers: ANSWERS, version: 1, updatedAt: NOW });
    assert.deepEqual([f.all('client_details'), f.all('own_details').length], [[], 1]);
  }
  const f = setup(t);
  f.ask(trainer); f.end();
  assert.deepEqual([f.all('client_details'), f.own(client)], [[], null], 'asked, but never answered');
});

test('a save that meets the ending cannot bring the shared answers back', t => {
  // The save finds the coaching ended, new or repeated, whatever version it names.
  const f = setup(t);
  f.save(client, 0, ANSWERS, 'sent'); f.save(trainer, 1, ANSWERS, 'typed'); f.end();
  for (const version of [0, 1, 2]) for (const user of [client, trainer]) assert.throws(() => f.save(user, version, { goal: 'keep' }), code('NOT_FOUND'));
  assert.throws(() => f.save(client, 0, ANSWERS, 'sent'), code('NOT_FOUND'));
  assert.throws(() => f.save(trainer, 1, ANSWERS, 'typed'), code('NOT_FOUND'));
  assert.throws(() => f.ask(trainer), code('NOT_FOUND'));
  assert.deepEqual([f.all('client_details'), f.own(client).answers, f.own(client).version], [[], ANSWERS, 1]);
  // The ending waits for the write lock, so a second process cannot save in the middle of it.
  const g = setup(t), other = openCoachingDb({ dataDir: dirname(g.store.path), identities: g.identities });
  t.after(() => other.close());
  other.db.pragma('busy_timeout = 0');
  g.save(client, 0);
  const late = detailsService(other), body = { mutationId: testMutationId('late'), relationshipId: 'rel', expectedVersion: 1, answers: ANSWERS };
  relationshipService(g.store, { beforeEnd: () => assert.throws(() => late.saveShared(client, body), /locked/) }).end(client, 'rel', 1);
  assert.throws(() => late.saveShared(client, body), code('NOT_FOUND'));
  assert.deepEqual(g.all('client_details'), []);
});

test('a repeated request saves and tells once, and the right is checked again', t => {
  const f = setup(t), first = f.save(client, 0, ANSWERS, 'send');
  assert.deepEqual(f.save(client, 0, ANSWERS, 'send'), first);
  assert.deepEqual([f.sent.length, f.own(client).version], [1, 1]);
  assert.throws(() => f.save(client, 0, { goal: 'keep' }, 'send'), code('IDEMPOTENCY_CONFLICT'));
  assert.deepEqual(f.saveOwn(client, 1, { goal: 'keep' }, 'own'), f.saveOwn(client, 1, { goal: 'keep' }, 'own'));
  f.save(trainer, 1, { goal: 'keep' }, 'correct');
  assert.throws(() => f.save(client, 0, ANSWERS, 'send'), code('VERSION_CONFLICT'), 'changed since, so a repeated request must not look fine');
  const asked = f.ask(trainer, 'ask');
  assert.deepEqual(f.ask(trainer, 'ask'), asked);
  assert.equal(f.sent.length, 2);
  f.end();
  assert.throws(() => f.save(trainer, 1, { goal: 'keep' }, 'correct'), code('NOT_FOUND'));
  assert.throws(() => f.ask(trainer, 'ask'), code('NOT_FOUND'));
});

test('no answer is kept where a removed answer would stay', t => {
  const f = setup(t);
  f.saveOwn(client, 0); f.save(client, 0); f.save(trainer, 1); f.save(client, 2, {});
  assert.doesNotMatch(JSON.stringify([f.all('mutation_receipts'), f.all('own_details'), f.all('client_details')]), /diabetes|knee|kiwi|peanut/);
});

test('messages: the first answers of the client, not a correction, not what the trainer typed', t => {
  const f = setup(t);
  f.save(trainer, 0);
  assert.deepEqual(f.sent, []);
  f.save(client, 1); f.save(client, 2, {}); f.save(trainer, 3); f.save(client, 4);
  assert.deepEqual(f.sent, [[trainer.id, 'details', { name: client.name, client: 'rel' }]]);
});

test('a trainer asks once in 24 hours', t => {
  const f = setup(t);
  f.store.db.prepare("INSERT INTO trainer_profiles(user_id,display_name,business_time_zone,version,created_at,updated_at) VALUES(?,'Rahul','UTC',1,'x','x')").run(trainer.id);
  assert.deepEqual(f.ask(trainer), { askedAt: NOW });
  assert.deepEqual([f.shared(trainer), f.shared(client)], Array(2).fill({ details: null, askedAt: NOW }));
  assert.equal(f.call(client, 'GET /api/coaching/bootstrap').relationships[0].detailsFilled, false, 'asked is not answered');
  f.later(24 * HOUR - 1);
  assert.deepEqual(f.ask(trainer), { askedAt: NOW });
  assert.deepEqual(f.sent, [[client.id, 'detailsAsked', { name: 'Rahul', client: 'rel' }]]);
  assert.equal(f.save(client, 0).version, 1);
  f.later(1);
  assert.notEqual(f.ask(trainer).askedAt, NOW);
  assert.equal(f.sent.length, 3);
  assert.equal(f.shared(client).details.version, 1, 'asking changes no answer');
});

test('the messages in every language: a name, no answer, and the page a tap opens', () => {
  const details = { name: 'Asha', client: 'rel' };
  assert.deepEqual(newsText('en', 'details', details), { title: 'Client details', body: 'Asha filled in their details.', tag: 'details-rel' });
  assert.deepEqual(newsText('en', 'detailsAsked', { ...details, name: 'Rahul' }), { title: 'From your trainer', body: 'Rahul needs a few details.', tag: 'detailsAsked-rel' });
  for (const lang of Object.keys(PHONE_WORDS)) for (const news of ['details', 'detailsAsked']) {
    const { title, body } = newsText(lang, news, details);
    assert.ok(title && body.includes('Asha') && !/[{}]|undefined/.test(title + body), `${lang} ${news}: ${title} ${body}`);
  }
  assert.deepEqual([newsPage('details', details), newsPage('detailsAsked', details), newsPage('fee')], ['./#/studio/clients/rel/details', './#/coaching/rel/details', undefined]);
});

test('answers: what is refused', () => {
  const at = new Date(NOW);
  for (const [field, values] of Object.entries({
    goal: ['slim', 1, {}], sex: ['x'], birthYear: [2009, 1925, 1997.5, '1997', NaN], heightCm: [119, 221, '163', Infinity], weightKg: [29.9, 200.1, '60', -1], units: [{ height: 'inch' }, { weight: 'st' }],
    activity: [4, -1, 1.5], diet: ['vegan'], allergies: ['peanut', ['dust'], [null], {}], meals: [['brunch']], health: [['flu'], 'none'], otherAllergy: ['x'.repeat(126), 5], injury: []
  })) for (const value of values) assert.throws(() => validateAnswers({ [field]: value }, at), error => error.status === 422 && field in error.fields, `${field} ${JSON.stringify(value)}`);
  for (const value of [null, undefined, 'x', []]) assert.throws(() => validateAnswers(value, at), code('VALIDATION_ERROR'));
  assert.throws(() => validateAnswers({ sex: 'm', health: ['preg'] }, at), code('VALIDATION_ERROR'));
  assert.throws(() => validateAnswers({ health: ['pain'], injury: 'x'.repeat(126) }, at), code('VALIDATION_ERROR'));
});

test('answers: what is kept', () => {
  const at = new Date(NOW), keep = value => validateAnswers(value, at);
  assert.deepEqual(keep({}), BLANK);
  assert.deepEqual(keep({ ...ANSWERS, admin: true, health: ['pain', 'diabetes', 'pain'] }), ANSWERS);
  assert.deepEqual([keep({ birthYear: 2008 }).birthYear, keep({ birthYear: 1926 }).birthYear], [2008, 1926]);
  assert.equal(validateAnswers({ birthYear: 2009 }, new Date('2026-12-31T11:00:00Z')).birthYear, 2009, 'it is 2027 already where this person lives');
  assert.deepEqual([keep({ heightCm: 162.56 }).heightCm, keep({ weightKg: 60.33 }).weightKg], [162.6, 60.3]);
  assert.deepEqual([keep({ allergies: [] }).allergies, keep({ health: [] }).health, keep({ meals: [] }).meals], [[], [], []], 'none is an answer');
  assert.deepEqual([keep({ healthHidden: true, health: ['diabetes'], injury: 'knee' })], [{ ...BLANK, healthHidden: true }]);
  assert.equal(keep({ health: ['heart'], injury: 'knee' }).injury, '');
  const both = `${'a'.repeat(60)}, ${'b'.repeat(60)}`, joined = keep({ otherAllergy: both, health: ['pain'], injury: both });
  assert.deepEqual([joined.otherAllergy, joined.injury], [both, both], 'the own and the shared text, joined');
});

test('deleting an account takes the details with it; the client of a trainer who leaves keeps their own', t => {
  for (const user of [client, trainer]) {
    const f = setup(t);
    f.saveOwn(trainer, 0); f.saveOwn(client, 0); f.save(client, 0, ANSWERS); f.save(trainer, 1); f.ask(trainer);
    accountService({ db: { users: [...f.identities.users.values()] }, save: () => {}, store: f.store, states: { purge: () => {} }, endCoaching: f.relationships.end }).remove(user.id);
    assert.deepEqual(f.all('own_details').map(row => row.user_id), [user === client ? trainer.id : client.id]);
    assert.deepEqual(f.all('client_details'), []);
    if (user === client) assert.equal(f.all('mutation_receipts').filter(row => row.response_json.includes('rel')).length, 0);
    else assert.deepEqual([f.shared(client).details, f.own(client).answers], [null, ANSWERS]);
  }
});

test('the server serves these routes, to who is signed in', async t => {
  const call = await boot(t), get = '/api/coaching/details', request = { mutationId: testMutationId('http'), expectedVersion: 0, answers: ANSWERS };
  assert.equal((await call(get)).status, 401);
  assert.equal((await call('/api/coaching/client-details?relationshipId=x')).status, 401);
  assert.equal((await call(get, { method: 'PUT', body: request })).status, 401);
  const cookie = (await register(call, phone())).setCookie.split(';')[0];
  assert.deepEqual((await call(get, { cookie })).data.data, { details: null });
  assert.equal((await call(get, { cookie, method: 'PUT', body: request })).status, 200);
  assert.deepEqual((await call(get, { cookie })).data.data.details.answers, ANSWERS);
  assert.equal((await call('/api/coaching/client-details?relationshipId=x', { cookie })).status, 404);
  assert.equal((await call('/api/coaching/client-details', { cookie })).status, 404);
  assert.equal((await call('/api/coaching/foods')).status, 401);
  assert.ok((await call('/api/coaching/foods', { cookie })).data.data.foods.idli);
});

test('a removed answer is in no file of the server any more', async t => {
  const dir = tempCoachingData(), call = await boot(t, { DATA_DIR: dir }), cookie = (await register(call, phone())).setCookie.split(';')[0];
  const found = () => fs.readdirSync(dir, { recursive: true }).filter(name => fs.statSync(join(dir, name)).isFile() && fs.readFileSync(join(dir, name)).includes('left knee'));
  const save = (expectedVersion, answers) => call('/api/coaching/details', { cookie, method: 'PUT', body: { mutationId: testMutationId(`file${expectedVersion}`), expectedVersion, answers } });
  assert.equal((await save(0, ANSWERS)).status, 200);
  assert.notDeepEqual(found(), []);
  assert.equal((await save(1, { ...ANSWERS, injury: '' })).status, 200);
  assert.deepEqual(found(), []);
});

test('ending a coaching leaves its answers in no file either', t => {
  const dir = tempCoachingData(), store = openCoachingDb({ dataDir: dir, identities: identityAuthority() }), states = stateStore({ db: store.db, dataDir: dir }), { emptyLog } = states;
  t.after(() => { states.close(); store.close(); });
  store.insertRelationship({ id: 'rel', trainerId: trainer.id, clientId: client.id, timeZone: 'UTC', consentText: 'yes', now: NOW });
  const details = detailsService(store, { emptyLog }), handlers = relationshipHandlers({ store, relationships: relationshipService(store), config: { trainerIds: new Set() }, emptyLog }), save = (user, expectedVersion, injury) => details.saveShared(user, { mutationId: testMutationId(user.id), relationshipId: 'rel', expectedVersion, answers: { ...ANSWERS, injury } });
  save(client, 0, 'left knee'); save(trainer, 1, 'sore wrist');
  const found = text => fs.readdirSync(dir, { recursive: true }).filter(name => fs.statSync(join(dir, name)).isFile() && fs.readFileSync(join(dir, name)).includes(text));
  assert.notDeepEqual(found('sore wrist'), []);
  handlers['POST /api/coaching/relationships/end']({ user: client, body: { mutationId: testMutationId('end'), relationshipId: 'rel', expectedVersion: 1 } });
  assert.deepEqual(found('sore wrist'), []);
  assert.notDeepEqual(found('left knee'), [], 'the own answers stay');
});
