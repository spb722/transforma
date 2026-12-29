import { useEffect, useState } from 'react'
import { loadFoods } from './foods.js'

// The food list, or null while it is not here. It is asked for again when the internet is back.
export function useFoods(wanted = true) {
  const [foods, setFoods] = useState(null)
  useEffect(() => {
    if (!wanted) return
    let here = true
    const load = () => { loadFoods().then(list => { if (here) setFoods(list) }, () => {}) }
    load(); window.addEventListener('online', load)
    return () => { here = false; window.removeEventListener('online', load) }
  }, [wanted])
  return foods
}
