// Classements TTFL du matin (onglet « Classement »), sans accès réseau : mise en forme des relevés gardés dans la base.
// La Ligue des Franchises (@LigueTTFL) classe les 30 franchises par conférence, au total de points : les scores TTFL sans les
// bonus x2, plus 100 points par confrontation gagnée. Ce ne sont donc pas les totaux de la page « Comptes de franchise ».
import { EAST } from './franchises'
import { LIGUE_BASE, LIGUE_PREVIOUS, TEAM_NAMES } from './ligueBase'

/** Une ligne de classement telle que le relevé l'enregistre. */
export interface RankRow {
  name: string
  rank: number
  points: number
  /** sigle ESPN de la franchise (Ligue des Franchises seulement) */
  abbr?: string
}

/** Les classements après une nuit de matchs. */
export interface RankingsSnapshot {
  /** nuit comptée (YYYY-MM-DD) */
  date: string
  /** place de chaque membre parmi tous les joueurs TTFL */
  members: RankRow[]
  /** classement de la Ligue des Franchises, calculé par le relevé ; vide si une nuit manque */
  franchises: RankRow[]
  /** moment du relevé (ISO) */
  updatedAt: string
}

export interface RankLine extends RankRow {
  /** places gagnées depuis le classement précédent (négatif : perdues) ; absent si on ne sait pas */
  move?: number
  /** moi (membres), ou les 76ers (Ligue des Franchises) */
  ours: boolean
}

/** Un classement et la nuit après laquelle il vaut. */
interface Dated {
  date: string
  /** nuit du classement auquel les évolutions se comparent */
  since?: string
}

/** Deux classements sans lien entre eux : chacun a sa propre nuit. */
export interface RankingsView {
  /** place de chaque membre parmi tous les joueurs TTFL */
  individual?: Dated & { updatedAt: string; rows: RankLine[] }
  /** classement de la Ligue des Franchises */
  ligue: Dated & { east: RankLine[]; west: RankLine[]; us?: Standing; playoffs?: Gap & { in: boolean } }
}

export interface Standing {
  line: RankLine
  ahead?: Gap
  behind?: Gap
}

/** Places de la « zone PO » dans chaque conférence ; les classements publiés tracent un second trait après la 10e place. */
export const PLAYOFF_SPOTS = 6
export const PLAYIN_SPOTS = 10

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

/** Les équipes d'une conférence, places recomptées de 1 à 15. */
const conference = (rows: RankRow[], east: boolean): RankRow[] =>
  rows
    .filter((r) => EAST.includes(r.abbr!) === east)
    .sort((a, b) => b.points - a.points)
    .map((r, i) => ({ ...r, rank: i + 1 }))

const gap = (from: RankLine, to: RankLine | undefined): Gap | undefined => to && { name: to.name, points: Math.abs(to.points - from.points) }

function standing(rows: RankLine[] | undefined): Standing | undefined {
  const at = rows ? rows.findIndex((r) => r.ours) : -1
  return rows && at >= 0 ? { line: rows[at], ahead: gap(rows[at], rows[at - 1]), behind: gap(rows[at], rows[at + 1]) } : undefined
}

/**
 * Le relevé contient-il le classement de la Ligue ? Avant la version 1.8.0, il contenait à la place les comptes de franchise
 * de TTFL (« 76ersFR »), dont les totaux comptent les bonus x2 et pas les confrontations gagnées.
 */
const isLigue = (rows: RankRow[]) => rows.length === 30 && rows.every((r) => r.abbr && r.name === TEAM_NAMES[r.abbr])

const asRanking = ({ day, points }: typeof LIGUE_BASE) => ({
  date: day,
  rows: Object.entries(points).map(([abbr, p]): RankRow => ({ name: TEAM_NAMES[abbr], rank: 0, points: p, abbr })),
})
const published = asRanking(LIGUE_BASE)
const publishedBefore = asRanking(LIGUE_PREVIOUS)

/** Les derniers relevés (peu importe l'ordre) → ce que l'onglet affiche. */
export function rankingsView(snapshots: RankingsSnapshot[], myName?: string): RankingsView {
  const latest = [...snapshots].sort((a, b) => (a.date < b.date ? 1 : -1))
  const me = myName?.trim().toLowerCase()
  const [now, before] = latest.filter((s) => s.members.length > 0)

  // Le classement publié repris dans l'appli l'emporte sur un relevé de la même nuit ou d'avant.
  const nights = [...latest.filter((s) => s.date > published.date && isLigue(s.franchises)).map((s) => ({ date: s.date, rows: s.franchises })), published, publishedBefore]
  const [ligue, previous] = nights
  const isUs = (r: RankRow) => r.abbr === US
  const side = (east: boolean) => lines(conference(ligue.rows, east), conference(previous.rows, east), isUs)
  const east = side(true)
  const us = standing(east)
  const qualified = !!us && us.line.rank <= PLAYOFF_SPOTS
  const limit = us && gap(us.line, east[qualified ? PLAYOFF_SPOTS : PLAYOFF_SPOTS - 1])
  return {
    individual: now && { date: now.date, since: before?.date, updatedAt: now.updatedAt, rows: lines(now.members, before?.members, (r) => key(r) === me) },
    ligue: { date: ligue.date, since: previous.date, east, west: side(false), us, playoffs: limit && { ...limit, in: qualified } },
  }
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
