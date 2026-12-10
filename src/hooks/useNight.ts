import { useEffect, useRef, useState } from 'react'
import { SIXERS_ID } from '../lib/duels'
import { fetchBoxScore, fetchGames, fetchGamesFresh, fetchRoster, type TeamRef } from '../lib/espn'
import type { OpponentPicks } from '../lib/sync'
import {
  candidateDates,
  chooseNight,
  gamesToRead,
  groupPicks,
  membersWithoutPick,
  nightPicks,
  rosterIndex,
  type ChosenNight,
  type PickGroup,
  type PlayerLine,
} from '../lib/night'

/** Délai entre deux relevés pendant les matchs (≈ 45 Ko compressés par match en cours à chaque fois). */
export const LIVE_MS = 60_000
/** Hors matchs, on surveille seulement l'arrivée de la prochaine fermeture de deck. */
const IDLE_MS = 120_000

interface NightMember {
  id: string
  name: string
  picks: { date: string; player: string; score?: number | null; x2?: boolean }[]
}

export interface NightView {
  night: ChosenNight
  groups: PickGroup[]
  /** membres dont on n'a pas (encore) le pick de cette nuit */
  missing: string[]
  /** heure du dernier relevé réussi */
  updatedAt: number
  /** équipe TTFL adverse du soir et ses picks regroupés, une fois relevés */
  opponent: { name: string; groups: PickGroup[] } | null
  /** adversaire NBA des 76ers cette nuit-là (confrontation), même sans picks adverses relevés */
  rival?: TeamRef
}

/** Lit les picks de l'équipe adverse d'un jour de deck (Supabase) ; null sans équipe ou sans picks. */
export type OpponentLoader = (date: string) => Promise<OpponentPicks | null>

async function load(members: NightMember[], now: Date, loadOpponent?: OpponentLoader): Promise<NightView | null> {
  const days = await Promise.all(candidateDates(now).map(async (date) => ({ date, games: await fetchGames(date) })))
  let night = chooseNight(days, now)
  if (!night) return null
  // Le cache des matchs dure 15 min : pendant la nuit, on relit l'état et les scores à chaque fois.
  if (night.phase !== 'results') night = chooseNight([{ date: night.date, games: await fetchGamesFresh(night.date) }], now)
  if (!night) return null

  const picks = nightPicks(members, night.date)
  let opp: OpponentPicks | null = null
  if (loadOpponent) {
    try {
      opp = await loadOpponent(night.date)
    } catch {
      opp = null // table absente (base pas encore mise à jour) ou réseau : le direct de l'équipe reste affiché
    }
  }
  const oppMembers = (opp?.picks ?? []).map((p) => ({ id: `adv:${p.member}`, name: p.member, picks: [{ date: night.date, player: p.player, x2: p.x2 }] }))
  const oppPicks = nightPicks(oppMembers, night.date)
  const sixers = night.games.find((g) => g.home.id === SIXERS_ID || g.away.id === SIXERS_ID)
  const rival = sixers ? (sixers.home.id === SIXERS_ID ? sixers.away : sixers.home) : undefined
  const teams = new Map<string, TeamRef>()
  for (const g of night.games) {
    teams.set(g.home.id, g.home)
    teams.set(g.away.id, g.away)
  }
  const teamOf = rosterIndex((await Promise.all([...teams.values()].map(fetchRoster))).flat())

  const boxes = new Map<string, PlayerLine[]>()
  const reads = gamesToRead([...picks, ...oppPicks], night.games, teamOf)
  const results = await Promise.allSettled(reads.map((g) => fetchBoxScore(g.id, g.state === 'post')))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') boxes.set(reads[i].id, r.value)
  })
  // Aucun match lisible alors qu'il y en avait à lire : on laisse l'erreur remonter plutôt que d'afficher des zéros.
  if (reads.length > 0 && boxes.size === 0) throw new Error('box scores indisponibles')

  return {
    night,
    groups: groupPicks(picks, night.games, teamOf, boxes),
    missing: membersWithoutPick(members, picks),
    updatedAt: Date.now(),
    opponent: opp ? { name: opp.opponent, groups: groupPicks(oppPicks, night.games, teamOf, boxes) } : null,
    rival,
  }
}

/**
 * Suit la nuit en cours (ou la dernière terminée) : relève les box scores ESPN toutes les minutes tant que
 * des matchs ne sont pas finis, et seulement si la page est visible.
 */
export function useNight(members: NightMember[], loadOpponent?: OpponentLoader) {
  const [view, setView] = useState<NightView | null>(null)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const membersRef = useRef(members)
  membersRef.current = members
  const opponentRef = useRef(loadOpponent)
  opponentRef.current = loadOpponent

  // On relance dès que les picks de l'équipe changent (nouveau relevé reçu).
  const signature = members.map((m) => `${m.id}:${m.picks.map((p) => `${p.date}=${p.player}`).join(',')}`).join('|')

  useEffect(() => {
    let cancelled = false
    let running = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const tick = async () => {
      if (cancelled || running) return
      if (document.visibilityState === 'hidden') {
        timer = setTimeout(tick, LIVE_MS)
        return
      }
      running = true
      let delay = IDLE_MS
      try {
        const next = await load(membersRef.current, new Date(), opponentRef.current)
        if (cancelled) return
        setView(next)
        setFailed(false)
        setLoaded(true)
        if (next && next.night.phase !== 'results') delay = LIVE_MS
      } catch {
        if (cancelled) return
        setFailed(true)
        setLoaded(true)
        delay = LIVE_MS
      } finally {
        running = false
      }
      timer = setTimeout(tick, delay)
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      clearTimeout(timer)
      void tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    void tick()
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [signature])

  return { view, failed, loaded }
}
