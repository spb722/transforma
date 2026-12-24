// The lifter, bench and bar, built in code: no model file to download. Units are centimetres.
// Drawn by GPT 6.3 Astra. It can only lie on this bench: other exercises use kit/body.js.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
export function createModel({ scene, footprint: shadow }) {
  const { sin, cos, PI, sqrt, exp, abs, pow, min, max, hypot } = Math,
    tau = PI * 2
  const v = (...a) => new T.Vector3(...a),
    mix = (a, b, t) => a + (b - a) * t,
    clamp = x => min(1, max(0, x))
  function smooth(a, b, x) {
    let t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)
  }
  const g = x => exp(-x * x),
    bell = (x, c, w) => g((x - c) / w),
    lobe = (a, c, w) => g((2 * sin((a - c) / 2)) / w)
  function spline(data, x) {
    let i = 0
    while (i < data.length - 2 && data[i + 1][0] < x) i++
    let a = data[i],
      b = data[i + 1],
      p = data[i - 1] || a,
      n = data[i + 2] || b,
      h = b[0] - a[0],
      t = clamp((x - a[0]) / h),
      u = 1 - t
    return a.slice(1).map((y, j) => {
      j++
      return (
        y +
        (b[j] - y) * t * t * (1 + 2 * u) +
        u * t * h * ((u * (b[j] - p[j])) / (b[0] - p[0]) - (t * (n[j] - y)) / (n[0] - a[0]))
      )
    })
  }
  const mat = (color, roughness = 0.66, metalness = 0, extra = {}) =>
    new T.MeshStandardMaterial({ color, roughness, metalness, ...extra })
  const flesh = mat(0xd0d1d3),
    skin = mat(0xffffff, 0.54, 0, { vertexColors: true, side: T.DoubleSide }),
    charcoal = mat(0x222630),
    rubber = mat(0x141820),
    cloth = mat(0x272b34, 0.94),
    trim = mat(0x434954),
    steel = mat(0x9da4ae, 0.29, 0.55),
    black = mat(0x101319),
    light = mat(0xd2d5d9),
    frame = mat(0x59616c, 0.38, 0.45)
  function group(parent = scene) {
    let o = new T.Group()
    parent.add(o)
    return o
  }
  function mesh(parent, geo, m, x = 0, y = 0, z = 0) {
    let o = new T.Mesh(geo, m)
    o.position.set(x, y, z)
    parent.add(o)
    o.castShadow = o.receiveShadow = true
    return o
  }
  function box(parent, m, x, y, z, w, h, d, r = 0) {
    return mesh(parent, r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d), m, x, y, z)
  }
  function cyl(parent, m, x, y, z, r, h, axis = 'x', n = 32) {
    let o = mesh(parent, new T.CylinderGeometry(r, r, h, n), m, x, y, z)
    if (axis === 'x') o.rotation.z = PI / 2
    if (axis === 'z') o.rotation.x = PI / 2
    return o
  }
  function oval(parent, m, x, y, z, w, h, d, n = 16) {
    let o = mesh(parent, new T.SphereGeometry(1, n, (n * 0.625) | 0), m, x, y, z)
    o.scale.set(w, h, d)
    return o
  }
  function line(parent, m, points, r, n = 6, count = points.length * 2) {
    return mesh(parent, new T.TubeGeometry(new T.CatmullRomCurve3(points.map(a => v(...a))), count, r, n, false), m)
  }
  const neutral = new T.Color(0xd0d1d3),
    primary = new T.Color(0xe51222),
    secondary = new T.Color(0xff6260),
    temp = new T.Color()
  class Surface {
    constructor(parent = scene, m = skin) {
      this.parent = parent
      this.m = m
      this.p = []
      this.c = []
      this.idx = []
    }
    pt(x, y, z, shade = 1) {
      let id = this.p.length / 3
      this.p.push(x, y, z)
      if (this.m === skin)
        temp
          .copy(neutral)
          .multiplyScalar(shade)
          .toArray(this.c, id * 3)
      return id
    }
    ring(n, fn) {
      let a = []
      for (let j = 0; j < n; j++) a.push(fn((j * tau) / n, j))
      return a
    }
    join(a, b, flip = false, closed = true) {
      for (let j = 0; j < a.length - (closed ? 0 : 1); j++) {
        let k = (j + 1) % a.length
        this.idx.push(...(flip ? [a[j], b[j], a[k], a[k], b[j], b[k]] : [a[j], a[k], b[j], a[k], b[k], b[j]]))
      }
    }
    build() {
      let geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
      if (this.c.length) geo.setAttribute('color', new T.Float32BufferAttribute(this.c, 3))
      geo.setIndex(this.idx)
      geo.computeVertexNormals()
      this.p = geo.attributes.position.array
      this.c = geo.attributes.color?.array
      this.obj = mesh(this.parent, geo, this.m)
      return this.obj
    }
    update() {
      let geo = this.obj.geometry
      geo.attributes.position.needsUpdate = true
      if (this.c) geo.attributes.color.needsUpdate = true
      geo.computeVertexNormals()
    }
  }
  function loft(parent, m, n, rows, fn, flip = false) {
    let surface = new Surface(parent, m),
      prev
    for (let row of rows) {
      let next = surface.ring(n, a => surface.pt(...fn(row, a)))
      if (prev) surface.join(prev, next, flip)
      prev = next
    }
    return surface.build()
  }
  const range = (n, f = i => i) => Array.from({ length: n }, (_, i) => f(i))
  const bench = group(),
    bar = group(),
    feet = []
  box(bench, black, 0, 40.6, 21, 30, 6.8, 128, 2.3)
  box(bench, trim, 0, 38.24, 21, 30.04, 0.27, 127, 0.13)
  box(bench, charcoal, 0, 37.4, 21, 29.5, 1.5, 127, 0.7)
  box(bench, frame, 0, 32, 21, 7, 8, 118, 0.6)
  box(bench, frame, 0, 4, -33, 121, 6, 8, 0.65)
  box(bench, frame, 0, 3.8, 67, 49, 6, 9, 0.6)
  for (let z of [-33, 67]) {
    box(bench, frame, 0, 18, z, 8, 29, 7, 0.6)
    box(bench, trim, 0, 35, z, 23, 2.2, 10, 0.4)
    for (let s of [-1, 1]) box(bench, rubber, s * (z < 0 ? 57 : 21), 2.1, z, 9, 4.2, 10, 1)
  }
  for (let s of [-1, 1]) {
    let x = 54 * s
    box(bench, frame, x, 53, -33, 6, 98, 6, 0.5)
    box(bench, trim, x, 97, -33, 6.8, 14, 6.8, 0.55)
    box(bench, steel, x, 111, -33, 4.7, 22, 4.7, 0.35)
    box(bench, charcoal, x, 119, -32.7, 5.8, 14, 6, 0.5)
    box(bench, charcoal, x, 113.6, -27, 5.8, 3.5, 11, 0.6)
    box(bench, rubber, x, 116, -27.8, 5.4, 1.7, 8, 0.4)
    box(bench, charcoal, x, 116, -22.8, 5.8, 5, 2, 0.6)
    for (let y = 66; y < 90; y += 5) cyl(bench, black, x, y, -29.96, 0.78, 0.18, 'z', 12)
    for (let y of [9, 15, 95]) cyl(bench, steel, x, y, -29.4, 1.2, 1, 'z', 6)
    box(bench, trim, x, 11, -33, 7, 13, 7, 0.55)
  }
  function latheX(parent, m, profile, n = 64) {
    return loft(parent, m, n, profile, ([x, r], a) => [x, r * cos(a), r * sin(a)], profile.at(-1)[0] < profile[0][0])
  }
  cyl(bar, steel, 0, 0, 0, 1.42, 135)
  const knurl = mat(0x868d94, 0.5, 0.4)
  knurl.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
 vec3 worldN=vNormal*mat3(viewMatrix);
 float a=atan(worldN.y,worldN.z);float b=dot(vViewPosition,viewMatrix[0].xyz);
 diffuseColor.rgb*=.90+.10*sin(19.*b+28.*a)*sin(19.*b-28.*a);`
    )
  }
  steel.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
  vec3 reflection=reflect(-geometryViewDir,normal)*mat3(viewMatrix);
  float band=abs(reflection.y-.46);
  outgoingLight+=vec3(.79,.86,1.)*(.025+.31*(1.-smoothstep(.09,.33,band))+.15*pow(abs(reflection.y),9.));
  #include <opaque_fragment>`
    )
  }
  for (let s of [-1, 1]) {
    const turn = group(bar)
    turn.rotation.y = s < 0 ? PI : 0
    for (let [x, w] of [
      [28, 28],
      [53.5, 21]
    ])
      cyl(turn, knurl, x, 0, 0, 1.44, w)
    latheX(turn, steel, [
      [64, 1.4],
      [64, 3.45],
      [64.35, 3.8],
      [67.6, 3.8],
      [68, 3.5],
      [68, 2.49],
      [108.7, 2.49],
      [109, 2.2],
      [109, 0]
    ])
    cyl(turn, trim, 109.1, 0, 0, 1.93, 0.15)
    cyl(turn, black, 109.23, 0, 0, 1.38, 0.15)
    for (let x of [69, 76, 106, 107]) cyl(turn, frame, x, 0, 0, 2.51, 0.25)
    let profile = [
      [70, 3],
      [70, 6],
      [70.4, 7],
      [70.4, 17.4],
      [69.5, 18.2],
      [69.5, 19.3],
      [70.2, 20],
      [75, 20],
      [75.7, 19.3],
      [75.7, 18.2],
      [74.8, 17.4],
      [74.8, 7],
      [75.3, 6],
      [75.3, 3]
    ]
    latheX(turn, charcoal, profile, 64)
    latheX(
      turn,
      rubber,
      [
        [71, 20],
        [71.3, 20.1],
        [73.9, 20.1],
        [74.2, 20]
      ],
      64
    )
    for (let x of [70.35, 74.85]) {
      for (let r of [8.2, 16.4]) {
        let dr = x > 72 ? -0.22 : 0.22
        latheX(
          turn,
          trim,
          [
            [x, r - dr],
            [x + (x > 72 ? 0.18 : -0.18), r],
            [x, r + dr]
          ],
          64
        )
      }
    }
    cyl(turn, steel, 72.5, 0, 0, 4.6, 6.5)
    cyl(turn, black, 78, 0, 0, 3.9, 4.6, 'x', 12)
    cyl(turn, trim, 78, 0, 0, 4, 2.3, 'x', 12)
    box(turn, frame, 78, 4, 1, 3, 3, 4, 0.4)
  }
  // All dimensions are centimetres. Longitudinal stations are measured from the shoulder.
  const torso = [
    [-23, 3.7, 57, 50.5],
    [-17, 5.6, 58.8, 47],
    [-14, 6.4, 59.7, 45.2],
    [-11, 9.1, 60.3, 44.2],
    [-8, 16.6, 61.7, 44],
    [-5, 20, 63.3, 44],
    [0, 21, 64.8, 44],
    [6, 20.5, 66, 44],
    [12, 19.7, 66.9, 44],
    [17, 18.7, 67, 44.4],
    [22, 17.1, 66.9, 46.2],
    [30, 15.2, 66, 49],
    [37, 14.5, 65.4, 48.4],
    [43, 15.5, 65, 46],
    [49, 16.6, 64.8, 44],
    [57, 16.4, 63, 44],
    [64, 14, 60, 46]
  ]
  const body = new Surface(),
    chest = [],
    holes = [],
    sides = [-1, 1]
  // Indexed like body.p, with one float per vertex for each anatomical mask.
  const muscleWeights = { chest: [], frontShoulder: [], triceps: [] }
  let sculptShade = []
  function paint(id, shade, pec = 0, front = 0, tri = 0) {
    sculptShade[id] = max(0.24, shade)
    muscleWeights.chest[id] = pec
    muscleWeights.frontShoulder[id] = front
    muscleWeights.triceps[id] = tri
  }
  function applyMuscleLevels(chestLevel, frontShoulderLevel, tricepsLevel) {
    const { chest, frontShoulder, triceps } = muscleWeights
    for (let i = 0; i < sculptShade.length; i++) {
      const pec = chest[i] * chestLevel,
        delt = frontShoulder[i] * frontShoulderLevel,
        tri = triceps[i] * tricepsLevel
      temp
        .copy(neutral)
        .lerp(primary, max(pec, delt, tri))
        .multiplyScalar(sculptShade[i])
        .toArray(body.c, 3 * i)
    }
    body.obj.geometry.attributes.color.needsUpdate = true
  }
  const stations = [
    -23,
    -19,
    -16,
    -14,
    -13,
    -12,
    -11,
    -10,
    -9,
    ...range(17, i => -8 + 1.125 * i),
    ...range(45, i => 11 + i * 0.78),
    47,
    49,
    52,
    56,
    60,
    64
  ]
  // Half steps through the fan and axillary fold, coarser spacing on the back.
  const rows = stations.flatMap((z, i) => (i >= 9 && i < 39 ? [i, i + 0.5] : [i]))
  const columns = [...range(77, i => i * 0.5), ...range(13, i => 40 + 2 * i)]
  const frontSeam = [],
    backSeam = []
  for (let sign of sides) {
    let grid = []
    for (let [rowIndex, i] of rows.entries()) {
      const z0 = (stations[Math.floor(i)] + stations[Math.ceil(i)]) / 2
      let row = []
      for (let j of columns) {
        if ((j === 0 || j === 64) && sign === 1) {
          row.push((j ? backSeam : frontSeam)[i])
          continue
        }
        let u = (j - 29) / 8,
          w = (i - 17) / 8
        if (abs(u) < 1 && abs(w) < 1) {
          row.push(-1)
          continue
        }
        let a = (j * PI) / 64 - 0.21 * sin((j * PI) / 32),
          z = z0,
          k = max(abs(u), abs(w))
        if (k <= 2.5) {
          let h = smooth(2.5, 1, k)
          a += (h * u * (0.76 * sqrt(1 - 0.5 * (w / k) ** 2) - PI / 6)) / k
          z += h * w * 9 * (sqrt(1 - 0.5 * (u / k) ** 2) - 1)
        }
        let [width, top, base] = spline(torso, z)
        let x = width * sin(a),
          y = (top + base) / 2 + (cos(a) * (top - base)) / 2
        let f = smooth(0.15, 0.84, cos(a)),
          shade = 1,
          pec = 0,
          front = 0
        if (a < 1.58) {
          // Pectoral fan with a tapered insertion, lower fold and a sternal groove.
          const lower = 16.91 - 0.069 * (x - 5.33) ** 2 - 1.21 * bell(x, 0, 2) - 0.033 * max(0, x - 11) ** 2
          const upper = -3.63 + 5.21 * bell(x, 0, 4.1) + 3.83 * smooth(9, 16, x)
          const sternum = 0.4 + 0.012 * (z - 8) ** 2
          const border = min(z - upper, lower - z, (x - sternum) * 1.32)
          const fan = smooth(-1.35, 2.92, border) * smooth(18, 14.6, x)
          const fiber = ((z - 3.45 + 0.013 * (x - 6) ** 2) / (23 - x)) * 53
          const ridges = pow(0.5 + 0.5 * cos(fiber + 0.28 * sin(0.64 * fiber)), 3)
          const groove = bell(x, 0, 0.8) * bell(z, 8, 8),
            fold = bell(z, lower, 0.81) * smooth(17, 12, x)
          y += fan * (1.254 + 1.62 * bell(x, 8, 6) * bell(z, 9, 6.51) - 0.12 * ridges) - 0.59 * groove - 0.49 * fold
          // Preserve the shaft contact height after sculpting the lower fold.
          y += 0.02037 * smooth(11, 13, z) * smooth(18, 16, z) * smooth(15, 12, x)
          y += 1.78 * bell(x, 14, 5.3) * bell(z, 2, 7)
          pec = smooth(-0.47, 0.94, border) * smooth(17.48, 15.86, x)
          shade -= 0.39 * groove + 0.4 * fold + fan * (0.257 * ridges + 0.1 * smooth(9, 15, z))
          front = smooth(10, 14, x) * smooth(upper + 0.22, upper - 1.29, z) * smooth(-7, -3, z)
          shade -= 0.27 * bell(z, upper, 0.78) * smooth(8, 14, x)
          let collar = bell(z, -3.6 - 0.16 * x + 1.6 * bell(x, 1, 3), 1) * smooth(17, 12, x)
          y +=
            0.75 * collar -
            0.9 * bell(x, 0, 2) * bell(z, -4.5, 2.8) +
            0.8 * bell(x, 3.4 - 0.34 * (z + 10), 0.91) * bell(z, -9.4, 5.24)
          // Rectus, linea alba, costal margin and serratus.
          let span = 6.8 - 0.065 * (z - 19),
            ab = smooth(span + 1, span - 1.5, x) * smooth(0, 1.6, x)
          let az = z + 0.054 * (x - 3) ** 2 + 0.39 * sin(z * 0.42) * sign
          for (let [c, b] of [
            [19.6, 2.8],
            [25.4, 3.25],
            [31.8, 3.45],
            [39.6, 5.9]
          ]) {
            let bulge = exp(-pow((az - c) / b, 4)) * ab
            y += bulge * (1.12 + 0.44 * bell(x, 3, 2))
            shade -= 0.29 * bell(az, c + b, 0.68) * ab
          }
          let div = (bell(x, 0, 0.67) + 0.69 * bell(x, span, 0.74)) * bell(z, 29, 12)
          y -= 0.47 * div
          shade -= 0.29 * div
          y -= 0.79 * bell(x, 0, 0.84) * bell(z, 35, 0.8)
          shade -= 0.4 * bell(x, 0, 0.73) * bell(z, 35, 0.73)
          shade -= 0.22 * bell(x, span + 0.66, 0.78) * bell(z, 26, 9)
          let oblique = bell(x, 10.2 + 0.14 * (z - 27), 2.7) * bell(z, 30, 10)
          y += 1.41 * oblique
          for (let c of [19, 22.5, 26, 29.5]) {
            let serr = bell(x, 12.8 + (21 - c) * 0.52, 3.44)
            y += serr * 0.99 * bell(z + 0.62 * (x - 12), c, 1.37)
            shade -= 0.36 * serr * bell(z + 0.62 * (x - 12), c + 1.5, 0.7)
          }
          y -= 0.7 * bell(z, 39 + (12 - x) * 1.23, 1.25) * smooth(5, 11, x)
        }
        shade *= 1 - 0.34 * smooth(0, -1, cos(a)) - 0.44 * bell(z, -11.8, 3.8) * f - 0.13 * bell(z, -4 - 0.15 * x, 0.76)
        const lat = bell(z, 16, 11) * lobe(a, 1.73, 0.35),
          flank = bell(z, 22, 10) * lobe(a, 1.35 + 0.023 * (z - 21), 0.11)
        x += 0.85 * lat - 0.43 * flank
        shade -= 0.31 * flank + 0.23 * bell(z, 11, 4) * lobe(a, 1.52, 0.53)
        let tuck = smooth(42, 53, z)
        x *= 1 - 0.29 * tuck
        y = mix(y, 54, 0.47 * tuck)
        let id = body.pt(sign * x, y, z)
        paint(id, shade, pec, front)
        row.push(id)
        if (j === 0) frontSeam[i] = id
        if (j === 64) backSeam[i] = id
        if (z > -10 && z < 39 && a < 1.55) chest.push({ id, y, breath: f * bell(z, 12, 15), x: sign * x, z })
      }
      if (i)
        for (let j = 0; j < columns.length - 1; j++) {
          let a = grid[rowIndex - 1].slice(j, j + 2),
            b = row.slice(j, j + 2)
          if (!a.includes(-1) && !b.includes(-1)) body.join(a, b, sign > 0, false)
        }
      grid.push(row)
    }
    const rim = []
    for (let j = 0; j < 64; j += 0.5) {
      const i = 17 + max(-8, min(8, j <= 16 ? j : j <= 48 ? 32 - j : j - 64)),
        h = 29 + max(-8, min(8, j <= 32 ? j - 16 : 48 - j))
      rim.push(grid[rows.indexOf(i)][columns.indexOf(h)])
    }
    holes.push(rim)
  }
  const armProfile = [
    [8, 6.4, 6.55],
    [11, 5.8, 5.7],
    [14, 5.35, 4.9],
    [17, 5.4, 4.85],
    [21, 5.23, 4.53],
    [25, 4.46, 4.04],
    [29, 3.52, 3.61],
    [32, 3.58, 3.83],
    [35, 3.9, 3.84],
    [39, 4.24, 3.98],
    [42, 4.08, 3.74],
    [48, 3.24, 3.15],
    [53, 2.84, 2.39],
    [56, 2.96, 2.17],
    [58, 3.18, 2.26]
  ]
  const armRows = [
    ...range(11, i => i * 0.8),
    ...range(24, i => 8.8 + i * 0.8),
    ...range(23, i => 27.9 + i * 0.43),
    ...range(26, i => 38 + i * 0.8)
  ]
  const arms = sides.map((s, k) => {
    let prev = holes[k].filter((_, i) => i % 2 === 0)
    const rings = armRows.map(t => {
      const next = body.ring(64, () => body.pt(0, 0, 0))
      if (t === 0) {
        for (let j = 0; j < 64; j++) {
          const a = prev[j],
            b = holes[k][2 * j + 1],
            c = prev[(j + 1) % 64],
            d = next[j],
            e = next[(j + 1) % 64]
          body.idx.push(...(s < 0 ? [a, d, b, b, d, e, b, e, c] : [a, b, d, b, e, d, b, c, e]))
        }
      } else body.join(prev, next, s < 0)
      prev = next
      return next
    })
    return {
      s,
      rings,
      rim: holes[k].filter((_, i) => i % 2 === 0),
      shoulder: v(),
      elbow: v(),
      wrist: v(),
      grip: group()
    }
  })
  const shapes = armRows.map(t => {
    const [u, w] = spline(armProfile, t)
    return range(64, j => {
      const a = (j * tau) / 64,
        c = cos(a),
        b = sin(a)
      // Angle zero faces the elbow crease. Negative angles turn towards the thumb.
      const m = (center, length, angle, width) => bell(t, center, length) * lobe(a, angle, width)
      const cap = m(6.4, 6.7, -1.12, 1.32),
        front = m(6.2, 5, -0.38, 0.71)
      const capEdge = 6.96 + 7.8 * lobe(a, -1.19, 0.79)
      const capLine = bell(t, capEdge, 0.95) * smooth(-0.45, 0.2, c - 0.36 * b)
      const belly = m(19.9, 6.8, 0.08, 0.71),
        brach = m(24, 4.9, -1.02, 0.39)
      const furrow = m(20, 7, -0.8 + 0.04 * (t - 20), 0.13) + m(20, 7, 0.98 - 0.027 * (t - 20), 0.15)
      const divide = m(20, 8, -1.56 + 0.019 * (t - 20), 0.16) + m(20, 8, 1.45 + 0.032 * (t - 20), 0.15)
      // Two heads flank the common tendon. Their distal ends form a horseshoe.
      const long = m(16.8, 8.3, 2.49 + 0.029 * (t - 18), 0.67),
        outer = m(17.2, 7.5, -2.24 - 0.041 * (t - 18), 0.55)
      const notch = m(21, 6, 3.12, 0.19 + 0.04 * max(0, t - 21))
      const triEdge = 28.7 - 7.4 * lobe(a, PI, 0.47) - 4.2 * lobe(a, -1.62, 0.39) - 2.8 * lobe(a, 1.52, 0.35)
      const triLine = bell(t, triEdge, 1.05) * smooth(0.05, -0.5, c)
      let r = 1.74 * cap + 0.83 * front - 0.39 * capLine + 1.94 * belly + 1.12 * brach - 0.42 * furrow - 0.52 * divide
      r += 1.69 * long + 1.76 * outer - 0.51 * notch - 0.3 * triLine + 0.57 * m(27, 4, 1, 0.44)
      let shade = 1 - 0.4 * capLine - 0.43 * furrow - 0.54 * divide - 0.34 * notch - 0.34 * triLine
      const heads = m(18.8, 6.38, 0.15 + 0.04 * (t - 19), 0.134)
      r += 0.19 * belly - 0.245 * heads
      shade -= 0.205 * heads + 0.12 * belly * pow(cos(6 * a - 0.142 * t), 8)
      shade -= 0.16 * cap * pow(cos(5 * a + 0.19 * t), 6) + 0.11 * (long + outer) * pow(cos(7 * a), 6)
      // Olecranon, epicondyles and flexor tendon crossing the crook.
      const crease = m(31.3 + 0.7 * b, 0.65, 0.08, 0.87),
        bone = m(32.25, 1.41, PI, 0.49)
      const hollow = m(32.9, 1.27, -2.07, 0.39) + m(32.6, 1.48, 2.16, 0.31)
      r += 1.24 * bone + 0.95 * m(31, 1.25, 1.66, 0.4) + 0.7 * m(31, 1.59, -1.49, 0.42) - 0.47 * hollow
      r += 0.52 * m(28, 4, 0.08, 0.24) - 0.65 * crease
      shade -= 0.41 * hollow + 0.49 * crease + 0.24 * m(30.41, 0.78, PI, 0.77)
      // Brachioradialis crosses the extensor mass and tapers into the radial wrist.
      const sweep = -0.69 + 0.054 * (t - 38),
        ulna = 1.87 - 0.03 * (t - 40)
      const seam =
        m(39, 8, sweep - 0.55, 0.116) +
        m(40.8, 7, sweep + 0.55, 0.13) +
        m(43, 8, ulna, 0.14) +
        m(42, 8, -2.11 + 0.057 * (t - 41), 0.13)
      r +=
        1.29 * m(37.1, 6.8, sweep, 0.48) +
        0.81 * m(39, 6.1, 0.88, 0.54) +
        0.94 * m(40, 7.6, -1.56 + 0.047 * (t - 39), 0.42)
      r += 0.55 * m(41, 8, 2.5, 0.46) - 0.44 * seam
      shade -= 0.45 * seam + 0.3 * m(40, 6, 0.41 + 0.044 * (t - 40), 0.13)
      for (let angle of [-2.55, -1.94, -1.39, 0.48, 1.06, 2.35]) {
        const axis = angle + 0.036 * (t - 51)
        r += 0.31 * m(51.7, 6.1, axis, 0.18)
        shade -= 0.24 * m(51.7, 6.2, axis - 0.23, 0.11)
      }
      r += 0.63 * m(55.64, 1.1, PI, 0.42) + 0.44 * m(56.3, 1.39, -0.42, 0.39)
      const angle = a > PI ? a - tau : a
      const leading = -0.24 + 0.089 * t - 0.011 * t * t
      const shoulder =
        smooth(capEdge + 0.25, capEdge - 1.32, t) *
        smooth(-1.69, -1.42, angle) *
        smooth(leading + 0.12, leading - 0.11, angle)
      const insertion =
        smooth(8.52, 5.86, t) *
        smooth(-0.1 + 0.053 * t, 0.105 + 0.047 * t, angle) *
        smooth(1.25 - 0.092 * t, 0.99 - 0.083 * t, angle)
      const triRoot = 14.41 - 6.55 * lobe(a, 2.3, 0.48) - 4.6 * lobe(a, -2.43, 0.46)
      const triceps =
        smooth(triRoot - 1, triRoot + 1.51, t) *
        smooth(triEdge + 0.25, triEdge - 1.5, t) *
        smooth(0.02, -0.24, c - 0.11 * b)
      const split = bell(angle, leading, 0.103) * smooth(10, 5, t)
      shade -= 0.43 * split + 0.41 * max(0, b) * smooth(8, 0, t)
      const tail = bell(t, triRoot, 1.06) * smooth(0.04, -0.37, c)
      shade -= 0.22 * tail + 0.18 * triceps * pow(cos(5 * a - 0.052 * t), 6)
      r -= 0.275 * tail
      const relief = insertion * 1.13 + shoulder * 0.69 - 0.39 * split
      return { c, b, h: c * (u + r), n: b * (w + r), insertion, shoulder, triceps, shade, relief }
    })
  })
  for (let { rings, rim } of arms) {
    for (let i = 0; i < rings.length; i++)
      for (let j = 0; j < 64; j++) {
        const { insertion, shoulder, triceps, shade } = shapes[i][j],
          id = rim[j],
          blend = smooth(0, 4, armRows[i])
        paint(
          rings[i][j],
          mix(sculptShade[id], shade, blend),
          mix(muscleWeights.chest[id], insertion, blend),
          mix(muscleWeights.frontShoulder[id], shoulder, blend),
          triceps
        )
      }
  }
  // A palm shares the last wrist loop. The local grip origin is the bar axis.
  const palm = [
    [-4.4, 3.76, -0.21, 2.53],
    [-3.3, 4.32, -0.67, 2.54],
    [-2.3, 4.45, -1.4, 1.96],
    [-1, 4.47, -2.37, 1.4],
    [0.3, 4.43, -2.69, 1.26],
    [1.42, 4.18, -2.4, 1.02],
    [2, 3.82, -2.14, 0.68],
    [2.35, 3, -2.18, 0.08]
  ]
  for (let arm of arms) {
    let last = arm.rings.at(-1)
    arm.palm = []
    for (let [y, w, z, r] of palm) {
      let next = body.ring(64, a => {
        let id = body.pt(0, 0, 0)
        const x = -w * cos(a),
          dorsal = max(0, -sin(a))
        let knuckle = 0
        for (let i = 0; i < 4; i++) knuckle += bell(x, (i - 1.5) * (2.11 + 0.097 * y), 0.68)
        const pad = bell(x, -2.57, 1.43) * bell(y, -3, 1.6)
        paint(id, 0.82 + 0.13 * dorsal - 0.21 * (1 - knuckle) * dorsal - 0.18 * pad)
        arm.palm.push([
          id * 3,
          x,
          y,
          z + r * sin(a) - dorsal * knuckle * (0.26 + 0.47 * bell(y, 0.48, 1.21)) + pad * max(0, sin(a)) * 0.8
        ])
        return id
      })
      body.join(last, next, arm.s < 0)
      last = next
    }
  }
  // Relax the irregular shoulder patch across its shared boundary.
  const adjacency = new Map()
  for (let k of [0, 1]) for (let id of [...holes[k], ...arms[k].rings.slice(0, 15).flat()]) adjacency.set(id, new Set())
  for (let i = 0; i < body.idx.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      let row = adjacency.get(body.idx[i + j])
      if (row) row.add(body.idx[i + ((j + 1) % 3)]).add(body.idx[i + ((j + 2) % 3)])
    }
  }
  const relax = [...adjacency].map(([id, adj]) => [id * 3, [...adj].map(k => k * 3)])
  // Filter only the transition between the dense chest and the swept shoulder.
  for (let mask of Object.values(muscleWeights)) {
    for (let pass = 0; pass < 2; pass++) {
      const src = mask.slice()
      for (let [id, adj] of adjacency) {
        let sum = 0
        for (let j of adj) sum += src[j]
        mask[id] = mix(src[id], sum / adj.size, 0.63)
      }
    }
  }
  for (let name in muscleWeights) muscleWeights[name] = Float32Array.from(muscleWeights[name])
  sculptShade = Float32Array.from(sculptShade)
  const template = Float32Array.from(body.p),
    scratch = new Float32Array(body.p.length)
  function smoothShoulders() {
    for (let n = 0; n < 5; n++) {
      for (let [i, adj] of relax) {
        let x = 0,
          y = 0,
          z = 0
        for (let k of adj) {
          x += body.p[k]
          y += body.p[k + 1]
          z += body.p[k + 2]
        }
        scratch[i] = mix(body.p[i], x / adj.length, 0.56)
        scratch[i + 1] = mix(body.p[i + 1], y / adj.length, 0.56)
        scratch[i + 2] = mix(body.p[i + 2], z / adj.length, 0.56)
      }
      for (let [i] of relax) {
        body.p[i] = scratch[i]
        body.p[i + 1] = scratch[i + 1]
        body.p[i + 2] = scratch[i + 2]
      }
    }
  }
  body.build()
  body.obj.frustumCulled = false
  const L = 32,
    F = 26,
    dx = 23,
    gripX = 41,
    heel = 5.45,
    lock = sqrt((L + F) ** 2 - dx ** 2) - 0.014
  function poseArm(arm, rise) {
    const { s, rim, rings, shoulder, elbow, wrist, grip } = arm
    // Intersect the two spheres of constant bone length. Projecting the pole
    // vector into the elbow circle keeps the bend on the same side throughout.
    const S = v(18, 55 + 1.6 * rise, 0),
      W = v(gripX, bar.position.y - heel, bar.position.z)
    const axis = W.clone().sub(S),
      d = axis.length()
    axis.normalize()
    const pole = v(1, 0, 0.65)
    pole.addScaledVector(axis, -axis.dot(pole)).normalize()
    const along = (L * L - F * F + d * d) / (2 * d)
    const E = S.clone()
      .addScaledVector(axis, along)
      .addScaledVector(pole, sqrt(max(0, L * L - along * along)))
    const U = E.clone().sub(S).normalize(),
      V = W.clone().sub(E).normalize(),
      N = v().crossVectors(U, V).normalize()
    const mirror = p => v(s * p.x, p.y, p.z)
    shoulder.copy(mirror(S))
    elbow.copy(mirror(E))
    wrist.copy(mirror(W))
    grip.position.set(s * gripX, bar.position.y, bar.position.z)
    for (let [i, x, y, z] of arm.palm) {
      body.p[i] = s * (gripX + x)
      body.p[i + 1] = bar.position.y + y
      body.p[i + 2] = bar.position.z + z
    }
    const tangent = U.clone().add(V).normalize(),
      offset = E.dot(tangent),
      flexion = smooth(0.93, 0.25, U.dot(V))
    const point = v(),
      p = v(),
      start = v(),
      mid = v(),
      normal = v()
    for (let i = 0; i < armRows.length; i++) {
      const t = armRows[i],
        h = t - 32,
        w = smooth(-5.6, 5.6, h),
        f = smooth(42, 58, t)
      const A = U.clone().lerp(V, w).normalize(),
        B = v()
          .crossVectors(N, A)
          .lerp(v(-1, 0, 0), f)
          .normalize(),
        D = N.clone()
          .lerp(v(0, 0, 1), f)
          .normalize()
      // Let the cap follow the clavicle while the lower arm turns into the grip.
      const roll = 0.28 * rise * smooth(25, 8, t)
      B.applyAxisAngle(A, roll)
      D.applyAxisAngle(A, roll)
      const center = E.clone().addScaledVector(U, min(h, 0)).addScaledVector(V, max(h, 0))
      if (abs(h) < 5.6) center.addScaledVector(V.clone().sub(U), (5.6 - abs(h)) ** 2 / 22.4)
      const compression = 0.21 * bell(h, 3.1, 3.2) * (1 - U.dot(V))
      for (let j = 0; j < 64; j++) {
        const { c, b, h: height, n, relief } = shapes[i][j]
        const id = rings[i][j],
          idx = id * 3
        let size = 1 - compression * max(0, c)
        p.copy(center)
          .addScaledVector(B, height * size)
          .addScaledVector(D, n)
        // Keep the inner elbow skin on its own side of the flexion crease.
        if (c > 0 && abs(h) < 15) {
          const distance = p.dot(tangent) - offset
          const excess = 0.14 * abs(h) - distance * Math.sign(h)
          const blend = smooth(0.08, 0.5, c) * smooth(15, 10, abs(h)) * flexion
          p.addScaledVector(tangent, (h / hypot(h, 1.2)) * 0.5 * (excess + hypot(excess, 0.63)) * blend)
        }
        if (t < 8) {
          const u = t / 8,
            old = rim[j] * 3
          start.fromArray(body.p, old)
          start.x *= s
          normal.copy(B).multiplyScalar(c).addScaledVector(D, b)
          point.copy(S).addScaledVector(U, 8).addScaledVector(B, shapes[10][j].h).addScaledVector(D, shapes[10][j].n)
          // Round the acromion over the joint and tuck the underside into the axilla.
          mid
            .copy(S)
            .addScaledVector(U, 2.68)
            .addScaledVector(normal, 11.49 + 1.01 * max(0, -b) - 2.97 * max(0, b))
          mid.x += rise * (2.81 + 3.88 * c)
          mid.y += rise * (0.8 * c - 1.24)
          p.copy(start)
            .multiplyScalar((1 - u) ** 2)
            .addScaledVector(mid, 2 * u * (1 - u))
            .addScaledVector(point, u * u)
          p.addScaledVector(normal, relief * sin(PI * u))
        }
        body.p[idx] = p.x * s
        body.p[idx + 1] = p.y
        body.p[idx + 2] = p.z
      }
    }
  }
  function digit(parent, path, thumb = false) {
    const curve = new T.CatmullRomCurve3(path.map(([x, y, z]) => v(x, y, z))),
      radii = path.map(([, , , r], i) => [i / (path.length - 1), r])
    curve.arcLengthDivisions = 40 * (path.length - 1)
    const lengths = curve.getLengths()
    for (let i = 0; i < path.length; i++) radii[i][0] = lengths[40 * i] / lengths.at(-1)
    const count = 40,
      frames = curve.computeFrenetFrames(count, false)
    loft(parent, skin, 18, range(count + 1), (i, a) => {
      const t = i / count,
        p = curve.getPointAt(t)
      const normal = frames.normals[i].clone().multiplyScalar(cos(a)).addScaledVector(frames.binormals[i], sin(a))
      const back = thumb ? normal.z : (normal.y * p.y + normal.z * p.z) / hypot(p.y, p.z)
      const joint = thumb ? bell(t, 0.67, 0.078) : bell(t, 0.385, 0.063) + bell(t, 0.69, 0.059)
      const folds = thumb ? bell(t, 0.68, 0.016) : bell(t, 0.391, 0.017) + bell(t, 0.35, 0.013) + bell(t, 0.7, 0.019)
      const r = spline(radii, t)[0] * (1 + 0.1 * joint - 0.044 * folds + 0.079 * abs(sin(2 * a)))
      // Flatten the pads against the 28.4 mm shaft without moving the knuckles.
      const distance = hypot(p.y, p.z)
      p.addScaledVector(normal, r)
      if (!thumb && back < 0) {
        const scale = 1 + smooth(-0.42, -0.96, back) * smooth(3.22, 2.72, distance) * (1.414 / hypot(p.y, p.z) - 1)
        p.y *= scale
        p.z *= scale
      }
      return [p.x, p.y, p.z, 0.84 + 0.18 * back - 0.35 * folds - 0.21 * abs(normal.x) ** 4 - 0.21 * bell(t, 0.03, 0.1)]
    })
  }
  const nailTone = mat(0xe3e3e2, 0.41)
  for (let { grip, s } of arms) {
    grip.scale.x = s
    for (let i = 0; i < 4; i++) {
      const x = -3.08 + 2.07 * i,
        k = [1, 1.02, 0.97, 0.85][i],
        dy = [0.02, 0.16, 0.04, -0.15][i]
      digit(grip, [
        [x * 0.87, -0.82, -2.8, 1.22 * k],
        [x, 0.71, -2.77, 1.19 * k],
        [x, 1.56, -2.13, 0.99 * k],
        [x, 2.38 + dy, -1.19, 1.01 * k],
        [x, 2.31 + dy, 0.08, 0.94 * k],
        [x, 2.08 + dy, 1.32, 0.945 * k],
        [x - 0.05, 1.01 + dy, 2.09, 0.83 * k],
        [x - 0.12, 0.04 + dy, 2.34, 0.86 * k],
        [x - 0.19, -0.86, 2.14, 0.73 * k],
        [x - 0.25, -1.54 - dy, 1.69, 0.76 * k],
        [x - 0.27, -1.98 - dy, 1.31, 0.54 * k],
        [x - 0.27, -2.17 - dy, 1.12, 0.06]
      ])
      const nail = oval(grip, nailTone, x - 0.21, -1.754 - dy, 2.29 - (1 - k) * 0.65, 0.53 * k, 0.604 * k, 0.176)
      nail.rotation.x = 0.642
    }
    // Oppose the thumb across the index and middle fingers.
    digit(
      grip,
      [
        [-2.12, -4.08, -0.29, 1.47],
        [-3.19, -3.45, 0.46, 1.74],
        [-4.47, -2.63, 1.54, 1.36],
        [-4.59, -1.51, 2.47, 1.09],
        [-3.76, -0.88, 3.2, 1.05],
        [-2.81, -0.49, 3.56, 0.94],
        [-1.87, -0.37, 3.64, 0.91],
        [-1.34, -0.29, 3.54, 0.64],
        [-1.07, -0.22, 3.48, 0.05]
      ],
      true
    )
    let nail = oval(grip, nailTone, -2.04, -0.42, 4.482, 0.72, 0.593, 0.199)
    nail.rotation.z = 0.23
    nail.rotation.y = 0.12
  }
  // Cranial vault, temples, orbital rim, cheek planes and mandible.
  const head = group(),
    recess = mat(0x74767b),
    crease = mat(0x96979a)
  const skull = [
    [-38.5, 0, 53, 53],
    [-38.25, 2.47, 55.57, 50.84],
    [-37.5, 4.66, 57.95, 48.86],
    [-36, 6.32, 60.1, 46.5],
    [-34, 7.41, 61.47, 45.1],
    [-31, 7.94, 62.9, 44],
    [-28, 8.07, 63.51, 44.15],
    [-25.9, 7.74, 63.42, 45],
    [-24, 7.49, 62.53, 46.6],
    [-21.7, 7.4, 62.6, 48.4],
    [-19, 6.93, 62.45, 50.1],
    [-16.55, 6.39, 62.86, 52.6],
    [-15.1, 6.03, 62.68, 54.4],
    [-14, 5.19, 62.64, 55.75],
    [-12.8, 3.56, 62.33, 57.4],
    [-12, 1.74, 61.14, 58.8],
    [-11.22, 0.15, 58.9, 58.5]
  ]
  const nose = [
    [-27, 0.01, 1.66],
    [-25, 0.41, 1.28],
    [-24, 1.34, 1.09],
    [-22, 2.27, 1.04],
    [-20.58, 2.99, 1.08],
    [-20.14, 3.04, 1.14],
    [-19.73, 2.61, 1.18],
    [-19.34, 1.58, 0.92],
    [-19, 0.54, 0.56],
    [-18.56, 0, 0.6]
  ]
  function face(x, z) {
    let [w, h, b] = spline(skull, z)
    let y = (h + b) / 2 + (h - b) * 0.5 * sqrt(max(0, 1 - (x / max(0.001, w)) ** 2))
    x = abs(x)
    const F = (u, d, c, r) => bell(x, u, d) * bell(z, c, r)
    const [height, r] = spline(nose, z)
    return (
      y +
      height * g(x / r) +
      1.17 * F(1.19, 0.69, -19.98, 0.72) -
      0.4 * F(1.19, 0.67, -19.28, 0.34) +
      0.21 * F(0.39, 0.19, -18.55, 0.71) +
      0.8 * F(3.38, 2.45, -26 + 0.16 * x, 1.03) -
      1.04 * F(3.12, 1.7, -23.7, 1.3) +
      1.58 * F(4.45, 1.95, -21.35, 1.96) +
      0.89 * F(5.46, 1.1, -17.5, 2.7) -
      0.31 * F(4.74, 1.24, -18.67, 1.32) +
      0.96 * F(1.4, 2.69, -17.72, 2.13) +
      1.02 * F(0.4, 2.81, -13.88, 1.2) -
      0.46 * F(1, 1.7, -15.32, 0.47) +
      0.54 * F(0, 1, -24.6, 2.76)
    )
  }
  loft(
    head,
    skin,
    132,
    range(104, i => -38.5 + (27.28 * i) / 103),
    (z, a) => {
      if (a > PI) a -= tau
      a -= 0.436 * sin(a)
      let [w, h, b] = spline(skull, z),
        x = w * sin(a),
        y = cos(a) > 0 ? face(x, z) : (h + b) / 2 + (h - b) * 0.5 * cos(a)
      // Close crop, receding at the temples and faded down to the ears.
      const temple = abs(a)
      const hairline =
        -30.24 -
        0.48 * bell(temple, 0.57, 0.24) +
        3.02 * smooth(0.57, 1.06, temple) +
        4.44 * bell(temple, 1.22, 0.215) +
        7.68 * smooth(1.65, 2.51, temple)
      const crop = smooth(hairline + 0.48, hairline - 0.47, z)
      const depth = crop * (0.22 + 0.62 * smooth(-24, -33, z))
      x += depth * sin(a) * 0.44 * smooth(-38.5, -38, z)
      y += depth * cos(a) * 0.89 * smooth(-38.5, -38, z)
      z -= depth * smooth(-30, -38, z)
      const fade = mix(0.16, 0.48, smooth(-30, -23, z)) + 0.027 * sin(4367.53 * sin(a * 17.323 + z * 12.951))
      let eye = bell(abs(x), 3.2, 1.95) * bell(z, -23.85, 1.34)
      return [
        x,
        y,
        z,
        mix(
          0.88 +
            0.12 * cos(a) -
            0.52 * eye -
            0.32 * bell(z, -12, 1.86) -
            0.3 * bell(x, 0, 1.85) * bell(z, -19.45, 0.43) -
            0.12 * bell(abs(x), 4.7, 1.12) * bell(z, -18.54, 1.74),
          fade,
          crop
        )
      ]
    },
    true
  )
  for (let s of sides) {
    oval(head, recess, s * 0.94, face(0.94, -19.53), -19.53, 0.4, 0.15, 0.19)
    let ear = oval(head, flesh, s * 7.49, 53.2, -22.9, 1.33, 1.93, 2.92)
    ear.rotation.z = -s * 0.37
    oval(head, crease, s * 8.51, 53.62, -22.95, 0.38, 1.25, 1.83)
    line(
      head,
      flesh,
      range(12, i => [
        s * (8.58 - 0.28 * cos(i * 0.51) - 0.28 * sin(i * 0.51)),
        53.25 + 1.53 * cos(i * 0.51),
        -22.87 + 2.26 * sin(i * 0.51)
      ]),
      0.34
    )
    line(
      head,
      flesh,
      [
        [s * 8.76, 53.7, -21.83],
        [s * 8.97, 53.26, -23.54],
        [s * 8.71, 53.83, -24.24]
      ],
      0.22
    )
    oval(head, flesh, s * 8.46, 54.29, -22.58, 0.44, 0.53, 0.64)
    const onFace = (x, z, d) => [x * s, face(x, z) + d, z]
    // Inset almond-shaped eye and tapered orbital folds.
    const eyeZ = x => -23.58 - 0.093 * (x - 3)
    const eyeH = x => sin(PI * clamp((x - 1.67) / 3.22))
    loft(
      head,
      skin,
      16,
      range(23, i => 1.67 + (i * 3.22) / 22),
      (x, a) => {
        let z = eyeZ(x) + 0.39 * eyeH(x) * sin(a),
          y = face(x, z) + eyeH(x) * (0.29 + 0.26 * cos(a))
        let r = hypot(x - 3.17, z + 23.69)
        return [
          s * x,
          y,
          z,
          0.041 +
            0.16 * smooth(0.25, 0.36, r) +
            0.6 * smooth(0.47, 0.61, r) +
            0.27 * bell(x, 3.06, 0.127) * bell(z, -23.77, 0.14)
        ]
      },
      s < 0
    )
    for (let k of [-1, 1]) {
      const arc = range(13, i => {
        let x = 1.67 + (i * 3.22) / 12
        return onFace(x, eyeZ(x) + k * 0.43 * eyeH(x), 0.28 * eyeH(x))
      })
      line(head, k === 1 ? crease : recess, arc, k === 1 ? 0.046 : 0.101)
      const lid = range(16, i => {
        const x = 1.67 + (i * 3.22) / 15,
          h = eyeH(x)
        return onFace(x, eyeZ(x) + k * 0.666 * h, 0.162 * h - 0.124)
      })
      line(head, crease, lid, k === 1 ? 0.091 : 0.137)
    }
    loft(
      head,
      skin,
      10,
      range(19, i => 1.32 + i * 0.259),
      (x, a) => {
        let t = (x - 1.32) / 4.662,
          w = 0.326 * pow(max(0, sin(PI * t)), 0.57) * (1.4 - 0.9 * t)
        let z = -25.04 - 0.36 * sin(t * PI) + 0.18 * t + w * sin(a)
        return [s * x, face(x, z) + 0.075 * cos(a), z, 0.24 + 0.12 * t]
      },
      s < 0
    )
  }
  const mouth = x => -16.94 + 0.064 * bell(x, 0, 0.48) - 0.15 * (x / 2.51) ** 2
  for (let k of [-1, 1]) {
    loft(
      head,
      skin,
      12,
      range(25, i => i * 0.21 - 2.52),
      (x, a) => {
        const w = 1 - (x / 2.53) ** 2,
          z = mouth(x) + k * w * (0.217 + 0.054 * k)
        return [x, face(x, z) - 0.064 + 0.38 * w * cos(a), z + w * (0.31 + 0.051 * k) * sin(a), 0.79 + 0.08 * k]
      }
    )
  }
  line(
    head,
    recess,
    range(21, i => {
      let x = (i - 10) * 0.248,
        z = mouth(x)
      return [x, face(x, z) + 0.207 * (1 - (x / 2.52) ** 2), z]
    }),
    0.074
  )
  // Lower body with a swept knee and a continuous shin to the ankle.
  const leg = [
    [0, 8, 53.7, 54, 8.6, 9.7],
    [10, 12.8, 53.6, 64, 9.16, 9.27],
    [20, 17, 53.1, 74, 8.4, 8.9],
    [30, 21.35, 52, 84, 6.94, 7.38],
    [37, 23.81, 51.2, 91, 5.67, 6.36],
    [41, 25, 50, 95, 5.34, 5.83],
    [45, 25.64, 47.36, 97.2, 5.21, 5.31],
    [50, 26, 42.75, 98.05, 4.83, 4.71],
    [57, 26.5, 35.7, 98.35, 5.46, 5.56],
    [63, 27, 29.85, 98.57, 5.31, 5.41],
    [70, 27.47, 22.9, 98.88, 3.92, 4.35],
    [78, 28, 15, 99.27, 2.97, 3.4],
    [84, 28.5, 8.97, 99.64, 3.27, 3.43],
    [88, 29, 5, 99.8, 3.62, 3.7]
  ]
  function thigh(t, a, s, short = false) {
    const [x, y, z, w, h] = spline(leg, t),
      bend = (smooth(35, 50, t) * PI) / 2
    const m = (center, length, angle, width) => bell(t, center, length) * lobe(a, angle, width)
    // Sweep rectus femoris into the quad tendon between asymmetric vasti.
    const inner = 2.09 - 0.035 * (t - 27),
      outer = 0.92 + 0.052 * (t - 25)
    const quad = m(25.5, 9.6, 1.49 + 0.025 * (t - 25), 0.46)
    const tear = m(34, 5.2, 2.32 - 0.057 * (t - 33), 0.49)
    const vastus = m(26.9, 9, 0.46 + 0.033 * (t - 27), 0.53)
    const sep = m(28, 8, outer, 0.118) + m(29, 8, inner, 0.128)
    const sweep = m(29, 9, -0.23 + 0.046 * (t - 26), 0.14) + m(33, 6, 2.93 - 0.06 * (t - 33), 0.13)
    const fold = m(37.55 + 0.78 * cos(a), 0.97, 2.2, 0.52) + m(36, 1.14, 0.72, 0.51)
    let r =
      2.05 * quad + 2.14 * tear + 1.86 * vastus - 0.63 * sep - 0.51 * sweep - 0.49 * fold + 0.96 * m(28, 8, -0.82, 0.52)
    let shade = 0.97 - 0.41 * sep - 0.46 * sweep - 0.44 * fold - 0.22 * bell(t, 22, 2.3) - 0.13 * lobe(a, PI, 0.7)
    // Faceted patella, condyles and tibial tuberosity.
    const rim = hypot((t - 42.1) / 2.41, (a - 1.53) / max(0.31, 0.54 - 0.057 * (t - 42)))
    const socket = bell(rim, 1.16, 0.25) * bell(t, 43, 2.94)
    const cleft = m(44.69, 0.7, 0.31, 0.69) + m(44.91, 0.75, 2.85, 0.66)
    r += 1.13 * smooth(1.38, 0.48, rim) - 0.21 * socket + 0.65 * m(38, 3.7, 1.56, 0.31) + 0.85 * m(47, 2, 1.56, 0.3)
    r += 0.95 * m(42, 2.57, 0.29, 0.54) + 0.87 * m(42, 2.9, 2.76, 0.57) - 0.49 * cleft + 0.7 * m(47, 1.73, 0.26, 0.32)
    shade -= 0.32 * socket + 0.51 * cleft + 0.31 * m(45.21, 1.06, 1.56, 0.6) + 0.24 * m(40, 2.5, 0.88, 0.24)
    // Paired gastrocnemius heads, tibialis anterior, shin crest and Achilles.
    const calfSplit = m(59, 7, 4.76 + 0.024 * (t - 59), 0.18)
    const side = m(59, 10, 5.98 - 0.033 * (t - 59), 0.145) + m(60, 10, 3.27 + 0.027 * (t - 60), 0.16)
    const crest = 1.55 - 0.015 * (t - 55),
      shin = m(61, 12, crest, 0.19)
    r += 2.01 * m(60, 7.3, 4.13, 0.59) + 1.74 * m(57.5, 6.6, 5.41, 0.54) - 0.54 * calfSplit - 0.49 * side
    r +=
      1.13 * m(57, 9.25, 0.87, 0.42) + 0.86 * shin - 0.41 * m(60, 11, crest + 0.33, 0.19) + 0.53 * m(67, 10, 0.04, 0.38)
    r +=
      0.62 * m(74, 7, 4.7, 0.29) +
      0.41 * m(76, 8, 1.17, 0.2) +
      0.86 * m(81, 1.5, 0.05, 0.37) +
      0.76 * m(79.93, 1.55, 3.12, 0.39)
    shade -= 0.46 * calfSplit + 0.5 * side + 0.41 * m(60, 12, crest + 0.31, 0.15) + 0.31 * m(60, 11, crest - 0.28, 0.13)
    shade -=
      0.31 * m(71, 8, 4.19, 0.21) + 0.33 * m(71, 8, 5.2, 0.23) + 0.23 * m(63, 10, 0.45, 0.12) + 0.24 * bell(t, 81, 1.7)
    if (short)
      r =
        1.46 +
        0.61 * r +
        (0.41 * sin(8 * a + t * 0.18) + 0.22 * sin(13 * a - t * 0.3) + 0.28 * cos(15 * a - 0.32 * t) * bell(t, 12, 4)) +
        0.29 * bell(t, 21, 0.44) +
        0.35 * bell(t, 19.77, 0.56)
    // Sink the proximal leg openings inside the shorts at the hips.
    const taper = short ? 0.695 + 0.305 * smooth(-1, 4.5, t) : 1
    const height = (h + r) * sin(a) * taper
    return [
      s * (x + (w + r) * cos(a) * taper),
      y + height * cos(bend),
      z + height * sin(bend) + (short ? 1.5 * sin(a) - 1.24 * cos(a) : 0),
      max(0.32, shade)
    ]
  }
  cloth.side = T.DoubleSide
  loft(
    scene,
    cloth,
    56,
    [
      [41, 15.79, 66.23, 45.7],
      [41.4, 16.02, 66.55, 45.49],
      [44.5, 16.58, 66.42, 44.85],
      [45, 16.38, 66.07, 44.77],
      [46, 16.85, 66.11, 44.66],
      [50, 18.1, 65.6, 44],
      [55, 18.71, 65, 44],
      [61, 18.3, 63.7, 44],
      [65, 14.49, 59, 46],
      [67, 5, 55.6, 51],
      [68, 0, 54, 54]
    ],
    ([z, w, y, b], a) => [w * cos(a), (y + b) / 2 + sin(a) * ((y - b) / 2 + 0.21 * cos(18 * a)), z]
  )
  loft(scene, charcoal, 64, [41.3, 41.56, 42.5, 43.9, 44.38], (z, a) => [
    cos(a) * (16.15 + 0.2 * (z - 41)),
    56 + 10.71 * sin(a),
    z
  ])
  for (let s of sides) {
    loft(
      scene,
      skin,
      64,
      range(110, i => 18 + (i * 70) / 109),
      (t, a) => thigh(t, a, s),
      s < 0
    )
    loft(
      scene,
      cloth,
      44,
      [0, 1.5, 3, 4.5, 6, 7.5, 9, 11, 13, 15, 16, 17, 18, 19, 19.56, 20, 20.6, 21, 21.44, 21.64],
      (t, a) => thigh(t, a, s, true),
      s < 0
    )
    loft(
      scene,
      charcoal,
      48,
      [20.05, 20.22, 20.44, 20.64],
      (t, a) => thigh(t, a, s, true).map((x, i) => x + (i === 0 ? s * 0.12 * cos(a) : i === 1 ? 0.12 * sin(a) : 0)),
      s < 0
    )
    let shoe = group()
    shoe.position.set(s * 28.5, 0, 99.5)
    shoe.rotation.y = s * 0.24
    feet.push(shoe)
    const sole = [
      [-6.5, 0, 4],
      [-5.52, 3.25, 4.5],
      [-3.7, 4.35, 4.2],
      [0, 4.69, 3.9],
      [5, 4.63, 3.6],
      [10, 5.16, 3.4],
      [14.4, 5.52, 3.5],
      [18, 5.21, 3.89],
      [20, 4.14, 4.37],
      [21.6, 2.5, 5.3],
      [22.1, 0, 5.77]
    ]
    function outsole(m, o, h, r) {
      loft(shoe, m, 24, sole, ([z, w, b], a) => [
        w * r * Math.sign(cos(a)) * pow(abs(cos(a)), 0.56),
        max(0, z - 16) ** 2 * 0.056 + o + h * (1 + Math.sign(sin(a)) * pow(abs(sin(a)), 0.44)),
        z
      ])
    }
    outsole(black, 0, 0.66, 1)
    outsole(trim, 1.23, 0.95, 1.01)
    loft(
      shoe,
      charcoal,
      32,
      [
        [-6.3, 0, 9.4],
        [-5.54, 3.39, 12],
        [-3, 4.41, 12.3],
        [0, 4.68, 11.49],
        [4, 4.63, 12.88],
        [7, 4.66, 11.56],
        [10, 5.12, 9.34],
        [14.41, 5.4, 7.55],
        [18, 4.98, 7.4],
        [20, 3.72, 7.23],
        [21.81, 0, 6.25]
      ],
      ([z, w, h], a) => [w * cos(a), mix(1.6 + max(0, z - 17) ** 2 * 0.11, h, (sin(a) + 1) / 2), z]
    )
    for (let i = 0; i < 5; i++) {
      const z = 5.45 + i * 1.74,
        y = 12.7 - i * 1.07
      line(
        shoe,
        trim,
        [
          [-2.81, y - 0.94, z - 0.51],
          [0, y + 0.26, z],
          [2.81, y - 0.93, z + 0.51]
        ],
        0.295,
        6,
        6
      )
    }
    for (let k of sides)
      line(
        shoe,
        black,
        [
          [k * 4.24, 8, -3],
          [k * 4.4, 5, 3],
          [k * 4.47, 6, 8],
          [k * 4.34, 6, 12]
        ],
        0.47
      )
  }
  // Batch rigid components while preserving the independently moving grip and bar frames.
  function batch(root) {
    root.updateMatrixWorld(true)
    const inverse = root.matrixWorld.clone().invert(),
      groups = new Map()
    root.traverse(o => {
      if (!o.isMesh) return
      if (!groups.has(o.material)) groups.set(o.material, [])
      groups.get(o.material).push(o)
    })
    for (let [material, list] of groups) {
      if (list.length < 2) continue
      const geo = new T.BufferGeometry(),
        indices = [],
        coords = [],
        normals = [],
        colors = []
      for (let item of list) {
        const matrix = inverse.clone().multiply(item.matrixWorld)
        const src = item.geometry.applyMatrix4(matrix),
          offset = coords.length / 3
        const { position, normal, color } = src.attributes
        for (let i = 0; i < position.count * 3; i++) {
          coords.push(position.array[i])
          normals.push(normal.array[i])
          if (color) colors.push(color.array[i])
        }
        const index = src.index?.array
        for (let i = 0; i < (index?.length || position.count); i++) indices.push(offset + (index ? index[i] : i))
        item.removeFromParent()
        src.dispose()
      }
      geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
      geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
      if (colors.length) geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
      geo.setIndex(indices)
      mesh(root, geo, material)
    }
  }
  for (let root of [bench, ...bar.children.filter(o => o.isGroup), head, ...feet, ...arms.map(a => a.grip)]) batch(root)
  shadow(0, 25, 132, 251, 0.27)
  shadow(0, 0, 218, 126, 0.12)
  shadow(0, -33, 220, 48, 0.32)
  shadow(0, 67, 111, 42, 0.34)
  for (let s of sides) {
    shadow(77 * s, 6, 63, 99, 0.14)
    shadow(57 * s, -33, 37, 34, 0.59)
    shadow(21 * s, 67, 37, 34, 0.66)
    shadow(30 * s, 105, 31, 58, 0.57)
    shadow(32 * s, 114, 22, 27, 0.5)
  }
  // Maximise contact along every projected triangle edge within the cylinder's radius.
  const edges = []
  for (let i = 0; i < body.idx.length; i += 3) {
    let ids = body.idx.slice(i, i + 3).map(x => 3 * x)
    if (ids.some(j => body.p[j + 2] >= -3 && body.p[j + 2] <= 19 && body.p[j + 1] > 59))
      for (let k = 0; k < 3; k++) edges.push([ids[k], ids[(k + 1) % 3]])
  }
  function clearance(z) {
    let ymax = 0
    for (let [j, k] of edges) {
      let radius = max(abs(body.p[j]), abs(body.p[k])) < 14 ? 1.42 : 1.44
      let y = body.p[j + 1],
        a = body.p[j + 2] - z,
        b = body.p[k + 2] - z,
        dy = body.p[k + 1] - y
      if (min(a, b) > radius || max(a, b) < -radius) continue
      let t = b === a ? +(dy > 0) : clamp(((radius * dy * Math.sign(b - a)) / hypot(dy, b - a) - a) / (b - a))
      let h = mix(a, b, t)
      ymax = max(ymax, y + t * dy + sqrt(max(0, radius ** 2 - h * h)))
    }
    return ymax
  }
  let bottom
  function barPoint(down, rise = 1 - down) {
    return v(0, mix(bottom, 56.6 + lock + heel, rise), 15 * down + 1.5 * sin(PI * down))
  }
  // down: 0 = arms straight, 1 = bar on the chest.
  function pose(down) {
    const rise = 1 - down
    for (let rim of holes)
      for (let id of rim) {
        let k = 3 * id
        body.p[k] = template[k]
        body.p[k + 1] = template[k + 1]
        body.p[k + 2] = template[k + 2]
      }
    for (let { id, y, breath } of chest) body.p[id * 3 + 1] = y + breath * down * 0.57
    if (!bottom) bottom = clearance(15) + 0.001
    bar.position.copy(barPoint(down, rise))
    // The shaft is level and centred. Mirror the same skin deformation and
    // bone landmarks exactly, keeping finger frames rigid around the shaft.
    const [left, right] = arms
    poseArm(right, rise)
    for (let name of ['shoulder', 'elbow', 'wrist']) {
      left[name].copy(right[name])
      left[name].x *= -1
    }
    left.grip.position.copy(right.grip.position)
    left.grip.position.x *= -1
    const dest = left.rings[0][0] * 3,
      src = right.rings[0][0] * 3,
      len = right.rings.length * 64 * 3
    body.p.copyWithin(dest, src, src + len)
    for (let k = dest; k < dest + len; k += 3) body.p[k] *= -1
    for (let [i, x, y, z] of left.palm) {
      body.p[i] = -(gripX + x)
      body.p[i + 1] = bar.position.y + y
      body.p[i + 2] = bar.position.z + z
    }
    smoothShoulders()
    body.update()
  }
  pose(1)
  pose(0)
  return { bar, arms, body, chest, barPoint, pose, applyMuscleLevels }
}
