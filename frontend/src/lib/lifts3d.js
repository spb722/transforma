// Exercises that have a 3D version. Each entry is loaded only when somebody opens that
// exercise, so nobody else downloads three.js. Everything not listed keeps its animation.
// How to add one: docs/3d-exercises.md
const kit = load => () => Promise.all([import('../three/kit/index.js'), load()])
  .then(([{ mount }, { default: exercise }]) => ({ exercise, mount: options => mount(exercise, options) }))

export const LIFTS = {
  '0025': () => import('../three/bench-press/index.js'),
  '0043': kit(() => import('../three/exercises/squat.js')),
  '0032': kit(() => import('../three/exercises/deadlift.js')),
  '0085': kit(() => import('../three/exercises/romanian-deadlift.js')),
  '0027': kit(() => import('../three/exercises/bent-over-row.js')),
  '0426': kit(() => import('../three/exercises/overhead-press.js')),
  '0031': kit(() => import('../three/exercises/barbell-curl.js')),
  '0334': kit(() => import('../three/exercises/lateral-raise.js')),
  '0652': kit(() => import('../three/exercises/pull-up.js')),
  '0662': kit(() => import('../three/exercises/push-up.js')),
  '0241': kit(() => import('../three/exercises/triceps-pushdown.js'))
}

export const lift3dFor = ex => LIFTS[ex.id]
