import { addDays, toUtcMs } from './dates'
import type { Game } from './espn'

const timeFmt = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Paris',
  hourCycle: 'h23',
})
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' })

/** Heure de Paris d'un coup d'envoi, au format HH:mm. */
export function parisTime(startUtc: string): string {
  return timeFmt.format(new Date(startUtc))
}

/**
 * Heure de fermeture du deck (heure de Paris) : 00:00 par défaut, ou le coup d'envoi du premier
 * match s'il a lieu avant minuit (matchs du week-end, matinales…).
 */
export function deckClosing(date: string, games: Pick<Game, 'startUtc'>[]): string {
  let earliest: Date | undefined
  for (const g of games) {
    const start = new Date(g.startUtc)
    if (dayFmt.format(start) === date && (!earliest || start < earliest)) earliest = start
  }
  return earliest ? timeFmt.format(earliest) : '00:00'
}

/** 00:00 à Paris au début du jour `date` (heure d'hiver UTC+1, heure d'été UTC+2). */
function parisMidnight(date: string): Date {
  const utc = toUtcMs(date)
  for (const hours of [1, 2]) {
    const t = new Date(utc - hours * 3_600_000)
    if (dayFmt.format(t) === date && dayFmt.format(new Date(t.getTime() - 60_000)) !== date) return t
  }
  return new Date(utc - 3_600_000)
}

/**
 * Instant exact de la fermeture du deck d'un jour : le coup d'envoi du premier match joué avant minuit
 * (heure de Paris) ce jour-là, sinon minuit à la fin du jour. Les picks sont alors verrouillés.
 */
export function deckDeadline(date: string, games: Pick<Game, 'startUtc'>[]): Date {
  let earliest: Date | undefined
  for (const g of games) {
    const start = new Date(g.startUtc)
    if (dayFmt.format(start) === date && (!earliest || start < earliest)) earliest = start
  }
  return earliest ?? parisMidnight(addDays(date, 1))
}
