import { weekdayShort } from '../lib/duels'
import type { PlanDay } from '../lib/plan'

/** Le soir où ce joueur est déjà en prépick, s'il y en a un. */
export function PrepickBadge({ plan, playerKey, date }: { plan: PlanDay[]; playerKey: string; date: string }) {
  const day = plan.find((d) => d.pick?.player.key === playerKey)
  if (!day) return null
  if (day.date === date) return <span className="badge plus">Prépick actuel</span>
  return (
    <span className={`badge ${day.duel ? 'kept' : 'muted'}`}>
      Prépick {weekdayShort(day.date)}. {Number(day.date.slice(8))}
    </span>
  )
}
