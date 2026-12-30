import { useEffect, useState } from 'react'

// The ready-made plans are a file of their own, loaded when a screen first needs them.
let plans = null
export const loadPlans = async () => (plans ||= (await import('./ready-plans.json')).default.plans)

// { plans } when they are there, { failed } when they could not be loaded, for example without internet.
export function usePlans(wanted = true) {
  const [state, setState] = useState({ plans })
  useEffect(() => {
    if (!wanted || state.plans) return
    let here = true
    loadPlans().then(plans => here && setState({ plans }), () => here && setState({ failed: true }))
    return () => { here = false }
  }, [wanted])
  return state
}
