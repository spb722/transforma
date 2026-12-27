import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'

// While something is typed here that is not saved, the page does not lock and does not reload:
// see `hold` in the store. For every form that keeps its values to itself until Save.
export function useHold(typed) {
  useEffect(() => (typed ? useStore.getState().hold() : undefined), [!!typed])
}
