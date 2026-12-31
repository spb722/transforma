import { useState } from 'react'
import { imgSrc, gifSrc } from '../lib/exercises.js'
import { lift3dFor } from '../lib/lifts3d.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import Lift3D from './Lift3D.jsx'

// Big autoplaying animation; tap toggles to the still frame. `compact` shrinks it (superset cards).
// Custom exercises have no media — the animation stays blank by design (issue #11).
// A few exercises have a 3D version (lib/lifts3d.js), shown wherever there is room for it (`brief`: during a workout). The
// small size keeps the animation, and so does a browser that cannot draw in 3D.
export default function Media({ ex, id, compact, brief }) {
  const [playing, setPlaying] = useState(true)
  const [no3d, setNo3d] = useState(false)
  const [here, setHere] = useState(false), [lost, setLost] = useState(false)
  if (!ex.gif) return null
  const load = !no3d && !compact && lift3dFor(ex)
  if (load) return <Lift3D ex={ex} load={load} brief={brief} onFail={() => setNo3d(true)} />
  if (lost) return <div className={'exmedia lost' + (compact ? ' compact' : '')} id={id}><Icon name="dumbbell" /></div>
  return (
    <div className={'exmedia' + (compact ? ' compact' : '') + (here ? ' here' : '')} id={id} onClick={() => setPlaying(p => !p)}>
      <img decoding="async" src={playing ? gifSrc(ex) : imgSrc(ex)} alt={ex.n} onLoad={() => setHere(true)} onError={() => setLost(true)} />
      <span className="gifhint">
        <Icon name={playing ? 'pause' : 'play'} />{playing ? t('tap to pause') : t('tap to play')}
      </span>
    </div>
  )
}

export function Thumb({ ex }) {
  const [lost, setLost] = useState(null)      // a picture that could not be loaded
  if (!ex.img || lost === ex.img) return <div className="thumb thumb-x"><Icon name="dumbbell" /></div>
  return <img className="thumb" loading="lazy" decoding="async" src={imgSrc(ex)} alt="" onError={() => setLost(ex.img)} />
}
