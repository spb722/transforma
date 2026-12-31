import { NavLink, useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { t } from '../../lib/i18n.js'
import Icon from '../Icon.jsx'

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
  // The studio is English only.
  const say = mode === 'trainer' ? text => text : t
  const links = mode === 'trainer' ? trainerNav : [
    ['/coaching', 'house', 'Today'],
    ['/home', 'dumbbell', 'My workouts'],
    ['/settings', 'gear', 'Settings']
  ]
  return <div className="coaching-app">
    <aside className="coaching-nav" aria-label={say(mode === 'trainer' ? 'Trainer Studio' : 'Coaching')}>
      <button className="coaching-brand" onClick={() => nav(mode === 'trainer' ? '/studio' : '/coaching')}>
        <span className="coaching-mark"><Icon name="dumbbell" /></span>
        <span><strong>transforma</strong><small>{say(mode === 'trainer' ? 'Trainer Studio' : 'Coaching')}</small></span>
      </button>
      <nav>
        {links.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/studio' || to === '/coaching'}>
          <Icon name={icon} /><span>{say(label)}</span>
        </NavLink>)}
      </nav>
      <div className="coaching-account"><Icon name="personCircle" /><span><strong>{user?.name}</strong><small>{mode === 'trainer' ? 'Trainer account' : t('Client account')}</small></span></div>
    </aside>
    <main className="coaching-main">
      <header className="coaching-header">
        {back && <button className="iconbtn" aria-label={say('Back')} onClick={back}><Icon name="chevronLeft" /></button>}
        <div className="coaching-title">{eyebrow && <p>{eyebrow}</p>}<h1>{title}</h1></div>
        {action}
      </header>
      {children}
    </main>
  </div>
}
