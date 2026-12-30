// Classements TTFL du matin (onglet « Classement »), sans accès réseau : mise en forme des relevés gardés dans la base.
// La Ligue des Franchises (@LigueTTFL) classe les 30 comptes de franchise au total de points, celui de la page « Comptes de
// franchise » de TTFL. Les 8 premiers de chaque conférence font les playoffs (format publié pour 2025-26).
import { EAST } from './franchises'

/** Une ligne de classement telle que le relevé l'enregistre. */
export interface RankRow {
  name: string
  rank: number
  points: number
  /** sigle ESPN de la franchise (comptes de franchise seulement) */
  abbr?: string
}

/** Les classements après une nuit de matchs. */
export interface RankingsSnapshot {
  /** nuit comptée (YYYY-MM-DD) */
  date: string
  /** place de chaque membre parmi tous les joueurs TTFL */
  members: RankRow[]
  /** classement des 30 comptes de franchise TTFL */
  franchises: RankRow[]
  /** moment du relevé (ISO) */
  updatedAt: string
}

export interface RankLine extends RankRow {
  /** places gagnées depuis le classement précédent (négatif : perdues) ; absent si on ne sait pas */
  move?: number
  /** moi (membres), ou l'équipe des 76ers (comptes de franchise) */
  ours: boolean
}

export interface RankingsView {
  date: string
  updatedAt: string
  /** nuit du classement auquel les évolutions se comparent */
  since?: string
  members: RankLine[]
  franchises: RankLine[]
  /** conférence Est, places recomptées de 1 à 15 ; absente si un compte n'a pas pu être rattaché à sa franchise */
  east?: RankLine[]
  /** la ligne des 76ers, et l'écart avec l'équipe juste devant et celle juste derrière */
  us?: Standing
  /** la même chose dans la conférence Est */
  usEast?: Standing
  /** écart avec la première équipe éliminée (`in`) ou la dernière qualifiée pour les playoffs */
  playoffs?: Gap & { in: boolean }
}

export interface Standing {
  line: RankLine
  ahead?: Gap
  behind?: Gap
}

/** Équipes qualifiées pour les playoffs dans chaque conférence. */
export const PLAYOFF_SPOTS = 8

export interface Gap {
  name: string
  points: number
}

const US = 'PHI'
const key = (r: RankRow) => r.name.toLowerCase()

function lines(now: RankRow[], before: RankRow[] | undefined, ours: (r: RankRow) => boolean): RankLine[] {
  const old = new Map(before?.map((r) => [key(r), r.rank]))
  return now
    .map((r): RankLine => {
      const was = old.get(key(r))
      return { ...r, ours: ours(r), ...(was === undefined ? {} : { move: was - r.rank }) }
    })
    .sort((a, b) => a.rank - b.rank || b.points - a.points || a.name.localeCompare(b.name, 'fr'))
}

/** Les équipes de l'Est d'un classement, places recomptées dans la conférence. */
function eastOf(rows: RankRow[] | undefined): RankRow[] | undefined {
  if (!rows || rows.filter((r) => r.abbr).length < 30) return undefined
  return [...rows]
    .sort((a, b) => a.rank - b.rank || b.points - a.points)
    .filter((r) => EAST.includes(r.abbr!))
    .map((r, i) => ({ ...r, rank: i + 1 }))
}

const gap = (from: RankLine, to: RankLine | undefined): Gap | undefined => to && { name: to.name, points: Math.abs(to.points - from.points) }

function standing(rows: RankLine[] | undefined): Standing | undefined {
  const at = rows ? rows.findIndex((r) => r.ours) : -1
  return rows && at >= 0 ? { line: rows[at], ahead: gap(rows[at], rows[at - 1]), behind: gap(rows[at], rows[at + 1]) } : undefined
}

/** Les deux derniers relevés (peu importe l'ordre) → ce que l'onglet affiche ; null sans relevé. */
export function rankingsView(snapshots: RankingsSnapshot[], myName?: string): RankingsView | null {
  const [now, before] = [...snapshots].sort((a, b) => (a.date < b.date ? 1 : -1))
  if (!now) return null
  const me = myName?.trim().toLowerCase()
  const members = lines(now.members, before?.members, (r) => key(r) === me)
  const isUs = (r: RankRow) => r.abbr === US
  const franchises = lines(now.franchises, before?.franchises, isUs)
  const eastNow = eastOf(now.franchises)
  const east = eastNow && lines(eastNow, eastOf(before?.franchises), isUs)
  const usEast = standing(east)
  const qualified = !!usEast && usEast.line.rank <= PLAYOFF_SPOTS
  const limit = usEast && gap(usEast.line, east![qualified ? PLAYOFF_SPOTS : PLAYOFF_SPOTS - 1])
  return {
    date: now.date,
    updatedAt: now.updatedAt,
    since: before?.date,
    members,
    franchises,
    east,
    us: standing(franchises),
    usEast,
    playoffs: limit && { ...limit, in: qualified },
  }
}

/** Les équipes affichées avant « Voir les 30 équipes » : la nôtre et ses voisines, toujours `2 × around + 1` lignes. */
export function aroundUs(franchises: RankLine[], around = 2): RankLine[] {
  const size = 2 * around + 1
  const at = Math.max(0, franchises.findIndex((r) => r.ours))
  const from = Math.max(0, Math.min(at - around, franchises.length - size))
  return franchises.slice(from, from + size)
}

const nf = new Intl.NumberFormat('fr-FR')
/** En police étroite, l'espace fine d'Intl ne se voit presque plus : une espace insécable ordinaire la remplace. */
const group = (n: number) => nf.format(n).replace(/\s/g, '\u00a0')

/** « 1 955 » */
export const formatPoints = (n: number): string => group(n)

/** « 1er », « 244e », « 1 234e » */
export const ordinal = (n: number): string => (n === 1 ? '1er' : `${group(n)}e`)

/** Logo de la franchise, réduit par le serveur d'images d'ESPN (environ 2 Ko). */
export const franchiseLogo = (abbr: string | undefined): string | undefined =>
  abbr && `https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/scoreboard/${abbr.toLowerCase()}.png&w=56&h=56`
