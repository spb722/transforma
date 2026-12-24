import { BODY, hipsOver, onTrunk, smooth } from '../kit/solve.js'

// Romanian deadlift. The hamstrings lead here, more than in the normal deadlift (review: PMC7046193).
// The rest is from leverage: the further the trunk folds, the more the hips and low back hold.
const GRIP = 25, STANCE = 11

function shape(d) {
  // Unlock the knees once. As the pelvis travels back the shins rotate
  // with the thighs, keeping the knee bend almost constant.
  const set = smooth(0, .23, d)
  const tilt = 67 * d + 16 * d * (1 - d)
  const shin = 6.15 - 13.9 * d ** 1.12
  const bend = 16 + 2.8 * set + .7 * d
  const hips = hipsOver(shin, bend - shin, STANCE)
  const raise = -.55 - .5 * set + .65 * d
  const back = .4 + .35 * set - 1.8 * d
  // Keep the hands on the shaft as the shoulder blades follow the hinge.
  const [, sy, sz] = onTrunk(hips, tilt, BODY.spine + raise, -back)
  const dx = GRIP - (BODY.shoulder - .23 * back)
  const z = 5.05 + 7.85 * (1 - d) ** 2 - 1.2 * smooth(.81, 1, d)
  const y = sy - Math.sqrt(BODY.arm ** 2 - dx ** 2 - (sz - z) ** 2)
  return { hips, tilt, shoulders: [raise, back], bar: [0, y, z] }
}
const barAt = d => shape(d).bar
const hipAt = d => [BODY.hip, ...shape(d).hips.slice(1)]

export default {
  id: '0085',
  tempo: [2, .2, 1.4, .3],
  view: [2.26, .16, 202, 7, 87],
  gear: kit => ({ bar: kit.barbell({ plates: [20] }) }),
  pose(d, { gear }) {
    const { hips, tilt, shoulders, bar } = shape(d)
    gear.bar.position.set(...bar)
    return {
      hips, tilt, shoulders, head: -tilt * (.53 - .08 * d),
      feet: { x: STANCE, z: 0, turn: 6 }, knees: [.1, 0, 1],
      hands: { at: [GRIP, bar[1], bar[2]], palm: [0, 0, -1], bar: [1, 0, 0] },
      elbows: [.25 + .16 * d, 0, -1]
    }
  },
  muscles: [
    { key: 'hamstrings', name: 'Hamstrings', work: [[0, .2], [.5, .6], [1, .95], [1.35, 1], [1.8, .55], [2, .2]] },
    { key: 'glutes', name: 'Glutes', work: [[0, .25], [1, .6], [1.5, .95], [1.85, .8], [2, .25]] },
    { key: 'lowerBack', name: 'Lower back', work: [[0, .25], [.5, .55], [1, .8], [1.5, .6], [2, .25]] }
  ],
  also: [{ key: 'forearms', work: [[0, .45], [1, .45], [2, .45]] }, { key: 'upperBack', work: [[0, .25], [1, .45], [2, .25]] }],
  steps: [
    {
      name: 'Set up', cue: 'Stand tall with soft knees.', at: 0, view: [1.23, .08, 191, 1, 86],
      marks({ mark, joints: { hip, knee, ankle } }) { mark.angle(hip, knee, ankle, 'Knee') }
    },
    {
      name: 'Hips back', cue: 'Push your hips straight back.', at: .5, view: [1.8, .09, 140, -4, 96],
      marks({ mark }) { mark.path(hipAt, 'Hips') }
    },
    {
      name: 'Stretch', cue: 'Back flat. Stop when your back thighs feel tight.', at: 1, view: [1.28, .08, 147, -7, 66],
      marks({ mark, d }) {
        const { hips, tilt } = shape(d)
        mark.line([2, 49].map(up => onTrunk(hips, tilt, up, -10)), 'Flat back')
        mark.stretch('hamstrings', 'Hamstring stretch')
      }
    },
    {
      name: 'Stand up', cue: 'Push your hips forward. Keep the bar close.', at: 1.5, view: [1.16, .09, 166, 1, 86],
      marks({ mark, back }) {
        if (!back) return // Wait for the ascent so the arrows point up and forward.
        mark.path(barAt, 'Bar path')
        mark.path(hipAt, 'Hips')
      }
    }
  ]
}
