import { backTo } from './nav.js'
import { vibrate } from './sound.js'

const frame = () => new Promise(requestAnimationFrame)
const inView = ({ top, bottom, left, right }, floor = window.innerHeight) => top >= 0 && left >= 0 && bottom <= floor && right <= document.documentElement.clientWidth

// "Nice!": Home opens at once, and a copy of the plate shrinks into the circle of the day the workout counts for. Nothing waits for
// it and nothing can be tapped on it. Without a plate on the screen, or without that day in view, there is only Home.
export async function toHome({ plate, day, close }) {
  const from = plate?.getBoundingClientRect(), flies = plate && from.bottom > from.height / 2 && !matchMedia('(prefers-reduced-motion: reduce)').matches
  const copy = flies && plate.cloneNode(true)
  if (copy) {                                                                       // it is there before the page is gone, so nothing blinks
    copy.classList.remove('land'); copy.classList.add('flies')
    Object.assign(copy.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px' })
    document.body.append(copy)
  }
  backTo('/home', { replace: true })                                                // the finished workout is no page to come back to
  for (let i = 0; i < 30 && !document.querySelector('#app .home'); i++) await frame()
  close(); await frame(); window.scrollTo(0, 0); await frame()                      // closing puts the page back where the workout was
  const title = document.querySelector('#app h1')
  if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }) }
  if (!copy) return
  document.getElementById('app').getAnimations().forEach(one => one.finish())      // the page is still moving in: measure where it ends
  const target = document.querySelector(`#app [data-day="${day}"] .num`), to = target?.getBoundingClientRect()
  if (!to || !inView(to, document.getElementById('tabbar')?.getBoundingClientRect().top)) return copy.remove()
  const x = to.left + to.width / 2 - from.left - from.width / 2, y = to.top + to.height / 2 - from.top - from.height / 2
  target.classList.add('waits')
  const flight = copy.animate([
    { transform: 'none', easing: 'cubic-bezier(.4,0,.2,1)' },
    { transform: `translate(${x * .45}px,${y * .28}px) scale(.62) rotate(160deg)`, offset: .45, easing: 'cubic-bezier(.5,0,.75,.4)' },
    { transform: `translate(${x}px,${y}px) scale(${(to.width + 4) / from.width}) rotate(360deg)` }
  ], { duration: 820, fill: 'forwards' })
  // It ends at once when the day is not where it was: another page, a turned phone, a scrolled page.
  const watch = () => { const at = target.getBoundingClientRect(); if (Math.abs(at.left - to.left) + Math.abs(at.top - to.top) > 1) flight.finish(); else if (flight.playState === 'running') requestAnimationFrame(watch) }
  watch()
  await flight.finished.catch(() => {})
  copy.remove(); target.classList.remove('waits')
  if (target.isConnected) { target.classList.add('landed'); vibrate(30) }
}
