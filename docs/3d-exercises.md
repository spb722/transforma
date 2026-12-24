# How to make an exercise in 3D

Read this before adding or changing a 3D exercise. It is written so that a person or an AI model
can build one from it alone.

An exercise is **one small file** in `frontend/src/three/exercises/`. The lifter, the equipment,
the camera, the buttons and the Learn/Watch lesson already exist and are shared. You describe
where the body is, what to point out, and which muscles work. Nothing is downloaded as a model
file: everything is drawn by code, so an exercise costs a few KB.

## The parts

| File (`frontend/src/three/`) | What it does |
|---|---|
| `kit/body.js` | The lifter: one skin over movable bones, and a map of the muscles |
| `kit/gear.js` | Barbell, dumbbells, rack, pull-up bar, cable tower |
| `kit/stage.js` | Canvas, lights, floor, camera |
| `kit/solve.js` | Works out poses from the lifter's measurements, so you don't guess numbers |
| `kit/timing.js` | When the lesson moves, holds and turns the camera. Plain numbers |
| `kit/marks.js` | The coaching marks drawn on top: lines, angles, paths, labels |
| `kit/player.js` | Plays an exercise: Learn, Watch, pause, drag, zoom |
| `exercises/<name>.js` | **One exercise. Usually the only file you write** |
| `bench-press/` | The first one, with its own lying body. Do not copy it; use the kit |

`lib/lifts3d.js` lists which exercise id opens which file. `components/Lift3D.jsx` is the panel.

## Space and time

- Centimetres. `y` is up, the floor is `y = 0`. The lifter faces `+z`; their left side is `+x`.
- Both sides always mirror each other. You describe the **left** side (`x > 0`).
- One repetition is a number `u` from 0 to 2. `0` = start position, `1` = far end, `2` = back at the
  start. A squat goes down from 0 to 1 and up from 1 to 2. A curl goes up first.
- `d` is how far along the lift is, whichever way it moves: `d = u` going out, `d = 2 - u` coming back.

## An exercise file

```js
export default {
  id: '0043',                       // id in lib/exercises-data.js
  tempo: [1.8, 0.2, 1.2, 0.3],      // real speed in seconds: out, hold, back, rest
  view: [0.6, 0.25, 230, 0, 85],    // camera for Watch: turn, tilt, height shown, looks at z, y

  // Build the equipment once. Returned things are handed to pose() and marks().
  gear: kit => ({ bar: kit.barbell(), rack: kit.rack({ width: 110, height: 150 }) }),

  // Where everything is at d (0…1). Move the gear here too. Must be smooth, no steps or jumps.
  pose(d, { gear, back }) {
    gear.bar.position.set(0, 148 - 55 * d, -6)
    return { hips: [0, 95 - 50 * d, -28 * d], tilt: 40 * d, ... }
  },

  // Optional. From the side, weights near the camera turn see-through; 'both' clears the far one too.
  clear: 'both',

  // The three muscles shown, each with how hard it works over u. 0…1.
  muscles: [
    { key: 'quads', name: 'Quads', work: [[0, .35], [.6, .8], [1, 1], [1.5, .8], [2, .35]] },
    ...                             // exactly three: they get a bar in the panel
  ],
  also: [{ key: 'calves', work: [[0, .2], [1, .3], [2, .2]] }],   // optional: only turn red

  // Exactly four steps, in lift order. Each stops the slow lesson at `at` (a value of u).
  steps: [
    {
      name: 'Lower', cue: 'Sit back and down between your knees.', at: 0.5,
      view: [-1.3, 0.1, 200, 0, 80],
      marks({ mark, joints, gear, d, since }) {
        mark.angle(joints.hip, joints.knee, joints.ankle, 'Knee')
      }
    },
    ...
  ]
}
```

### `pose()` returns

| Field | Meaning |
|---|---|
| `hips: [0, y, z]` | Middle of the hip joints. Standing: `[0, 95, 0]` |
| `tilt` | Degrees the pelvis tips forward. 0 = upright, 90 = face down |
| `back` | Extra degrees the spine bends forward, spread from the low back to the neck. Keep it 0 for a flat back |
| `head` | Degrees the head nods forward, relative to the chest. Negative = looks up |
| `shoulders: [raise, back]` | Shoulder blades, in cm: up toward the ears, and back together |
| `feet: { x, z, turn, heel }` | Heel position on the floor, toes turned out in degrees, heel raised in degrees. `y` too when off the floor |
| `knees: [x, y, z]` | Direction the knees point |
| `hands: { at: [x, y, z], palm: [x, y, z], bar: [x, y, z], flat }` | Middle of the closed fist (= centre of the bar), the way the palm faces, and the direction of the thing it holds. `flat: true` = open hand on the floor |
| `elbows: [x, y, z]` | Direction the elbows point |

Arms and legs are solved from the hands and feet, so **a hand stays on the bar because you give both
the same position**. Bones never stretch: a hand that is too far away stops short, and the test fails.

### `marks()` tools

Text is written in English and translated by the kit. Points are `[x, y, z]` or a joint.

| Call | Draws |
|---|---|
| `mark.angle(a, corner, b, name, range?)` | An arc with the live angle, e.g. range `'45–70°'` |
| `mark.path(d => point, name)` | The route something takes, with an arrow the way it moves now |
| `mark.line([points], name?)` | A glowing line: a place to touch, a flat back |
| `mark.level([a, b], name)` | A stop line: how high or how low |
| `mark.plumb(a, b)` | A thin dashed helper line |
| `mark.stretch(muscle, name)` | Blue arrows along a muscle that is being stretched |
| `mark.dot(point, name)` | One point with a label |

`joints` has `hip, knee, ankle, toe, shoulder, elbow, wrist, grip` (left side), `hips, chest, neck,
head` (middle) and `right.*`. `body.along(muscle)` gives points on the skin along a muscle.

Muscle keys: `chest, frontDelts, sideDelts, rearDelts, traps, upperBack, lats, lowerBack, abs,
biceps, triceps, forearms, glutes, quads, hamstrings, calves`.

### Work the pose out, don't guess it

`kit/solve.js` knows the lifter's bone lengths. Start from what is fixed (feet, bar path, elbow) and
let it find the rest:

| Helper | Use it for | Example |
|---|---|---|
| `hipsOver(shin, thigh, stance)` | Hips above feet that stay on the floor | squat, row, every standing lift |
| `onTrunk(hips, tilt, up, front)` | A point that moves with the back | bar on the back, flat-back line |
| `leanFor(hips, up, front, z)` | How far to lean so the bar stays over the foot | squat |
| `hingeTo({ bar, grip, shoulderZ, shin })` | Hips and trunk when the arms hang straight to the bar | deadlifts |
| `heelFor(ankle, raised)` | A foot on its toes, or hanging | push-up, pull-up |

For an arm that turns around a still elbow, swing the hand on a circle: see `barbell-curl.js`.

## Rules for the coaching

1. **Teach four things**: how to start or move, where it goes, how far, and what to feel or avoid.
2. Cues: at most 9 words, words a 12-year-old knows, one idea each. Say what to do, not what not to do.
3. Two marks per step at most, and only what the cue talks about.
4. Point the camera so that the thing you teach is seen flat: angles from the side they bend in,
   width from the front. No equipment may hide it.
5. The red is a **teaching guide, not a measurement**. Never print a percentage. Base it on studies or
   coaching texts, and write the source as a comment in the file.
6. Never claim that a stretch means more growth, that one exercise is "best", or that a position is safe
   for everybody.
7. A range is a range ("45–70°"), because bodies differ.

## Rules for the look

- A grey sculpted figure, dark equipment, white background, red only for working muscles.
- The lifter and what they hold fill about 85% of the `view` picture at the largest moment, and never leave it.
- Step pictures go closer, but keep the head in, unless the step is about one body part (knees over toes).
- A lift has an order: what starts, what finishes. Let the brace, the shoulder blades, the head and the
  elbows move a little too. A body that slides in a straight line looks like a robot.
- The lift must look like a careful person doing it: weight over the middle of the foot, bar path
  nearly straight up and down, no part of the body passing through another or through equipment.
- Speed: under 170,000 triangles in the scene, ready within half a second on a laptop.

## Steps

1. Read the exercise's text in `lib/exercises-data.js`. The 3D must show **that** exercise.
2. Write the file. Start with `pose()` at `d = 0`, then `d = 1`, then in between.
3. Add the id to `lib/lifts3d.js`.
4. Take pictures and **look at them**, from the side, front and back (see below). Fix the worst thing.
   Repeat until nothing is wrong. The good ones took 9 to 13 rounds; the first version made in 2 rounds
   was sent back.
5. `npx vitest run src/three` checks every exercise at 81 moments: hands on the bar, feet still, bones
   the same length, no jumps, the four steps, the cue lengths.
6. Add the new words to all files in `src/locales/`, then `node scripts/check-locales.mjs`. Reuse words
   the app already has, but look at what they mean there: `Start` is "begin a workout", so use `Set up`.
   Add the exercise's name to `LIFTS` in `e2e/07-lift-3d.mjs`, which opens every step on a small phone.
7. Look at the moments in between too (`u` = 0.15, 0.35, 0.6, 0.8). That is where a bar passes through a
   knee or a chin.
8. Ask a qualified trainer to check the form before users see it.

### Taking pictures

```
cd frontend
node scripts/shoot-3d.mjs shots.json out/
```

`shots.json` is a list of
`{ "name": "side-down", "lift": "0043", "u": 1, "view": [-1.57, 0, 220, 0, 85], "w": 640, "h": 640 }`.
Use `"step": 1…4` instead of `u` and `view` to see a step with its marks. The script needs the packages in `e2e/`.

## Mistakes we made, so you don't have to

| What went wrong | What fixed it |
|---|---|
| "Straighten your arms", next to a label that said 144° | Read every label against its cue. Hands close together bend the arm: move the elbow in and the hand further down |
| The lifter leaned forward while standing with the bar on the back | Let the legs lean a little, so the hips come under the bar |
| Hands stopped 1 cm short of the bar | Moving the shoulder blades moves the arm's start. Set `shoulders` to 0 when the arms hang straight |
| Helper muscles glowed as strongly as the main ones | Keep `also` muscles low (0.15 to 0.5). The panel's three bars are the message |
| Hips jumped just before standing straight | Stop a few mm before the legs are fully straight |
| The view from above showed the lifter upside down | Turn that camera by `Math.PI`, so the head is at the top |
| The chin only just reached the pull-up bar | Judge the end position from the camera of that step, not from numbers |

## Sources for the red and the cues

The red is built from these plus leverage (a muscle works harder when the weight is further from the
joint it moves). Where a file says so, no study was found and it is leverage only.

- Bench press: [PMC12372072](https://pmc.ncbi.nlm.nih.gov/articles/PMC12372072/), [PMID 40269203](https://pubmed.ncbi.nlm.nih.gov/40269203/)
- Squat: [PMC4967668](https://pmc.ncbi.nlm.nih.gov/articles/PMC4967668/), [PMC5435978](https://pmc.ncbi.nlm.nih.gov/articles/PMC5435978/)
- Deadlifts: [PMC7046193](https://pmc.ncbi.nlm.nih.gov/articles/PMC7046193/)
- Row: [PMID 19197209](https://pubmed.ncbi.nlm.nih.gov/19197209/), [University of Sussex](https://www.sussex.ac.uk/sport/documents/bent-over-barbell-row.pdf)
- Overhead press: [PMID 23096062](https://pubmed.ncbi.nlm.nih.gov/23096062/)
- Curl: [PMC6047503](https://pmc.ncbi.nlm.nih.gov/articles/PMC6047503/)
- Lateral raise: [PMC7503819](https://pmc.ncbi.nlm.nih.gov/articles/PMC7503819/), [PMID 3717317](https://pubmed.ncbi.nlm.nih.gov/3717317/)
- Pull-up: [PMID 21068680](https://pubmed.ncbi.nlm.nih.gov/21068680/)
- Push-up: [PMC4732391](https://pmc.ncbi.nlm.nih.gov/articles/PMC4732391/), [NASM](https://www.nasm.org/resource-center/exercise-library/push-up)
- Triceps pushdown: leverage only
