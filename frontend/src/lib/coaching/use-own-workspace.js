import { useCallback, useEffect, useState } from 'react'
import { useCoachingStore } from '../../store/useCoachingStore.js'

// One coaching of the client's own: { workspace, loaded, error, load }. Until it is loaded, and without a connection, the copy saved on this device.
export function useOwnWorkspace(relationshipId) {
  const { ownViewedWorkspace, ownWorkspace, loadOwnWorkspace } = useCoachingStore(), [error, setError] = useState(null)
  const load = useCallback(() => loadOwnWorkspace(relationshipId).then(() => setError(null), setError), [relationshipId, loadOwnWorkspace])
  useEffect(() => { load() }, [load])
  const [viewed, saved] = [ownViewedWorkspace, ownWorkspace].map(item => item?.relationship?.id === relationshipId ? item : null)
  // The saved one is loaded again every half minute, so it can be the newer of the two.
  return { workspace: viewed && !(saved?.cachedAt > viewed.cachedAt) ? viewed : saved, loaded: !!viewed || !!error, error, load }
}
