import { BODY, cos, hipsOver, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Dumbbell lateral raise. The side of the shoulder leads (PMC7503819); the trapezius joins in more the
// higher the arm goes (PMID 3717317).
const stance = 14, bend = 17
const upper = BODY.upperArm, forearm = BODY.arm - upper
const reach = Math.sqrt(upper ** 2 + forearm ** 2 + 2 * upper * forearm * cos(bend))

function lateral(d) {
  const brace = smooth(0, .21, d), rotate = smooth(.18, 1, d)
  const hips = hipsOver(6 + .4 * brace, 4 + 1.6 * rotate, stance)
  const tilt = 3 + .8 * brace - .7 * rotate
  const raise = -.5 - .6 * brace + 2.5 * rotate
  const back = .6 + .55 * brace - 1.3 * rotate

  // Swing a fixed shoulder-to-grip radius a little forward of the body.
  const plane = mix(22, 25, rotate)
  const angle = mix(9, 90, d * (.91 + .09 * d))
  const out = reach * sin(angle), up = -reach * cos(angle)
  const front = out * sin(plane)
  // Account for the rig's small automatic shoulder rise near horizontal.
  const height = up * cos(tilt) + front * sin(tilt)
  let lift = 0
  for (let i = 0; i < 3; i++) lift = smooth(-7, 54, height + 4.1 * lift)
  const [x, y, z] = onTrunk(hips, tilt, BODY.spine + raise + 4.1 * lift,
    1.3 * lift - back, BODY.shoulder - 2.8 * lift - .23 * back)

  // Elbow leads the arc, then settles level. Turn the handles with the
  // forearms, from palms facing the thighs to palms facing the floor.
  const lead = .6 - .55 * rotate
  const yaw = (plane + bend / 2) * d * (2 - d)
  const pitch = (bend / 2) * cos(angle)
  return {
    hips, tilt, head: 2 - tilt - 1.5 * brace, shoulders: [raise, back],
    feet: { x: stance, z: 0, turn: 10 },
    hands: {
      at: [x + out * cos(plane), y + up, z + front],
      palm: [-cos(angle), -sin(angle), 0],
      bar: [-sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)]
    },
    elbows: [sin(plane) + lead * cos(angle) * cos(plane), lead * sin(angle),
      -cos(plane) + lead * cos(angle) * sin(plane)]
  }
}
const handAt = d => lateral(d).hands.at

export default {
  id: '0334',
  tempo: [1.2, .25, 1.8, .3],
  view: [.42, .095, 211, 11, 91],
  gear: kit => ({ left: kit.dumbbell({ kg: 8 }), right: kit.dumbbell({ kg: 8 }) }),
  pose(d, { gear }) {
    const pose = lateral(d)
    const { at: [x, y, z], bar } = pose.hands
    gear.left.position.set(x, y, z)
    gear.right.position.set(-x, y, z)
    const yaw = Math.atan2(-bar[2], bar[0]), pitch = Math.asin(bar[1])
    gear.left.rotation.set(0, yaw, pitch, 'YZX')
    gear.right.rotation.set(0, -yaw, -pitch, 'YZX')
    return pose
  },
  muscles: [
    { key: 'sideDelts', name: 'Side shoulders', work: [[0, .15], [.5, .7], [1, 1], [1.5, .6], [2, .15]] },
    { key: 'frontDelts', name: 'Front shoulders', work: [[0, .1], [.5, .4], [1, .55], [1.5, .35], [2, .1]] },
    { key: 'traps', name: 'Traps', work: [[0, .15], [.5, .4], [1, .75], [1.5, .4], [2, .15]] }
  ],
  also: [{ key: 'forearms', work: [[0, .3], [1, .35], [2, .3]] }],
  steps: [
    {
      name: 'Set up', cue: 'Weights at your sides, elbows slightly bent.', at: 0, view: [.52, .07, 132, 5, 122],
      marks({ mark, joints: { shoulder, elbow, wrist } }) { mark.angle(shoulder, elbow, wrist, 'Elbow') }
    },
    {
      name: 'Raise', cue: 'Lift out to the sides. Lead with your elbows.', at: .5, view: [0, .12, 186, 9, 125],
      marks({ mark, joints: { elbow } }) {
        mark.path(handAt, 'Weight path')
        mark.dot(elbow, 'Elbow')
      }
    },
    {
      name: 'Top', cue: 'Stop at shoulder height.', at: 1, view: [0, 0, 200, 4, 92],
      marks({ mark }) {
        const [x, y, z] = handAt(1)
        mark.level([[-x, y, z], [x, y, z]], 'Shoulder height')
      }
    },
    {
      name: 'Lower', cue: 'Lower slowly and stay in control.', at: 1.5, view: [-.69, .35, 181, 20, 124],
      marks({ mark }) { mark.path(handAt, 'Weight path') }
    }
  ]
}
