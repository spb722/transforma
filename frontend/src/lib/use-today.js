import { useEffect, useState } from 'react'
import { todayISO } from './format.js'

// Today's date, and the page is drawn again when the next day begins, also when it was left open overnight.
export function useToday() {
  const [, setDay] = useState(todayISO)
  useEffect(() => {
    const look = () => setDay(todayISO()), timer = setInterval(look, 5000)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [])
  return todayISO()
}
