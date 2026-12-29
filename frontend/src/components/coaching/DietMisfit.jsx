import { useEffect, useState } from 'react'
import { coachingApi } from '../../lib/coaching/api.js'
import { listed } from '../../lib/coaching/details.js'
import { noLongerFits } from '../../lib/coaching/diet-maker.js'
import { loadFoods } from '../../lib/coaching/foods.js'

export const misfitText = (name, foods) => `${name}’s details have changed. The diet they have now holds food that no longer fits: ${listed(foods)}. Check it and send it again.`

// On the client's page: tells the trainer when an allergy or the kind of food has changed since the diet was sent.
export default function DietMisfit({ workspace }) {
  const { relationship, client, diet } = workspace, [foods, setFoods] = useState([])
  const made = diet?.content.setup && relationship.status === 'active'
  useEffect(() => {
    setFoods([])
    if (!made) return
    let here = true
    Promise.all([loadFoods(), coachingApi(`/client-details?relationshipId=${encodeURIComponent(relationship.id)}`)])
      .then(([list, { details }]) => { if (here && details) setFoods(noLongerFits(list, details.answers, diet.content)) }).catch(() => {})
    return () => { here = false }
  }, [relationship.id, diet?.revisionId, made])
  return foods.length > 0 && <p className="coaching-error" role="alert">{misfitText(client.name.split(' ')[0], foods)}</p>
}
