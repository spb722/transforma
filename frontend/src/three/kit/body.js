// A centimetre rig. The artist's coordinates on the trunk run down from the clavicles.
// Build the topology and masks once. Animation only moves joint frames.
import * as T from 'three'

export function createBody() {
  const scene = new T.Group()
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
  const flesh = mat(0xe0dfdf),
    skin = mat(0xffffff, 0.86, 0, { vertexColors: true, side: T.DoubleSide }),
    charcoal = mat(0x222630),
    trim = mat(0x434954)
  const black = mat(0x101319)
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
  function oval(parent, m, x, y, z, w, h, d, n = 16) {
    let o = mesh(parent, new T.SphereGeometry(1, n, (n * 0.625) | 0), m, x, y, z)
    o.scale.set(w, h, d)
    return o
  }
  function line(parent, m, points, r, n = 6, count = points.length * 2) {
    return mesh(parent, new T.TubeGeometry(new T.CatmullRomCurve3(points.map(a => v(...a))), count, r, n, false), m)
  }
  const neutral = new T.Color(0xe0dfdf),
    primary = new T.Color(0xf41323),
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


  const body = new Surface(), holes = [], hems = [], sides = [1, -1]
  const rad = PI / 180, X = v(1,0,0), Y = v(0,1,0), Z = v(0,0,1), down = v(0,-1,0)
  const quat = () => new T.Quaternion()
  const spin = (axis, angle) => quat().setFromAxisAngle(axis, angle)
  const rotate = (q, p) => p.clone().applyQuaternion(q)
  const offset = (p, q, ...xyz) => v(...xyz).applyQuaternion(q).add(p)
  const bones = [], indices = [], weights = []
  const fibers = [], masks = {}, paths = {}, shoulderPatch=[], legPatch=[], elbowPatch=[]
  const hipWidth = 9.35, width = 21.3, rise = 47, anchor = v(0,95,0)
  function bone(name, p, rotation = quat()) {
    const obj = new T.Bone()
    obj.name = name
    obj.position.copy(p)
    obj.quaternion.copy(rotation)
    obj.slot = bones.length
    bones.push(obj)
    scene.add(obj)
    return obj
  }
  function blend(id, a, b = a, t = 0, c = a, f = 0) {
    const i = id * 4
    indices[i] = a.slot
    indices[i+1] = b.slot
    indices[i+2] = c.slot
    indices[i+3] = 0
    weights[i] = (1-t)*(1-f)
    weights[i+1] = t*(1-f)
    weights[i+2] = f
    weights[i+3] = 0
  }
  function mark(id, key, strength) {
    if (strength > 0.001) (masks[key] ??= []).push(id, min(1,strength))
  }
  function trace(key,id) {
    if (body.p[3*id] > 0) (paths[key] ??= []).push(id)
  }
  const spine = [0,16,32,47].map(y => bone('spine'+y, v(0,95+y,0)))
  const pelvis = bone('pelvis',anchor)
  const neck = bone('neck',v(0,154,0))
  const rig = sides.map(s => {
    const shoulder = v(s*width,142,0), hip = v(s*hipWidth,95,0)
    const rest = spin(Z,s*40*rad)
    const arm = (name,t=0,q=rest) => bone(name+s,offset(shoulder,rest,0,-t,0),q)
    const leg = (name,t=0) => bone(name+s,offset(hip,quat(),0,-t,0))
    return { s, rest, shoulder, hip,
      collar: arm('clavicle',0,quat()), blade: arm('scapula',0,quat()),
      cap: arm('deltoid',0,spin(Z,s*65*rad)), upper: arm('upper'), humerus: arm('humerus'),
      elbow: arm('elbow',32), fore: arm('fore',32), radius: arm('radius',32), pronator: arm('pronator',32), ulna: arm('ulna',32),
      upperTwist: arm('upperTwist'),
      wrist: arm('wrist',58), hand: arm('hand',63.5),
      seat: leg('seat'), thigh: leg('thigh'), knee: leg('knee',44),
      shin: leg('shin',44), ankle: leg('ankle',87), toe: leg('toe',87)
    }
  })
  const shorts = new T.Color(0x323640)
  const fabric = (id,shade) => temp.copy(shorts).multiplyScalar(shade).toArray(body.c,3*id)

  // All dimensions are centimetres. Longitudinal stations are measured from the shoulder.
  const torso = [
    [-23, 3.4, 57, 52],
    [-19, 4.82, 58, 49.8],
    [-16, 5.25, 59.4, 48.5],
    [-13, 5.35, 60.2, 47.7],
    [-11, 6.43, 60.5, 46.85],
    [-9, 9.91, 61.2, 46.12],
    [-8, 13.7, 61.8, 45.3],
    [-6, 17.3, 62.7, 45],
    [0, 19.7, 64.8, 44.3],
    [6, 19.4, 66, 44.3],
    [12, 18.85, 66.9, 44.3],
    [17, 18.2, 67, 44.7],
    [22, 17.1, 66.9, 46.2],
    [30, 15.2, 66, 49],
    [37, 14.5, 65.4, 48.4],
    [43, 15.5, 65, 46],
    [49, 16.6, 64.8, 44],
    [57, 16.4, 63, 44],
    [64, 14, 60, 46]
  ]

  const stations = [-22,-19,-16,-14,-13,-12,-11,-10,-9,
    ...range(17,i=>-8+i), ...range(27,i=>9+i),35.5,36,36.4,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52]
  const rows = stations.flatMap((z,i)=>z>=8 && z<35 ? [i,i+0.5] : [i])
  const columns = range(65)
  const frontSeam = [],
    backSeam = []
  for (let sign of sides) {
    let grid = []
    for (let [rowIndex, i] of rows.entries()) {
      const z0 = (stations[Math.floor(i)] + stations[Math.ceil(i)]) / 2
      const section=spline(torso,z0)
      let row = []
      for (let j of columns) {
        if ((j === 0 || j === 64) && sign === -1) {
          row.push((j ? backSeam : frontSeam)[rowIndex])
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
        let [width, top, base] = z===z0 ? section : spline(torso, z)
        let x = width * sin(a),
          y = (top + base) / 2 + (cos(a) * (top - base)) / 2
        let f = smooth(0.15, 0.84, cos(a)),
          shade = 1,
          pec = 0,
          grain = 0,
          front = 0
        if (a < 1.58) {
          // Pectoral fan with a tapered insertion, lower fold and a sternal groove.
          const lower = 15.59 - 0.042 * (x - 5.33) ** 2 - 0.9 * bell(x, 0, 2) - 0.033 * max(0, x - 11) ** 2
          const upper = -3.63 + 5.21 * bell(x, 0, 4.1) + 3.83 * smooth(9, 16, x)
          const sternum = 0.4 + 0.012 * (z - 8) ** 2
          const border = min(z - upper, lower - z, (x - sternum) * 1.32)
          const fan = smooth(-1.35, 2.92, border) * smooth(18, 14.6, x)
          // Fan the fibers from the sternum towards the upper arm.
          const phase = (z - 3.6 + 0.014*(x-6)**2) * (1.98+0.066*x)
          grain = fan * 0.25 * (0.5+0.5*cos(phase))**2
          const groove = bell(x, 0, 0.8) * bell(z, 8, 8),
            fold = bell(z, lower, 1.08) * smooth(17, 12, x)
          y += fan * (0.91 + 1.28 * bell(x, 8, 6) * bell(z, 9, 6.51)) - 0.59 * groove - 0.36 * fold
          y += 2.43 * bell(x, 14, 5.3) * bell(z, 4, 8.4)
          pec = smooth(-1.17, 1.36, border) * smooth(17.48, 15.86, x)
          shade -= 0.28 * groove + 0.19 * fold + fan * (0.04 * smooth(9, 15, z))
          front = smooth(11, 15, x) * smooth(upper + 1, upper - 1, z) * smooth(-7, -3, z)
          shade -= 0.27 * bell(z, upper, 0.78) * smooth(8, 14, x)
          let collar = bell(z, -3.6 - 0.16 * x + 1.6 * bell(x, 1, 3), 1) * smooth(17, 12, x)
          y +=
            0.82 * collar -
            0.9 * bell(x, 0, 2) * bell(z, -4.5, 2.8) +
            0.91 * bell(x, 2.16 - 0.31 * (z + 9), 0.94) * bell(z, -10.7, 5.54)
          // Rectus, linea alba, costal margin and serratus.
          let span = 6.8 - 0.065 * (z - 19),
            ab = smooth(span + 1, span - 1.5, x) * smooth(0, 1.6, x) * smooth(36,33,z)
          let az = z + 0.032 * (x - 3) ** 2 + 0.24 * sin(z * 0.42)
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
          for (let c of [19.4, 23.6, 27.8]) {
            let serr = bell(x, 12.8 + (21 - c) * 0.52, 3.44)
            y += serr * 0.71 * bell(z + 0.53 * (x - 12), c, 1.57)
            shade -= 0.21 * serr * bell(z + 0.53 * (x - 12), c + 1.8, 0.9)
          }
          y -= 0.7 * bell(z, 39 + (12 - x) * 1.23, 1.25) * smooth(5, 11, x)
        }
        shade *= 1 - 0.06 * smooth(0, -1, cos(a)) - 0.19 * bell(z, -12.8, 3.2) * f - 0.13 * bell(z, -4 - 0.15 * x, 0.76)
        const lat = bell(z, 16, 11) * lobe(a, 1.73, 0.35),
          flank = bell(z, 22, 10) * lobe(a, 1.35 + 0.023 * (z - 21), 0.11)
        x += 0.85 * lat - 0.43 * flank
        shade -= 0.31 * flank + 0.23 * bell(z, 11, 4) * lobe(a, 1.52, 0.53)


        const rear = smooth(0.08,-0.33,cos(a))
        const valley = bell(x,0,1.45)*smooth(-15,-4,z)
        const diamond = z < -5 ? 15 + (z+5)*1.18 : 14.5 - (z+5)*0.51 - 2.2*bell(z,7,6)
        const trap = smooth(-1,1.2,diamond-x)*smooth(25,18,z)*smooth(-16,-9,z)
        const wing = 12 - 0.52*(z-14)
        const blade = smooth(wing-2,wing+1,x)*smooth(-6,3,z)*smooth(20,13,z)
        const sweep = 3.2 + 0.65*(31-z)
        const border = z - 14 + 0.58*(x-11)
        const latMask = smooth(-1.3,1.3,border)*smooth(37,33,z+0.06*(x-8)**2)*smooth(2,4,x)
        const erector = bell(x,3.3+0.045*(z-25),2.6)*smooth(12,23,z)*smooth(44,31,z)
        const notch = bell(x,diamond,0.68)*bell(z,6,11)
        const cut = bell(border,0,1.15)*bell(x,12,5.2)
        const spineLine = bell(z,1.5-0.26*(x-9),0.85)*bell(x,11,5.8)
        const teres = bell(x,14,4.4)*bell(z,10.6-0.6*(x-12),2.35)
        const rhomboid = bell(x,5,4.8)*bell(z,6-0.48*(x-7),5)
        const back = trap*(0.58+0.42*bell(z,-4,5)) + 1.5*blade + 1.54*smooth(-2,3,border)*bell(z,21,10)*bell(x,sweep,7)
          + 1.24*teres + 1.17*rhomboid - 0.47*spineLine
          + 0.94*bell(x,10,4.8)*bell(z,5,4) + 0.84*bell(x,10,4.4)*bell(z,20,6)
          + 1.77*erector - 0.82*valley - 0.21*notch - 0.31*cut
        const tendon=bell(x,3.4+0.38*(z+12),1.4)*bell(z,-10,5)
        y -= rear*(back+0.78*tendon-0.52*bell(z,-8,1.78))
        // Soften the nape where the close crop meets the neck.
        shade *= 1-0.43*smooth(-13.5,-17,z)*smooth(1.24,2.6,a)
        shade -= rear*0.21*bell(x,4.8+0.5*(z+12),0.92)*bell(z,-10,5)
        shade -= rear*(0.3*valley+0.15*notch+0.13*cut+0.29*spineLine+0.21*bell(z,8-0.55*(x-12),0.9)*bell(x,14,4.6)+0.15*bell(x,6.1,0.8)*bell(z,29,8))
        // Waistband and seat replace the underlying surface, sharing every seam.
        const cloth = smooth(35,36,z)
        const butt = bell(z,49,8.6)*bell(x,8,6.6)*rear
        const seam = bell(x,0,1.22)*rear*smooth(42,51,z)
        const band = bell(z,36.4,0.55)+0.52*bell(z,39.2,0.49)
        x += cloth*(0.82+0.64*smooth(40,51,z)+0.3*band)*sin(a)
        const pleat = bell(z,41+0.41*x,1.1)*bell(x,11,5)*smooth(0,0.6,cos(a))
        y += cloth*((0.86+0.34*band)*cos(a)-1.52*butt+0.5*seam-0.48*pleat
          + rear*smooth(38,49,z)*1.54)

        const id = body.pt(sign*x,142-z,y-55,max(0.26,shade))
        shoulderPatch.push([id,smooth(7,15,x)*smooth(17,6,z)*smooth(-14,-7,z)])
        const r = rig[sign===1?0:1]
        const level = clamp((rise-z)/47)*3, lo = min(2,Math.floor(level))
        const lift = smooth(4,18,x)*smooth(25,6,z)*smooth(-16,-6,z)
        if (z < -8) blend(id,spine[3],neck,smooth(-8,-19,z),r.collar,lift)
        else if (z > 39) {
          const bend=smooth(39,53,z), side=smooth(0,9,x)
          blend(id,spine[0],pelvis,bend*(1-side)/(1.001-bend*side),r.seat,bend*side)
          legPatch.push([id,bend])
        }
        else blend(id,spine[lo],spine[lo+1],level-lo,rear>0.5?r.blade:r.collar,lift)
        if (z>=35.5) {
          fabric(id,(z<39?0.61:1.06)+band*0.32-0.22*seam-0.29*pleat)
          mark(id,'glutes',rear*smooth(40,43,z-0.039*(x-9)**2)*smooth(0,2,x))
          if(j===58 && z>=43) trace('glutes',id)
        } else if (a<1.58) {
          fibers[id]=grain
          mark(id,'chest',pec)
          mark(id,'frontDelts',front)
          const blocks = min(abs(z-19.5),abs(z-25.4),abs(z-31.8))
          mark(id,'abs',smooth(16,18.4,z)*smooth(35.8,33.8,z)*smooth(7.9,5.8,x+0.058*(z-19)+0.08*blocks**2)*smooth(0,1,x))
          if(z===8 && pec>0.55) trace('chest',id)
          if(j===6 && z>=18 && z<=34) trace('abs',id)
        } else {
          mark(id,'traps',rear*trap)
          mark(id,'upperBack',rear*(1-trap)*smooth(-5,-2,z)*smooth(1.3,-1.3,border)*smooth(2,4,x))
          mark(id,'lats',smooth(1.48,1.79,a)*latMask*(1-trap)*smooth(0,2,x-2.1-0.019*(z-23)**2))
          const flow = x*1.21+z*(0.48+0.012*x)
          fibers[id]=0.14*mix(cos((z+0.47*x)*1.17)**4,cos(flow)**4,smooth(-3,3,border))
          mark(id,'lowerBack',rear*smooth(15,20,z)*smooth(35.5,33,z)*smooth(7.2,5,x+0.024*(z-27)**2)*smooth(0,2,x))
          if(j===60 && z>=-9 && z<=16) trace('traps',id)
          if(j===53 && z>=4 && z<=13) trace('upperBack',id)
          if(j===48 && z>=12 && z<=29) trace('lats',id)
          if(j===61 && z>=20 && z<=35) trace('lowerBack',id)
        }
        row.push(id)
        if (j === 0) frontSeam[rowIndex] = id
        if (j === 64) backSeam[rowIndex] = id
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
    for (let j = 0; j < 64; j++) {
      const i = 17 + max(-8, min(8, j <= 16 ? j : j <= 48 ? 32 - j : j - 64)),
        h = 29 + max(-8, min(8, j <= 32 ? j - 16 : 48 - j))
      rim.push(grid[rows.indexOf(i)][columns.indexOf(h)])
    }
    hems.push(grid.at(-1))
    holes.push(rim)
  }
  const armProfile = [
    [8, 6.17, 5.58],
    [11, 5.72, 5.14],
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

  const armRows = [...range(11,i=>i*.8),...range(19,i=>9+i),...range(20,i=>28+i*.5),...range(21,i=>38+i)]
  // The outside of the cap rolls from the top of the shoulder towards the
  // underside of the sleeve as the arm goes overhead. Bake the three heads
  // together at each elevation so they share one edge at the insertion.
  const caps = []
  let levelArm = 0, highArm = 0
  function deltoid(t,a,turn,spread,front,back) {
    const angle = a + PI/2 - turn
    const arc = Math.atan2(sin(angle),cos(angle))
    const edge = 7.6 + 7.9*lobe(arc,0,0.85)
    const fan = smooth(edge+1,edge-1,t) *
      smooth(spread+0.17,spread-0.17,abs(arc)+0.035*max(0,t-6))
    const taper = smooth(6,15,t)
    const side = smooth(0.93-0.41*taper,0.58-0.41*taper,abs(arc))
    return [fan*smooth(front-0.2,front+0.18,arc),fan*side,fan*smooth(back+0.2,back-0.18,arc)]
  }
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
      const capLine = bell(t, capEdge, 1.32) * smooth(-0.45, 0.2, c - 0.36 * b)
      const belly = m(19.9, 6.8, 0.08, 0.71),
        brach = m(24, 4.9, -1.02, 0.39)
      const furrow = m(20, 7, -0.8 + 0.04 * (t - 20), 0.13) + m(20, 7, 0.98 - 0.027 * (t - 20), 0.15)
      const divide = m(20, 8, -1.56 + 0.019 * (t - 20), 0.16) + m(20, 8, 1.45 + 0.032 * (t - 20), 0.15)
      // Two heads flank the common tendon. Their distal ends form a horseshoe.
      const long = m(16.8, 8.3, 2.49 + 0.029 * (t - 18), 0.67),
        outer = m(17.2, 7.5, -2.24 - 0.041 * (t - 18), 0.55)
      const notch = m(21, 6, 3.12, 0.19 + 0.04 * max(0, t - 21))
      const triEdge = 28.7 - 6.6 * lobe(a, PI, 0.49) - 4.2 * lobe(a, -1.62, 0.39) - 2.8 * lobe(a, 1.52, 0.35)
      const triLine = bell(t, triEdge, 1.05) * smooth(0.05, -0.5, c)
      let r = 1.13 * cap + 0.53 * front - 0.14 * capLine + 1.94 * belly + 1.12 * brach - 0.42 * furrow - 0.52 * divide
      r += 1.69 * long + 1.76 * outer - 0.51 * notch - 0.3 * triLine + 0.57 * m(27, 4, 1, 0.44)
      let shade = 1 - 0.16 * capLine - 0.43 * furrow - 0.54 * divide - 0.34 * notch - 0.34 * triLine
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
      const triRoot = 12.2 - 4.15 * lobe(a, 2.3, 0.58) - 3.46 * lobe(a, -2.43, 0.57)
      // Follow the two intermuscular septa, then cut back around the tendon.
      const septum = b<0 ? -1.56 + 0.019*(t-20) : 1.45 + 0.032*(t-20)
      const root = 7.75 + 6.7*lobe(a,-1.32,0.85) + 1.6*lobe(a,1.55,0.49)
      const triceps = smooth(root-1,root+1,t) * smooth(triEdge+1.2,triEdge-0.8,t) *
        smooth(-0.13,0.19,abs(angle)-abs(septum))
      const margin = b<0 ? -0.8+0.04*(t-20) : 0.98-0.027*(t-20)
      const biceps = smooth(root-1,root+1,t)*smooth(31.3,29.4,t+3.8*angle**2) *
        smooth(0.2,-0.12,abs(angle)-abs(margin))
      const capMasks = t<17 ? [
        deltoid(t,a,0.17,1.79,0.22,-0.44),
        deltoid(t,a,0.76,1.88,0.43,-0.5),
        deltoid(t,a,2.78,1.94,-3,0.52)
      ] : null
      const split = bell(angle, leading, 0.103) * smooth(10, 5, t)
      shade -= 0.24 * split + 0.18 * max(0, b) * smooth(8, 0, t)
      const tail = bell(t, triRoot, 1.06) * smooth(0.04, -0.37, c)
      shade -= 0.22 * tail + 0.18 * triceps * pow(cos(5 * a - 0.052 * t), 6)
      r -= 0.275 * tail
      const relief = insertion * 0.12 + shoulder * 0.92 - 0.26 * split + 0.86*lobe(a,-2.35,0.67)
      if(capMasks) capMasks[2][0] *= smooth(-0.04,0.36,c)
      return { c, b, h: c * (u + r), n: b * (w + r), triceps, biceps, capMasks, shade, relief }
    })
  })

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


  function hinge(id,a,b,c,d,span) {
    blend(id,d<0?a:c,b,smooth(span,0,abs(d)))
  }
  const flatPalm = [], creases = [], flexors = []
  for (const [k,r] of rig.entries()) {
    const {s,rest,shoulder} = r
    let prev = holes[k]
    for(const [i,t] of armRows.entries()){
      const row = body.ring(64,(a,j)=>{
        const {h,n,b,c,shade,triceps,relief} = shapes[i][j]
        const p = offset(shoulder,rest,-s*n,-t,h)
        const u = min(1,(t+0.8)/8.8)
        if(t<8){
          const edge = v().fromArray(body.p,holes[k][j]*3)
          const normal = rotate(r.cap.quaternion,v(-s*b,0,c))
          const mid = shoulder.clone().addScaledVector(normal,9.64-6.5*max(0,b))
          const end = shapes[10][j]
          p.copy(offset(shoulder,rest,-s*end.n,-8,end.h)).multiplyScalar(u*u)
            .addScaledVector(mid,2*u*(1-u)).addScaledVector(edge,(1-u)**2)
            .addScaledVector(normal,relief*sin(PI*u))
        }
        const id=body.pt(...p.toArray(),max(0.3,shade))
        if(t<16) shoulderPatch.push([id,smooth(16,6,t)])
        if(t>10 && t<26 && c>0) flexors.push([id,k,bell(t,19,4.6)*c**2])
        if(t>10 && t<47) {
          const bellyWeight=smooth(10,18,t)*smooth(25,19,t)*max(0,c)*0.16
          const jointWeight=smooth(15,6,abs(t-32))*(0.27+0.73*smooth(-0.4,0.7,c))
          elbowPatch.push([id,max(bellyWeight,jointWeight)])
          if(c>0) creases.push([id,k,t-32,smooth(0,0.56,c)*smooth(15,10,abs(t-32))])
        }
        if(t<9) hinge(id,r.collar,r.cap,r.upper,u-0.5,0.54)
        else if(t<26) hinge(id,r.upper,r.upperTwist,r.humerus,t-17,8)
        else if(t<=38) hinge(id,r.humerus,r.elbow,r.fore,t-32,5.7)
        else if(t<48) hinge(id,r.fore,r.pronator,r.radius,t-43,5)
        else hinge(id,r.radius,r.ulna,r.wrist,t-53,5)
        if(shapes[i][j].capMasks) caps.push([id,...shapes[i][j].capMasks.flat()])
        mark(id,'chest',smooth(4.1,-0.4,t)*smooth(0.49,0.94,c)*smooth(-0.34,0.1,b))
        mark(id,'triceps',triceps)
        mark(id,'biceps',shapes[i][j].biceps)
        const extensor = 32.8 - 2.15*lobe(a,-1.17,0.58)+1.55*lobe(a,PI,0.66)
        mark(id,'forearms',smooth(extensor-1,extensor+1.4,t)*smooth(55.6,53.6,t+0.92*cos(3*a)))
        fibers[id]=0.18*cos(6*a + 0.12*t + 0.36*sin(a*2+t*0.3))**6
        if(t<=10 && j===60) trace('frontDelts',id)
        if(t<=12 && j===48) trace('sideDelts',id)
        if(t<=9 && j===36) trace('rearDelts',id)
        if(t>=12 && t<=27 && j===0) trace('biceps',id)
        if(t>=11 && t<=25 && j===39) trace('triceps',id)
        if(t>=35 && t<=53 && j===56) trace('forearms',id)
        return id
      })
      body.join(prev,row,s<0)
      prev=row
    }
    for (const [y,w,z,d] of palm) {
      const row=body.ring(64,a=>{
        const x=w*sin(a), dorsal=max(0,-cos(a))
        let knuckle=0
        for(let i=0;i<4;i++) knuckle+=bell(x,(i-1.5)*(2.11+0.097*y),0.68)
        const pad=bell(x,-2.57,1.43)*bell(y,-3,1.6)
        const h=z+d*cos(a)-dorsal*knuckle*(0.26+0.47*bell(y,0.48,1.21))+pad*max(0,cos(a))*0.8
        const p=offset(r.hand.position,rest,-s*x,-y,h)
        const id=body.pt(...p.toArray(),0.88+0.12*dorsal-0.18*(1-knuckle)*dorsal-0.18*pad)
        blend(id,r.hand)
        flatPalm.push([id,rotate(rest,v(0,0,min(1.45,d)*cos(a)-h))])
        return id
      })
      body.join(prev,row,s<0)
      prev=row
    }
    for(let j=1;j<63;j++) body.idx.push(prev[0],prev[j],prev[j+1])
  }

  // Inner seam from front to back is shared by the two leg openings.
  const crotch = range(15,i=>{
    const t=(i+1)/16, p=v().fromArray(body.p,hems[0][0]*3).lerp(v().fromArray(body.p,hems[0][64]*3),t)
    p.y-=4.4*sin(PI*t)
    const id=body.pt(...p.toArray())
    blend(id,pelvis)
    legPatch.push([id,1])
    fabric(id,0.6)
    return id
  }).reverse()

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


  for (const [k,rigSide] of rig.entries()){
    const {s,thigh,knee,shin,seat,ankle}=rigSide
    let prev=[...hems[k],...crotch]
    const legRows=[...range(13,i=>6+i),18.5,19,19.35,19.6,20,...range(24,i=>21+i),
      ...range(10,i=>44.5+i*.5),...range(34,i=>50+i*1.12)]
    // Reduce density below the seam.
    const slice = prev.filter((_,i)=>i%2===0)
    for(const [row,t] of legRows.entries()){
      const short=t<20
      const [,,,w,h]=spline(leg,t)
      const next=body.ring(40,(angle,j)=>{
        const a=(0.8*PI-angle+tau)%tau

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
          2.05 * quad + 2.14 * tear + 1.86 * vastus - 0.63 * sep - 0.51 * sweep - 0.36 * fold + 0.96 * m(28, 8, -0.82, 0.52)
        let shade = 0.97 - 0.36 * sep - 0.41 * sweep - 0.27 * fold - 0.22 * bell(t, 22, 2.3) - 0.13 * lobe(a, PI, 0.7)
        // Faceted patella, condyles and tibial tuberosity.
        const rim = hypot((t - 42.1) / 2.41, (a - 1.53) / max(0.31, 0.54 - 0.057 * (t - 42)))
        const socket = bell(rim, 1.16, 0.25) * bell(t, 43, 2.94)
        const cleft = m(44.69, 0.7, 0.31, 0.69) + m(44.91, 0.75, 2.85, 0.66)
        r += 1.13 * smooth(1.38, 0.48, rim) - 0.21 * socket + 0.65 * m(38, 3.7, 1.56, 0.31) + 0.85 * m(47, 2, 1.56, 0.3)
        r += 0.57 * m(42, 2.57, 0.29, 0.54) + 0.48 * m(42, 2.9, 2.76, 0.57) - 0.22 * cleft + 0.43 * m(47, 1.73, 0.26, 0.32)
        shade -= 0.22 * socket + 0.27 * cleft + 0.31 * m(45.21, 1.06, 1.56, 0.6) + 0.24 * m(40, 2.5, 0.88, 0.24)
        // Paired gastrocnemius heads, tibialis anterior, shin crest and Achilles.
        const calfSplit = m(59, 7, 4.76 + 0.024 * (t - 59), 0.18)
        const side = m(59, 10, 5.98 - 0.033 * (t - 59), 0.145) + m(60, 10, 3.27 + 0.027 * (t - 60), 0.16)
        const crest = 1.55 - 0.015 * (t - 55),
          tibialis = m(61, 12, crest, 0.19)
        r += 2.01 * m(60, 7.3, 4.13, 0.59) + 1.74 * m(57.5, 6.6, 5.41, 0.54) - 0.54 * calfSplit - 0.49 * side
        r +=
          1.13 * m(57, 9.25, 0.87, 0.42) + 0.86 * tibialis - 0.41 * m(60, 11, crest + 0.33, 0.19) + 0.53 * m(67, 10, 0.04, 0.38)
        r +=
          0.62 * m(74, 7, 4.7, 0.29) +
          0.41 * m(76, 8, 1.17, 0.2) +
          0.86 * m(81, 1.5, 0.05, 0.37) +
          0.76 * m(79.93, 1.55, 3.12, 0.39)
        shade -= 0.46 * calfSplit + 0.5 * side + 0.41 * m(60, 12, crest + 0.31, 0.15) + 0.31 * m(60, 11, crest - 0.28, 0.13)
        shade -=
          0.31 * m(71, 8, 4.19, 0.21) + 0.33 * m(71, 8, 5.2, 0.23) + 0.23 * m(63, 10, 0.45, 0.12) + 0.24 * bell(t, 81, 1.7)

        const tendon=m(32,10,4.73+0.021*(t-28),0.15)
        r+=1.25*m(28,9,4.1,0.55)+0.95*m(29,8,5.31,0.45)-0.39*tendon
        shade-=0.41*tendon+0.35*m(43,1,4.71,0.75)
        const wave=sin(6*a+t*0.23)+0.54*sin(10*a-t*0.27)
        if(short) r=1.14+0.39*r+0.32*wave+0.35*bell(t,19,0.4)-0.73*bell(t,10,6)*max(0,-sin(a))
        // Preserve space between the medial heads in a narrow stance.
        const bulk=0.98*bell(t,30,9.2)+0.77*bell(t,55,10.8)+0.45*bell(t,69,9)
        const radius=w-0.47+r+bulk*(1-0.68*smooth(-0.4,-1,cos(a)))
        const hem=smooth(12,19,t)*smooth(23,20,t)
        const p=v(s*(hipWidth+radius*cos(a)),95-t+hem*(0.61*cos(a)+0.18*wave),(h+r+bulk)*sin(a))
        const start=v().fromArray(body.p,3*slice[j])
        const ease=smooth(5,16,t)
        if(t<16) {
          p.x=mix(start.x,p.x,ease)
          p.z=mix(start.z,p.z,ease)
          p.y-=(90-start.y)*(1-ease)
        }
        const id=body.pt(...p.toArray(),max(0.32,shade))
        if(t<18) legPatch.push([id,smooth(18,6,t)])
        if(t>29 && t<59) {
          legPatch.push([id,smooth(15,5,abs(t-44))*(0.24+0.76*smooth(0.4,-0.8,sin(a)))])
          if(sin(a)<0) creases.push([id,k,t-44,smooth(0,-0.61,sin(a))*smooth(15,9,abs(t-44))])
        }
        if(t<19) blend(id,seat,thigh,smooth(5,18,t),pelvis,(1-ease)*smooth(9,0,abs(p.x)))
        else if(t<54) hinge(id,thigh,knee,shin,t-44,8)
        else blend(id,shin,ankle,smooth(80,88,t))
        if(short) {
          fabric(id,(t>18.6 && t<19.35?1.55:1)+0.22*lobe(a,0.02,0.09)+0.095*wave)
          mark(id,'glutes',smooth(0,-0.55,sin(a))*smooth(15,7,t))
        }
        const quadEnd=37+3.7*lobe(a,2.15,0.52)-2.2*lobe(a,0.26,0.58)
        mark(id,'quads',smooth(12,17,t)*smooth(quadEnd+1.2,quadEnd-1.3,t)*smooth(-0.12,0.24,sin(a)))
        const hamEnd=42-4.6*lobe(a,4.71,0.48)
        mark(id,'hamstrings',smooth(11,16,t)*smooth(hamEnd+1,hamEnd-1.5,t)*smooth(0.09,-0.31,sin(a)))
        const calfEnd=65+4*lobe(a,4.12,0.53)+2.3*lobe(a,5.39,0.56)
        mark(id,'calves',smooth(46,50,t)*smooth(calfEnd+1.5,calfEnd-2,t)*smooth(0.13,-0.25,sin(a)))
        fibers[id]=0.14*cos(6*a+0.09*t)**6
        if(j===6 && t>=17 && t<=38) trace('quads',id)
        if(j===25 && t>=17 && t<=39) trace('hamstrings',id)
        if(j===25 && t>=50 && t<=70) trace('calves',id)
        return id
      })
      if(row===0){
        for(let j=0;j<40;j++){
          const a=prev[j*2], b=prev[j*2+1], c=prev[(j*2+2)%80], d=next[j], e=next[(j+1)%40]
          body.idx.push(...(s>0?[a,d,b,b,d,e,b,e,c]:[a,b,d,b,e,d,b,c,e]))
        }
      } else body.join(prev,next,s>0)
      prev=next
    }
  }

  function digit(parent, path, thumb = false) {
    const curve = new T.CatmullRomCurve3(path.map(([x, y, z]) => v(x, y, z))),
      radii = path.map(([, , , r], i) => [i / (path.length - 1), r])
    curve.arcLengthDivisions = 40 * (path.length - 1)
    const lengths = curve.getLengths()
    for (let i = 0; i < path.length; i++) radii[i][0] = lengths[40 * i] / lengths.at(-1)
    const count = 18,
      frames = curve.computeFrenetFrames(count, false)
    loft(parent, skin, 10, range(count + 1), (i, a) => {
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

  for (const r of rig) {
    const grip = r.grip = group(), spread = r.spread = group()
    for (let i=0;i<4;i++) {
      const x=(i-1.5)*2.1, length=[9.5,10.1,9.4,7.7][i]
      digit(spread,[[x*.87,0,0,1.2],[x,2,0.37,1],[x*1.16,5,0.54,0.91],
        [x*1.3,length-1,0.66,0.8],[x*1.31,length,0.69,0.07]],true)
    }
    digit(spread,[[-2,-3,0,1.36],[-4,-2,0,1.44],[-6,0,0.4,1.1],[-7,2,0.53,0.98],[-7.5,3,0.7,0.06]],true)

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
    [-12.8, 4.05, 62.33, 56.4],
    [-12, 2.94, 61.41, 57.8],
    [-11.6, 0.12, 59.1, 58.9]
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
  function face(x, z, [w,h,b]=spline(skull,z)) {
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
      0.44 * F(3.38, 2.75, -26 + 0.08 * x, 1.39) -
      0.48 * F(3.12, 1.98, -23.7, 1.48) +
      1.05 * F(4.33, 2.47, -21.42, 2.28) +
      0.65 * F(5.46, 1.51, -17.5, 2.7) -
      0.11 * F(4.74, 1.24, -18.67, 1.32) +
      0.96 * F(1.4, 2.69, -17.72, 2.13) +
      0.83 * F(0.4, 3.31, -13.88, 1.31) -
      0.28 * F(1, 1.7, -15.32, 0.47) +
      0.54 * F(0, 1, -24.6, 2.76)
    )
  }
  loft(
    head,
    skin,
    80,
    range(90, i => -38.5 + (26.9 * i) / 89),
    (z, a) => {
      if (a > PI) a -= tau
      a -= 0.436 * sin(a)
      const profile=spline(skull,z)
      let [w, h, b] = profile,
        x = w * sin(a),
        y = cos(a) > 0 ? face(x, z, profile) : (h + b) / 2 + (h - b) * 0.5 * cos(a)
      // Close crop, receding at the temples and faded down to the ears.
      const temple = abs(a)
      const hairline =
        -30.73 -
        0.48 * bell(temple, 0.57, 0.24) +
        3.02 * smooth(0.57, 1.06, temple) +
        3.65 * bell(temple, 1.24, 0.232) +
        10.48 * smooth(1.46, 2.49, temple)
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
          1.02 +
            0.13 * cos(a) -
            0.15 * eye -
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
    // A continuous pinna, rolling the helix back into the lobe.
    loft(head, skin, 32, range(15,i=>i/14), (t,a)=>{
      const u=cos(a)*t, v=sin(a)*t
      const rim=bell(t,0.82,0.137)
      const ridge=bell(t,0.5,0.13)*smooth(0.5,-0.3,u)
      const depth=0.98+0.4*rim+0.28*ridge-0.16*v-0.28*u-1.24*smooth(0.75,1,t)
      return [s*(7.12+depth),53.12+u*(1.77-0.27*v)+0.36*v,-22.7+2.9*v,
        0.64+0.38*rim+0.24*ridge-0.31*bell(t,0.25,0.23)]
    },s>0)
    oval(head, flesh, s * 7.98, 54.22, -22.26, 0.36, 0.48, 0.55)
    const onFace = (x, z, d) => [x * s, face(x, z) + d, z]
    // Inset almond-shaped eye and tapered orbital folds.
    const eyeZ = x => -23.68 - 0.055 * (x - 3)
    const eyeH = x => sin(PI * clamp((x - 1.67) / 3.22))
    loft(
      head,
      skin,
      16,
      range(23, i => 1.67 + (i * 3.22) / 22),
      (x, a) => {
        let z = eyeZ(x) + 0.47 * eyeH(x) * sin(a),
          y = face(x, z) + eyeH(x) * (0.224 + 0.21 * cos(a))
        let r = hypot(x - 3.17, z + 23.75)
        return [
          s * x,
          y,
          z,
          0.041 +
            0.16 * smooth(0.25, 0.36, r) +
            1.1 * smooth(0.48, 0.62, r) +
            0.88 * bell(x, 3.01, 0.139) * bell(z, -23.91, 0.16)
        ]
      },
      s < 0
    )
    for (let k of [-1, 1]) {
      const arc = range(13, i => {
        let x = 1.67 + (i * 3.22) / 12
        return onFace(x, eyeZ(x) + k * 0.48 * eyeH(x), 0.22 * eyeH(x))
      })
      line(head, k === 1 ? crease : recess, arc, k === 1 ? 0.022 : 0.083)
      const lid = range(16, i => {
        const x = 1.67 + (i * 3.22) / 15,
          h = eyeH(x)
        return onFace(x, eyeZ(x) + k * 0.666 * h, 0.162 * h - 0.124)
      })
      if(k<0) line(head, crease, lid, 0.102)
    }
    loft(
      head,
      skin,
      10,
      range(19, i => 1.32 + i * 0.259),
      (x, a) => {
        let t = (x - 1.32) / 4.662,
          w = 0.326 * pow(max(0, sin(PI * t)), 0.57) * (1.4 - 0.9 * t)
        let z = -25.51 - 0.43 * sin(t * PI) + 0.37 * t + w * sin(a)
        return [s * x, face(x, z) + 0.075 * cos(a), z, 0.31 + 0.14 * t]
      },
      s < 0
    )
  }
  const mouth = x => -16.85 + 0.04 * bell(x, 0, 0.48) - 0.32 * (x / 2.51) ** 2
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
      return [x, face(x, z) + 0.063 + 0.204 * (1 - (x / 2.52) ** 2), z]
    }),
    0.074
  )

  head.rotation.x=PI/2
  head.position.set(0,140.66,-53)
  bake(head,()=>blend(lastID(),neck))
  function lastID(){return body.p.length/3-1}
  function bake(root,bind){
    root.updateMatrixWorld(true)
    for(const m of root.children){
      const geo=m.geometry.applyMatrix4(m.matrixWorld), base=lastID()+1
      const {position,color}=geo.attributes
      for(let i=0;i<position.count;i++){
        const id=body.pt(position.getX(i),position.getY(i),position.getZ(i))
        if(color) temp.fromBufferAttribute(color,i).toArray(body.c,id*3)
        else m.material.color.toArray(body.c,id*3)
        bind(id)
      }
      for(const i of geo.index.array) body.idx.push(base+i)
      geo.dispose()
    }
    root.removeFromParent()
  }
  for(const r of rig) {
    const shoe=group()
    shoe.position.x=r.s*hipWidth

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

    bake(shoe,id=>blend(id,r.ankle,r.toe,smooth(10,18,body.p[3*id+2])))
    batch(r.grip)
    batch(r.spread)
  }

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

  const geometry = new T.BufferGeometry()
  const attr = (name,data,size) => geometry.setAttribute(name,new T.Float32BufferAttribute(data,size))
  attr('position',body.p,3)
  attr('color',body.c,3)
  attr('skinWeight',weights,4)
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
  geometry.setIndex(body.idx)
  geometry.computeVertexNormals()
  const open = new Float32Array(body.p.length)
  for(const [id,delta] of flatPalm) delta.toArray(open,id*3)
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = [new T.BufferAttribute(open,3)]
  const model = new T.SkinnedMesh(geometry,skin)
  model.castShadow=model.receiveShadow=true
  model.frustumCulled=false
  scene.add(model)
  scene.updateMatrixWorld(true)
  model.bind(new T.Skeleton(bones))
  const base = geometry.attributes.color.array.slice()
  const warmth = new Float32Array(base.length/3)
  // Reuse the directed edges of the triangulation for both color and
  // shape filtering. Each internal vertex sees every neighbor once.
  const starts = new Uint32Array(warmth.length+1)
  for(let i=0;i<body.idx.length;i++) starts[body.idx[i]+1]++
  for(let i=1;i<starts.length;i++) starts[i]+=starts[i-1]
  const cursor=starts.slice(), neighbors=new Uint32Array(body.idx.length)
  for(let i=0;i<body.idx.length;i+=3){
    const a=body.idx[i], b=body.idx[i+1], c=body.idx[i+2]
    neighbors[cursor[a]++]=b
    neighbors[cursor[b]++]=c
    neighbors[cursor[c]++]=a
  }
  function feather(){
    const active=[], seen=new Uint8Array(warmth.length)
    const touched=new Uint8Array(warmth.length)
    for(const mask of Object.values(masks)){
      const region=[]
      function include(id){
        if(!touched[id]) region.push(id)
        touched[id]=1
      }
      for(let i=0;i<mask.length;i+=2){
        const id=mask[i]
        warmth[id]=mask[i+1]
        include(id)
        for(let j=starts[id];j<starts[id+1];j++) include(neighbors[j])
      }
      mask.length=0
      for(const id of region){
        let sum=0
        for(let j=starts[id];j<starts[id+1];j++) sum+=warmth[neighbors[j]]
        const w=mix(warmth[id],sum/(starts[id+1]-starts[id]),0.68)
        if(w>0.006){
          mask.push(id,w)
          if(!seen[id]) active.push(id)
          seen[id]=1
        }
      }
      for(const id of region) warmth[id]=touched[id]=0
    }
    for(const [id] of caps) if(!seen[id]) active.push(id)
    return active
  }
  const active=feather()
  // The upper back and lats share complementary ramps along the scapula.
  // Mix them before comparing activation with the other muscle groups.
  const paintOrder=['upperBack','lats',...Object.keys(masks).filter(k=>k!=='upperBack' && k!=='lats')]
  function paint(levels={}){
    warmth.fill(0)
    for(const key of paintOrder){
      const value=clamp(levels[key]||0), mask=masks[key]
      if(!value) continue
      const tint=1-(1-value)**1.4
      for(let i=0;i<mask.length;i+=2){
        const id=mask[i]
        const amount=tint*mask[i+1]
        warmth[id]=key==='lats' ? min(1,warmth[id]+amount) : max(warmth[id],amount)
      }
    }
    const tint = key => 1-(1-clamp(levels[key]||0))**1.4
    const front=tint('frontDelts'), side=tint('sideDelts'), rear=tint('rearDelts')
    if(front || side || rear) for(const cap of caps) {
      const id=cap[0]
      const head = i => mix(mix(cap[i],cap[i+3],levelArm),cap[i+6],highArm)
      warmth[id]=max(warmth[id],front*head(1),side*head(2),rear*head(3))
    }
    const colors=geometry.attributes.color
    for(const id of active){
      const i=id*3
      // Tint in linear light, preserving the feathered edges and fiber grain.
      const tint=warmth[id]
      const grain=1-tint*(fibers[id]||0)
      colors.array[i]=mix(base[i],primary.r+0.17*(1-tint),tint)*grain
      colors.array[i+1]=mix(base[i+1],primary.g,tint)*grain
      colors.array[i+2]=mix(base[i+2],primary.b,tint)*grain
    }
    colors.needsUpdate=true
  }
  function along(key){
    scene.updateMatrixWorld(true)
    return (paths[key]||[]).map(id=>model.getVertexPosition(id,v()).applyMatrix4(model.matrixWorld))
  }
  function points(){
    return Object.fromEntries('hip knee ankle toe shoulder elbow wrist grip hips chest neck head'.split(' ').map(key=>[key,v()]))
  }
  const joints={...points(),right:points()}
  let handError=0,footError=0,boneError=0
  const check=()=>({handError,footError,boneError})
  const midQ=(a,b,t=.5)=>a.clone().slerp(b,t)
  function set(bone,p,q){
    bone.position.copy(p)
    bone.quaternion.copy(q)
  }
  function project(axis,dir){
    const p=axis.clone().addScaledVector(dir,-axis.dot(dir))
    if(p.lengthSq()<1e-10) return project(abs(dir.z)<0.9?Z:Y,dir)
    return p.normalize()
  }
  function frame(y,z){
    const x=v().crossVectors(y,z).normalize()
    return quat().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,v().crossVectors(x,y)))
  }
  // Analytic two-link IK. Keep the pole plane even at full extension.
  function solve(a,b,c,target,pole,l1,l2,arm){
    const dir=target.clone().sub(a), length=dir.length()
    if(length<1e-8) dir.copy(down)
    else dir.divideScalar(length)
    const side=project(pole,dir)
    const d=max(abs(l1-l2),min(l1+l2,length))
    const along=(d*d+l1*l1-l2*l2)/(2*d)
    b.copy(a).addScaledVector(dir,along).addScaledVector(side,sqrt(max(0,l1*l1-along*along)))
    c.copy(a).addScaledVector(dir,d)
    const u=b.clone().sub(a).normalize(), f=c.clone().sub(b).normalize()
    const x=dir.clone().cross(side).multiplyScalar(arm?1:-1)
    const basis=d=>frame(d.clone().negate(),x.clone().cross(d.clone().negate()))
    return [basis(u),basis(f),u,f]
  }
  const reflect=p=>v(-p.x,p.y,p.z)
  const mirror=q=>new T.Quaternion(q.x,-q.y,-q.z,q.w)
  const handFlip=spin(Z,PI)
  function pose(p={}){
    const j=joints, h=p.hands||{}, feet=p.feet||{}
    const tilt=(p.tilt||0)*rad, curve=(p.back||0)*rad
    j.hips.fromArray(p.hips||[0,95,0])
    const root=spin(X,tilt), chest=spin(X,tilt+curve), look=spin(X,tilt+curve+(p.head||0)*rad)
    set(spine[0],j.hips,root)
    for(let i=1;i<=3;i++){
      const q=spin(X,tilt+curve*i/3)
      set(spine[i],offset(spine[i-1].position,midQ(spine[i-1].quaternion,q),0,i===3?15:16,0),q)
    }
    const top=spine[3].position
    j.chest.copy(offset(top,chest,0,-7,0))
    j.neck.copy(offset(top,chest,0,12,0))
    j.head.copy(offset(j.neck,look,0,10,0))
    set(neck,j.neck,look)
    const r=rig[0]
    j.hip.copy(offset(j.hips,root,hipWidth,0,0))
    const yaw=spin(Y,(feet.turn||0)*rad)
    const footQ=yaw.clone().multiply(spin(X,(feet.heel||0)*rad))
    const heel=v(feet.x??hipWidth,feet.y??0,feet.z??0)
    const ball=offset(heel,yaw,0,0,15)
    const target=offset(ball,footQ,0,8,-15)
    const [leg,shin]=solve(j.hip,j.knee,j.ankle,target,p.knees?v(...p.knees):rotate(yaw,Z),44,43,false)
    footError=target.distanceTo(j.ankle)
    set(r.thigh,j.hip,leg)
    set(r.seat,j.hip,midQ(root,leg,0.4))
    // The inseam follows the average flexion, without either leg's abduction.
    const localLeg=rotate(root.clone().invert().multiply(leg),down)
    const flexion=Math.atan2(localLeg.z,-localLeg.y)
    set(pelvis,j.hips,root.clone().multiply(spin(X,-0.31*flexion)))
    set(r.knee,j.knee,midQ(leg,shin))
    set(r.shin,j.knee,shin)
    set(r.ankle,j.ankle,footQ)
    const delta=j.ankle.clone().sub(target)
    set(r.toe,offset(heel,yaw,0,8,0).add(delta),yaw)
    j.toe.copy(offset(heel,yaw,0,0,20)).add(delta)

    const [raise=0,back=0]=p.shoulders||[]
    const at=h.at?v(...h.at):offset(top,chest,27,-63,4)
    const elevation=at.clone().sub(top).dot(rotate(chest,Y))-raise
    const lift=smooth(-7,54,elevation)
    j.shoulder.copy(offset(top,chest,width-2.8*lift-0.23*back,raise+4.1*lift,-back+1.3*lift))
    const girdle=chest.clone().multiply(spin(Z,0.22*lift+raise*0.034)).multiply(spin(Y,back*0.037))
    set(r.collar,j.shoulder,girdle)
    set(r.blade,j.shoulder,girdle.clone().multiply(spin(Z,0.19*lift)))
    const flat=!!h.flat
    model.morphTargetInfluences[0]=flat?1:0
    const palm=h.palm?v(...h.palm):flat?down:v(-1,0,0)
    const bar=h.bar?v(...h.bar).normalize():null
    const reach=flat?at.clone().add(v(0,2.7,-5.5)):at
    const [upper,fore,u,f]=solve(j.shoulder,j.elbow,flat?j.wrist:j.grip,reach,
      p.elbows?v(...p.elbows):rotate(chest,v(0,0,-1)),32,flat?26:31.5,true)
    if(flat) j.grip.copy(j.wrist).add(v(0,-2.7,5.5))
    else j.wrist.copy(j.grip).addScaledVector(f,-5.5)
    handError=at.distanceTo(j.grip)
    const influences=model.morphTargetInfluences
    const height=u.dot(rotate(chest,Y))
    const low=smooth(0.05,-0.86,height)
    levelArm=smooth(-0.85,0.19,height)
    highArm=smooth(0.37,0.96,height)
    if(influences.length===5){
      influences[4]=low
      influences[1]=smooth(-0.05,0.95,height)
      influences[2]=smooth(0.35,-0.6,rotate(leg,down).dot(rotate(root,down)))
      influences[3]=smooth(0.15,-0.72,u.dot(f))
    }
    const out=rotate(chest,X), across=chest.clone().multiply(spin(Z,PI/2))
    const swing=quat().setFromUnitVectors(out,u).multiply(across)
    // Bring the hanging cap in over the rib cage as the humerus adducts.
    const inset=j.shoulder.clone().addScaledVector(out,-3.05*low)
    set(r.cap,inset,midQ(across,swing))
    set(r.upper,inset,midQ(swing,upper,0.20))
    set(r.upperTwist,inset.clone().lerp(j.shoulder,0.55),midQ(r.upper.quaternion,upper))
    set(r.humerus,j.shoulder,upper)
    set(r.elbow,j.elbow,midQ(upper,fore))
    set(r.fore,j.elbow,fore)
    const direction=flat?Z:bar?project(f,bar):f
    let normal=bar?bar.clone().cross(direction):project(palm,direction)
    if(normal.dot(palm)<0) normal.negate()
    const hand=frame(direction,normal)
    const roll=frame(f.clone().negate(),flat?project(v(0,0,-1),f):project(normal,f))
    // Distribute pronation around the forearm axis. Keep the anatomical
    // direction through the +/- pi boundary of an overhand grip.
    const local=fore.clone().invert().multiply(roll)
    let twist=2*Math.atan2(local.y,local.w)
    if(twist>PI*.7) twist-=tau
    if(twist<-PI*1.3) twist+=tau
    for(const [bone,t] of [[r.pronator,.25],[r.radius,.5],[r.ulna,.75]])
      set(bone,j.elbow,fore.clone().multiply(spin(Y,twist*t)))
    set(r.wrist,j.wrist,roll)
    set(r.hand,flat?j.grip.clone().add(v(0,1.52,0)):j.grip,hand.clone().multiply(handFlip))
    for(const key in r){
      const b=r[key]
      if(b.isBone) set(rig[1][key],reflect(b.position),mirror(b.quaternion))
    }
    for(const side of rig){
      const obj=flat?side.spread:side.grip
      side.grip.visible=!flat
      side.spread.visible=flat
      obj.position.copy(side.hand.position)
      obj.quaternion.copy(side.s>0?hand:mirror(hand))
      obj.scale.x=side.s
    }
    boneError=max(abs(j.hip.distanceTo(j.knee)-44),abs(j.knee.distanceTo(j.ankle)-43),
      abs(j.shoulder.distanceTo(j.elbow)-32),abs(j.elbow.distanceTo(j.wrist)-26))
    scene.updateWorldMatrix(true,false)
    for(const key in j.right) {
      j.right[key].copy(reflect(j[key])).applyMatrix4(scene.matrixWorld)
      j[key].applyMatrix4(scene.matrixWorld)
    }
  }
  // Relax high-curvature patches in a reference pose, then pull both positions
  // and normals back through each vertex's weighted skin matrix. Only the
  // scalar influence changes during a rep.
  const normal = geometry.attributes.normal, position = geometry.attributes.position
  const directions = new Float32Array(open.length)
  geometry.morphAttributes.normal = [new T.BufferAttribute(directions,3)]
  function corrective(reference,zone,iterations) {
    pose(reference)
    model.morphTargetInfluences.fill(0)
    scene.updateMatrixWorld(true)
    const transforms=bones.map((b,i)=>b.matrixWorld.clone().multiply(model.skeleton.boneInverses[i]))
    const delta=new Float32Array(open.length), normals=new Float32Array(open.length)
    const patch=[], strength=new Float32Array(warmth.length)
    const inverses=[]
    for(const [id,w] of zone) if(w>0.001){
      patch.push(id)
      strength[id]=w
    }
    const triangles=[]
    for(let i=0;i<body.idx.length;i+=3){
      const a=body.idx[i], b=body.idx[i+1], c=body.idx[i+2]
      if(strength[a] || strength[b] || strength[c]) triangles.push(a,b,c)
    }
    const current=new Float32Array(open.length), scratch=new Float32Array(open.length)
    const visited=new Uint8Array(warmth.length), point=v(), matrix=new T.Matrix4()
    for(const id of triangles){
      if(visited[id]) continue
      visited[id]=1
      const e=matrix.elements
      e.fill(0)
      for(let i=4*id;i<4*id+4;i++) if(weights[i]){
        if(!transforms[indices[i]])throw new Error([i,id,indices[i],body.p.slice(3*id,3*id+3)])
        const transform=transforms[indices[i]].elements
        for(let j=0;j<16;j++) e[j]+=weights[i]*transform[j]
      }
      point.fromBufferAttribute(position,id).applyMatrix4(matrix).toArray(current,id*3)
      if(strength[id]) inverses[id]=new T.Matrix3().setFromMatrix4(matrix).invert()
    }
    const initial=current.slice()
    // At full flexion keep each side of the crease on its own side of
    // the bisector. Bake the compression into the corrective before relaxing.
    if(zone===elbowPatch || zone===legPatch){
      if(zone===elbowPatch){
        // The shortened biceps lifts away from the humerus at peak flexion.
        const axes=rig.map(r=>rotate(r.humerus.quaternion,Z))
        for(const [id,k,w] of flexors){
          if(!strength[id]) continue
          point.fromArray(current,id*3).addScaledVector(axes[k],1.24*w).toArray(current,id*3)
        }
      }
      const joint=zone===elbowPatch?'elbow':'knee'
      const tangents=rig.map(r=>rotate(r[joint].quaternion,down))
      for(const [id,k,d,w] of creases){
        if(!strength[id]) continue
        const tangent=tangents[k], center=rig[k][joint].position
        point.fromArray(current,3*id).sub(center)
        const distance=point.dot(tangent)
        const excess=0.084*abs(d)-Math.sign(d)*distance
        point.addScaledVector(tangent,0.5*w*d/hypot(d,1.3)*(excess+hypot(excess,0.54)))
        point.add(center).toArray(current,3*id)
      }
    }
    for(let i=0;i<iterations;i++){
      for(let j=0;j<patch.length;j++){
        const id=patch[j]
        const start=starts[id], end=starts[id+1]
        for(let d=0;d<3;d++){
          let sum=0
          for(let j=start;j<end;j++) sum+=current[3*neighbors[j]+d]
          scratch[id*3+d]=(sum/(end-start)-current[id*3+d])*0.58*strength[id]
        }
      }
      for(let j=0;j<patch.length;j++){
        const k=patch[j]*3
        current[k]+=scratch[k]
        current[k+1]+=scratch[k+1]
        current[k+2]+=scratch[k+2]
      }
    }
    const surface=new T.BufferGeometry()
    surface.setAttribute('position',new T.BufferAttribute(current,3))
    surface.setIndex(triangles)
    surface.computeVertexNormals()
    const original=v()
    for(const id of patch){
      const inverse=inverses[id], w=strength[id]
      original.fromArray(initial,3*id)
      point.fromArray(current,id*3).sub(original).applyMatrix3(inverse).toArray(delta,id*3)
      point.fromBufferAttribute(surface.attributes.normal,id).applyMatrix3(inverse).normalize()
        .sub(original.fromBufferAttribute(normal,id)).multiplyScalar(min(1,4*w)).toArray(normals,id*3)
    }
    geometry.morphAttributes.position.push(new T.BufferAttribute(delta,3))
    geometry.morphAttributes.normal.push(new T.BufferAttribute(normals,3))
    model.updateMorphTargets()
  }
  corrective({hands:{at:[24,209.36,1.3]},elbows:[1,0,-1]},shoulderPatch,25)
  corrective({hips:[0,43,-28],tilt:40,feet:{x:21,turn:27},knees:[.45,0,1]},legPatch,17)
  corrective({hands:{at:[22,134,20],palm:[0,-1,1]},elbows:[0,-1,0]},elbowPatch,12)
  corrective({},shoulderPatch,11)
  pose()
  return {group:scene,pose,paint,joints,along,check}
}

