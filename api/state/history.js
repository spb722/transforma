#!/usr/bin/env node
/* What saves have displaced, for the owner. Can run while the server runs.
     docker compose exec api node state/history.js <command>        docs/SYNC.md */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { openCoachingDb } from '../coaching/db.js';
import { KEEP_DAYS, stateStore, tagOf } from './store.js';

const HELP = `list [person]                 who has kept copies, or the copies of one person
show <person> <n>             everything in one copy, as JSON
restore <person> <n>          put back what is missing now; what is there stays as it is
    --record <list>:<id>      put back this one, over the present one (workouts:abc, week:1, settings:targetW)
    --replace                 make the whole profile what it was in this copy
    --owner <person>          only for a copy of an old page, which does not name its owner: put it into the
                              profile of this person. Without it you see what is in it. Ask them first.
purge <person>                delete all copies; the profile stays
    --all                     delete the profile as well; the account must be disabled first
    --old-pages               also the copies of old pages whose owner is not certain. Without it they are
                              listed, and nothing is deleted.
<person> is the user ID shown by "list".`;

const names = { 'old page': 'sent by an old page', changed: 'replaced or deleted by a save', 'not used': 'sent, but another change was kept', replaced: 'whole profile before a reset or an import', outside: 'whole profile before the file was changed by something else', restored: 'whole profile before a restore', damaged: 'text of a damaged file' };
const time = at => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
const count = row => `${row.workouts} workout${row.workouts === 1 ? '' : 's'}`;
const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const plain = text => String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 80);   // no commands for the terminal

/* The days and exercises of a copy, enough to ask somebody "is this yours?". */
function describe(content) {
  const known = new Map(createRequire(import.meta.url)('../coach/library.json').exercises.map(e => [e.id, e.n]));
  for (const e of content.customEx || []) known.set(e.id, e.n);
  const days = [...(content.workouts || []), ...(content.bodyweight || [])].map(item => item.d).filter(d => typeof d === 'string').sort();
  const used = [...(content.workouts || []).flatMap(w => w.entries || []), ...(content.routines || []).flatMap(r => (Array.isArray(r.ex) ? r.ex : []))];
  const names = [...new Set(used.map(e => plain(known.get(e?.id) || e?.id)))];
  return [
    `Workouts: ${(content.workouts || []).length}. Days: ${days.length ? `${plain(days[0])} to ${plain(days.at(-1))}` : 'none'}`,
    `Exercises: ${names.slice(0, 40).join(', ') || 'none'}${names.length > 40 ? `, and ${names.length - 40} more` : ''}`
  ].join('\n');
}

function run(args, { dataDir, print }) {
  const wrong = message => { throw new Error(`${message}\n\n${HELP}`); };
  const options = {}, rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--record') { options.record = args[++i]; if (!options.record?.includes(':')) wrong('--record needs <list>:<id>'); }
    else if (args[i] === '--owner') { options.owner = args[++i]; if (!options.owner) wrong('--owner needs the user ID of a person'); }
    else if (args[i] === '--replace' || args[i] === '--all') options[args[i].slice(2)] = true;
    else if (args[i] === '--old-pages') options.oldPages = true;
    else if (args[i].startsWith('--')) wrong(`unknown option ${args[i]}`);
    else rest.push(args[i]);
  }
  const [command, user, n] = rest;
  if (!['list', 'show', 'restore', 'purge'].includes(command) || (command !== 'list' && !user) || (['show', 'restore'].includes(command) && !/^\d+$/.test(n))) wrong('what should I do?');
  if (((options.all || options.oldPages) && command !== 'purge') || ((options.record || options.replace || options.owner) && command !== 'restore') || (options.record && options.replace)) wrong('these options do not go together');

  const { users = [] } = JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
  // Somebody deleted from db.json can still have copies.
  const coaching = openCoachingDb({ dataDir }), states = stateStore({ db: coaching.db, dataDir });
  const people = () => new Set([...users.map(u => u.id), ...coaching.db.prepare('SELECT user_id FROM state_files').pluck().all()]);
  const named = id => `${id} (${users.find(u => u.id === id)?.name || 'no account'})`;
  /* Whose is a copy of an old page? `version` is the account its _rev proves: null if it is not known
     here, undefined without a _rev. The rest is a hint: see oldPages in store.js. */
  const version = copy => (copy.proven ? [...people()].find(id => tagOf(id) === copy.proven) || null : undefined);
  function signs(copy) {
    const of = version(copy), same = [...copy.matches].map(([id, n]) => `${named(id)} ${n}`).join(', ') || 'nobody';
    return `${of === undefined ? 'owner not proven' : `its version is of ${of ? named(of) : 'an account that is not known here'}`}; `
      + (copy.content ? `same workouts: ${same}; in no profile: ${copy.nowhere}` : 'it cannot be read');
  }
  // Only what is proven, or what nothing speaks against, is suggested.
  const suggested = copy => version(copy) || (copy.matches.size === 1 && copy.matches.has(copy.user) ? copy.user : '<person>');
  try {
    if (!user) {
      for (const row of coaching.db.prepare('SELECT user_id, count(*) AS n, sum(size) AS size FROM state_displaced GROUP BY user_id ORDER BY user_id').all()) {
        print(`${row.user_id}  ${users.find(u => u.id === row.user_id)?.name || '(no account)'}  ${row.n} copies, ${Math.ceil(row.size / 1000)} KB`);
      }
      // These can be the only copy of somebody's work, so each is shown here already.
      for (const copy of states.oldPages()) print(`${copy.user}  ${users.find(u => u.id === copy.user)?.name || '(no account)'}  ${time(copy.at)}  ${count(copy)}  ${names['old page']}, ${signs(copy)}`);
      return;
    }
    for (const id of [user, options.owner]) if (id && !people().has(id)) throw new Error(`no person with the ID ${id}`);
    if (command === 'list') {
      const copies = states.listDisplaced(user), pages = new Map(states.oldPages({ user }).map(copy => [copy.id, copy]));
      for (const row of copies) print(`${row.id}  ${time(row.at)}  until ${time(row.at + KEEP_DAYS * 86_400_000)}  ${count(row)}  ${Math.ceil(row.size / 1000)} KB  ${names[row.reason]}${pages.has(row.id) ? `, ${signs(pages.get(row.id))}` : ''}`);
      if (!copies.length) print('nothing is kept');
    } else if (command === 'show') {
      const content = states.showDisplaced(user, +n);
      // A damaged file comes out as it was, to the last byte.
      if (typeof content === 'string' || Buffer.isBuffer(content)) process.stdout.write(content); else print(JSON.stringify(content, null, 2));
    }
    else if (command === 'restore') {
      const [copy] = states.oldPages({ user, id: +n });
      if (copy && !options.owner) {
        throw new Error([`Nothing was changed: a copy of an old page does not name its owner.\nKept under ${named(user)}, ${time(copy.at)}; ${signs(copy)}.`,
          copy.content ? describe(copy.content) : '',
          version(copy) === null || !copy.content ? 'It can only be shown or purged.' : `Ask the person first, then: restore ${user} ${n} --owner ${suggested(copy)}`].filter(Boolean).join('\n'));
      }
      const { put, still } = states.restore(user, +n, options);
      if (copy && !copy.proven && !copy.matches.has(options.owner)) print(`Note: none of its workouts was in the profile of ${named(options.owner)}.`);
      print(put.length ? `put back: ${put.join(', ')}` : options.record ? `${options.record} is not in this copy` : 'nothing was missing');
      if (still.length) print(`different now, left as it is: ${still.join(', ')}\nPut one of them back with --record.`);
      if (options.record && !put.length) process.exitCode = 1;
    } else {
      // A device that is signed in would find nothing here and send its own copy again.
      const account = users.find(u => u.id === user);
      if (options.all && account && !account.disabled) throw new Error('This account can still sign in, and its devices would send the profile again. Nothing was deleted.\nDisable the account first (admin page), then run this again.');
      const { done, asked, stay, emptied } = states.purge(user, options), pages = n => some(n, 'copy of an old page', 'copies of old pages');
      if (!done) {
        throw new Error([`Nothing was deleted. The owner of ${pages(asked.length)} is not certain:`,
          ...asked.map(copy => [`${copy.user} ${copy.id}  ${time(copy.at)}  ${signs(copy)}`, ...(copy.content ? describe(copy.content).split('\n') : [])].join('\n    ')),
          'Ask these people first. To give one back: restore <person> <n> --owner <person>, with the first two as above.',
          `To delete them as well: purge ${user}${options.all ? ' --all' : ''} --old-pages`].join('\n'));
      }
      print(options.all ? 'The profile and all copies are deleted. If the account is enabled again, its devices may bring their own copy back.' : 'All copies are deleted. The profile is as it was.');
      if (asked.length) print(`Among them ${pages(asked.length)} whose owner was not certain.`);
      if (!emptied) print('Something else is reading the database, so the deleted data may still be in the log of the database. Run this again, or wait: the hourly clean-up empties it.');
      if (stay) print(`${pages(stay)} kept under other accounts could have something of this person, and stay${stay === 1 ? 's' : ''}: see "list".`);
      print('Backup archives made by deploy.sh still contain them.');
    }
  } finally { states.close(); coaching.close(); }
}

// Nothing imports this file, so it always runs: also through a symbolic link.
try { run(process.argv.slice(2), { dataDir: process.env.DATA_DIR || '/data', print: text => console.log(text) }); }
catch (error) { console.error(error.message); process.exitCode = 1; }
