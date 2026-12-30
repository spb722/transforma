/* What of one copy of a profile is not in the result of a save. Pure. docs/SYNC.md */
import { recount } from './records.js';
import { WHOLE, clean, isMap, same } from './state.js';
import { inUnit } from './units.js';

export const LISTS = ['workouts', 'routines', 'customEx', 'bodyweight'];
export const MAPS = ['week', 'dayPlan', 'exWeights'];
export const unitOf = state => (state?.unit === 'lb' ? 'lb' : 'kg');
export const keyOf = (list, item) => String((list === 'bodyweight' ? item.d : item.id) || `${item.d}|${item.start}|${item.name}`);
// Not part of what is kept: worked out, about the sync, or only for the device itself.
const OUTSIDE = new Set(['_ts', '_rev', 'active', 'unit']);

/* One text for one content, whatever the order of the keys. */
export const canon = value => JSON.stringify(value, (k, v) => (isMap(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v));

/* What a person entered. The rest of a record follows from it (see merge-states.js). */
function entered(list, { edited, ...item }) {
  if (list !== 'workouts') return item;
  const { prs, vol, assignedSync, ...rest } = item;
  return Array.isArray(rest.entries) ? { ...rest, entries: rest.entries.map(entry => (isMap(entry) ? { ...entry, target: undefined } : entry)) } : rest;
}

/* Is this record in the list? Mostly found by its key. The merge gives a second record with one key
   the ID "key#2", so what is not found that way is looked for without that ending. */
function finder(list, items) {
  const byKey = new Map((items || []).map(item => [keyOf(list, item), item]));
  let contents;
  const content = item => canon([keyOf(list, item).replace(/#\d+$/, ''), { ...entered(list, item), id: null }]);
  return item => {
    const found = byKey.get(keyOf(list, item));
    if (found && same(entered(list, found), entered(list, item))) return true;
    contents ||= new Set((items || []).map(content));
    return contents.has(content(item));
  };
}

/* A starting weight that is the heaviest set of the same copy follows from its workouts. Only one
   that somebody typed is worth keeping. */
function typedWeights(state, ids) {
  const byDay = [...(state.workouts || [])].sort((a, b) => (String(a.d) < String(b.d) ? -1 : 1));
  const { own } = recount(byDay, new Map(ids.map(id => [id, ''])), unitOf(state));
  return ids.filter(id => !same(own.get(id)?.w, state.exWeights[id]?.w));
}

/* The parts of `from` that `result` does not have, as a small state in its own unit, or null.
   With `base`, parts that are the same there are left out: that side did not change them. */
export function missingIn(result, from, base) {
  if (!from) return null;
  const unit = unitOf(result), copy = inUnit(from, unit), was = base && inUnit(base, unit), out = {};
  for (const k of Object.keys(from)) {
    if (OUTSIDE.has(k)) continue;
    if (LISTS.includes(k)) {
      const here = finder(k, result[k]), before = was ? finder(k, was[k]) : () => false;
      const gone = (from[k] || []).filter((item, i) => !here(copy[k][i]) && !before(copy[k][i]));
      if (gone.length) out[k] = gone;
      continue;
    }
    const gone = (value, now, then) => value != null && !same(value, now) && !(was && same(value, then));
    if (isMap(copy[k]) && isMap(result[k]) && !WHOLE.includes(k)) {
      const old = isMap(was?.[k]) ? was[k] : {};
      let parts = Object.keys(from[k]).filter(id => gone(copy[k][id], result[k][id], old[id]));
      if (k === 'exWeights' && parts.length) parts = typedWeights(from, parts);
      if (parts.length) out[k] = Object.fromEntries(parts.map(id => [id, from[k][id]]));
    } else if (gone(copy[k], result[k], was?.[k])) out[k] = from[k];
  }
  return Object.keys(out).length ? { unit: unitOf(from), ...out } : null;
}

/* Do the routines that both have come in the same order? */
export function sameOrder(result, from) {
  const place = new Map((result?.routines || []).map((routine, i) => [keyOf('routines', routine), i]));
  const places = (from?.routines || []).map(routine => place.get(keyOf('routines', routine))).filter(i => i !== undefined);
  return places.every((here, i) => !i || places[i - 1] <= here);
}

/* Everything a copy has, one text for each record with its contents. A copy has all of another one
   if it has all of its texts, and those of the routines (`order`) in the same order. Same rules as above for what follows from the rest. */
export function partsOf(state) {
  const out = [canon(['unit', unitOf(state)])], order = (state.routines || []).map(item => canon(['routines', entered('routines', item)]));
  for (const [k, value] of Object.entries(state)) {
    if (OUTSIDE.has(k) || value == null || k === 'routines') continue;
    if (LISTS.includes(k)) for (const item of value) out.push(canon([k, entered(k, item)]));
    else if (isMap(value) && !WHOLE.includes(k)) { for (const id of k === 'exWeights' ? typedWeights(state, Object.keys(value)) : Object.keys(value)) if (value[id] != null) out.push(canon([k, id, value[id]])); }
    else out.push(canon([k, value]));
  }
  return { order, rest: out };
}

/* The shape the merge can rely on. Fields that are not the profile's are left out. */
export function tidy(value) {
  const { active, _rev, capabilities, relationships, trainer, coaching, ...state } = clean(value);
  for (const k of LISTS) if (k in state) { if (Array.isArray(state[k])) state[k] = state[k].filter(isMap); else delete state[k]; }
  for (const k of MAPS) if (k in state && !isMap(state[k])) delete state[k];
  for (const k of WHOLE) if (state[k] != null && !isMap(state[k])) delete state[k];
  // The days of the week, as getDay() counts them. The merge looks up a routine for each.
  if (state.week) state.week = Object.fromEntries(Object.entries(state.week).filter(([day]) => /^[0-6]$/.test(day)));
  // Coach reads the file itself, and expects only objects in it (coach/payload.js).
  const odd = w => Array.isArray(w.entries) && !w.entries.every(isMap);
  if (state.workouts?.some(odd)) state.workouts = state.workouts.map(w => (odd(w) ? { ...w, entries: w.entries.filter(isMap) } : w));
  return state;
}
