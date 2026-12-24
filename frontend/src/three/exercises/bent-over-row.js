import { BODY, hipsOver, mix, onTrunk, smooth } from '../kit/solve.js'

// Barbell bent over row. Works the whole back evenly and loads the low back (PMID 19197209). Lean of
// about 45° and the bar to the bottom of the chest: University of Sussex coaching sheet. How the work
// is shared along the way is from leverage; no study was found that splits it up.
const GRIP = 31, TILT = 52, STANCE = 17
const HIPS = hipsOver(3, 36, STANCE)
// Full reach with the blades apart. The kit shifts each shoulder
// inwards by .23 cm per cm of retraction. Allow for the wider grip.
const REACH = -2
const shoulder = onTrunk(HIPS, TILT, BODY.spine, -REACH)
const drop = Math.sqrt(BODY.arm ** 2 - (GRIP - BODY.shoulder + .23 * REACH) ** 2)
const LOW = [0, shoulder[1] - drop, shoulder[2]]
// Shaft centre at the lower edge of the chest, including the bar radius.
const HIGH = onTrunk(HIPS, TILT, 30, 14.32)

function barAt(d, x = 0) {
  // Ease off full extension so the elbows start without a snap.
  const pull = d * d * (2 - d)
  return [x, mix(LOW[1], HIGH[1], pull), mix(LOW[2], HIGH[2], smooth(.08, 1, d))]
}

export default {
  id: '0027',
  tempo: [1, .25, 1.5, .3],
  view: [.86, .14, 176, 12, 70],
  clear: 'both',
  gear: kit => ({ bar: kit.barbell({ plates: [10] }) }),
  pose(d, { gear }) {
    const [, y, z] = barAt(d)
    // Set the shoulders down first, finish drawing the blades together at contact.
    const set = smooth(0, .28, d)
    const squeeze = smooth(.22, 1, d)
    gear.bar.position.set(0, y, z)
    return {
      hips: HIPS, tilt: TILT, head: -10 - 3 * smooth(0, .4, d),
      shoulders: [-1.2 * set, REACH + 1.9 * set + 4.1 * squeeze],
      feet: { x: STANCE, z: 0, turn: 10 }, knees: [.3, 0, 1],
      hands: { at: [GRIP, y, z], palm: [0, 0, -1], bar: [1, 0, 0] },
      elbows: [.54 + .05 * d, 1.2 * d, -1]
    }
  },
  muscles: [
    { key: 'upperBack', name: 'Upper back', work: [[0, .35], [.5, .7], [1, 1], [1.5, .6], [2, .35]] },
    { key: 'lats', name: 'Lats', work: [[0, .35], [.45, .9], [1, .85], [1.5, .55], [2, .35]] },
    { key: 'biceps', name: 'Biceps', work: [[0, .2], [.6, .7], [1, .65], [1.5, .45], [2, .2]] }
  ],
  also: [
    { key: 'rearDelts', work: [[0, .2], [1, .8], [2, .2]] },
    { key: 'lowerBack', work: [[0, .6], [1, .65], [2, .6]] },
    { key: 'hamstrings', work: [[0, .35], [1, .35], [2, .35]] }
  ],
  steps: [
    {
      name: 'Hinge', cue: 'Lean forward with a flat back.', at: 0, view: [1.54, .025, 158, 0, 71],
      marks({ mark, joints: { hips, neck } }) {
        mark.angle([0, hips.y, hips.z + 50], hips, neck, 'Back', '30–45°')
      }
    },
    {
      name: 'Pull', cue: 'Pull your elbows up and back.', at: .5, view: [1.84, .08, 113, 1, 94],
      marks({ mark, joints }) {
        mark.path(d => barAt(d, 52), 'Bar path')
        mark.dot(joints.elbow)
      }
    },
    {
      name: 'Squeeze', cue: 'Bar to your lower chest. Squeeze your shoulder blades.', at: 1, view: [3.14, .92, 111, 4, 108],
      marks({ mark }) { mark.line([-9, -4.5, 0, 4.5, 9].map(x => onTrunk(HIPS, TILT, 39, -13, x)), 'Squeeze') }
    },
    {
      name: 'Lower', cue: 'Lower slowly until your arms are straight.', at: 1.5, view: [1.12, .14, 119, 12, 91],
      marks({ mark }) { mark.path(d => barAt(d), 'Bar path') }
    }
  ]
}
