// Equipment that always weighs something. Bands, assisted machines, body weight and people's
// own exercises are left out: 0 is a true answer there.
const LOADED = new Set(['barbell', 'dumbbell', 'cable', 'leverage machine', 'smith machine', 'kettlebell', 'weighted', 'ez barbell', 'sled machine', 'olympic barbell', 'trap bar'])
export const isLoaded = ex => LOADED.has(ex?.eq)
const needsWeight = (ex, mode) => mode === 'reps' && isLoaded(ex)

// About to tick a set whose weight was never filled in. Logging one set at 0 answers the
// question for the rest of the exercise.
// `auto`: the app is to find the next weight from this one, so it needs it for any exercise.
export const missingWeight = (ex, mode, sets, i, auto = false) =>
  (auto || needsWeight(ex, mode)) && !sets[i].done && !sets[i].w && !sets.some(set => set.done && !set.w)

// The weight just lifted becomes the starting point for later sets nobody has filled in.
export function fillWeight(ex, mode, sets, i) {
  if (needsWeight(ex, mode) && sets[i].w) sets.slice(i + 1).forEach(set => { if (!set.done && !set.w) set.w = sets[i].w })
}
