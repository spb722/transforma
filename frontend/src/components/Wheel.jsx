import { useLayoutEffect, useRef } from 'react'

// A list that turns past a middle line; the value on the line is the chosen one. `values` has to
// stay the same list between renders: a new list (another unit) puts the wheel at `at` again.
export default function Wheel({ label, values, text, at, onChange }) {
  const box = useRef(null)
  const row = () => box.current.firstElementChild.offsetHeight
  const to = (index, behavior = 'auto') => box.current.scrollTo({ top: Math.max(0, Math.min(values.length - 1, index)) * row(), behavior })
  useLayoutEffect(() => { box.current.scrollTop = at * row() }, [values])
  const onLine = () => Math.max(0, Math.min(values.length - 1, Math.round(box.current.scrollTop / row())))
  const turned = () => {
    const index = onLine()
    if (index !== at) onChange(index)
  }
  const key = event => {
    const now = onLine(), index = { ArrowUp: now - 1, ArrowDown: now + 1, PageUp: now - 10, PageDown: now + 10, Home: 0, End: values.length - 1 }[event.key]
    if (index === undefined) return
    event.preventDefault()
    to(index)
  }
  return <div className="wheel">
    <div ref={box} className="wheel-list" tabIndex={0} role="spinbutton" aria-label={label} aria-valuenow={values[at]} aria-valuetext={text(values[at])}
      aria-valuemin={values[0]} aria-valuemax={values.at(-1)} onScroll={turned} onKeyDown={key}>
      {values.map((value, index) => <div key={value} aria-hidden="true" className={index === at ? 'on' : undefined}
        onClick={() => to(index, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')}>{text(value)}</div>)}
    </div>
  </div>
}
