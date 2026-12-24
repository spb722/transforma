// Centimetres. Each batch is a rigid part with one draw per finish. Colour variations
// (rubber, paint, trim, inlays) live on the vertices so they don't split a batch.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const { PI, min, max } = Math
const sides = [-1, 1]
const black = 0x101319,
  rubber = 0x181c24,
  charcoal = 0x262b35,
  trim = 0x434954
const frame = 0x59616c,
  steel = 0x9da4ae,
  knurl = 0x868d94,
  ink = 0xbac0c9

// The same studio reflection as the bench press. The diamond pattern uses cylinder
// coordinates so it stays attached when the lifter turns a wrist.
function finish(key) {
  const metal = key !== rubber
  const m = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: key === steel ? 0.29 : key === frame ? 0.38 : key === knurl ? 0.5 : 0.68,
    metalness: metal ? (key === steel ? 0.55 : 0.4) : 0
  })
  if (key === steel) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 reflection = reflect(-geometryViewDir, normal) * mat3(viewMatrix);
        float band = abs(reflection.y - .46);
        outgoingLight += vec3(.79,.86,1.) * (.025 + .31*(1.-smoothstep(.09,.33,band)) + .15*pow(abs(reflection.y),9.));
        #include <opaque_fragment>`
      )
    }
  }
  if (key === knurl) {
    m.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec2 cut;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncut = uv;')
      shader.fragmentShader =
        'varying vec2 cut;\n' +
        shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
        float strength = 1. - smoothstep(1., 3., max(fwidth(cut.x), fwidth(cut.y)));
        diffuseColor.rgb *= .94 + .22 * strength * sin(cut.x + cut.y) * sin(cut.x - cut.y);`
        )
    }
  }
  return m
}

function group(parent, name) {
  const part = new T.Group()
  part.name = name
  parent.add(part)
  return part
}

function batch(parent) {
  const sets = new Map()
  function add(color, geo, x, y, z) {
    const key = color === steel || color === frame || color === knurl ? color : rubber
    if (!sets.has(key)) sets.set(key, [])
    const tint = new T.Color(color)
    const colors = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    geo.translate(x, y, z)
    sets.get(key).push(geo.index ? geo.toNonIndexed() : geo)
  }
  function box(color, x, y, z, w, h, d, r = 0, tilt = 0) {
    const geo = r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d)
    add(color, geo.rotateX(tilt), x, y, z)
  }
  function cylinder(color, x, y, z, r, length, axis = 'x', n = 24) {
    const geo = new T.CylinderGeometry(r, r, length, n)
    if (color === knurl) {
      const uv = geo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 56 * PI, uv.getY(i) * length * 20)
    }
    if (axis === 'x') geo.rotateZ(-PI / 2)
    if (axis === 'z') geo.rotateX(PI / 2)
    if (typeof axis === 'number') geo.rotateZ(axis)
    add(color, geo, x, y, z)
  }
  function lathe(color, profile, n = 40) {
    const geo = new T.LatheGeometry(
      profile.map(([x, r]) => new T.Vector2(r, x)),
      n
    )
    geo.rotateZ(-PI / 2)
    add(color, geo, 0, 0, 0)
  }
  function build() {
    for (const [key, list] of sets) {
      const mesh = new T.Mesh(list.length === 1 ? list[0] : mergeGeometries(list), finish(key))
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
    return parent
  }
  return { add, box, cylinder, lathe, build }
}

// Stamped numerals on a 6 x 10 grid. Each pair is x,y (A = 10).
const glyphs = {
  0: ['01091A5A69615010', '22284842'],
  1: ['082A4A40202706'],
  2: ['07091A5A696523226260000446482827'],
  3: ['0A5A696655646150000242441416464808'],
  4: ['0A2A24444A6A6040420213'],
  5: ['0A6A682826566561500002424404'],
  6: ['01091A6A6828265665615010', '22244442'],
  7: ['0A6A6830104808'],
  8: ['01041506091A5A69665564615010', '22244442', '26284846'],
  9: ['05091A5A6961500002424414', '26284846'],
  '.': ['00022220'],
  K: ['000A2A264A6A4560402420'],
  G: ['01091A6A68282242443436666010']
}
function weightMark(b, label, x, y, size, color) {
  const text = String(label)
  const width = (c) => (c === '.' ? 4 : 8)
  let left = 1 - [...text].reduce((sum, c) => sum + width(c), 0) / 2
  for (const c of text) {
    const [outline, ...holes] = glyphs[c]
    const points = (path) =>
      path.match(/../g).map(([u, v]) => new T.Vector2(left + Number(u), parseInt(v, 16) - 5))
    const shape = new T.Shape(points(outline))
    shape.holes = holes.map((path) => new T.Path(points(path)))
    const geo = new T.ShapeGeometry(shape)
    geo.scale(size / 10, size / 10, 1).rotateY(PI / 2)
    b.add(color, geo, x, y, 0)
    left += width(c)
  }
}

function fadingEnds(root, buildEnd) {
  const ends = sides.map((side) => {
    const end = group(root, side > 0 ? '+x end' : '-x end')
    if (side < 0) end.rotation.y = PI
    const b = batch(end)
    buildEnd(b)
    return b.build()
  })
  root.fade = (k, side) => {
    const fade = T.MathUtils.clamp(k, 0, 1)
    ends.forEach((end, i) => {
      if (side != null && side !== sides[i]) return
      for (const mesh of end.children) {
        const m = mesh.material
        if (m.transparent !== fade > 0) {
          m.transparent = fade > 0
          m.depthWrite = !m.transparent
          m.needsUpdate = true
        }
        m.opacity = 1 - fade * 0.96
        mesh.castShadow = !fade
      }
    })
  }
  return root
}

function plate(b, kg, x, n, outer) {
  const r = kg >= 20 ? 22.5 : kg >= 15 ? 19 : kg >= 10 ? 16 : kg >= 5 ? 11.5 : 9
  const w = min(8, 1.6 + 0.24 * kg),
    lip = min(0.9, w / 5),
    end = x + w
  const hub = min(6.3, r * 0.44)
  const face = [
    [x, 2.5],
    [x, hub - 0.55],
    [x + lip, hub],
    [x + lip, r * 0.84],
    [x, r * 0.89],
    [x, r - 0.65],
    [x + 0.65, r - 0.04]
  ]
  b.lathe(
    charcoal,
    [
      ...face,
      ...face
        .slice()
        .reverse()
        .map(([a, radius]) => [end - (a - x), radius])
    ],
    n
  )
  b.lathe(
    rubber,
    [
      [x + w * 0.27, r],
      [x + w * 0.73, r]
    ],
    n
  )
  b.cylinder(steel, x + w / 2, 0, 0, min(4.55, hub - 0.65), w + 0.08, 'x', 24)
  for (const radius of [hub + 0.6, r * 0.79]) {
    const ring = new T.RingGeometry(radius - 0.1, radius + 0.1, n)
    b.add(trim, ring.rotateY(PI / 2), end - lip + 0.03, 0, 0)
  }
  // Don't let a partial digit peek out from behind a smaller disc.
  if (outer) {
    const y = (hub + r * 0.79) / 2
    weightMark(b, kg, end - lip + 0.05, y, r * 0.2, 0x8e949c)
    weightMark(b, 'KG', end - lip + 0.05, -y, r * 0.117, 0x717885)
  }
  return end + 0.12
}

function barbell(scene, { plates = [20], length = 220 } = {}) {
  const root = group(scene, 'barbell'),
    b = batch(root)
  // Keep a 41 cm loading surface and 3.5 cm shoulder per side on shorter bars.
  const half = length / 2,
    shoulder = half - 44.5
  const gripStart = min(14, shoulder * 0.25),
    mark = min(40.5, shoulder * 0.7)
  b.cylinder(steel, 0, 0, 0, 1.4, 2 * gripStart)
  for (const s of sides) {
    for (const [a, c, finish] of [
      [gripStart, mark - 0.45, knurl],
      [mark - 0.45, mark + 0.45, steel],
      [mark + 0.45, shoulder, knurl]
    ]) {
      b.cylinder(finish, (s * (a + c)) / 2, 0, 0, 1.4, c - a)
    }
    const profile = [
      [shoulder, 1.4],
      [shoulder, 3.4],
      [shoulder + 0.4, 3.8],
      [shoulder + 3.1, 3.8],
      [shoulder + 3.5, 3.4],
      [shoulder + 3.5, 2.5],
      [half - 0.5, 2.5],
      [half - 0.2, 2.2],
      [half - 0.2, 0]
    ]
    b.lathe(steel, s > 0 ? profile : profile.reverse().map(([x, r]) => [-x, r]))
    b.cylinder(trim, s * (half - 0.14), 0, 0, 1.95, 0.16, 'x', 40)
    b.cylinder(black, s * (half - 0.06), 0, 0, 1.48, 0.12, 'x', 40)
    for (const d of [2, 2.8]) b.cylinder(trim, s * (half - d), 0, 0, 2.53, 0.22, 'x', 40)
  }
  b.build()
  return fadingEnds(root, (end) => {
    if (!plates.length) return
    let x = shoulder + 3.58
    // Share the triangle budget between discs, retaining the four cardinal points.
    const n = min(64, 4 * Math.floor(37 / plates.length))
    plates.forEach((kg, i) => {
      x = plate(end, kg, x, n, i === plates.length - 1)
    })
    end.cylinder(black, x + 2.1, 0, 0, 3.9, 4.2, 'x', 12)
    end.cylinder(trim, x + 2.1, 0, 0, 4, 2.2, 'x', 12)
    end.box(trim, x + 2, 4, 1, 3, 3, 4, 0.4)
    bolt(end, x + 3.5, 4.35, 0.6, 'x', 0.68)
  })
}

function dumbbell(scene, { kg = 12 } = {}) {
  const root = group(scene, 'dumbbell'),
    b = batch(root)
  b.cylinder(knurl, 0, 0, 0, 1.4, 11.6, 'x', 32)
  for (const s of sides) {
    b.cylinder(steel, 6.5 * s, 0, 0, 1.4, 1.4)
    b.cylinder(steel, 7.2 * s, 0, 0, 2.1, 0.65)
  }
  b.build()
  const scale = T.MathUtils.clamp(Math.cbrt(kg / 12), 0.65, 1.55)
  const end = 7.5 + 7.5 * scale,
    r = 7.4 * scale
  return fadingEnds(root, (head) => {
    // Rounded hex corners, a broad bevel and a contrasting end panel.
    const outline = new T.Shape()
    const corner = 0.65 * scale
    for (let k = 0; k < 6; k++) {
      const angle = (k * PI) / 3
      outline.absarc(
        (r - corner) * Math.cos(angle),
        (r - corner) * Math.sin(angle),
        corner,
        angle - PI / 6,
        angle + PI / 6
      )
    }
    const bevel = 0.85 * scale
    const block = new T.ExtrudeGeometry(outline, {
      depth: end - 7.4 - 2 * bevel,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 2
    })
    head.add(rubber, block.rotateY(PI / 2), 7.4 + bevel, 0, 0)
    const badge = new T.ShapeGeometry(outline)
    head.add(charcoal, badge.scale(0.89, 0.89, 1).rotateY(PI / 2), end + 0.025, 0, 0)
    weightMark(head, kg, end + 0.055, 0.1 * r, r * min(0.52, 1.4 / String(kg).length), ink)
    weightMark(head, 'KG', end + 0.055, -0.36 * r, 0.18 * r, 0x858d99)
  })
}

function bolt(b, x, y, z, axis, r = 1.15) {
  b.cylinder(black, x, y, z, r * 1.35, 0.32, axis, 12)
  b.cylinder(steel, x, y, z, r, 1.25, axis, 6)
}

function foot(b, x, z, depth) {
  b.box(frame, x, 4.3, z, 7, 6, depth, 0.5)
  for (const s of sides) {
    b.box(rubber, x, 3.9, z + s * (depth / 2 - 3), 8.4, 7.8, 8.5, 0.8)
    bolt(b, x, 7.35, z + s * (depth / 2 - 11), 'y')
  }
}

function stand(b, width, top, postZ, depth) {
  for (const s of sides) {
    const x = (s * width) / 2
    foot(b, x, postZ + 12, depth)
    b.box(frame, x, (top + 7) / 2, postZ, 7, top - 7, 7, 0.55)
    b.box(rubber, x, top, postZ, 7.1, 1.4, 7.1, 0.45)
    b.box(trim, x, 15, postZ, 8.2, 16, 8.2, 0.55)
    for (const y of [11, 19]) bolt(b, x, y, postZ + 4.15, 'z')
    b.box(frame, x, 17.4, postZ - 13, 5, 31, 5, 0.42, PI / 4)
    b.box(trim, x, 7.7, postZ - 23, 6.2, 1.2, 9.5, 0.24)
  }
  b.box(frame, 0, 4.3, postZ - depth / 2 + 25, width, 6, 7, 0.5)
}

function rack(scene, { width = 110, height = 150, z = 0 } = {}) {
  const b = batch(group(scene, 'rack'))
  // The bottom of the 28 mm shaft rests on the hook liner.
  const post = z - 9
  stand(b, width, height + 17, post, 95)
  for (const s of sides) {
    const x = (s * width) / 2
    for (let y = height - 13; y > max(26, height - 89); y -= 5) {
      b.cylinder(trim, x, y, post + 3.5, 1.27, 0.1, 'z', 12)
      b.cylinder(black, x, y, post + 3.54, 1.05, 0.12, 'z', 12)
    }
    b.box(charcoal, x, height, post, 8, 17, 8, 0.52)
    b.box(rubber, x, height + 2, z - 4.5, 7.5, 11, 1.5, 0.45)
    b.box(charcoal, x, height - 4.6, z, 8, 3.5, 12, 0.6)
    b.box(rubber, x, height - 2.15, z, 7.6, 1.5, 9, 0.35)
    b.box(charcoal, x, height - 1.8, z + 5.2, 8, 7, 2, 0.55)
    bolt(b, x + s * 4, height + 3, post, 'x', 1.5)
    bolt(b, x, height - 2, z + 6.2, 'z')
  }
  return b.build()
}

function pullupBar(scene, { height = 225, width = 120 } = {}) {
  const b = batch(group(scene, 'pullupBar'))
  stand(b, width, height + 5, 0, 120)
  b.cylinder(charcoal, 0, height, 0, 1.6, width)
  for (const s of sides) {
    const x = (s * width) / 2
    b.box(trim, x, height - 2, 0, 8, 13, 8, 0.65)
    b.cylinder(steel, x - s * 5, height, 0, 2.25, 2.5)
    b.cylinder(rubber, x - s * 7, height, 0, 1.72, 2)
    b.cylinder(trim, x - s * 9, height, 0, 1.65, 0.65)
    bolt(b, x, height - 4.5, 4, 'z')
    bolt(b, x + s * 4, height, 0, 'x', 1.7)
  }
  return b.build()
}

function bench(scene, { z = 0 } = {}) {
  const b = batch(group(scene, 'bench'))
  b.box(black, 0, 40.6, z, 30, 6.8, 128, 2.3)
  const seam = new RoundedBoxGeometry(29.95, 5, 127.9, 2, 2.3)
  b.add(trim, seam.scale(1, 0.054, 1), 0, 38.65, z)
  b.box(charcoal, 0, 37.4, z, 29.5, 1.5, 127, 0.7)
  b.box(frame, 0, 32.7, z, 7, 8, 118, 0.6)
  for (const s of sides) {
    const leg = z + 50 * s
    b.box(frame, 0, 4, leg, 49, 6, 9, 0.6)
    b.box(frame, 0, 18, leg, 8, 29, 7, 0.6)
    b.box(trim, 0, 35.9, leg, 23, 2.2, 10, 0.4)
    b.box(trim, 0, 9.5, leg, 9, 5, 8, 0.4)
    for (const side of sides) {
      bolt(b, 8 * side, 34.8, leg, 'y')
      b.box(rubber, side * 21, 3.7, leg, 9, 7.4, 10, 1)
      bolt(b, 4.5 * side, 9.5, leg, 'x')
      bolt(b, side * 12, 4, leg + s * 4.5, 'z')
    }
  }
  return b.build()
}

// Handle origin is the eye. Grip centres are at [±11, -10, 0].
function tricepsBar(parent) {
  const b = batch(group(parent, 'handle'))
  b.cylinder(steel, 0, -2, 0, 1.5, 5, 'y')
  b.cylinder(trim, 0, -3.65, 0, 2.4, 4, 'z')
  bolt(b, 0, -3.65, -2, 'z')
  const angle = Math.atan2(11, 6)
  for (const s of sides) {
    const axis = s * angle
    const segment = (color, d, r, len) =>
      b.cylinder(color, s * d * Math.sin(angle), -4 - d * Math.cos(angle), 0, r, len, axis, 16)
    segment(steel, 9.6, 1.4, 19.2)
    segment(rubber, Math.hypot(11, 6), 1.63, 11.5)
    segment(trim, 6.65, 1.74, 0.48)
    segment(trim, 18.1, 1.74, 0.48)
    segment(steel, 19, 2.7, 1.35)
    segment(black, 19.8, 2.2, 0.4)
  }
  return b.build()
}

function cable(scene, { z = 45, height = 200 } = {}) {
  const root = group(scene, 'cable'),
    b = batch(root)
  const back = z + 40
  for (const s of sides) {
    const x = 22 * s
    foot(b, x, back - 10, 76)
    b.box(frame, x, height / 2 + 5, back, 6, height - 4, 7, 0.5)
    b.box(trim, x, height, back, 7, 14, 8, 0.6)
    bolt(b, x, height, back - 4, 'z')
    b.box(trim, x, 12, back, 7, 10, 8, 0.6)
    bolt(b, x, 12, back - 4, 'z')
    b.box(frame, x, 17.4, back - 13, 5, 31, 5, 0.42, PI / 4)
    b.cylinder(steel, 11 * s, height / 2, back, 1, height - 10, 'y', 12)
  }
  b.box(frame, 0, 4.3, back, 44, 6, 16, 0.5)
  for (const s of sides) b.box(frame, 11.8 * s, height - 3, back, 20.4, 6, 8, 0.5)
  // Two sheaves turn the cable back down between the guide rods.
  for (const s of sides) {
    b.box(frame, s * 3.6, height, z + 20, 2.5, 8, 41, 0.55)
  }
  for (const wheel of sides) {
    const center = z + 20 + wheel * 14
    b.cylinder(black, 0, height, center, 5.68, 3, 'x', 32)
    const wrap = new T.TorusGeometry(6, 0.38, 10, 12, PI / 2)
    wrap.rotateY((-wheel * PI) / 2)
    b.add(trim, wrap, 0, height, center)
    for (const s of sides) {
      b.cylinder(charcoal, s * 1.52, height, center, 6.55, 1.38, 'x', 32)
      bolt(b, s * 4.9, height, center, 'x', 1.55)
    }
  }
  b.cylinder(trim, 0, height + 6, z + 20, 0.38, 28, 'z', 10)
  const stack = group(root, 'selected plates'),
    moving = batch(stack)
  for (let i = 0; i < 15; i++) {
    const part = i < 9 ? b : moving,
      y = 10 + i * 4
    part.box(charcoal, 0, y, back, 33, 3.8, 14, 0.45)
    part.cylinder(black, 0, y, back - 7, 0.8, 0.15, 'z', 10)
  }
  moving.cylinder(steel, 0, 46, back - 8, 0.7, 3, 'z', 12)
  moving.cylinder(ink, 0, 46, back - 10, 1.65, 2.3, 'z', 16)
  moving.cylinder(steel, 0, 70, back, 2, 5, 'y', 16)
  moving.build()
  b.build()
  root.handle = tricepsBar(root)
  const rope = new T.CylinderGeometry(0.38, 0.38, 1, 10)
  const wire = new T.MeshStandardMaterial({ color: trim, metalness: 0.4, roughness: 0.42 })
  const front = new T.Mesh(rope, wire),
    rear = new T.Mesh(rope, wire)
  front.name = 'handle cable'
  rear.name = 'stack cable'
  root.add(front, rear)
  const exit = new T.Vector3(0, height, z),
    up = new T.Vector3(0, 1, 0),
    direction = new T.Vector3()
  // Rest with 40 cm of cable out. Within the physical travel of the guide rods,
  // every extra cm paid out at the front retracts a cm above the selected plates.
  const rest = 40
  root.setHandle = (x, y, z) => {
    const eye = root.handle.position.set(x, y, z)
    direction.subVectors(eye, exit)
    const length = direction.length()
    front.scale.y = length
    front.position.lerpVectors(exit, eye, 0.5)
    front.quaternion.setFromUnitVectors(up, direction.normalize())
    stack.position.y = T.MathUtils.clamp(length - rest, 0, height - 80)
    rear.scale.y = height - (72 + stack.position.y)
    rear.position.set(0, height - rear.scale.y / 2, back)
  }
  root.setHandle(0, height - rest, z)
  return root
}

export function createGear(scene) {
  return {
    barbell: (options) => barbell(scene, options),
    dumbbell: (options) => dumbbell(scene, options),
    rack: (options) => rack(scene, options),
    pullupBar: (options) => pullupBar(scene, options),
    cable: (options) => cable(scene, options),
    bench: (options) => bench(scene, options)
  }
}
