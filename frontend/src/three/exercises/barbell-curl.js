import { BODY, cos, hipsOver, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Barbell curl. The weight pulls hardest when the forearm is level, because it is then furthest from
// the elbow (PMC6047503); the levels follow that.
const stance = 15, grip = 23
const forearm = BODY.arm - BODY.upperArm

function curl(d) {
  // Set the blades before the hard part. A small shift back counters the load at mid-arc.
  const set = smooth(0, .23, d), load = sin(180 * d), squeeze = smooth(.74, 1, d)
  const hips = hipsOver(6 - .65 * load, 4.5 + .45 * load, stance)
  const tilt = 2.5 - .8 * set - .6 * load
  const raise = -.35 - .55 * set + .3 * squeeze, back = .6 + .65 * set
  const [x, y, z] = onTrunk(hips, tilt, BODY.spine + raise, -back, BODY.shoulder - .23 * back)

  // Divide the small outward reach across both links so the wrists stay in line.
  const dx = (grip - x) / BODY.arm
  const side = Math.sqrt(1 - dx * dx)
  const upper = 10 + 2.2 * set + 1.2 * load
  const a = upper + mix(3, 133, d) - 3 * sin(360 * d)
  const elbows = [BODY.upperArm * dx, -BODY.upperArm * side * cos(upper), BODY.upperArm * side * sin(upper)]
  const at = [grip, y + elbows[1] - forearm * side * cos(a), z + elbows[2] + forearm * side * sin(a)]
  return {
    hips, tilt, head: -3.5 + 1.8 * smooth(.18, .76, d), shoulders: [raise, back],
    feet: { x: stance, z: 0, turn: 10 }, elbows,
    hands: { at, palm: [0, sin(a), cos(a)], bar: [1, 0, 0] }
  }
}

// Follow the shaft at the near fist, including in oblique views.
const barAt = d => {
  const [x, y, z] = curl(d).hands.at
  return [-x, y, z]
}

export default {
  id: '0031',
  tempo: [1.1, .25, 1.8, .3],
  view: [-.55, .19, 214, 24, 92],
  gear: kit => ({ bar: kit.barbell({ length: 192, plates: [5] }) }),
  pose(d, { gear }) {
    const pose = curl(d)
    const [, y, z] = pose.hands.at
    gear.bar.position.set(0, y, z)
    return pose
  },
  muscles: [
    { key: 'biceps', name: 'Biceps', work: [[0, .3], [.58, 1], [1, .7], [1.42, .75], [2, .3]] },
    { key: 'forearms', name: 'Forearms', work: [[0, .4], [.5, .7], [1, .6], [1.5, .55], [2, .4]] },
    { key: 'frontDelts', name: 'Front shoulders', work: [[0, .15], [.5, .3], [1, .3], [2, .15]] }
  ],
  also: [{ key: 'abs', work: [[0, .15], [1, .25], [2, .15]] }],
  steps: [
    {
      name: 'Set up', cue: 'Stand tall, arms straight, palms forward.', at: 0, view: [-.14, .035, 132, 10, 119],
      marks({ mark, joints: { grip, right } }) {
        mark.dot(grip, 'Palms forward')
        mark.dot(right.grip)
      }
    },
    {
      name: 'Curl', cue: 'Curl the bar up. Keep your elbows still.', at: .5, view: [-1.415, .075, 128, -3, 121],
      marks({ mark, joints: { right: { elbow } } }) {
        mark.path(barAt, 'Bar path')
        mark.dot(elbow, 'Elbow stays here')
      }
    },
    {
      name: 'Top', cue: 'Squeeze your biceps at the top.', at: 1, view: [-1.5, .1, 100, 8, 133],
      marks({ mark, joints: { right: { shoulder, elbow, wrist } } }) { mark.angle(shoulder, elbow, wrist, 'Elbow') }
    },
    {
      name: 'Lower', cue: 'Lower slowly until your arms are straight.', at: 1.5, view: [-1.29, .42, 126, 11, 117],
      marks({ mark }) { mark.path(barAt, 'Bar path') }
    }
  ]
}
