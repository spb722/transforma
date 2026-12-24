import { BODY, hipsOver, mix, onTrunk, smooth } from '../kit/solve.js'

// Barbell deadlift. Back muscles and front thighs are the most active (review: PMC7046193). That the
// thighs lead off the floor and the glutes finish is from leverage: knees open first, hips last.
const GRIP = 26, STANCE = 11.5

function legs(d) {
  // The knees move back first. Bring the thighs to the shaft once it clears them.
  const through = smooth(.46, .71, d) * (1 - smooth(.71, 1, d))
  const shin = 12.65 * (1 - d) ** 3.15 + 1.55 * d + 1.4 * through
  return hipsOver(shin, mix(64.6, 2.1, d) - 2.6 * through, STANCE)
}

// Let the weight hang from the shoulder, including its motion on the rib cage.
// The elbow pole still controls arm rotation at full extension.
function hangingY(hips, tilt, [raise, back], z) {
  const [, sy, sz] = onTrunk(hips, tilt, BODY.spine + raise, -back)
  const dx = GRIP - (BODY.shoulder - .23 * back)
  return sy - Math.sqrt(BODY.arm ** 2 - dx ** 2 - (sz - z) ** 2)
}

// Find the trunk angle that puts both plates exactly on the floor.
const floorZ = 11.1, setup = [.15, -1.65]
function startAngle() {
  let low = 45, high = 80
  for (let i = 0; i < 28; i++) {
    const mid = (low + high) / 2
    if (hangingY(legs(0), mid, setup, floorZ) > 22.5) low = mid
    else high = mid
  }
  return low
}
const start = startAngle()

function shape(d) {
  // Take up the slack, then clear the knees while keeping the chest up.
  // Most of the trunk rotation comes after the bar passes the knees.
  const set = smooth(0, .09, d), finish = smooth(.65, 1, d)
  const pull = (d < .08 ? d * d / .16 : d - .04) / .96
  const hips = legs(pull), tilt = start * (1 - pull ** 1.9)
  const shoulders = [setup[0] - .85 * set, setup[1] + .95 * set + 1.25 * finish]
  const sweep = .7 * smooth(.18, .43, pull) + 1.2 * smooth(.49, .66, pull)
  const z = floorZ - sweep + 3.65 * pull ** 7
  return { hips, tilt, shoulders, bar: [0, hangingY(hips, tilt, shoulders, z), z] }
}
const barAt = d => shape(d).bar
const hipAt = d => [BODY.hip, ...shape(d).hips.slice(1)]

export default {
  id: '0032',
  tempo: [1.4, .4, 1.5, .5],
  view: [.76, .15, 207, 9, 84],
  gear: kit => ({ bar: kit.barbell({ plates: [20] }) }),
  pose(d, { gear }) {
    const { hips, tilt, shoulders, bar } = shape(d)
    gear.bar.position.set(...bar)
    return {
      hips, tilt, shoulders, head: -tilt * (.41 + .09 * smooth(0, .15, d)),
      feet: { x: STANCE, z: 0, turn: 10 }, knees: [.17, 0, 1],
      hands: { at: [GRIP, bar[1], bar[2]], palm: [0, 0, -1], bar: [1, 0, 0] },
      elbows: [.42 - .18 * smooth(.4, 1, d), 0, -1]
    }
  },
  muscles: [
    { key: 'glutes', name: 'Glutes', work: [[0, .45], [.5, .75], [.85, 1], [1, .85], [1.5, .6], [2, .45]] },
    { key: 'lowerBack', name: 'Lower back', work: [[0, .8], [.3, 1], [1, .5], [1.5, .7], [2, .8]] },
    { key: 'quads', name: 'Quads', work: [[0, .75], [.25, .95], [.6, .55], [1, .3], [1.6, .45], [2, .75]] }
  ],
  also: [
    { key: 'hamstrings', work: [[0, .4], [.6, .75], [1, .45], [1.5, .6], [2, .4]] },
    { key: 'upperBack', work: [[0, .45], [1, .45], [2, .45]] },
    { key: 'forearms', work: [[0, .5], [1, .5], [2, .5]] }
  ],
  steps: [
    {
      name: 'Set up', cue: 'Bar over mid-foot, back flat, arms straight.', at: 0, view: [1.19, .1, 132, 5, 54],
      marks({ mark, joints, d }) {
        mark.line([2, 49].map(up => onTrunk(joints.hips.toArray(), shape(d).tilt, up, -9.5)), 'Flat back')
        mark.line([[STANCE, joints.grip.y, joints.grip.z], [STANCE, 1, joints.grip.z]], 'Mid-foot')
      }
    },
    {
      name: 'Push', cue: 'Push the floor away. Keep the bar close.', at: .5, view: [1.15, .1, 160, 7, 74],
      marks({ mark }) { mark.path(barAt, 'Bar path') }
    },
    {
      name: 'Stand tall', cue: 'Stand tall and squeeze your glutes.', at: 1, view: [2.54, .19, 196, 11, 87],
      marks({ mark, body }) { mark.dot(body.along('glutes').at(-3), 'Squeeze') }
    },
    {
      name: 'Lower', cue: 'Push your hips back and lower the bar.', at: 1.5, view: [1.25, .12, 166, 2, 75],
      marks({ mark, back }) {
        if (!back) return // The camera starts turning before the descent.
        mark.path(hipAt, 'Hips')
        mark.path(barAt, 'Bar path')
      }
    }
  ]
}
