import { BODY, cos, leanFor, mix, onTrunk, sin, smooth } from '../kit/solve.js'

// Barbell full squat. Front thighs and glutes work hard near the bottom and on the way up, the
// hamstrings stay modest (PMC4967668, PMC5435978). Studies disagree on how much depth changes the
// glutes, so nothing is claimed about that.
const STANCE = 18, TURN = 18, GRIP = 34
const MIDFOOT = 6, UP = 50, BACK = -14.15

function shape(d) {
  // Let the knees travel early, then sit between them. Work back from
  // the planted ankles, allowing for the sideways reach of BOTH bones.
  const brace = smooth(0, .18, d)
  // The knees unlock first. The hips catch up as the brace settles.
  const sit = d * (1.2 - .2 * d - .75 * (1 - d) ** 6)
  const shin = mix(9, 35, d * (1.65 - .65 * d))
  const thigh = mix(-6, 91, sit)
  const track = STANCE + BODY.shin * sin(shin) * sin(TURN)
  const x = mix((STANCE + BODY.hip) / 2, track, smooth(-.08, .65, d))
  const lower = Math.sqrt(BODY.shin ** 2 - (x - STANCE) ** 2)
  const upper = Math.sqrt(BODY.thigh ** 2 - (x - BODY.hip) ** 2)
  const y = BODY.ankle + lower * cos(shin), z = lower * sin(shin)
  const hips = [0, y + upper * cos(thigh), z - upper * sin(thigh)]
  const knees = [x - BODY.hip, y - hips[1], z - hips[2]]
  const tilt = leanFor(hips, UP, BACK, MIDFOOT)
  return { hips, knees, tilt, brace, bar: onTrunk(hips, tilt, UP, BACK) }
}
const barAt = d => shape(d).bar

export default {
  id: '0043',
  tempo: [1.8, .15, 1.3, .4],
  view: [.71, .18, 209, MIDFOOT, 86],
  clear: 'both',
  gear: kit => ({ bar: kit.barbell({ plates: [20] }) }),
  pose(d, { gear }) {
    const { hips, knees, tilt, brace, bar } = shape(d)
    gear.bar.position.set(...bar)
    return {
      hips, knees, tilt, head: -tilt * .68 - 2 * brace,
      shoulders: [1.6 - .6 * brace, 2.4 + brace],
      feet: { x: STANCE, z: 0, turn: TURN },
      hands: { at: [GRIP, bar[1], bar[2]], palm: [0, 0, 1], bar: [1, 0, 0] },
      elbows: [.25, -1, -.29 - .09 * d]
    }
  },
  muscles: [
    { key: 'quads', name: 'Quads', work: [[0, .25], [.5, .7], [1, .95], [1.5, .9], [2, .25]] },
    { key: 'glutes', name: 'Glutes', work: [[0, .2], [.5, .4], [1, .7], [1.4, 1], [1.8, .7], [2, .2]] },
    { key: 'hamstrings', name: 'Hamstrings', work: [[0, .15], [1, .3], [1.5, .4], [2, .15]] }
  ],
  also: [{ key: 'lowerBack', work: [[0, .2], [1, .55], [2, .2]] }, { key: 'calves', work: [[0, .15], [1, .3], [2, .15]] }],
  steps: [
    {
      name: 'Set up', cue: 'Rest the bar on your upper back.', at: 0, view: [2.73, .35, 101, 10, 137],
      marks({ mark, gear }) {
        const { y, z } = gear.bar.position
        mark.line([-15, -7.5, 0, 7.5, 15].map(x => [x, y, z]), 'Upper back')
      }
    },
    {
      name: 'Lower', cue: 'Sit down. Knees follow your toes.', at: .5, view: [0, .37, 96, 6, 39],
      marks({ mark, joints: { knee, toe, right } }) {
        const tip = p => [p.x, p.y + 4, p.z]
        mark.line([knee, tip(toe)], 'Knees over toes')
        mark.line([right.knee, tip(right.toe)])
      }
    },
    {
      name: 'Bottom', cue: 'Thighs level with the floor, heels down.', at: 1, view: [1.59, .02, 125, 4, 56],
      marks({ mark, joints: { hip, knee } }) { mark.level([[hip.x, knee.y, hip.z - 12], [hip.x, knee.y, knee.z + 8]], 'Stop here') }
    },
    {
      name: 'Stand up', cue: 'Push the floor away and stand tall.', at: 1.5, view: [1.81, .14, 169, MIDFOOT, 76],
      marks({ mark }) { mark.path(barAt, 'Bar path') }
    }
  ]
}
