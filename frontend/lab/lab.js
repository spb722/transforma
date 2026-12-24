// One exact moment of a 3D exercise, for taking pictures (scripts/shoot-3d.mjs). Not part of the app.
import { LIFTS } from '../src/lib/lifts3d.js'

const box = document.getElementById('stage')
const say = (text, ...args) => args.reduce((s, a, i) => s.replaceAll('{' + i + '}', a), text)
let open, lift

window.lab = {
  ready: true,
  // { lift: '0043', u: 0…2, view: [turn, tilt, height, z, y] }  or  { lift: '0043', step: 1…4 }
  async show({ lift: id, u = 0, view, step }) {
    if (open !== id) {
      lift?.destroy()
      box.innerHTML = '<canvas style="pointer-events:none"></canvas>'
      const { mount } = await LIFTS[id]()
      lift = mount({ stage: box, ink: box.firstChild, bars: {}, mode: 'learn', t: say, onChange() {}, onFail() { throw Error('no 3D') } })
      lift.toggle()
      open = id
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    if (!step) return lift.freeze(u, view)
    lift.setStep(step)
  }
}
