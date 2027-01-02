import { useCallback, useLayoutEffect, useRef } from 'react'
import { tapped } from './one-tap.js'
import { vibrate } from './sound.js'

/* The glass drop of the bar at the bottom and of the small switches. It is there only while the choice moves: it lifts out of the
   pill, follows the finger and lands. Inside it is a second, bright copy of the row, a little larger and bent at the rim.
   What a tap does stays with the buttons; this only presses the one under the finger. */
const EDGE = 24                        // the copy reaches this far over the drop, so that the rim has something to bend inwards
const PUSH = 18                        // how far the rim bends, in px
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The cell under x. Left and right of the row it is the first and the last. */
export const cellAt = (cells, x) => { const i = cells.findIndex(({ mid, w }) => x < mid + w / 2); return i < 0 ? cells.length - 1 : i }

/* Which way, and how far, every point of a lens looks outwards: the colours red and green of a picture say it. One filter for each
   size, kept for the next time. Under the signs lies a red and a blue print of them, bent a little less and more: the colours at the rim. */
const filters = {}
function bending(w, h, colour) {
  const id = `bend-${Math.round(w)}-${Math.round(h)}`
  if (filters[id]) return filters[id]
  const W = Math.round(w + 2 * EDGE), H = Math.round(h + 2 * EDGE), pic = document.createElement('canvas'), x = pic.getContext('2d'), all = x?.createImageData(W, H)
  if (!all) return null
  pic.width = W; pic.height = H
  const r = h / 2, deep = r * .72
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const px = i + .5 - W / 2, py = j + .5 - H / 2, qx = px - clamp(px, r - w / 2, w / 2 - r), far = Math.hypot(qx, py) || 1
    const t = clamp(1 + (far - r) / deep, 0, 1) ** 2
    all.data.set([127.5 * (1 + qx / far * t), 127.5 * (1 + py / far * t), 128, 255], (j * W + i) * 4)
  }
  x.putImageData(all, 0, 0)
  const url = pic.toDataURL(), box = document.createElement('div')
  box.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" color-interpolation-filters="sRGB">
    <feImage href="${url}" x="0" y="0" preserveAspectRatio="none" result="map"/>
    ${['r', 'b', 'all'].map(one => `<feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G" result="${one}"/>`).join('')}
    <feColorMatrix in="r" values="0 0 0 0 1  0 0 0 0 .2  0 0 0 0 .1  0 0 0 ${colour} 0" result="r"/><feColorMatrix in="b" values="0 0 0 0 .1  0 0 0 0 .5  0 0 0 0 1  0 0 0 ${colour} 0" result="b"/>
    <feMerge><feMergeNode in="r"/><feMergeNode in="b"/><feMergeNode in="all"/></feMerge></filter></svg>`
  document.body.append(box.firstChild)
  const steps = document.getElementById(id).querySelectorAll('feDisplacementMap'), made = filters[id] = { css: '', steps, areas: [document.getElementById(id), document.querySelector(`#${id} feImage`)] }
  const ready = new Image(); ready.src = url
  ready.decode().then(() => { made.css = `url(#${id})` }, () => {})       // until then, and where it cannot be, the drop is clear and flat
  return made
}

class Drop {
  constructor(bar) {
    this.bar = bar
    this.floats = bar.id === 'tabbar'                                      // otherwise a switch in the page
    this.row = this.floats ? bar.firstElementChild : bar
    this.was = this.open(); this.until = 0; this.upAt = -1e4
    this.gone = new AbortController(); const { signal } = this.gone
    for (const [type, run] of [['pointerdown', this.down], ['pointermove', this.move], ['pointerup', this.up], ['pointercancel', this.up]]) bar.addEventListener(type, run, { signal })
    bar.addEventListener('click', e => { if (e.detail && e.timeStamp - this.upAt < 500) { e.preventDefault(); e.stopPropagation() } }, { signal, capture: true })   // the finger has pressed already
    window.addEventListener('resize', () => this.end(), { signal })
    bar.addEventListener('lostpointercapture', e => { if (e.target === bar) this.up(e) }, { signal })   // after a normal end this finds nothing held
    bar.addEventListener('contextmenu', e => { if (this.held) e.preventDefault() }, { signal })
  }
  open() { return [...this.row.children].findIndex(one => one.matches('.on,.active')) }
  /* Where the cells are now. False where there is no single row to glide over, and in a switch with two lines or very large letters. */
  measure() {
    this.items = [...this.row.children].filter(one => one.matches('button,a'))
    const box = this.bar.getBoundingClientRect(), at = this.items.map(one => one.getBoundingClientRect()), [first] = at
    if (at.length < 2 || !box.width || at.some(one => Math.abs(one.top - first.top) > 1 || (!this.floats && one.height > 45)) || this.items.some(one => one.disabled)) return false
    this.left = box.left; this.w = box.width; this.h = box.height
    this.inset = first.top - box.top; this.cells = at.map(one => ({ mid: one.left - box.left + one.width / 2, w: one.width }))
    return true
  }
  x(e) { return e.clientX - this.left }

  down = e => {
    if (e.button || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey || still() || !this.measure()) return
    this.bar.setPointerCapture(e.pointerId)
    this.held = { id: e.pointerId, at: performance.now(), from: this.x(e), x: this.x(e) }
    this.start(this.open())
  }
  move = e => {
    const { held } = this
    if (held?.id !== e.pointerId) return
    held.x = this.x(e)
    if (Math.abs(held.x - held.from) > 4) held.moved = true
    if (cellAt(this.cells, held.x) !== cellAt(this.cells, held.from)) held.away = true
  }
  up = e => {
    const { held } = this
    if (held?.id !== e.pointerId) return
    this.held = null
    if (e.type !== 'pointerup') return                                    // the page scrolls instead
    this.upAt = e.timeStamp
    const i = cellAt(this.cells, this.x(e))
    if ((held.away && i === this.open()) || !tapped(e)) return            // back where it was: nothing changes
    this.to = i; this.until = performance.now() + 300                     // it waits there for the page; if that stays as it is, it goes back
    this.items[i].click()
  }
  /* The choice is another one now: by this drop, a key, or from elsewhere. */
  changed() {
    const was = this.was, now = this.was = this.open()
    if (was === now) return
    if (performance.now() < this.until) vibrate(6)
    if (this.el && this.copy.children.length !== this.row.children.length) this.end()      // a tab came or went: the copy is of another row
    else if (this.el) this.measure()
    else if (was >= 0 && now >= 0 && !still() && this.measure() && this.cells[was]) this.start(was)
  }

  start(i) {
    if (this.el) return
    this.at = this.cells[i]?.mid ?? this.held.x; this.v = this.l = this.lv = 0
    const { w } = this.cells[Math.max(0, i)], grow = this.grow = this.floats ? [this.cells.length > 4 ? 36 : 24, 9] : [16, 7]
    this.bend = bending(w + grow[0], this.h - 2 * this.inset + 2 * grow[1], this.floats ? .7 : .2)
    const el = this.el = document.createElement('span'), copy = this.copy = this.row.cloneNode(true)
    el.className = 'drop'; el.inert = true; el.ariaHidden = 'true'
    el.innerHTML = '<span class="drop-in"><span><span></span></span></span><span class="drop-rim"></span>'
    this.lens = el.firstChild.firstChild; this.lens.firstChild.append(copy)
    Object.assign(copy.style, { width: this.w + 'px', height: this.h + 'px' })
    this.bar.classList.add('glides'); this.bar.append(el)
    this.last = performance.now(); this.step(this.last)
  }
  end() {
    cancelAnimationFrame(this.frame); this.el?.remove(); this.el = this.held = null
    this.bar.classList.remove('glides'); this.row.style.clipPath = ''
  }
  step = t => {
    const { cells, held, floats } = this, now = performance.now(), first = cells[0], last = cells.at(-1)
    // In a page the finger may only want to scroll: a switch follows it a moment later.
    const follows = held && (floats || held.moved || now - held.at > 80), open = cells[this.open()]?.mid ?? this.at
    const goal = follows ? clamp(held.x, first.mid - 6, last.mid + 6) : now < this.until ? cells[this.to]?.mid ?? open : open
    // Between two cells of unequal width it is as wide as both in part.
    const next = cells.findIndex(({ mid }) => mid > this.at), b = cells[next] ?? last, a = cells[next - 1] ?? b
    const w = mix(a.w, b.w, (this.at - a.mid) / (b.mid - a.mid || 1)), far = Math.abs(goal - this.at), up = follows || far > w * .22 || now < this.until - 160 ? 1 : 0
    for (let dt = clamp(t - this.last, 0, 48) / 1000; dt > 0; dt -= .004) {
      const s = Math.min(dt, .004), [k, c] = follows ? [900, 50] : [310, 27]
      this.v += (k * (goal - this.at) - c * this.v) * s; this.at += this.v * s
      this.lv += ((up ? 420 : 250) * (up - this.l) - (up ? 27 : 24) * this.lv) * s; this.l += this.lv * s
    }
    this.last = t
    if (!held && !up && now > this.until && far < .15 && Math.abs(this.v) < 2 && Math.abs(this.l) < .004 && Math.abs(this.lv) < .05) return this.end()
    this.draw(w)
    this.frame = requestAnimationFrame(this.step)
  }
  draw(w) {
    const { at, h, inset, grow, el, lens, copy, bend } = this, l = clamp(this.l, 0, 1.25), one = Math.min(l, 1), fast = clamp(Math.abs(this.v) / 1500, 0, 1)
    const hh = h / 2 - inset + grow[1] * l - 4 * fast * l, hw = w / 2 + grow[0] / 2 * l + 11 * fast * l, r = mix(this.floats ? hh : Math.min(hh, 14), hh, one), big = 1 + .13 * one
    const x = at - hw, y = h / 2 - hh
    Object.assign(el.style, { transform: `translate(${x}px,${y}px)`, width: 2 * hw + 'px', height: 2 * hh + 'px', borderRadius: r + 'px' })
    el.style.setProperty('--lift', one)
    copy.style.transform = `translate(${hw + EDGE - big * at}px,${hh + EDGE - big * h / 2}px) scale(${big})`
    if (bend?.css && one > .05) {
      const apart = .17 + .2 * fast
      bend.steps.forEach((step, i) => step.setAttribute('scale', 2 * PUSH * one * [1 - apart, 1 + apart, 1][i]))
      // In px of the lens, which has a transform for that: WebKit measures "all of it" from whatever sticks out.
      for (const area of bend.areas) { area.setAttribute('width', 2 * (hw + EDGE)); area.setAttribute('height', 2 * (hh + EDGE)) }
      lens.style.filter = bend.css
    } else lens.style.filter = ''
    // The bar is clear, so its own signs have a hole where the drop is.
    if (this.floats) this.row.style.clipPath = `path(evenodd,"M-9-9H${this.w + 9}V${h + 9}H-9ZM${x + r} ${y}H${x + 2 * hw - r}a${r} ${r} 0 0 1 0 ${2 * r}H${x + r}a${r} ${r} 0 0 1 0 ${-2 * r}Z")`
  }
}

/** The ref of a bar or switch whose chosen button has the class "on". `open`: whatever changes together with the choice. */
export function useDrop(open) {
  const drop = useRef(null)
  const ref = useCallback(bar => { const mine = drop.current = new Drop(bar); return () => { mine.gone.abort(); mine.end(); drop.current = null } }, [])
  useLayoutEffect(() => drop.current?.changed(), [open])
  return ref
}
