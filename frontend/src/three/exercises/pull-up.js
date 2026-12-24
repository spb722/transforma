import { BODY, cos, heelFor, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Pull-up. The lats work hardest of all; the lower trapezius starts the pull and the biceps and lats
// finish it (Youdas 2010, PMID 21068680).
const BAR = 225, GRIP = 29, LEAN = 3, SET = .6

// At full reach the kit shifts each shoulder in 2.8, up 4.1 and forward 1.3 cm.
// Leave a tiny elbow bend so the angle mark has a plane even at lockout.
const reach = Math.sqrt((BODY.arm - .0001) ** 2 - (GRIP - (BODY.shoulder - 2.8)) ** 2)
const [, hangY, hangZ] = onTrunk([0, BAR - reach, 0], -LEAN, SET - 4.1, -1.3)

export default {
  id: '0652',
  tempo: [1.4, .25, 1.9, .4],
  view: [2.63, .085, 275, 0, 124],
  gear(kit) {
    const bar = kit.pullupBar({ height: BAR, width: 132 })
    // Keep shadows on the steel frame. Skip the extra pass for its rubber trim and fittings.
    for (const part of bar.children) if (part.material?.metalness === 0) part.castShadow = false
    return { bar }
  },
  pose(d) {
    // Set the blades first. Take the slack out of the arms gradually as the ribs rise.
    const set = smooth(0, .24, d), finish = smooth(.73, 1, d)
    const pull = d * d * (2 - d) * mix(.55, 1, smooth(0, .4, d))
    const tilt = -LEAN - 10 * smooth(0, .74, d) + 3 * finish
    const raise = -SET - 2.4 * set + .6 * finish
    const squeeze = 1.2 * set + 2 * smooth(.24, 1, d)
    const y = mix(hangY, BAR - 10.5 + SET, pull) - (raise + SET)
    // Clear the nose, then draw the upper chest back toward the bar.
    const z = mix(hangZ, -14, smooth(0, .69, d)) + 3.5 * finish
    const hips = onTrunk([0, y, z], tilt, -BODY.spine)

    // Keep the feet just ahead of the hips with a little give at the knees.
    const legs = 4 + 3 * smooth(0, .6, d), length = BODY.thigh + BODY.shin - .22
    const heel = 32 + 6 * set
    const [fy, fz] = heelFor([hips[1] - length * cos(legs), hips[2] + length * sin(legs)], heel)
    return {
      hips, tilt, head: -4 + 10 * smooth(.36, 1, d), shoulders: [raise, squeeze],
      feet: { x: 7, y: fy, z: fz, heel }, knees: [0, 0, 1],
      hands: { at: [GRIP, BAR, 0], palm: [0, 0, 1], bar: [1, 0, 0] },
      elbows: [mix(.85, .24, pull), -1, mix(-.1, .34, pull)]
    }
  },
  muscles: [
    { key: 'lats', name: 'Lats', work: [[0, .4], [.5, .95], [.85, 1], [1, .9], [1.5, .7], [2, .4]] },
    { key: 'upperBack', name: 'Upper back', work: [[0, .35], [.25, .75], [1, .9], [1.5, .6], [2, .35]] },
    { key: 'biceps', name: 'Biceps', work: [[0, .3], [.5, .8], [.85, .95], [1, .85], [1.5, .6], [2, .3]] }
  ],
  also: [
    { key: 'rearDelts', work: [[0, .2], [1, .6], [2, .2]] },
    { key: 'forearms', work: [[0, .6], [1, .65], [2, .6]] },
    { key: 'abs', work: [[0, .25], [1, .35], [2, .25]] }
  ],
  steps: [
    {
      name: 'Hang', cue: 'Hang with straight arms, hands past your shoulders.', at: 0, move: 1.1, view: [Math.PI, .025, 153, 0, 163],
      marks({ mark }) { mark.stretch('lats', 'Back stretch') }
    },
    {
      name: 'Pull', cue: 'Pull your elbows down to your ribs.', at: .5, view: [Math.PI, .08, 120, -6, 181],
      marks({ mark, joints: { elbow, chest, right } }) {
        // The torso rises past the elbows. Show the tuck relative to the ribs.
        const tuck = (from, side) => Array.from({ length: 16 }, (_, i) => {
          const t = i / 15
          return [mix(from.x, side * 19, t * t), mix(from.y, chest.y - 8, t), mix(from.z, chest.z, t)]
        })
        mark.line(tuck(elbow, 1), 'Elbows to ribs')
        mark.line(tuck(right.elbow, -1))
      }
    },
    {
      name: 'Top', cue: 'Bring your chin over the bar.', at: 1, view: [.38, .01, 91, -6, 219],
      marks({ mark, d }) {
        // Let the bar itself lead the eye while the face is still crossing it.
        if (d > .96) mark.level([[-22, BAR, 0], [22, BAR, 0]], 'Chin over bar')
      }
    },
    {
      name: 'Lower', cue: 'Lower slowly until your arms are straight.', at: 2, view: [2.49, .14, 138, 0, 191], move: 3.2,
      marks({ mark, joints: { shoulder, elbow, wrist } }) {
        // A shorter radius keeps the arc beside the head at full extension.
        mark.angle(shoulder, elbow, elbow.clone().lerp(wrist, .72), 'Elbow')
      }
    }
  ]
}
