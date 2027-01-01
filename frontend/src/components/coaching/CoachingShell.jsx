import { NavLink, useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { t } from '../../lib/i18n.js'
import Icon from '../Icon.jsx'
import { BackButton } from '../ui.jsx'

// Also the bar at the bottom of a phone (TabBar.jsx). The studio is English only.
export const coachingNav = mode => mode === 'trainer' ? trainerNav : clientNav
const clientNav = [
  ['/coaching', 'house', 'Today'],
  ['/home', 'dumbbell', 'My workouts'],
  ['/settings', 'gear', 'Settings']
]
const trainerNav = [
  ['/studio', 'house', 'Overview'],
  ['/studio/invitations', 'link', 'Invitations'],
  ['/home', 'dumbbell', 'My workouts'],
  ['/studio/settings', 'gear', 'Settings']
]

// `back`: what the arrow does, on every page below the first one.
export default function CoachingShell({ mode, title, eyebrow, back, action, children }) {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const say = mode === 'trainer' ? text => text : t
  return <div className="coaching-app">
    <aside className="coaching-nav" aria-label={say(mode === 'trainer' ? 'Trainer Studio' : 'Coaching')}>
      <button className="coaching-brand" onClick={() => nav(mode === 'trainer' ? '/studio' : '/coaching')}>
        <span className="coaching-mark"><Icon name="dumbbell" /></span>
        <span><strong>transforma</strong><small>{say(mode === 'trainer' ? 'Trainer Studio' : 'Coaching')}</small></span>
      </button>
      <nav>
        {coachingNav(mode).map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/studio' || to === '/coaching'}>
          <Icon name={icon} /><span>{say(label)}</span>
        </NavLink>)}
      </nav>
      <div className="coaching-account"><Icon name="personCircle" /><span><strong>{user?.name}</strong><small>{mode === 'trainer' ? 'Trainer account' : t('Client account')}</small></span></div>
    </aside>
    <main className="coaching-main">
      {back && <BackButton label={say('Back')} onClick={back} />}
      <header className="coaching-header">
        <div className="coaching-title">{eyebrow && <p>{eyebrow}</p>}<h1>{title}</h1></div>
        {action}
      </header>
      {children}
    </main>
  </div>
}
