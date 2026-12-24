import { Vector3 } from 'three'

// The coaching marks: a flat canvas on top of the 3D picture, seen through the same camera.
// Line widths and letters stay the same size on screen however far somebody zooms.
const INK = '#17211f', MINT = '#55ff8e', CYAN = '#6feaff', WHITE = '#fff'
const clamp = (x, a, b) => Math.max(a, Math.min(x, b))
const hit = (a, b) => a.x < b.x + b.w + 5 && a.x + a.w + 5 > b.x && a.y < b.y + b.h + 5 && a.y + a.h + 5 > b.y

export function createMarks(ink, stage, t) {
  const ctx = ink.getContext('2d'), spot = new Vector3()
  let w, s, boxes, body, drawn, labels, places = {}, moving

  const vec = p => Array.isArray(p) ? new Vector3(...p) : p
  function project(p) {
    if (Array.isArray(p)) spot.set(...p)
    else spot.copy(p)
    spot.project(stage.camera)
    return { x: (spot.x + 1) * w / 2, y: (1 - spot.y) * w / 2 }
  }
  function stroke(pts, color, width, dash = []) {
    ctx.beginPath()
    pts.forEach(p => ctx.lineTo(p.x, p.y))
    ctx.setLineDash(dash.map(d => d * s))
    ctx.strokeStyle = color
    ctx.lineWidth = width * s
    ctx.stroke()
    ctx.setLineDash([])
  }
  function line(pts, color, width = 2, dash) {
    pts.forEach((p, i) => {
      const q = pts[i + 1]
      drawn.push(p)
      if (q) for (const k of [.25, .5, .75]) drawn.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k })
    })
    stroke(pts, INK, width + 1.9, dash)
    stroke(pts, color, width, dash)
  }
  function dot(p, r = 2.6, color = MINT) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, r * s, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = INK
    ctx.lineWidth = 1.3 * s
    ctx.stroke()
  }
  function arrow(a, b, color, r = 8) {
    const turn = Math.atan2(b.y - a.y, b.x - a.x)
    const tail = d => ({ x: b.x - r * s * Math.cos(turn + d), y: b.y - r * s * Math.sin(turn + d) })
    line([tail(-.55), b, tail(.55)], color, r < 7 ? 1.7 : 2.6)
  }

  // Words are placed last, when it is known where everything else is.
  // They hang on whichever point of the mark is nearest.
  function label(points, lines, color = MINT) { labels.push({ points: points.filter(p => p.x > 0 && p.y > 0 && p.x < w && p.y < w), lines: lines.filter(Boolean), color }) }
  function placeLabels(step) {
    for (const [n, { points, lines, color }] of labels.entries()) {
      if (!lines.length || !points.length) continue
      const nearest = (x, y) => points.reduce((a, b) => Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a)
      const font = i => (i ? '550 ' : '680 ') + Math.max(12, Math.round((i ? 12 : 13) * s)) + 'px Archivo, system-ui, sans-serif'
      const bw = Math.ceil(Math.max(...lines.map((str, i) => { ctx.font = font(i); return ctx.measureText(str).width })) + 18 * s)
      const bh = (lines.length * 17 + 8) * s, pad = 8 * s
      // Near its mark, inside the picture, off the lifter and clear of the other words.
      const cost = (x, y) => {
        const box = { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh }
        if (box.x < pad || box.y < pad || box.x + bw > w - pad || box.y + bh > w - pad) return Infinity
        const covers = (p, gap) => p.x > box.x - gap && p.x < box.x + bw + gap && p.y > box.y - gap && p.y < box.y + bh + gap
        const anchor = nearest(x, y)
        let sum = Math.hypot(x - anchor.x, y - anchor.y) / w
        for (const other of boxes) if (hit(box, other)) sum += 5
        for (const p of body) if (covers(p, p.r)) sum += p.head ? 2 : .35
        if (drawn.some(p => covers(p, 7 * s))) sum += 2.5
        return sum
      }
      const id = step + ':' + n + ':' + lines.at(-1).length
      let best = places[id]
      const now = best ? cost(best.x * w, best.y * w) : Infinity
      if (!best || moving || now === Infinity) {
        let least = moving && best ? now - .12 : Infinity   // do not hop about for a small gain
        for (let y = .07; y < .95; y += .045) for (let x = .1; x < .92; x += .045) {
          const c = cost(x * w, y * w)
          if (c < least) { least = c; best = { x, y } }
        }
      }
      if (!best) continue
      places[id] = best
      const x = best.x * w - bw / 2, y = best.y * w - bh / 2
      boxes.push({ x, y, w: bw, h: bh })
      const anchor = nearest(best.x * w, best.y * w)
      const end = { x: clamp(anchor.x, x + 6, x + bw - 6), y: clamp(anchor.y, y + 4, y + bh - 4) }
      stroke([anchor, end], WHITE, 2.6)
      stroke([anchor, end], INK, 1.15)
      ctx.fillStyle = INK
      ctx.fillRect(x, y, bw, bh)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      lines.forEach((str, i) => {
        ctx.font = font(i)
        ctx.fillStyle = i === 0 ? color : WHITE
        ctx.fillText(str, x + bw / 2, y + (12.5 + 17 * i) * s)
      })
    }
  }

  let now
  const mark = {
    // An arc from a to b around the corner, with the live angle. Given only a range, it reads "Aim for".
    angle(a, corner, b, name, range) {
      const c = vec(corner), u = vec(a).clone().sub(c), v = vec(b).clone().sub(c)
      const r = Math.min(20, u.length() * .6, v.length() * .6), angle = u.angleTo(v)
      u.normalize()
      v.addScaledVector(u, -v.dot(u)).normalize()
      const at = (turn, far) => project(c.clone().addScaledVector(u, far * Math.cos(turn)).addScaledVector(v, far * Math.sin(turn)))
      const arc = Array.from({ length: 25 }, (_, i) => at(i / 24 * angle, r)), corner2 = at(0, 0)
      ctx.beginPath()
      ctx.moveTo(corner2.x, corner2.y)
      arc.forEach(p => ctx.lineTo(p.x, p.y))
      ctx.fillStyle = 'rgba(0, 113, 67, .22)'
      ctx.fill()
      line([at(0, r * 1.5), corner2, at(angle, r * 1.5)], WHITE, 1, [5, 5])
      line(arc, MINT, 3)
      dot(corner2)
      label(arc.slice(6, 19), [(name ? t(name) + ' ' : '') + Math.round(angle * 180 / Math.PI) + '°', range && t('Aim for {0}', range)])
    },
    // The route something takes. `where(d)` gives its place at d = 0…1.
    path(where, name) {
      const pts = Array.from({ length: 41 }, (_, i) => project(where(i / 40)))
      const ahead = now.back ? -.07 : .07, tip = clamp(now.d + (now.back ? -.19 : .19), .02, .98)
      line(pts, MINT, 3)
      dot(pts[0], 3, now.back ? MINT : WHITE)
      dot(pts.at(-1), 3, now.back ? WHITE : MINT)
      arrow(project(where(tip - ahead)), project(where(tip)), MINT, 11)
      dot(project(where(now.d)), 4, WHITE)
      label(pts, [name && t(name)])
    },
    // A glowing line on the body.
    line(points, name) {
      const pts = points.map(project), pulse = now.since > 0 && now.since < .6 ? Math.sin(Math.PI * now.since / .6) : 0
      ctx.shadowColor = MINT
      ctx.shadowBlur = (10 + 8 * pulse) * s
      line(pts, MINT, 3 + 2 * pulse)
      ctx.shadowBlur = 0
      stroke(pts, WHITE, 1.2)
      dot(pts[0], 2.5 + 2 * pulse)
      dot(pts.at(-1), 2.5 + 2 * pulse)
      label(pts, [name && t(name)])
    },
    // How far to go.
    level([a, b], name) {
      const pts = [project(a), project(b)]
      line(pts, MINT, 3.5)
      label(pts, [name && t(name)])
    },
    plumb(a, b) { line([project(a), project(b)], WHITE, 1.6, [5, 5]) },
    // Arrows that pull a muscle apart. Takes a muscle's name or a list of lines on the skin.
    stretch(muscle, name) {
      const rows = Array.isArray(muscle) ? muscle : now.sides(muscle)
      let tip
      for (const row of rows) {
        const pts = row.map(project), half = pts.length >> 1
        line(pts, CYAN, 1.45)
        arrow(pts[Math.max(0, pts.length - 1 - (half >> 1) - 1)], pts.at(-1), CYAN, 6)
        arrow(pts[(half >> 1) + 1], pts[0], CYAN, 6)
        tip ??= pts
      }
      label(tip, [name && t(name)], CYAN)
    },
    dot(point, name) {
      const p = project(point)
      dot(p, 4)
      label([p], [name && t(name)])
    }
  }

  return {
    clear() { if (ink.width) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ink.width, ink.height) } },
    // `draw` is a step's marks(); `context` is what it gets to work with.
    draw(draw, context, { step, turning, outline }) {
      w = ink.clientWidth
      const ratio = Math.min(2, devicePixelRatio), px = Math.floor(w * ratio)
      if (ink.width !== px || ink.height !== px) { ink.width = ink.height = px; places = {} }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, w, w)
      s = clamp(w / 360, 1, 1.35)
      ctx.lineCap = ctx.lineJoin = 'round'
      now = context
      moving = turning
      boxes = []
      labels = []
      drawn = []
      const scale = w / (stage.camera.right - stage.camera.left)
      body = outline.map(({ at, r, head }) => ({ ...project(at), r: r * scale, head }))
      draw({ ...context, mark })
      placeLabels(step)
    }
  }
}
