import { useNavigate } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import Icon from '../Icon.jsx'

// For a client whose trainer has no answers yet. Older servers do not say, and then nothing is asked.
export default function DetailsCard({ workspace }) {
  const nav = useNavigate()
  if (workspace?.relationship?.status !== 'active' || workspace.detailsFilled !== false) return null
  const name = workspace.trainer?.displayName || t('Your trainer')
  return <button className="details-card" onClick={() => nav(`/coaching/${workspace.relationship.id}/details`)}>
    <Icon name="clipboard" />
    <span><strong>{t('{0} needs a few details', name)}</strong><small>{t('They help {0} make your plan.', name)}</small><b>{t('Fill in my details')}</b></span>
    <Icon name="chevronRight" />
  </button>
}
