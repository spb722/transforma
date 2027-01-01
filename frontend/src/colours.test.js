import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

// The values as they stand in index.css: the dark ones, and the light ones on top of them.
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const block = head => Object.fromEntries([...css.slice(css.indexOf(head) + head.length).split('\n}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
const dark = block(':root {'), themes = { dark, light: { ...dark, ...block(':root[data-theme="light"] {') } }

const rgb = (theme, value) => {
  const name = value.match(/^var\((--[\w-]+)\)$/)?.[1]
  if (name) return rgb(theme, theme[name])
  const mix = value.match(/^color-mix\(in srgb,\s*(\S+)\s+(\d+)%,\s*(\S+)\)$/)
  if (mix) { const [a, b] = [rgb(theme, mix[1]), rgb(theme, mix[3])]; return a.map((v, i) => v * mix[2] / 100 + b[i] * (1 - mix[2] / 100)) }
  const glass = value.match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/)
  if (glass) return glass.slice(1, 4).map((v, i) => v * glass[4] + theme.behind[i] * (1 - glass[4]))      // a tint over what is behind it
  const hex = value.replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3')
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16))
}
const light = colour => colour.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0)
const contrast = (theme, a, b) => { const [x, y] = [light(rgb(theme, a)), light(rgb(theme, b))].sort((m, n) => n - m); return (x + .05) / (y + .05) }

const GROUNDS = ['--bg', '--bg-el', '--surface', '--surface-2'], TEXTS = ['--label', '--label-2', '--label-3', '--red-text', '--orange-text', '--green-text', '--yellow-text', '--trainer-text']
const ACCENTS = ['--green', '--blue', '--orange', '--purple', '--pink', '--red', '--teal', '--yellow']

for (const [name, theme] of Object.entries(themes)) {
  test(`${name}: every text reads on every ground, and the edge of a field is seen`, () => {
    const weak = []
    for (const ground of GROUNDS) for (const text of TEXTS) if (contrast(theme, `var(${text})`, `var(${ground})`) < 4.5) weak.push(`${text} on ${ground}: ${contrast(theme, `var(${text})`, `var(${ground})`).toFixed(2)}`)
    for (const ground of GROUNDS.slice(0, 3)) if (contrast(theme, 'var(--edge)', `var(${ground})`) < 3) weak.push(`--edge on ${ground}: ${contrast(theme, 'var(--edge)', `var(${ground})`).toFixed(2)}`)
    expect(weak).toEqual([])
  })
  test(`${name}: the main button reads in all eight colours, and what comes from the trainer`, () => {
    for (const accent of ACCENTS) expect(contrast(theme, 'var(--on-acc)', `var(${accent})`), accent).toBeGreaterThanOrEqual(4.5)
    expect(contrast(theme, 'var(--trainer-on-fill)', 'var(--trainer-fill)')).toBeGreaterThanOrEqual(4.5)
  })
  // The worst that can be behind glass: white pictures under light words, black under dark ones.
  test(`${name}: every word on glass reads, whatever is behind it, in all eight colours`, () => {
    const on = (ground, ...more) => more.reduce((behind, tint) => rgb({ ...theme, behind }, `var(${tint})`), ground), weak = []
    const tell = (text, grounds, t = theme) => { for (const [where, ground] of Object.entries(grounds)) { const [x, y] = [light(rgb(t, text)), light(ground)].sort((m, n) => n - m), is = (x + .05) / (y + .05); if (is < 4.5) weak.push(`${text} on ${where}: ${is.toFixed(2)}`) } }
    for (const worst of [[255, 255, 255], [0, 0, 0]]) for (const base of ['--glass', '--glass-solid']) {
      const bar = on(worst, base), pill = on(worst, base, '--glass-pill'), button = on(worst, base, '--glass-btn'), next = on(worst, base, '--glass-pill', '--glass-btn')
      tell('var(--label)', { bar, pill, button, next }); tell('var(--glass-2)', { bar, pill }); tell('var(--glass-orange)', { bar, pill })
      for (const accent of ACCENTS) { tell('var(--glass-acc)', { bar }, { ...theme, '--acc': `var(${accent})` }) }
    }
    expect(weak).toEqual([])
  })
  test(`${name}: a muscle that worked hard stands out from one that did not`, () => {
    const gold = css.match(/data-accent="gold"\]\[data-theme="light"\]\{ --shade:([^;}]*\))/)[1]
    for (const accent of ACCENTS) expect(contrast({ ...theme, '--acc': `var(${accent})`, ...name === 'light' && accent === '--yellow' && { '--shade': gold }, '--bm-base': css.match(/--bm-base:([^;]+);/)[1] }, 'var(--shade)', 'var(--bm-base)'), accent).toBeGreaterThanOrEqual(3)
  })
}
