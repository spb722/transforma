import { Vector3 } from 'three'
import { createBody } from './body.js'
import { createGear } from './gear.js'

// Turns an exercise file into something the player can move: the shared lifter, this exercise's
// equipment, and the pose for every moment. See docs/3d-exercises.md.
export function createLift(exercise, stage) {
  const body = createBody()
  stage.scene.add(body.group)
  const gear = exercise.gear?.(createGear(stage.scene)) ?? {}
  const { joints } = body
  // Where the lifter is on screen, so that words can stay off them.
  const limbs = [['shoulder', 'elbow'], ['elbow', 'grip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'toe']]
  const trunk = [['neck', 'chest'], ['chest', 'hips']]
  const mirrored = points => points.map(p => new Vector3(-p.x, p.y, p.z))
  let d = 0, back = false

  // What stands on the floor darkens it: feet and hands up close, the whole body faintly and wide.
  const under = stage.footprint && [
    ...[joints, joints.right].flatMap(side => [
      { at: () => [side.ankle.x, side.ankle.y - 8, side.ankle.z + 6], patch: stage.footprint(0, 0, 34, 58, .6), dark: .6 },
      { at: () => [side.grip.x, side.grip.y, side.grip.z], patch: stage.footprint(0, 0, 26, 30, .4), dark: .4 }
    ]),
    { at: () => [0, Math.min(joints.hips.y, joints.chest.y) * .25, (joints.hips.z + joints.chest.z) / 2], patch: stage.footprint(0, 0, 150, 130, .26), dark: .26 }
  ]
  const ground = () => under?.forEach(({ at, patch, dark }) => {
    const [x, y, z] = at()
    patch.position.x = x
    patch.position.z = z
    patch.material.opacity = dark * Math.max(0, 1 - Math.max(0, y) / 30)
    patch.visible = patch.material.opacity > .01
  })

  return {
    pose(u) {
      back = u > 1
      d = back ? 2 - u : u
      body.pose(exercise.pose(d, { gear, back }))
      ground()
    },
    paint: levels => body.paint(levels),
    // Weights in front of the camera turn see-through: `x` goes from -1 (seen from the lifter's
    // right) to 1 (from their left). The far side stays solid unless the exercise says `clear: 'both'`.
    fade(x) {
      const amount = Math.max(0, Math.min(1, (Math.abs(x) - .64) / .28)), near = Math.sign(x)
      for (const thing of Object.values(gear)) {
        if (!thing.fade) continue
        if (!near || exercise.clear === 'both') thing.fade(amount)
        else { thing.fade(0, -near); thing.fade(amount, near) }
      }
    },
    context: () => ({
      d, back, gear, body, joints,
      sides(muscle) {
        const left = body.along(muscle), side = stage.camera.position.x
        return Math.abs(side) > 230 ? [side > 0 ? left : mirrored(left)] : [left, mirrored(left)]
      }
    }),
    outline() {
      const out = [{ at: joints.head, r: 11, head: true }]
      const along = (a, b, r) => { for (let i = 0; i <= 4; i++) out.push({ at: a.clone().lerp(b, i / 4), r }) }
      for (const [a, b] of trunk) along(joints[a], joints[b], 14)
      for (const side of [joints, joints.right]) for (const [a, b] of limbs) along(side[a], side[b], 6)
      return out
    },
    body, gear
  }
}
