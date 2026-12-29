import { useEffect, useRef, useState } from 'react'
import { parisToday } from '../lib/dates'
import { deckDeadline } from '../lib/deck'
import { SIXERS_ID } from '../lib/duels'
import { fetchBoxScore, fetchGames, fetchGamesFresh, fetchRoster, type TeamRef } from '../lib/espn'
import type { OpponentPicks } from '../lib/sync'
import {
  bestScores,
  candidateDates,
  chooseNight,
  groupPicks,
  membersWithoutPick,
  nightPhase,
  nightPicks,
  rosterIndex,
  type NightDay,
  type NightPhase,
  type PickGroup,
  type PlayerLine,
  type ScoreLine,
} from '../lib/night'

/** Délai entre deux relevés pendant les matchs (≈ 45 Ko compressés par match en cours à chaque fois). */
export const LIVE_MS = 60_000
/** Hors matchs, on surveille seulement l'arrivée de la prochaine fermeture de deck. */
const IDLE_MS = 120_000
/**
 * On attend que le jour choisi se stabilise avant de le charger : en passant vite d'un jour à l'autre avec les flèches,
 * chaque jour traversé demanderait sinon tous ses box scores (jusqu'à 700 Ko), devant ceux du jour voulu.
 */
const SETTLE_MS = 250

interface NightMember {
  id: string
  name: string
  picks: { date: string; player: string; score?: number | null; x2?: boolean }[]
}

export interface NightView extends NightDay {
  /** upcoming : deck pas encore fermé (ou pas de match) ; ensuite comme `nightPhase` */
  phase: NightPhase | 'upcoming'
  deadline: Date
  groups: PickGroup[]
  /** membres dont on n'a pas (encore) le pick de ce jour */
  missing: string[]
  /** meilleurs scores TTFL du jour, tous joueurs confondus */
  leaders: ScoreLine[]
  /** matchs commencés dont le box score n'a pas pu être lu */
  unread: number
  /** heure du dernier relevé réussi */
  updatedAt: number
  /** équipe TTFL adverse du jour et ses picks regroupés, une fois relevés */
  opponent: { name: string; groups: PickGroup[] } | null
  /** adversaire NBA des 76ers ce jour-là (confrontation) */
  rival?: TeamRef
}

/** Lit les picks de l'équipe adverse d'un jour de deck (Supabase) ; null sans équipe ou sans picks. */
export type OpponentLoader = (date: string) => Promise<OpponentPicks | null>

async function load(date: string, members: NightMember[], now: Date, loadOpponent?: OpponentLoader): Promise<NightView> {
  let games = await fetchGames(date)
  const deadline = deckDeadline(date, games)
  const locked = games.length > 0 && now >= deadline
  // Le cache des matchs dure 15 min : tant que la nuit n'est pas finie, on relit l'état à chaque fois.
  if (locked && nightPhase(games, now) !== 'results') games = await fetchGamesFresh(date)
  const sixers = games.find((g) => g.home.id === SIXERS_ID || g.away.id === SIXERS_ID)
  const rival = sixers ? (sixers.home.id === SIXERS_ID ? sixers.away : sixers.home) : undefined
  const base = { date, games, deadline, rival, updatedAt: Date.now() }
  if (!locked) return { ...base, phase: 'upcoming', groups: [], missing: [], leaders: [], unread: 0, opponent: null }

  const picks = nightPicks(members, date)
  let opp: OpponentPicks | null = null
  if (loadOpponent && rival) {
    try {
      opp = await loadOpponent(date)
    } catch {
      opp = null // table absente (base pas encore mise à jour) ou réseau : le reste de la page s'affiche
    }
  }
  const oppMembers = (opp?.picks ?? []).map((p) => ({ id: `adv:${p.member}`, name: p.member, picks: [{ date, player: p.player, x2: p.x2 }] }))
  const oppPicks = nightPicks(oppMembers, date)

  // Les effectifs ne servent qu'à situer les joueurs pickés (heure de leur match, logo, photo).
  const teams = new Map<string, TeamRef>()
  if (picks.length > 0 || oppPicks.length > 0) {
    for (const g of games) {
      teams.set(g.home.id, g.home)
      teams.set(g.away.id, g.away)
    }
  }
  // Un effectif illisible n'empêche pas d'afficher les scores : le box score donne aussi l'équipe de chacun.
  const rosters = await Promise.allSettled([...teams.values()].map(fetchRoster))
  const roster = rosterIndex(rosters.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))

  // Le classement des meilleurs scores demande les box scores de tous les matchs commencés.
  const boxes = new Map<string, PlayerLine[]>()
  const started = games.filter((g) => g.state !== 'pre')
  const results = await Promise.allSettled(started.map((g) => fetchBoxScore(g.id, g.state === 'post')))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') boxes.set(started[i].id, r.value)
  })
  // Aucun match lisible alors qu'il y en avait à lire : on laisse l'erreur remonter plutôt que d'afficher des zéros.
  if (started.length > 0 && boxes.size === 0) throw new Error('box scores indisponibles')

  return {
    ...base,
    phase: nightPhase(games, now),
    groups: groupPicks(picks, games, roster, boxes),
    missing: membersWithoutPick(members, picks),
    leaders: bestScores(boxes, games),
    unread: started.length - boxes.size,
    opponent: opp ? { name: opp.opponent, groups: groupPicks(oppPicks, games, roster, boxes) } : null,
  }
}

/**
 * Le jour de deck à montrer par défaut : la nuit en cours ou la dernière terminée, sinon aujourd'hui.
 * Indéfini tant qu'on ne sait pas. Revérifié de temps en temps pour passer à la nuit suivante dès sa fermeture.
 */
export function useCurrentNight(): string | undefined {
  const [date, setDate] = useState<string>()
  useEffect(() => {
    let cancelled = false
    const check = async () => {
      if (document.visibilityState === 'hidden') return
      const now = new Date()
      try {
        const days = await Promise.all(candidateDates(now).map(async (d) => ({ date: d, games: await fetchGames(d) })))
        if (!cancelled) setDate(chooseNight(days, now)?.date ?? parisToday(now))
      } catch {
        if (!cancelled) setDate((d) => d ?? parisToday(now))
      }
    }
    const id = setInterval(check, IDLE_MS)
    document.addEventListener('visibilitychange', check)
    void check()
    return () => {
      cancelled = true
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return date
}

/**
 * Suit le jour de deck `date` : relève les box scores ESPN toutes les minutes tant que des matchs ne sont pas finis,
 * et seulement si la page est visible.
 */
export function useNight(date: string | undefined, members: NightMember[], loadOpponent?: OpponentLoader) {
  const [view, setView] = useState<NightView>()
  const [failed, setFailed] = useState<string>()
  const membersRef = useRef(members)
  membersRef.current = members
  const opponentRef = useRef(loadOpponent)
  opponentRef.current = loadOpponent

  // On relance dès que les picks de l'équipe changent (nouveau relevé reçu).
  const signature = members.map((m) => `${m.id}:${m.picks.map((p) => `${p.date}=${p.player}`).join(',')}`).join('|')

  useEffect(() => {
    if (!date) return
    let cancelled = false
    let running = false
    let timer: ReturnType<typeof setTimeout>

    const tick = async () => {
      if (cancelled || running) return
      if (document.visibilityState === 'hidden') {
        timer = setTimeout(tick, LIVE_MS)
        return
      }
      running = true
      let delay = IDLE_MS
      try {
        const next = await load(date, membersRef.current, new Date(), opponentRef.current)
        if (cancelled) return
        setView(next)
        setFailed(undefined)
        if (next.phase === 'before' || next.phase === 'live') delay = LIVE_MS
      } catch {
        if (cancelled) return
        setFailed(date)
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
    timer = setTimeout(tick, SETTLE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [date, signature])

  // Jamais les données d'un autre jour que celui demandé.
  return { view: view?.date === date ? view : undefined, failed: failed !== undefined && failed === date }
}
