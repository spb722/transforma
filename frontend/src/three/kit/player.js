import { createStage } from './stage.js'
import { createMarks } from './marks.js'
import { createLesson, lasts, level, watch } from './timing.js'

// Plays one exercise inside `stage` and draws the coaching marks on `ink`, a canvas on top of it.
//   create    (stage) => the thing that moves: kit/lift.js, or the bench press's own body
//   exercise  its steps, muscles, tempo and view (docs/3d-exercises.md)
//   mode      'learn' (slow, guided, moving camera) or 'watch' (normal speed, no marks)
//   t         translates the words on the marks
//   bars      { muscle key: element whose width follows that muscle }
//   onChange  told { mode, step, playing } whenever one of them changes
//   onFail    told when the browser takes the 3D drawing away
export function play(create, exercise, { stage: holder, ink, bars, t, mode, onChange, onFail }) {
  const { steps, muscles, also = [], tempo, view } = exercise
  const stage = createStage(), { canvas } = stage
  holder.prepend(canvas)
  const lift = create(stage), marks = createMarks(ink, stage, t), lesson = createLesson(steps)
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

  let playing = !lessMotion, onScreen = true, raf = 0, then = 0
  let time = lessMotion && mode === 'learn' ? lesson.stops[0] : 0
  let step = 1, u = 0, since = 0, turning = false, steered = false, posed = null, shown = '', told

  function tell() {
    const now = mode + step + playing
    if (now === told) return
    told = now
    onChange({ mode, step, playing })
  }

  function drawMarks() {
    if (mode === 'learn') marks.draw(steps[step - 1].marks, { ...lift.context(), u, since }, { step, turning, outline: lift.outline() })
    else marks.clear()
  }
  function draw() {
    if (document.hidden || !canvas.width) return
    stage.aim()
    // From the side the near weights would hide the lifter, so they fade out.
    const { elements } = stage.camera.matrixWorld
    lift.fade(mode === 'learn' ? elements[8] : 0)
    const levels = {}
    for (const { key, work } of [...muscles, ...also]) {
      levels[key] = level(work, u)
      if (bars[key]) bars[key].style.transform = `scaleX(${levels[key].toFixed(3)})`
    }
    lift.paint(levels)
    stage.render()
    drawMarks()
  }

  function show() {
    let camera
    if (mode === 'learn') ({ u, step, since, camera } = lesson.sample(time, lessMotion))
    else {
      u = watch(time, tempo)
      step = Math.max(1, steps.findLastIndex(s => s.at <= u + .1) + 1)
      since = 0
    }
    if (camera && !steered) stage.setCamera(camera)
    turning = since < .15
    if (posed !== u) lift.pose(posed = u)
    tell()
    // Nothing moves while the lesson holds still to be read: skip the drawing, save battery.
    const now = [u, step, camera, mode].join()
    if (now !== shown) draw()
    else if (since < 1) drawMarks()
    shown = now
  }

  function tick(now) {
    raf = 0
    if (then) time = (time + Math.max(0, now - then) / 1000) % (mode === 'learn' ? lesson.length : lasts(tempo))
    then = now
    show()
    run()
  }
  function run() {
    if (!raf && playing && onScreen && !document.hidden) raf = requestAnimationFrame(tick)
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; then = 0 }
  function setPlaying(next) {
    playing = next
    stop()
    run()
    tell()
  }
  function jump(nextMode, nextTime) {
    mode = nextMode
    time = nextTime
    steered = false
    shown = ''
    if (mode === 'watch') stage.setCamera(view)
    show()
  }

  // One finger sideways turns the model, two fingers zoom, a tap pauses. An up-and-down swipe
  // is left to the page (touch-action: pan-y), so the picture never traps somebody scrolling.
  const off = new AbortController(), { signal } = off
  const fingers = new Map()
  let tap = null
  const spread = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y) }
  const zoom = k => { steered = true; stage.magnify(k); draw() }
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, e)
    tap = fingers.size === 1 ? e : null
  }, { signal })
  canvas.addEventListener('pointermove', e => {
    const prev = fingers.get(e.pointerId)
    if (!prev) return
    if (tap && Math.hypot(tap.x - e.x, tap.y - e.y) > 5) {
      // The first moves of an up-and-down swipe still arrive here before the page takes over.
      const scrolling = e.pointerType === 'touch' && Math.abs(tap.y - e.y) > Math.abs(tap.x - e.x)
      tap = null
      if (scrolling) { fingers.delete(e.pointerId); return }
    }
    const before = fingers.size === 2 ? spread() : 0
    fingers.set(e.pointerId, e)
    if (before) zoom(spread() / before)
    else if (!tap && fingers.size === 1) {
      steered = true
      stage.orbit(e.x - prev.x, e.y - prev.y)
      turning = true
      draw()
    }
  }, { signal })
  canvas.addEventListener('pointerup', e => {
    fingers.delete(e.pointerId)
    if (tap && e.timeStamp - tap.timeStamp < 420) setPlaying(!playing)
    tap = null
  }, { signal })
  canvas.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); tap = null }, { signal })
  // Pinching a trackpad arrives as a wheel with ctrl held; a plain wheel keeps scrolling the page.
  canvas.addEventListener('wheel', e => {
    if (!e.ctrlKey) return
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * .012))
  }, { passive: false, signal })
  canvas.addEventListener('webglcontextlost', () => { destroy(); onFail() }, { signal })
  document.addEventListener('visibilitychange', () => { stop(); draw(); run() }, { signal })

  const sized = new ResizeObserver(() => { stage.resize(); draw() })
  const seen = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; stop(); run() })

  function destroy() {
    stop()
    off.abort()
    sized.disconnect()
    seen.disconnect()
    stage.dispose()
  }

  stage.resize()
  stage.setCamera(view)
  show()
  sized.observe(holder)
  seen.observe(holder)
  run()

  return {
    destroy,
    toggle: () => setPlaying(!playing),
    setStep: n => jump('learn', lesson.stops[n - 1]),
    setMode: next => jump(next, next === 'learn' && !playing ? lesson.stops[0] : 0),
    // For taking pictures (lab/): one exact moment.
    freeze(at, camera) {
      playing = false
      stop()
      mode = 'watch'
      stage.setCamera(camera || view)
      lift.pose(posed = u = at)
      marks.clear()
      shown = ''
      draw()
      return { triangles: stage.triangles() }
    }
  }
}
