import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { imgSrc } from '../lib/exercises.js'
import { t, useLang } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import { Segmented } from './ui.jsx'

// An exercise in 3D with coaching. "Learn" is slow and points things out, "Watch" is normal
// speed. `brief` (during a workout) starts in Watch and shows only the picture and the
// buttons, so the sets stay as close as they were.
export default function Lift3D({ ex, load, brief, onMinimize, onFail }) {
  const stage = useRef(null), ink = useRef(null), bars = useRef({}), lift = useRef(null)
  const [now, setNow] = useState({ mode: brief ? 'watch' : 'learn', step: 1, playing: true })
  const [exercise, setExercise] = useState(null)   // its steps and muscles, once loaded
  const [ready, setReady] = useState(false)
  const [picked, setPicked] = useState(0)
  const lang = useLang()

  useEffect(() => {
    let gone = false
    load().then(({ mount, exercise }) => {
      if (gone) return
      flushSync(() => setExercise(exercise))   // the muscle bars have to exist before it starts
      lift.current = mount({ stage: stage.current, ink: ink.current, bars: bars.current, mode: now.mode, t, onChange: setNow, onFail })
      setReady(true)
    }).catch(() => { if (!gone) onFail() })
    return () => { gone = true; lift.current?.destroy(); lift.current = null; setReady(false) }
  }, [lang])

  const learning = now.mode === 'learn'
  const steps = exercise?.steps ?? [{}, {}, {}, {}], muscles = exercise?.muscles ?? [{}, {}, {}]
  const cue = learning ? steps[now.step - 1].cue : 'Stronger red means more work. Drag to turn.'
  return (
    <div className={'lift3d' + (brief ? ' brief' : '')}>
      <div className="lift3d-view">
        <div className="lift3d-stage" ref={stage} role="img" aria-label={ex.n} data-nodrag>
          {!ready && <img src={imgSrc(ex)} alt="" />}
          <canvas className="lift3d-ink" ref={ink} />
        </div>
      </div>
      <div hidden={brief && !learning}>
        <div className="lift3d-steps">
          {steps.map(({ name }, i) => (
            <button key={i} className={now.step === i + 1 ? 'on' : ''} aria-pressed={now.step === i + 1} disabled={!ready}
              onClick={() => { setPicked(i + 1); lift.current.setStep(i + 1) }}><b>{i + 1}</b>{name ? t(name) : '\u00a0'}</button>
          ))}
        </div>
        {/* read aloud only for a step somebody asked for, not on every round */}
        <div className="lift3d-cue" aria-live={learning && picked === now.step ? 'polite' : 'off'}>{cue && t(cue)}</div>
        <div className="lift3d-work">
          {muscles.map(({ key, name }, i) => <div key={key ?? i}>{name && t(name)}<i><b ref={el => { if (key) bars.current[key] = el }} /></i></div>)}
        </div>
      </div>
      <div className="lift3d-acts">
        <Segmented value={now.mode} onChange={mode => { setPicked(0); lift.current?.setMode(mode) }}
          options={[{ value: 'learn', label: t('Learn') }, { value: 'watch', label: t('Watch') }]} />
        <button disabled={!ready} onClick={() => lift.current.toggle()}>
          <Icon name={now.playing ? 'pause' : 'play'} />{now.playing ? t('Pause') : t('Play')}
        </button>
        {onMinimize && <button className="lift3d-min" aria-label={t('Minimize')} onClick={onMinimize}><Icon name="minimize" /></button>}
      </div>
    </div>
  )
}
