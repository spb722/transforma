import front from '../img/front.webp'
import frontLit from '../img/front-lit.webp'
import buildSound from '../sounds/opening-build.mp3'
import landSound from '../sounds/opening-land.mp3'
import './opening.css'

/* The opening: the logo puts itself together, the weight plate closes around it, and the plate flies to its place on Home.
   It plays while the app gets ready behind it, and waits for it. Its first picture stands in index.html, so that it is there
   before any code. The times are also those of the two sounds: a change here needs new sounds. */

const SEEN = 'transforma_opened'                // index.html looks at it too
const GREEN = '#30d158', PALE = '#e9e8e3'
const LIT = 1510, BUILT = 1740, FLY = 390
const IN = 'cubic-bezier(.55,0,.25,1)', OUT = 'cubic-bezier(.2,.8,.2,1)'

// Once for every time the site is opened, on the way to Home only: never in front of a link, an open workout, or with reduced motion.
export const opensWith = ({ hash, seen, training, reduced }) => !seen && !training && !reduced && /^(#\/?(home)?)?$/.test(hash)

function firstTime() {
  try { const seen = sessionStorage.getItem(SEEN); sessionStorage.setItem(SEEN, '1'); return !seen } catch { return false }
}

// A piece of a ring of the plate, 280 wide, between two distances from its middle and two angles from the top.
const piece = (r0, r1, a0, a1) => {
  const at = (r, a) => `${(140 + r * Math.sin(a * Math.PI / 180)).toFixed(1)} ${(140 - r * Math.cos(a * Math.PI / 180)).toFixed(1)}`
  return `path('M${at(r1, a0)}A${r1} ${r1} 0 0 1 ${at(r1, a1)}L${at(r0, a1)}A${r0} ${r0} 0 0 0 ${at(r0, a0)}Z')`
}
// Inner and outer edge, where the first one begins, the order they come in, when, how far apart, and from how far away.
export const RINGS = [
  { from: 40, to: 97, turned: 0, order: [0, 3, 1, 4, 2, 5], start: 520, apart: 56, far: 150 },
  { from: 96, to: 140, turned: 22.5, order: [0, 4, 1, 5, 2, 6, 3, 7], start: 900, apart: 48, far: 190 }
]

// A browser lets a page be heard only after a tap, or where somebody uses it often. Otherwise it stays silent.
function openSounds() {
  const [build, land] = [buildSound, landSound].map(src => Object.assign(new Audio(src), { preload: 'auto' })), play = one => one.play().catch(() => {})
  return { ready: new Promise(go => { build.oncanplaythrough = go }), build: () => play(build), land: () => play(land), hush: () => { build.pause(); land.pause() } }
}

export async function playOpening(store) {
  const box = document.getElementById('opening')
  if (!box) return
  const { S } = store.getState(), isIn = () => { const now = store.getState(); return now.ready || !!now.user || now.isGuest() }
  const plays = opensWith({ hash: location.hash, seen: !firstTime(), training: !!S.active, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches })
  if (!plays) { box.remove(); return }

  const running = []
  const move = (el, frames, delay, duration, easing = 'linear', fill = 'both') => { const one = el.animate(frames, { delay, duration, easing, fill }); running.push(one); return one }
  let skip, skipped = false
  const skips = new Promise(resolve => { skip = () => { skipped = true; resolve() } })
  box.addEventListener('click', skip, { once: true }); window.addEventListener('keydown', skip, { once: true })
  const ready = new Promise(resolve => { if (isIn()) resolve(); else { const stop = store.subscribe(() => { if (isIn()) { stop(); resolve() } }) } })

  // The picture is asked for before the pieces that are cut from it.
  const plate = box.querySelector('.opening-plate'), hub = box.querySelector('.opening-hub'), [post, bar, left, right] = hub.querySelectorAll('rect')
  const pictures = [front, frontLit].map(src => Object.assign(new Image(), { src, alt: '' }))
  const loaded = Promise.all(pictures.map(one => one.decode())).then(() => true, () => false)
  const late = ms => new Promise(go => setTimeout(go, ms, false))
  const sound = S.sound ? openSounds() : null
  const came = await Promise.race([loaded, late(1200), skips])
  if (sound) await Promise.race([sound.ready, late(200), skips])
  const gone = () => { window.removeEventListener('keydown', skip); running.forEach(one => one.cancel()); box.remove() }
  const fade = async () => { box.style.pointerEvents = 'none'; sound?.hush(); await box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished; gone() }
  if (!came || skipped) { await ready; return fade() }

  const glow = Object.assign(document.createElement('div'), { className: 'opening-glow' }); plate.before(glow)
  const lock = (el, from, at, duration) => move(el, [{ transform: from, opacity: 0 }, { opacity: 1, offset: .35 }, { transform: 'none', opacity: 1 }], at, duration, IN)
  lock(bar, 'translateY(-900px)', 60, 190); lock(left, 'translateX(-900px) rotate(-70deg)', 170, 180); lock(right, 'translateX(900px) rotate(70deg)', 240, 180)
  for (const part of [post, bar, left, right]) move(part, [{ fill: PALE }, { fill: '#d9ffe4', offset: .3 }, { fill: GREEN }], 420, 260, 'linear', 'forwards')
  for (const { from, to, turned, order, start, apart, far } of RINGS) order.forEach((place, i) => {
    const wide = 360 / order.length, a0 = turned + place * wide, a = (a0 + wide / 2) * Math.PI / 180, x = Math.sin(a) * far, y = -Math.cos(a) * far, at = start + i * apart
    const panel = Object.assign(document.createElement('div'), { className: 'opening-panel' })
    Object.assign(panel.style, { backgroundImage: `url(${front})`, clipPath: piece(from, to, a0 - .15, a0 + wide + .15), transformOrigin: `${140 + (from + to) / 2 * Math.sin(a)}px ${140 - (from + to) / 2 * Math.cos(a)}px` })
    hub.before(panel)
    move(panel, [
      { transform: `translate3d(${x}px,${y}px,260px) rotate3d(${Math.cos(a)},${Math.sin(a)},0,${i % 2 ? -150 : 150}deg)`, opacity: 0 }, { opacity: 1, offset: .3 },
      { transform: `translate3d(${x * .06}px,${y * .06}px,12px) rotate3d(1,0,0,0deg)`, opacity: 1, offset: .82 }, { transform: 'none', opacity: 1 }
    ], at, 270, 'cubic-bezier(.4,0,.3,1)')
    move(panel, [{ filter: 'brightness(1)' }, { filter: 'brightness(2.1)', offset: .3 }, { filter: 'brightness(1)' }], at + 235, 170)
  })
  const [whole, light] = pictures
  hub.before(whole, light)
  move(whole, [{ opacity: 0 }, { opacity: 1 }], LIT + 90, 1)
  move(light, [{ opacity: 0 }, { opacity: 1, offset: .35 }, { opacity: .45, offset: .55 }, { opacity: 1 }], LIT, 230)
  for (const [at, deep] of [[420, 4], [LIT, 5]]) move(plate, [{ transform: 'none' }, { transform: `translateY(${deep}px)` }, { transform: 'none' }], at, 90, 'linear', 'none')
  move(glow, [{ opacity: 0, transform: 'scale(.25)' }, { opacity: .9, transform: 'scale(.55)' }], 420, 240, OUT)
  const last = move(glow, [{ opacity: .9, transform: 'scale(.55)' }, { opacity: 1, transform: 'scale(1.12)', offset: .5 }, { opacity: .7, transform: 'none' }], LIT - 10, BUILT - LIT + 10, 'linear', 'forwards')
  sound?.build()

  await Promise.race([last.finished, skips])
  if (!skipped && !isIn()) {
    const waits = glow.animate([{ opacity: .7, transform: 'none' }, { opacity: .35, transform: 'scale(.94)' }], { duration: 520, easing: 'ease-in-out', direction: 'alternate', iterations: Infinity })
    await Promise.race([ready, skips]); waits.cancel()
  }
  await ready
  // The app has just been told as well: it gets the time to put its page up.
  for (let i = 0; i < 20 && !document.querySelector('#app .home'); i++) await new Promise(requestAnimationFrame)
  const target = !skipped && document.querySelector('#app .home .plate')
  if (target) document.getElementById('app').getAnimations().forEach(one => one.finish())      // it is still moving in: measure where it ends
  const to = target && target.getBoundingClientRect(), middle = to && to.top + to.height / 2
  if (!to || middle < 0 || middle > window.innerHeight - 120) return fade()

  box.style.pointerEvents = 'none'
  const from = plate.getBoundingClientRect(), x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2
  target.style.visibility = 'hidden'
  sound?.land()
  box.style.background = 'none'
  const ground = Object.assign(document.createElement('div'), { className: 'opening-ground' }); box.prepend(ground)
  move(ground, [{ opacity: 1 }, { opacity: 0 }], 40, 300, OUT)
  move(glow, [{ opacity: .7 }, { opacity: 0 }], 0, 160)
  move(light, [{ opacity: 1 }, { opacity: 0 }], 120, 240); move(hub, [{ opacity: 1 }, { opacity: 0 }], 190, 170)
  await move(plate, [{ transform: 'none' }, { transform: `translate(${x}px,${y}px) scale(${to.width / from.width}) rotate(360deg)` }], 0, FLY, 'cubic-bezier(.5,0,.2,1)').finished
  target.style.visibility = ''
  await move(plate, [{ opacity: 1 }, { opacity: 0 }], 0, 110).finished
  gone()
}
