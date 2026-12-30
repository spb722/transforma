/* What can be kept of a damaged file when no Coach consent shows. Pure. docs/SYNC.md
   The text itself is never kept: after one lost quote or bracket nobody can say where the Coach part
   ends. Only known parts of the profile are, each of them readable from its start to its end. */
import { LISTS } from './displaced.js';
import { LEVELS, PLACES, soundProgram } from './ready-plans.js';
import { DEF, isMap } from './state.js';

const KNOWN = new Set([...Object.keys(DEF), 'showRir'].filter(key => !['active', 'coach'].includes(key)));
// Coach data has routines and weeks of its own (coach.snapshots), and never one of these. So parts
// that follow each other are the profile's when one of these is among them. If a piece of the file is
// missing, one of Coach's can still stand before them: see `doubtful`.
const SURE = new Set(['workouts', 'bodyweight', 'customEx', 'dayPlan', 'exWeights']);
/* After a lost closing bracket a part can swallow all that follows and still be readable. So each must
   look like itself, and nothing else may have one of the sure parts in it. */
const flat = value => value === null || typeof value !== 'object';
const small = (value, keys, inside = flat) => isMap(value) && Object.entries(value).every(([key, v]) => keys.test(key) && inside(v));
// A plan is only kept whole. So its texts end where they should, and none of them can go on in Coach's part.
const PROGRAM = {
  routines: value => small(value, /^[\w-]{1,20}$/), before: value => small(value, /^[0-6]$/), moved: value => small(value, /^\d{4}-\d\d-\d\d$/),
  phases: value => value.every(phase => small(phase, /^(weeks|name|say|sets|left)$/, v => flat(v) || Array.isArray(v)))
};
const isProgram = value => soundProgram(value)
  && Object.entries(value).every(([key, v]) => (Object.hasOwn(PROGRAM, key) ? PROGRAM[key](v) : /^(id|name|days|weeks|minutes|start|alternate|row|lighter|next)$/.test(key)));
const ANSWERS = [...LEVELS, ...PLACES].map(({ id }) => id);
const SHAPES = {
  week: value => small(value, /^[0-6]$/),
  dayPlan: value => small(value, /^\d{4}-\d\d-\d\d$/),
  exWeights: value => small(value, /^/, v => flat(v) || small(v, /^/)),
  reminder: value => small(value, /^(on|time|tz)$/, v => typeof v !== 'string' || /^(\d\d:\d\d|UTC|[A-Z]\w+(\/[\w+-]+){1,2})$/.test(v)),
  program: value => value === null || isProgram(value),
  planAnswers: value => value === null || small(value, /^(level|place|days)$/, v => typeof v === 'number' || ANSWERS.includes(v)),
  // Of the settings no text that somebody could have typed, but the words the website uses.
  setting: value => (typeof value === 'string' ? WORDS.has(value) || /^[a-z]{2}(-[A-Z]{2})?$/.test(value) : flat(value))
};
const WORDS = new Set(['dark', 'light', 'auto', 'system', 'male', 'female', 'full', 'mini', 'none', 'rir', 'rpe',
  'lime', 'sky', 'orange', 'violet', 'pink', 'red', 'teal', 'gold']);
const RECORDS = {
  workouts: item => Array.isArray(item.entries),
  routines: item => Array.isArray(item.ex),
  customEx: item => typeof item.n === 'string',
  bodyweight: item => typeof item.d === 'string' && Object.values(item).every(flat)
};
const recordsOf = (key, value) => value.filter(item => isMap(item) && RECORDS[key](item));
const SWALLOWED = new RegExp(`"(?:${[...SURE].join('|')})"\\s*:`), PRIVATE = /"(?:coach|consent|profile|cadence|lastReview|log|snapshots|routines|week)"\s*:/;
// Where a piece is missing, a part can begin as the profile's and end as Coach's. Then this follows.
const INSIDE = new Set(['consent', 'profile', 'cadence', 'lastReview', 'log', 'snapshots']);
function looksRight(key, value, text) {
  if (LISTS.includes(key)) return Array.isArray(value) && (!value.length || recordsOf(key, value).length > 0) && !PRIVATE.test(text) && !SWALLOWED.test(text);
  return KNOWN.has(key) ? (SHAPES[key] || SHAPES.setting)(value) : !SWALLOWED.test(text);
}
const KEY = /\s*"([^"\\]*(?:\\[^][^"\\]*)*)"\s*:\s*/y;
const TOKEN = /"[^"\\]*(?:\\[^][^"\\]*)*(?:"|$)|[[\]{}]/g;
const SCALAR = /"[^"\\]*(?:\\[^][^"\\]*)*"|-?\d[\d.eE+-]*|true|false|null/y;
const NEXT = /\s*([,}])/y;

export function intactParts(text) {
  const kept = {}, broken = [];
  let work = 8 * text.length + 1000, coach = false;
  const read = (regex, at) => { regex.lastIndex = at; return regex.exec(text); };

  // The value that starts here, if all of it can be read: { value, end, closed by its own bracket }.
  function valueAt(start) {
    let end = 0;
    work -= 20;
    const closed = '{['.includes(text[start] || ' ');
    if (closed) {
      TOKEN.lastIndex = start;
      for (let depth = 0, token; !end && work > 0 && (token = TOKEN.exec(text));) {
        if ('{['.includes(token[0])) depth += 1;
        else if ('}]'.includes(token[0]) && --depth === 0) end = TOKEN.lastIndex;
      }
      work -= (end || text.length) - start;
    } else if (read(SCALAR, start)) end = SCALAR.lastIndex;
    try { return end ? { value: JSON.parse(text.slice(start, end)), end, closed } : null; } catch { return null; }
  }
  /* The parts that follow each other from here, up to the end of their object or to the damage. Whether
     a number or a text is whole only shows in the sign after it. Gives where they end. */
  function partsFrom(start, sure) {
    const parts = [], seen = new Set();
    let at = start, cutShort = false;
    for (;;) {
      const key = read(KEY, at), from = KEY.lastIndex, whole = key && valueAt(from);
      const found = whole && looksRight(key[1], whole.value, text.slice(from, whole.end)) ? whole : null;
      if (key && !found && LISTS.includes(key[1]) && SURE.has(key[1])) broken.push([key[1], from]);
      const next = found && read(NEXT, found.end);
      const last = found && (found.closed || text[from] === '"') && !text.slice(found.end, found.end + 20).trim();
      if (!found || !(next || last || LISTS.includes(key[1]))) break;
      if (next?.[1] === ',') {
        // Coach's own, or a key for the second time: this part began before a missing piece.
        const follows = read(KEY, NEXT.lastIndex)?.[1];
        if (INSIDE.has(follows) || follows === key[1] || seen.has(follows) || Object.hasOwn(kept, follows)) break;
        read(NEXT, found.end);
      }
      seen.add(key[1]);
      parts.push([key[1], LISTS.includes(key[1]) ? recordsOf(key[1], found.value) : found.value]);
      at = next ? NEXT.lastIndex : found.end;
      if (next?.[1] !== ',') { cutShort = !!next && /\S/.test(text.slice(at, at + 100)); break; }
    }
    if (!sure && !parts.some(([key]) => SURE.has(key))) return at;
    /* Routines and a week are Coach's, or may be, where its snapshots have them: after its label, not
       after the end of an object, and as the last ones of an object that is not the whole file. */
    const doubtful = ([key]) => key === 'routines' || key === 'week';
    if (cutShort) while (parts.length && doubtful(parts.at(-1))) parts.pop();
    if (!sure && !/\}\s*,\s*$/.test(text.slice(Math.max(0, start - 100), start))) while (parts.length && doubtful(parts[0])) parts.shift();
    for (const [key, value] of parts) {
      if (key === 'coach') coach = true;
      else if (KNOWN.has(key) && !Object.hasOwn(kept, key)) kept[key] = value;
    }
    return at;
  }

  const open = /^\s*\{/.exec(text), search = new RegExp(`"(?:${[...KNOWN].join('|')})"\\s*:`, 'g');
  search.lastIndex = open ? partsFrom(open[0].length, true) : 0;
  for (let found; work > 0 && (found = search.exec(text));) search.lastIndex = Math.max(search.lastIndex, partsFrom(found.index, false));

  // A list that is damaged itself: its records before that place, if Coach is whole or not there at all.
  if (coach || !['coach', ...INSIDE].some(key => text.includes(`"${key}"`))) {
    for (const [key, start] of broken) {
      const items = [];
      let at = start + 1;
      while (text[start] === '[' && work > 0) {
        const item = valueAt(at);
        if (!isMap(item?.value) || PRIVATE.test(text.slice(at, item.end)) || read(NEXT, item.end)?.[1] !== ',') break;
        items.push(item.value);
        at = NEXT.lastIndex;
      }
      const records = recordsOf(key, items);
      if (records.length && !Object.hasOwn(kept, key)) kept[key] = records;
    }
  }
  return Object.keys(kept).length ? kept : null;
}
