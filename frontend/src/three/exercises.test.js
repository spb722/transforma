import { describe, it, expect } from 'vitest'
import { Group, OrthographicCamera, Scene, Vector3 } from 'three'
import { createLift } from './kit/lift.js'
import { level } from './kit/timing.js'
import { LIFTS } from '../lib/lifts3d.js'
import { EXIDX } from '../lib/exercises.js'

// Checks every exercise the same way, so a new one is covered as soon as it is listed.
const all = await Promise.all(Object.entries(LIFTS).map(async ([id, load]) => [EXIDX[id]?.n, id, (await load()).exercise]))
const MOMENTS = 81
const MUSCLES = ['chest', 'frontDelts', 'sideDelts', 'rearDelts', 'traps', 'upperBack', 'lats', 'lowerBack', 'abs',
  'biceps', 'triceps', 'forearms', 'glutes', 'quads', 'hamstrings', 'calves']

describe.each(all)('%s: what it teaches', (name, id, exercise) => {
  it('belongs to a real exercise', () => {
    expect(name).toBeTruthy()
    expect(exercise.id).toBe(id)
  })
  it('has four steps in lift order, each with a short cue and a view', () => {
    expect(exercise.steps).toHaveLength(4)
    exercise.steps.forEach((step, i) => {
      if (i) expect(step.at).toBeGreaterThan(exercise.steps[i - 1].at)
      expect(step.at).toBeGreaterThanOrEqual(0)
      expect(step.at).toBeLessThanOrEqual(2)
      expect(step.cue.split(/\s+/).length, step.cue).toBeLessThanOrEqual(9)
      expect(step.cue).toMatch(/\.$/)
      expect(step.view).toHaveLength(5)
      expect(step.marks).toBeTypeOf('function')
    })
  })
  it('stops at the far end once, so people see how far to go', () => {
    expect(exercise.steps.filter(s => s.at === 1)).toHaveLength(1)
  })
  it('shows three muscles, whose work has no jump where the lift starts over', () => {
    expect(exercise.muscles).toHaveLength(3)
    for (const { key, work } of [...exercise.muscles, ...exercise.also ?? []]) {
      if (id !== '0025') expect(MUSCLES).toContain(key)
      expect(work[0][0]).toBe(0)
      expect(work.at(-1)[0]).toBe(2)
      expect(Math.abs(work[0][1] - work.at(-1)[1])).toBeLessThan(.06)
      for (let u = 0; u <= 2; u += .05) {
        expect(level(work, u)).toBeGreaterThanOrEqual(0)
        expect(level(work, u)).toBeLessThanOrEqual(1)
      }
    }
  })
})

// The bench press has its own body, which needs a browser.
describe.each(all.filter(([, id]) => id !== '0025'))('%s: how it moves', (name, id, exercise) => {
  const stage = { scene: new Scene(), camera: new OrthographicCamera() }
  const lift = createLift(exercise, stage), { joints } = lift.body
  const frames = Array.from({ length: MOMENTS }, (_, i) => {
    lift.pose(i / (MOMENTS - 1))
    const copy = side => Object.fromEntries(['hip', 'knee', 'ankle', 'toe', 'shoulder', 'elbow', 'wrist', 'grip'].map(k => [k, side[k].clone()]))
    return { ...copy(joints), right: copy(joints.right), hips: joints.hips.clone(), head: joints.head.clone(), check: lift.body.check() }
  })
  const bend = (a, b, c) => a.clone().sub(b).angleTo(c.clone().sub(b)) * 180 / Math.PI

  it('hands and feet reach where they are sent, and bones keep their length', () => {
    for (const { check } of frames) {
      expect(check.handError).toBeLessThan(.3)
      expect(check.footError).toBeLessThan(.3)
      expect(check.boneError).toBeLessThan(.01)
    }
  })
  it('moves smoothly', () => {
    frames.slice(1).forEach((f, i) => {
      for (const k of ['hips', 'head', 'knee', 'elbow', 'grip', 'shoulder']) expect(f[k].distanceTo(frames[i][k]), k).toBeLessThan(4)
    })
  })
  it('stands still where it should: nothing slides over the floor', () => {
    if (id === '0652') return   // hangs from a bar
    for (const f of frames) expect(f.ankle.distanceTo(frames[0].ankle)).toBeLessThan(.2)
  })
  it('knees and elbows bend the way they can', () => {
    for (const f of frames) {
      expect(bend(f.hip, f.knee, f.ankle)).toBeGreaterThan(35)
      expect(bend(f.shoulder, f.elbow, f.wrist)).toBeGreaterThan(25)
    }
  })
  it('both sides mirror each other', () => {
    for (const f of frames) for (const k of ['knee', 'ankle', 'elbow', 'grip']) {
      expect(new Vector3(-f[k].x, f[k].y, f[k].z).distanceTo(f.right[k]), k).toBeLessThan(.1)
    }
  })
  it('stays above the floor and light enough for a phone', () => {
    for (const f of frames) for (const k of ['knee', 'ankle', 'elbow', 'grip', 'hips']) expect(f[k].y).toBeGreaterThan(-.01)
    let triangles = 0
    stage.scene.traverse(o => { if (o.isMesh && !(o instanceof Group)) triangles += (o.geometry.index || o.geometry.attributes.position).count / 3 * (o.count ?? 1) })
    expect(triangles).toBeLessThan(170000)
  })
})
