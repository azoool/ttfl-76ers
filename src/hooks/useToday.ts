import { useEffect, useState } from 'react'
import { parisToday } from '../lib/dates'

/**
 * Le jour en cours à Paris, tenu à jour. L'appli installée reste souvent ouverte en arrière-plan d'un jour à l'autre :
 * sans cela, elle garderait la date de son ouverture.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => parisToday())
  useEffect(() => {
    const check = () => setToday(parisToday())
    const id = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return today
}
