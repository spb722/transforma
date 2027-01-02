import { useId } from 'react'
import { useStore } from '../store/useStore.js'
import { getLang } from '../lib/i18n.js'
import front from '../img/front.webp'
import frontLit from '../img/front-lit.webp'
import './plate.css'

// The parts of a ring, in the numbers of an svg circle whose whole length is `whole`. More than 24 parts would
// be thinner than their gaps, so they become one smooth ring that is lit in proportion.
export function ringParts(parts, lit, gapOf) {
  const all = Math.max(0, Math.round(parts) || 0), on = Math.min(all, Math.max(0, Math.round(lit) || 0))
  if (all > 24) return { whole: all, arcs: [{ from: 0, length: all, lit: false }, ...on ? [{ from: 0, length: on, lit: true }] : []] }
  const gap = all > 1 ? gapOf(all) / 100 : 0
  return { whole: all, arcs: Array.from({ length: all }, (_, i) => ({ from: i + gap / 2, length: 1 - gap, lit: i < on })) }
}

// What is written on the plate: the number and its unit, and only the number where both are too long for the arc.
export const plateWord = (number, unit = '') => [`${number} ${unit}`.trim(), String(number)].find(word => word.length < 12) || ''

const Arcs = ({ ring: { whole, arcs }, center, r, width, step }) => arcs.map(({ from, length, lit }, i) =>
  <circle key={i} className={lit ? 'lit' : undefined} cx={center} cy={center} r={r} fill="none" strokeWidth={width} pathLength={whole}
    {...length < whole && { strokeDasharray: `${length} ${whole}`, strokeDashoffset: -from }} transform={`rotate(-90 ${center} ${center})`} style={step ? { '--i': i * step + 'ms' } : undefined} />)

/* The plate. `say` is its sentence for a screen reader; without one it is silent, because the text beside it says the same.
   `light` is the picture with the green light, so it is only for the green accent. `land`: it comes down and its parts light up one by one. */
export default function Plate({ size, parts, lit = 0, word, light, land, say, className = '' }) {
  const green = useStore(s => (s.S.accent || 'lime') === 'lime'), arc = useId()
  const ring = ringParts(parts, lit, n => Math.max(n * 1.1, 2.2))
  return <div className={'plate ' + (land ? 'land ' : '') + className} style={{ '--size': size + 'px' }} {...say ? { role: 'img', 'aria-label': say } : { 'aria-hidden': true }}>
    <img src={light && green ? frontLit : front} alt="" width={size} height={size} draggable="false" />
    <svg viewBox="0 0 100 100">
      <Arcs ring={ring} center={50} r={43.7} width={2.7} step={land && Math.min(70, 500 / Math.max(1, lit))} />
      {word && <><path id={arc} d="M19 50A31 31 0 0 0 81 50" fill="none" /><text textAnchor="middle"><textPath href={'#' + arc} startOffset="50%">{word.toLocaleUpperCase(getLang())}</textPath></text></>}
    </svg>
  </div>
}

/* The small drawn ring, for lists, the week and the questions. Always silent: the words beside it say it. */
export function Ring({ parts = 1, lit = 0, size = 44, className = '' }) {
  return <svg className={'ring ' + className} width={size} height={size} viewBox="0 0 44 44" aria-hidden="true">
    <Arcs ring={ringParts(parts, lit, n => n * 3)} center={22} r={18} width={5} />
  </svg>
}

/* One part for every set or week, in a line. */
export const Parts = ({ parts, lit = 0, now }) => <span className="parts" aria-hidden="true">
  {Array.from({ length: parts }, (_, i) => <i key={i} className={i < lit ? 'on' : i === now ? 'now' : undefined} />)}
</span>
