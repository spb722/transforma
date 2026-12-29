import { useEffect, useState } from 'react'
import { coachingApi } from '../../lib/coaching/api.js'
import { listed } from '../../lib/coaching/details.js'
import { dietDoubt } from '../../lib/coaching/diet-draft.js'
import { loadFoods } from '../../lib/coaching/foods.js'

export const doubtText = (name, foods) => `${name}’s details changed after this diet was sent. Check the diet.${foods.length ? ` It holds ${listed(foods)}.` : ''}`

// On the client's page: tells the trainer when what the client has told since the diet was sent may not go with it.
export default function DietMisfit({ workspace }) {
  const { relationship, client, diet } = workspace, [doubt, setDoubt] = useState(null)
  const active = !!diet && relationship.status === 'active'
  useEffect(() => {
    setDoubt(null)
    if (!active) return
    let here = true
    // The food list is only needed for a diet that was made from it.
    Promise.all([coachingApi(`/client-details?relationshipId=${encodeURIComponent(relationship.id)}`), diet.content.setup ? loadFoods() : {}])
      .then(([{ details }, foods]) => { if (here) setDoubt(dietDoubt(foods, details, diet)) }).catch(() => {})
    return () => { here = false }
  }, [relationship.id, diet?.revisionId, active])
  return doubt && <p className="coaching-error" role="alert">{doubtText(client.name.split(' ')[0], doubt)}</p>
}
