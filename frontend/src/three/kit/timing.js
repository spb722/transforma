// When the lift moves, when it holds still and when the camera turns.
// Plain numbers only, so it can be tested without a browser.
//
// One repetition is u = 0…2: 0 is the start, 1 the far end, 2 back at the start.

const clamp = x => Math.max(0, Math.min(1, x))
export const ease = t => (1 - Math.cos(Math.PI * clamp(t))) / 2
const between = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)

// The slow lesson: for every step a move to its place, then a hold that is long enough to read.
export function createLesson(steps) {
  let clock = 0
  const parts = steps.map((step, i) => {
    const before = steps.at(i - 1), from = i ? before.at : before.at - 2
    // Where the lift turns around, turn the camera first, so nobody misses the first centimetres.
    const wait = from !== step.at && Number.isInteger(from) ? 1.4 : 0
    const start = clock, moving = start + wait, arrived = moving + (step.move ?? 2)
    clock = arrived + (step.hold ?? 1.9)
    return { step: i + 1, from, to: step.at, fromView: before.view, view: step.view, start, wait, moving, arrived }
  })
  return {
    length: clock,
    stops: parts.map(p => p.arrived + .01),
    sample(t, lessMotion) {
      const part = parts.findLast(p => t >= p.start) || parts[0]
      const u = part.from + (part.to - part.from) * ease((t - part.moving) / (part.arrived - part.moving))
      // The last step's words stay up until the lift is well on its way to the next place.
      const early = !part.wait && t < part.start + .6 * (part.arrived - part.start)
      const step = early ? (part.step + steps.length - 2) % steps.length + 1 : part.step
      const turned = ease((t - part.start) / (part.wait || .8 * (part.arrived - part.start)))
      return {
        u: ((u % 2) + 2) % 2, step, since: early ? -1 : t - part.arrived,
        camera: lessMotion ? steps[step - 1].view : between(part.fromView, part.view, turned)
      }
    }
  }
}

// Normal speed. tempo = seconds [out, hold, back, rest].
export function watch(t, [out, hold, back]) {
  if (t < out) return ease(t / out)
  if (t < out + hold) return 1
  return 1 + ease((t - out - hold) / back)
}
export const lasts = tempo => tempo.reduce((a, b) => a + b, 0)

// The value at u of a list like [[0, .2], [1, 1], [2, .2]].
export function level(keys, u) {
  let i = 1
  while (i < keys.length - 1 && u > keys[i][0]) i++
  const [from, a] = keys[i - 1], [to, b] = keys[i]
  return a + (b - a) * ease((u - from) / (to - from))
}
