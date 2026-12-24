// Working out poses from the lifter's measurements instead of guessing them. All angles in degrees.
// Points are [x, y, z]; "side" points are [y, z], because most lifts are planned from the side.

export const BODY = { shin: 43, thigh: 44, ankle: 8, spine: 47, shoulder: 21.3, hip: 9.35, upperArm: 32, arm: 63.5 }
const rad = Math.PI / 180
export const sin = a => Math.sin(a * rad), cos = a => Math.cos(a * rad)
export const mix = (a, b, t) => a + (b - a) * t
export const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t))
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// The hips above feet that stand at z = 0. shin: knee this far in front of the ankle; thigh: hip this
// far behind the knee (90 = level). stance: how far out the heel is, as legs that spread reach less high.
export function hipsOver(shin, thigh, stance = BODY.hip) {
  const k = Math.sqrt(1 - ((stance - BODY.hip) / (BODY.shin + BODY.thigh)) ** 2) * .9995
  return [0, BODY.ankle + k * (BODY.shin * cos(shin) + BODY.thigh * cos(thigh)), k * (BODY.shin * sin(shin) - BODY.thigh * sin(thigh))]
}

// A point that moves with the trunk: this far up from the hips, in front of the spine, and out to the side.
export const onTrunk = (hips, tilt, up, front = 0, x = 0) =>
  [x, hips[1] + up * cos(tilt) - front * sin(tilt), hips[2] + up * sin(tilt) + front * cos(tilt)]

// How far to lean so that something carried on the trunk sits at z over the floor.
export function leanFor(hips, up, front, z) {
  return Math.asin(Math.max(-1, Math.min(1, (z - hips[2]) / Math.hypot(up, front)))) / rad - Math.atan2(front, up) / rad
}

// Lifting something from below with straight arms: where hips and trunk go when the bar is at `bar`
// (side point), the shoulders are above z, and the shins lean this much.
export function hingeTo({ bar, grip, shoulderZ, shin }) {
  const reach = BODY.arm - .05
  const sy = bar[0] + Math.sqrt(reach ** 2 - (grip - BODY.shoulder) ** 2 - (shoulderZ - bar[1]) ** 2), sz = shoulderZ
  const ky = BODY.ankle + BODY.shin * cos(shin), kz = BODY.shin * sin(shin)
  const dy = sy - ky, dz = sz - kz, d = Math.hypot(dy, dz)
  const far = Math.min(d, BODY.thigh + BODY.spine - .001)
  const along = (BODY.thigh ** 2 - BODY.spine ** 2 + far ** 2) / (2 * far), off = Math.sqrt(Math.max(0, BODY.thigh ** 2 - along ** 2))
  const y = ky + along * dy / d + off * dz / d, z = kz + along * dz / d - off * dy / d
  return { hips: [0, y, z], tilt: Math.atan2(sz - z, sy - y) / rad }
}

// The heel position that puts the ankle at this side point when the heel is raised.
export const heelFor = ([y, z], raised) => [y - 8 * cos(raised) - 15 * sin(raised), z - 15 - 8 * sin(raised) + 15 * cos(raised)]
