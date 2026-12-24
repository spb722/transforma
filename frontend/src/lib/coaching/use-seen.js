import { useEffect } from 'react'
import { useStore } from '../../store/useStore.js'
import { markSeen } from './news.js'

// Put on the page that shows something from the trainer: opening it clears its "New" on Home.
export function useSeen(workspace, key) {
  useEffect(() => {
    if (!workspace) return
    const { S, update } = useStore.getState()
    if (markSeen({ coachSeen: S.coachSeen }, workspace, key)) update(s => { markSeen(s, workspace, key) })
  }, [workspace, key])
}
