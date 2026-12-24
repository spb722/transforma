import { describe, it, expect } from 'vitest'
import { createLesson, watch, level } from './timing.js'

const views = [[-1, .1, 200, 0, 80], [0, 1, 200, 0, 80], [1, 0, 200, 0, 80], [1, .2, 150, 0, 80]]
const steps = [.5, 1, 1.5, 2].map((at, i) => ({ at, view: views[i] }))
const play = (lesson, still) => Array.from({ length: Math.floor(lesson.length * 60) }, (_, i) => lesson.sample(i / 60, still))
const turnBetween = (a, b) => Math.min(Math.abs(a - b), 2 - Math.abs(a - b))   // u = 2 is u = 0

describe('the slow lesson', () => {
  const lesson = createLesson(steps), frames = play(lesson)
  it('shows the four steps in order, once each', () => {
    expect(frames.map(f => f.step).filter((s, i, all) => s !== all[i - 1])).toEqual([1, 2, 3, 4])
  })
  it('holds still at the place each step asks for', () => {
    for (const [i, step] of steps.entries()) {
      const held = frames.filter(f => f.step === i + 1 && f.since > 0)
      expect(held.length).toBeGreaterThan(60)
      for (const f of held) expect(f.u).toBeCloseTo(step.at % 2, 6)
    }
  })
  it('jumps to that place when a step is tapped', () => {
    lesson.stops.forEach((t, i) => {
      expect(lesson.sample(t).step).toBe(i + 1)
      expect(lesson.sample(t).u).toBeCloseTo(steps[i].at % 2, 6)
      expect(lesson.sample(t).camera).toEqual(views[i])
    })
  })
  it('never makes the lift or the camera jump, also not when it starts over', () => {
    frames.forEach((f, i) => {
      const next = frames[(i + 1) % frames.length]
      expect(turnBetween(f.u, next.u)).toBeLessThan(.03)
      expect(Math.abs(f.camera[0] - next.camera[0])).toBeLessThan(.06)
    })
  })
  it('only cuts between views for people who asked for less motion', () => {
    expect(new Set(play(lesson, true).map(f => f.camera.join())).size).toBe(4)
  })
  it('can start by explaining the start position', () => {
    const first = createLesson([0, .5, 1, 2].map((at, i) => ({ at, view: views[i] })))
    expect(first.sample(first.stops[0]).u).toBe(0)
    expect(play(first).every((f, i, all) => turnBetween(f.u, all[(i + 1) % all.length].u) < .03)).toBe(true)
  })
})

describe('normal speed', () => {
  it('goes out, holds, comes back and rests for as long as asked', () => {
    const tempo = [2, .5, 1, .5]
    expect([0, 1, 2, 2.4, 3, 3.5, 3.9].map(t => +watch(t, tempo).toFixed(3))).toEqual([0, .5, 1, 1, 1.5, 2, 2])
  })
})

describe('how hard a muscle works', () => {
  const keys = [[0, .2], [1, 1], [2, .2]]
  it('hits every value it is given and stays between them', () => {
    for (const [u, value] of keys) expect(level(keys, u)).toBeCloseTo(value, 9)
    for (let u = 0; u <= 2; u += .05) expect(level(keys, u)).toBeGreaterThan(.2 - 1e-9)
  })
})
