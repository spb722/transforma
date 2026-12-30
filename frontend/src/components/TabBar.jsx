import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { doneOn, effectiveRoutine } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan } from '../lib/coaching/schedule.js'
import { coachingDoor } from '../lib/coaching/doors.js'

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
  if (cur === 'studio' || cur === 'coaching' || cur === 'join' || cur === 'details' || cur === 'plans') return null
  const on = k => cur === k || (cur === 'history' && k === 'stats') || (cur === 'settings' && k === 'home')

  const startWorkout = () => {
    if (!S.active) {
      const r = effectiveRoutine(S, todayISO())
      if (!coachPlanActive && r && r.ex.length && !doneOn(S, todayISO(), r)) { onStart(r.id); return }
    }
    nav('/workout')
  }
  const Tab = ({ k, icon, to, label }) => (
    <button className={on(k) ? 'on' : ''} onClick={() => nav(to)}>
      <Icon name={icon} /><span>{label}</span>
    </button>
  )

  return (
    <nav id="tabbar">
      <Tab k="home" icon="house" to="/home" label={t('Home')} />
      <Tab k="plan" icon="calendar" to="/plan" label={t('Plan')} />
      <button className={'start' + (on('workout') ? ' on' : '') + (S.active ? ' rec' : '')} onClick={startWorkout}>
        <Icon name={S.active ? 'play' : 'dumbbell'} /><span>{S.active ? t('Resume') : t('Start')}</span>
      </button>
      <Tab k="stats" icon="chart" to="/stats" label={t('Stats')} />
      <Tab k="library" icon="list" to="/library" label={t('Exercises')} />
      {coachingDoor(ownWorkspace, bootstrap).active && <Tab k="coaching" icon="clipboard" to="/coaching" label={t('Coaching')} />}
    </nav>
  )
}
