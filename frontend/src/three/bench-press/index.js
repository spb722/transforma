import { Vector3 } from 'three'
import { createModel } from './model.js'
import { ease } from '../kit/timing.js'
import { play } from '../kit/player.js'

// Barbell bench press. Older than the kit: it brings its own lying body, bench and bar.
//
// How hard the muscles work follows what the studies agree on: the triceps do little off the chest
// and most near lockout (PMC12372072, PMID 40269203), and the chest stays busy all the way up
// (PMID 2779404). Touch point: strongerbyscience.com/how-to-bench. Elbows: PMID 38974522.
export const exercise = {
  id: '0025',
  tempo: [1.6, 0, 1.1, 0],
  view: [.62, .732, 232, 24, 55],
  muscles: [
    { key: 'chest', name: 'Chest', work: [[0, .55], [.2, .59], [.53, .79], [.8, .93], [1, 1], [1.24, .99], [1.5, .95], [1.84, .63], [2, .55]] },
    { key: 'shoulders', name: 'Front shoulders', work: [[0, .38], [.2, .49], [.53, .53], [.8, .59], [1, .91], [1.24, .9], [1.5, .86], [1.84, .45], [2, .38]] },
    { key: 'triceps', name: 'Triceps', work: [[0, 1], [.2, .58], [.53, .5], [.8, .46], [1, .21], [1.24, .51], [1.5, .69], [1.84, .97], [2, 1]] }
  ],
  steps: [
    {
      name: 'Lower', cue: 'Lower with elbows about 60° out.', at: .53, view: [0, 1.31, 123, 9, 62],
      marks({ mark, shoulder, elbow, skin }) {
        mark.angle([shoulder.x, shoulder.y, shoulder.z + 30], shoulder, elbow, '', '45–70°')
        mark.line(skin(15, 13), 'Lower chest')
      }
    },
    {
      name: 'Touch', cue: 'Touch your lower chest gently.', at: 1, hold: 2.4, view: [0, 1.02, 103, 6, 64],
      marks({ mark, skin }) {
        mark.line(skin(15, 13), 'Lower chest')
        const rows = [7.2, 3].map(z => skin(z, 14)), half = row => row.length >> 1
        mark.stretch(rows.flatMap(row => [row.slice(half(row) + 1), row.slice(0, half(row))]), 'Chest stretch')
      }
    },
    {
      name: 'Press', cue: 'Push up and back toward your shoulders.', at: 1.5, view: [-1.27, .21, 144, 16, 82],
      marks({ mark, bar }) { mark.path(bar, 'Bar path') }
    },
    {
      name: 'Lock out', cue: 'Straighten your arms above your shoulders.', at: 2, view: [-1.36, .12, 144, 16, 82],
      marks({ mark, shoulder, bar }) {
        const top = bar(0), x = -shoulder.x
        mark.plumb([x, top.y, 0], [x, shoulder.y, 0])
        mark.level([[x, top.y, 13], [x, top.y, -13]], 'Stop here')
        mark.dot([x, shoulder.y, 0], 'Shoulder')
      }
    }
  ]
}

function createLift(stage) {
  const model = createModel(stage), { bar, arms, body, chest } = model
  const fadePlates = platesOf(bar)
  let d = 0, back = false
  // The skin over the breastbone, sampled across the chest at a distance z from the shoulders.
  // Remembers its neighbours, so it does not matter where the skin's own points are.
  const rows = new Map()
  function skin(z, span) {
    if (!rows.has(z)) rows.set(z, Array.from({ length: 61 }, (_, i) => {
      const x = (i - 30) * .5, near = []
      let total = 0
      for (const p of chest) {
        const r2 = (x - p.x) ** 2 + (z - p.z) ** 2
        if (r2 > 4) continue
        const weight = 1 / (.1 + r2) ** 2
        total += weight
        near.push({ k: p.id * 3 + 1, weight })
      }
      return { x, total, near }
    }))
    return rows.get(z).filter(p => p.total && Math.abs(p.x) <= span)
      .map(({ x, total, near }) => [x, near.reduce((sum, { k, weight }) => sum + weight * body.p[k], 0) / total + .3, z])
  }
  const barAt = d => { const p = model.barPoint(d); return new Vector3(-11, p.y, p.z) }
  return {
    pose(u) {
      back = u > 1
      d = back ? 2 - u : u
      model.pose(d)
    },
    paint: l => model.applyMuscleLevels(l.chest, l.shoulders, l.triceps),
    fade: fadePlates,
    context: () => ({ d, back, skin, bar: barAt, shoulder: arms[1].shoulder, elbow: arms[1].elbow }),
    outline() {
      const out = [[0, 55, -20], [0, 55, -30]].map(at => ({ at, r: 8, head: true }))
      for (let z = -4; z <= 64; z += 8) for (const x of [-10, 0, 10]) out.push({ at: [x, 55, z], r: 8 })
      for (const { shoulder, elbow, wrist } of arms) for (const k of [.2, .4, .6, .8, 1]) out.push({ at: shoulder.clone().lerp(elbow, k), r: 6 }, { at: elbow.clone().lerp(wrist, k * 1.2), r: 5 })
      return out
    }
  }
}

// The weight plates on each side, ready to turn see-through.
function platesOf(bar) {
  const sides = bar.children.filter(o => o.isGroup).map(group => {
    const parts = []
    group.traverse(o => {
      if (!o.isMesh) return
      const ghost = o.material.clone()
      ghost.transparent = true
      ghost.depthWrite = false
      parts.push({ o, solid: o.material, ghost })
    })
    return { side: Math.sign(Math.cos(group.rotation.y)), parts }
  })
  return x => {
    for (const { side, parts } of sides) {
      const strength = ease((x * side - .64) / .28)
      for (const { o, solid, ghost } of parts) {
        ghost.opacity = 1 - strength * .975
        o.material = strength ? ghost : solid
        o.castShadow = !strength
      }
    }
  }
}

export const mount = options => play(createLift, exercise, options)
