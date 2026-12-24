import { BODY, cos, hipsOver, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Dumbbell standing overhead press. Front and side shoulders and triceps are the main workers
// (PMID 23096062). Where each is busiest is from leverage: the shoulder when the upper arm is level,
// the triceps as the arm straightens.
const stance = 15
const forearm = BODY.arm - BODY.upperArm

function press(d) {
  const brace = smooth(0, .2, d), reach = smooth(.46, 1, d)
  const hips = hipsOver(6 - .5 * brace, 2 - .9 * reach, stance)
  const tilt = 1.3 - .9 * brace + .7 * reach
  const raise = -.6 - .4 * brace + 2.8 * reach
  const back = 1.3 + .5 * brace - 1.6 * smooth(.18, .93, d)

  // Start stacked. The elbows open out as the bells clear the ears, then
  // come under the wrists as the upper arms finish alongside the head.
  const plane = mix(26, 20, smooth(.12, .78, d))
  const upper = mix(55, 180, d * (.8 + .2 * d))
  const inward = sin(180 * d) * (11 + 3 * cos(180 * d) + 10 * reach)
  const out = BODY.upperArm * sin(upper) - forearm * sin(inward)
  const up = forearm * cos(inward) - BODY.upperArm * cos(upper)
  const front = out * sin(plane)

  // The rig raises the shoulder as a function of hand height. Solve for
  // that rise in chest space before adding the two arm segments.
  const height = up * cos(tilt) + front * sin(tilt)
  let lift = 0
  for (let i = 0; i < 5; i++) lift = smooth(-7, 54, height + 4.1 * lift)
  const [x, y, z] = onTrunk(hips, tilt, BODY.spine + raise + 4.1 * lift,
    1.3 * lift - back, BODY.shoulder - 2.8 * lift - .23 * back)
  return {
    hips, tilt, head: -tilt - 2 * brace + 3 * reach, shoulders: [raise, back],
    feet: { x: stance, z: 0, turn: 12 },
    hands: { at: [x + out * cos(plane), y + up, z + front], palm: [0, 0, 1], bar: [1, 0, 0] },
    elbows: [cos(plane), 0, sin(plane)]
  }
}
const handAt = d => press(d).hands.at

export default {
  id: '0426',
  tempo: [1.2, .25, 1.6, .3],
  view: [-.4, .1, 255, 4, 109],
  gear: kit => ({ left: kit.dumbbell({ kg: 12 }), right: kit.dumbbell({ kg: 12 }) }),
  pose(d, { gear }) {
    const pose = press(d)
    const [x, y, z] = pose.hands.at
    gear.left.position.set(x, y, z)
    gear.right.position.set(-x, y, z)
    return pose
  },
  muscles: [
    { key: 'frontDelts', name: 'Front shoulders', work: [[0, .5], [.4, 1], [1, .75], [1.5, .7], [2, .5]] },
    { key: 'sideDelts', name: 'Side shoulders', work: [[0, .4], [.5, .85], [1, .8], [1.5, .6], [2, .4]] },
    { key: 'triceps', name: 'Triceps', work: [[0, .3], [.5, .65], [.85, .95], [1, .8], [1.5, .45], [2, .3]] }
  ],
  also: [{ key: 'traps', work: [[0, .25], [1, .75], [2, .25]] }, { key: 'abs', work: [[0, .3], [1, .35], [2, .3]] }],
  steps: [
    {
      name: 'Set up', cue: 'Weights at shoulder height, forearms upright.', at: 0, view: [0, 0, 137, 5, 132],
      marks({ mark, joints: { grip, elbow, right } }) {
        mark.plumb(right.grip, right.elbow)
        mark.line([elbow, grip], 'Elbow under weight')
      }
    },
    {
      name: 'Press', cue: 'Press straight up and keep your ribs down.', at: .5, view: [0, .09, 141, 5, 159],
      marks({ mark }) { mark.path(handAt, 'Weight path') }
    },
    {
      name: 'Top', cue: 'Straight arms, weights above your shoulders.', at: 1, view: [.14, 0, 117, 5, 176],
      marks({ mark, joints: { grip, shoulder } }) {
        mark.plumb(grip, shoulder)
        const [x, y, z] = handAt(1)
        mark.level([[-x, y + 7.4, z], [x, y + 7.4, z]], 'Stop here')
      }
    },
    {
      name: 'Lower', cue: 'Lower slowly back to shoulder height.', at: 1.5, view: [-.55, .32, 143, 10, 159],
      marks({ mark }) { mark.path(handAt, 'Weight path') }
    }
  ]
}
