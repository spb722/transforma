import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { doneOn, effectiveRoutine } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import { coachingNav } from './coaching/CoachingShell.jsx'
import { useDrop } from '../lib/drop.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan } from '../lib/coaching/schedule.js'
import { coachingDoor } from '../lib/coaching/doors.js'

// The glass bar. A row of its own, because its signs get a hole where the drop is.
const Bar = ({ label, className, children }) => <nav id="tabbar" className={className} aria-label={label} ref={useDrop(useLocation().pathname)}><div className="tabs-row">{children}</div></nav>

export default function TabBar({ onStart }) {
  const nav = useNavigate()
  const loc = useLocation()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const isGuest = useStore(s => s.isGuest())
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const bootstrap = useCoachingStore(s => s.bootstrap)
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)
  if (!user && !isGuest) return null
  const cur = loc.pathname.split('/')[1] || 'home'
  if (cur === 'studio' || cur === 'coaching') {      // on a wide screen the same links stand at the side (CoachingShell.jsx)
    const trainer = cur === 'studio' && 'trainer'
    return <Bar key={cur} className="coach" label={trainer ? 'Trainer Studio' : t('Coaching')}>
      {coachingNav(trainer).map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/studio' || to === '/coaching'} draggable={false}>
        <Icon name={icon} /><span>{trainer ? label : t(label)}</span>
      </NavLink>)}
    </Bar>
  }
  if (cur === 'join' || cur === 'details' || cur === 'plans') return null
  const on = k => cur === k || (cur === 'history' && k === 'stats') || (cur === 'settings' && k === 'home')

  const startWorkout = () => {
    if (!S.active) {
      const r = effectiveRoutine(S, todayISO())
      if (!coachPlanActive && r && r.ex.length && !doneOn(S, todayISO(), r)) { onStart(r.id); return }
    }
    nav('/workout')
  }
  const tab = (k, icon, to, label) => (
    <button key={k} className={on(k) ? 'on' : ''} aria-current={on(k) ? 'page' : undefined} onClick={() => nav(to)}>
      <Icon name={icon} /><span>{label}</span>
    </button>
  )

  return (
    <Bar key="tabs">
      {tab('home', 'house', '/home', t('Home'))}
      {tab('plan', 'calendar', '/plan', t('Plan'))}
      <button className={'start' + (on('workout') ? ' on' : '') + (S.active ? ' rec' : '')} aria-current={on('workout') ? 'page' : undefined} onClick={startWorkout}>
        <Icon name={S.active ? 'play' : 'dumbbell'} /><span>{S.active ? t('Resume') : t('Start')}</span>
      </button>
      {tab('stats', 'chart', '/stats', t('Stats'))}
      {tab('library', 'list', '/library', t('Exercises'))}
      {coachingDoor(ownWorkspace, bootstrap).active && tab('coaching', 'clipboard', '/coaching', t('Coaching'))}
    </Bar>
  )
}
