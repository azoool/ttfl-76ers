import type { Candidate } from './availability'
import { parseSchedule, SIXERS_ID, type Duel, type RawSchedule } from './duels'
import { parseGameLog, type GameLine, type RawGameLog } from './form'
import { createDeduper, createLimiter } from './limit'
import { parseBoxScore, type PlayerLine, type RawBoxScore } from './night'
import { parseSeasonStats, type RawSeasonStats, type SeasonStats } from './seasonStats'

// API publique (non officielle) d'ESPN : renvoie `Access-Control-Allow-Origin: *`,
// donc le navigateur du téléphone peut l'appeler directement, sans serveur intermédiaire.
const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba'
// Statistiques de saison de tous les joueurs en une seule requête (≈ 300 Ko compressés).
const SEASON_STATS = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete'

export interface TeamRef {
  id: string
  abbr: string
  /** nom complet, ex. « Philadelphia 76ers » */
  name: string
  logo?: string
}

export interface Game {
  id: string
  startUtc: string
  home: TeamRef
  away: TeamRef
  state: 'pre' | 'in' | 'post'
  /** « Q3 5:12 », « Halftime », « Final »… */
  detail?: string
  /** points de chaque équipe, une fois le match commencé */
  homeScore?: number
  awayScore?: number
}

interface ScoreboardResponse {
  events?: Array<{
    id: string
    date: string
    competitions: Array<{
      competitors: Array<{
        homeAway: 'home' | 'away'
        team: { id: string; abbreviation: string; displayName: string; logo?: string }
        score?: string
      }>
    }>
    status: { type: { state: 'pre' | 'in' | 'post'; shortDetail?: string } }
  }>
}

interface RosterResponse {
  team?: { id: string; abbreviation: string }
  athletes?: Array<{
    id: string
    fullName: string
    position?: { abbreviation?: string }
    injuries?: Array<{ status?: string; shortComment?: string }>
  }>
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`ESPN a répondu ${res.status}`)
  return (await res.json()) as T
}

/** Petit cache localStorage (les effectifs changent rarement ; le calendrier un peu plus). */
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const k = `ttfl76.cache.${key}`
  try {
    const raw = localStorage.getItem(k)
    if (raw) {
      const { at, value } = JSON.parse(raw) as { at: number; value: T }
      if (Date.now() - at < ttlMs) return value
    }
  } catch {
    // stockage indisponible : on charge sans cache
  }
  const value = await load()
  try {
    localStorage.setItem(k, JSON.stringify({ at: Date.now(), value }))
  } catch {
    // quota dépassé ou mode privé : tant pis
  }
  return value
}

async function loadGames(date: string): Promise<Game[]> {
  const data = await getJson<ScoreboardResponse>(`${BASE}/scoreboard?dates=${date.replaceAll('-', '')}`)
  return (data.events ?? []).map((e) => {
    const comp = e.competitions[0]
    const ref = (side: 'home' | 'away'): TeamRef => {
      const c = comp.competitors.find((x) => x.homeAway === side)!
      return { id: c.team.id, abbr: c.team.abbreviation, name: c.team.displayName, logo: c.team.logo }
    }
    const { state, shortDetail } = e.status.type
    const points = (side: 'home' | 'away') => {
      const n = parseInt(comp.competitors.find((x) => x.homeAway === side)!.score ?? '', 10)
      return state !== 'pre' && Number.isFinite(n) ? n : undefined
    }
    return { id: e.id, startUtc: e.date, home: ref('home'), away: ref('away'), state, detail: shortDetail, homeScore: points('home'), awayScore: points('away') }
  })
}

/** Matchs d'un jour NBA (date au format YYYY-MM-DD). */
export function fetchGames(date: string): Promise<Game[]> {
  return cached(`games3.${date}`, 15 * 60_000, () => loadGames(date))
}

/** Les mêmes, sans cache : l'état et le score d'un match en cours changent toutes les quelques secondes. */
export const fetchGamesFresh = loadGames

// Le box score d'un match pèse 40 à 50 Ko compressés : pas plus de 4 à la fois.
const boxQueue = createLimiter(4)

/**
 * Statistiques de tous les joueurs d'un match, avec leur score TTFL. Un match terminé ne change plus :
 * il est gardé 12 h. Un match en cours est relu à chaque fois.
 */
export function fetchBoxScore(gameId: string, final: boolean): Promise<PlayerLine[]> {
  const load = async () =>
    parseBoxScore(await boxQueue(() => getJson<RawBoxScore>(`${BASE}/summary?event=${encodeURIComponent(gameId)}`)))
  if (!final) return load()
  purgeOldBoxScores()
  return cached(`box1.${gameId}`, BOX_TTL_MS, load)
}

const BOX_TTL_MS = 12 * 3_600_000

/** Parcourir les jours lit beaucoup de box scores : on retire les périmés pour ne pas remplir le stockage de l'appli. */
function purgeOldBoxScores(): void {
  try {
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith('ttfl76.cache.box1.')) continue
      const { at } = JSON.parse(localStorage.getItem(k) ?? '{}') as { at?: number }
      if (!at || Date.now() - at >= BOX_TTL_MS) stale.push(k)
    }
    stale.forEach((k) => localStorage.removeItem(k))
  } catch {
    // stockage indisponible : rien à nettoyer
  }
}

/** Effectif d'une équipe, avec le statut de blessure de chaque joueur. */
export function fetchRoster(team: TeamRef): Promise<Candidate[]> {
  return cached(`roster2.${team.id}`, 3 * 3_600_000, async () => {
    const data = await getJson<RosterResponse>(`${BASE}/teams/${team.id}/roster`)
    return (data.athletes ?? []).map((a): Candidate => {
      const inj = a.injuries?.[0]
      return {
        id: a.id,
        name: a.fullName,
        team: team.abbr,
        teamId: team.id,
        position: a.position?.abbreviation,
        injury: inj?.status ? { status: inj.status, comment: inj.shortComment } : undefined,
      }
    })
  })
}

/**
 * Moyenne TTFL de la saison régulière en cours pour chaque joueur (mise en cache 2 h : les stats
 * ne bougent qu'après les matchs). Seul le résultat compact est gardé, pas la réponse d'ESPN (6 Mo).
 */
export function fetchSeasonStats(): Promise<SeasonStats> {
  return cached('seasonstats2', 2 * 3_600_000, async () => {
    const params = 'region=us&lang=en&contentorigin=espn&isqualified=false&limit=500&page=1&sort=offensive.avgPoints%3Adesc'
    return parseSeasonStats(await getJson<RawSeasonStats>(`${SEASON_STATS}?${params}`))
  })
}

// La période s'applique à tous les joueurs : une équipe dépliée demande donc ses matchs d'un coup.
const gameLogQueue = createLimiter(6)
const gameLogOnce = createDeduper<GameLine[]>()

/**
 * Les 10 derniers matchs joués d'un joueur (saison régulière), du plus récent au plus ancien, avec leur score TTFL.
 * Une requête d'environ 8 Ko par joueur affiché, faite quand on quitte la moyenne de saison ; mise en cache 2 h.
 * Au plus 6 requêtes à la fois ; un joueur présent deux fois (favoris et équipe) n'est demandé qu'une fois.
 */
export function fetchRecentGames(athleteId: string): Promise<GameLine[]> {
  return gameLogOnce(athleteId, () =>
    cached(`gamelog1.${athleteId}`, 2 * 3_600_000, async () => {
      const url = `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${encodeURIComponent(athleteId)}/gamelog?region=us&lang=en&contentorigin=espn`
      return parseGameLog(await gameLogQueue(() => getJson<RawGameLog>(url))).slice(0, 10)
    }),
  )
}

/** Les jours de confrontation, tirés du calendrier des 76ers (reports et ajouts d'ESPN repris sous 3 h). */
export function fetchSixersDuels(): Promise<Duel[]> {
  return cached('duels1', 3 * 3_600_000, async () => parseSchedule(await getJson<RawSchedule>(`${BASE}/teams/${SIXERS_ID}/schedule`)))
}

/** Supprime les entrées de cache d'avant l'ajout des logos et des identifiants de joueurs. */
function purgeLegacyCache(): void {
  try {
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && /^ttfl76\.cache\.(games\.|games2\.|roster\.)/.test(k)) stale.push(k)
    }
    stale.forEach((k) => localStorage.removeItem(k))
  } catch {
    // stockage indisponible : rien à nettoyer
  }
}

export interface Night {
  games: Game[]
  /** équipes qui jouent ce jour-là (nom complet et logo compris) */
  teams: TeamRef[]
  candidates: Candidate[]
}

/** Matchs du jour + joueurs des équipes qui jouent. */
export async function fetchNight(date: string): Promise<Night> {
  purgeLegacyCache()
  const games = await fetchGames(date)
  const teams = new Map<string, TeamRef>()
  for (const g of games) {
    teams.set(g.home.id, g.home)
    teams.set(g.away.id, g.away)
  }
  const list = [...teams.values()]
  const rosters = await Promise.all(list.map(fetchRoster))
  return { games, teams: list, candidates: rosters.flat() }
}
