import { BODY, cos, heelFor, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Push-up. Chest and triceps are the main workers (PMC4732391). Elbows at roughly 45° from the body is
// coaching advice (NASM), not a measured best.
const HEEL = 79, STANCE = 6, HAND = [36.5, 0, 40]
const ankle = [0, 8 * cos(HEEL) + 15 * sin(HEEL), -78]
const leg = Math.sqrt((BODY.shin + BODY.thigh - .05) ** 2 - (BODY.hip - STANCE) ** 2)
const length = leg + BODY.spine
const spread = 2.8
const [, heelZ] = heelFor(ankle.slice(1), HEEL)

// Solve the ankle-shoulder-wrist triangle at lockout. An open hand puts the
// wrist 5.5 cm behind the palm and 2.7 cm up. Project the arm into side view.
function plankHeight() {
  const dy = 2.7 - ankle[1], dz = HAND[2] - 5.5 - ankle[2]
  const base = Math.hypot(dy, dz), trunk = Math.hypot(length, spread)
  const width = HAND[0] - (BODY.shoulder + .23 * spread)
  const armSq = (BODY.arm - 5.5) ** 2 - width ** 2
  const angle = Math.acos((base ** 2 + trunk ** 2 - armSq) / (2 * base * trunk))
  return ankle[1] + length * Math.sin(angle + Math.atan2(dy, dz) + Math.atan2(spread, length))
}
const top = plankHeight()

// Rotate the plank about the fixed ankles. The shoulders glide on the rib cage.
function shape(d) {
  const drop = d * (1 - (1 - d) ** 4)
  const height = mix(top, 18, drop)
  const tilt = Math.acos((height - ankle[1]) / length) * 180 / Math.PI
  return { tilt, hips: onTrunk(ankle, tilt, leg) }
}
function chestAt(d) {
  const { hips, tilt } = shape(d)
  return onTrunk(hips, tilt, 35, 14)
}

export default {
  id: '0662',
  tempo: [1.4, .15, 1, .3],
  view: [1.12, .32, 185, -1, 28],
  pose(d) {
    const { tilt, hips } = shape(d)
    const draw = smooth(.08, .94, d)
    return {
      hips, tilt, head: -3, shoulders: [-4 * draw, mix(-spread, 3.5, draw)],
      feet: { x: STANCE, z: heelZ, heel: HEEL }, knees: [0, -1, 0],
      hands: { at: HAND, flat: true }, elbows: [mix(1.07, .91, smooth(.52, 1, d)), .1, -1]
    }
  },
  muscles: [
    { key: 'chest', name: 'Chest', work: [[0, .4], [.6, .7], [1, 1], [1.4, .95], [2, .4]] },
    { key: 'triceps', name: 'Triceps', work: [[0, .45], [1, .55], [1.5, .85], [1.85, .95], [2, .45]] },
    { key: 'frontDelts', name: 'Front shoulders', work: [[0, .35], [1, .8], [1.5, .7], [2, .35]] }
  ],
  also: [{ key: 'abs', work: [[0, .45], [1, .5], [2, .45]] }],
  steps: [
    {
      name: 'Set up', cue: 'One straight line from head to heels.', at: 0, view: [Math.PI / 2, .02, 194, -4, 35],
      marks({ mark, joints: { neck, hips, ankle } }) { mark.line([neck, hips, [0, ankle.y, ankle.z]], 'Straight line') }
    },
    {
      name: 'Lower', cue: 'Elbows point back, about 45° from your body.', at: .5, view: [Math.PI, Math.PI / 2, 124, 37, 30],
      marks({ mark, joints: { shoulder, elbow } }) {
        // Measure the opening in plan view, independent of how far the chest has dropped.
        mark.angle([shoulder.x, shoulder.y, shoulder.z - 30], shoulder, [elbow.x, shoulder.y, elbow.z], '', '30–60°')
      }
    },
    {
      name: 'Bottom', cue: 'Stop with your chest just above the floor.', at: 1, view: [1.34, .025, 102, 49, 20],
      marks({ mark, d }) {
        const [, , z] = chestAt(d)
        mark.level([[0, 4, z - 7], [0, 4, z + 10]], 'Stop here')
      }
    },
    {
      name: 'Push', cue: 'Push the floor away. Keep your hips level.', at: 1.5, view: [1.04, .3, 182, -1, 30],
      marks({ mark }) { mark.path(chestAt, 'Chest path') }
    }
  ]
}
