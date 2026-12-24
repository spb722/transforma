import { BODY, cos, hipsOver, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Cable triceps pushdown with a V bar. No study was found that follows the triceps through this lift.
// The levels are from leverage: the cable pulls hardest with the forearm level, and straightening
// fully is what the triceps do last.
const stance = 11, grip = 11, drop = 10
const forearm = BODY.arm - BODY.upperArm
const pulley = 46, height = 194

function press(d, tower) {
  const set = smooth(0, .22, d), finish = smooth(.7, 1, d)
  const hips = hipsOver(7 + .55 * set, 9 + .75 * set, stance)
  const tilt = 8.5 + .65 * set - .35 * finish
  const raise = -.5 - .7 * set - .35 * finish, back = .75 + .5 * set
  const [x, y, z] = onTrunk(hips, tilt, BODY.spine + raise, -back, BODY.shoulder - .23 * back)

  // Elbows tuck in as the two arms straighten towards the narrow V.
  const upper = 6.25 + .9 * set + 1.45 * smooth(.35, 1, d)
  const bend = mix(102, 3, d) + 3 * sin(360 * d)
  const dx = (grip - x) * BODY.upperArm / BODY.arm + 1.5 * sin(bend)
  const arm = Math.sqrt(BODY.upperArm ** 2 - dx ** 2)
  const reach = Math.sqrt(forearm ** 2 - (grip - x - dx) ** 2)
  const elbows = [dx, -arm * cos(upper), arm * sin(upper)]
  const a = upper + bend
  const at = [grip, y + elbows[1] - reach * cos(a), z + elbows[2] + reach * sin(a)]
  // The eye follows the line of pull. Both fists stay on the sloped rubber grips.
  const angle = Math.atan2(pulley - at[2], height - at[1])
  const c = Math.cos(angle), s = Math.sin(angle)
  if (tower) {
    tower.handle.rotation.x = angle
    tower.setHandle(0, at[1] + drop * c, at[2] + drop * s)
  }
  return {
    hips, tilt, head: -7 + 2 * smooth(.2, .9, d), shoulders: [raise, back],
    feet: { x: stance, z: 0, turn: 9 }, elbows,
    hands: { at, palm: [0, -sin(a), -cos(a)], bar: [grip, -6 * c, -6 * s] }
  }
}

const handAt = d => {
  const [x, y, z] = press(d).hands.at
  return [-x, y, z]
}

export default {
  id: '0241',
  tempo: [1, .3, 1.6, .3],
  view: [-1.27, .14, 218, 47, 98],
  gear: kit => ({ tower: kit.cable({ z: pulley, height }) }),
  pose(d, { gear }) { return press(d, gear.tower) },
  muscles: [
    { key: 'triceps', name: 'Triceps', work: [[0, .55], [.5, .95], [1, .95], [1.5, .6], [2, .55]] },
    { key: 'forearms', name: 'Forearms', work: [[0, .35], [.5, .45], [1, .45], [2, .35]] },
    { key: 'abs', name: 'Abs', work: [[0, .25], [.5, .35], [1, .3], [2, .25]] }
  ],
  also: [{ key: 'lats', work: [[0, .12], [1, .18], [2, .12]] }],
  steps: [
    {
      name: 'Set up', cue: 'Elbows at your sides, forearms about level.', at: 0, view: [-1.5, .04, 122, 8, 123],
      marks({ mark, joints: { right: { shoulder, elbow, wrist } } }) { mark.angle(shoulder, elbow, wrist, 'Elbow') }
    },
    {
      name: 'Push', cue: 'Push down. Keep your elbows still.', at: .5, view: [-1.47, .055, 122, 4, 118],
      marks({ mark, joints: { right: { elbow } } }) {
        mark.path(handAt, 'Hand path')
        mark.dot(elbow, 'Elbow stays here')
      }
    },
    {
      name: 'Lock out', cue: 'Straighten your arms and squeeze.', at: 1, view: [-2.14, .085, 118, 4, 119],
      marks({ mark, sides }) { mark.line(sides('triceps')[0], 'Triceps') }
    },
    {
      name: 'Return', cue: 'Let it rise slowly. Elbows stay still.', at: 1.5, view: [-1.19, .28, 122, 5, 118],
      marks({ mark }) { mark.path(handAt, 'Hand path') }
    }
  ]
}
