import { malusFromBox, ttflScore } from './ttfl'

/** Score TTFL d'un match joué. */
export interface GameLine {
  /** date du match (ISO) */
  date: string
  ttfl: number
  /** minutes jouées */
  min: number
  /** identifiant ESPN du match */
  eventId: string
  /** identifiant ESPN de l'adversaire */
  opponentId?: string
}

/** Ce qu'on lit de la réponse `athletes/{id}/gamelog` d'ESPN. */
export interface RawGameLog {
  names?: string[]
  events?: Record<string, { gameDate?: string; opponent?: { id?: string } }>
  seasonTypes?: Array<{
    displayName?: string
    categories?: Array<{ events?: Array<{ eventId: string; stats: string[] }> }>
  }>
}

const NEEDED = [
  'minutes',
  'fieldGoalsMade-fieldGoalsAttempted',
  'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
  'freeThrowsMade-freeThrowsAttempted',
  'totalRebounds',
  'assists',
  'blocks',
  'steals',
  'turnovers',
  'points',
]

const made = (s: string): [number, number] | undefined => {
  const m = /^(\d+)-(\d+)$/.exec(s)
  return m ? [Number(m[1]), Number(m[2])] : undefined
}

/**
 * Matchs de saison régulière joués par un joueur, du plus récent au plus ancien, avec leur score TTFL.
 * Les matchs sans statistiques (absent, non utilisé) sont ignorés. Lève une erreur si ESPN change le format.
 */
export function parseGameLog(raw: RawGameLog): GameLine[] {
  const names = raw.names ?? []
  const pos: Record<string, number> = {}
  for (const n of NEEDED) {
    pos[n] = names.indexOf(n)
    if (pos[n] < 0) throw new Error(`Format des matchs ESPN inattendu (« ${n} » introuvable).`)
  }

  const lines: GameLine[] = []
  const regular = (raw.seasonTypes ?? []).filter((t) => /regular season/i.test(t.displayName ?? ''))
  for (const type of regular) {
    for (const category of type.categories ?? []) {
      for (const ev of category.events ?? []) {
        const fg = made(ev.stats[pos['fieldGoalsMade-fieldGoalsAttempted']] ?? '')
        const fg3 = made(ev.stats[pos['threePointFieldGoalsMade-threePointFieldGoalsAttempted']] ?? '')
        const ft = made(ev.stats[pos['freeThrowsMade-freeThrowsAttempted']] ?? '')
        if (!fg || !fg3 || !ft) continue // pas de statistiques : match non joué
        const n = (name: string) => Number(ev.stats[pos[name]]) || 0
        const ttfl = ttflScore({
          pts: n('points'),
          reb: n('totalRebounds'),
          ast: n('assists'),
          stl: n('steals'),
          blk: n('blocks'),
          ftm: ft[0],
          fgm: fg[0],
          fg3m: fg3[0],
          malus: malusFromBox({ tov: n('turnovers'), fgm: fg[0], fga: fg[1], fg3m: fg3[0], fg3a: fg3[1], ftm: ft[0], fta: ft[1] }),
        })
        const event = raw.events?.[ev.eventId]
        lines.push({ date: event?.gameDate ?? '', ttfl, min: n('minutes'), eventId: String(ev.eventId), ...(event?.opponent?.id ? { opponentId: String(event.opponent.id) } : {}) })
      }
    }
  }
  // du plus récent au plus ancien ; les dates ISO se comparent comme du texte
  return lines.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/** Moyenne TTFL sur les `n` derniers matchs joués (moins s'il n'y en a pas autant), arrondie au centième. */
export function formAverage(lines: Pick<GameLine, 'ttfl'>[], n: number): { avg: number; games: number } | undefined {
  const last = lines.slice(0, n)
  if (last.length === 0) return undefined
  const total = last.reduce((sum, l) => sum + l.ttfl, 0)
  return { avg: Math.round((total / last.length) * 100) / 100, games: last.length }
}

/** Un match compte moitié moins tous les 12 matchs : une série récente pèse, un seul gros score presque pas. */
const FORM_HALF_LIFE = 12
/** Part de l'écart entre la forme et la moyenne de la saison qui se retrouve, en moyenne, au match suivant. */
export const FORM_SHARE = 0.6
/** En dessous, l'écart entre la forme et la moyenne ne veut encore rien dire. */
const FORM_MIN_GAMES = 5

/**
 * Points à ajouter à la moyenne de la saison pour tenir compte de la forme récente (négatif si le joueur baisse).
 * Mesuré sur 478 matchs de 2026-27 : un joueur dont les 5 derniers matchs dépassent sa moyenne de 10 points ou plus n'en
 * garde qu'environ 3 au suivant. D'où une correction prudente, pas la moyenne des derniers matchs.
 */
export function formShift(lines: GameLine[]): number {
  if (lines.length < FORM_MIN_GAMES) return 0
  let total = 0
  let weights = 0
  lines.forEach((l, i) => {
    const w = 0.5 ** (i / FORM_HALF_LIFE)
    total += w * l.ttfl
    weights += w
  })
  const mean = lines.reduce((sum, l) => sum + l.ttfl, 0) / lines.length
  return FORM_SHARE * (total / weights - mean)
}

/** Minutes jouées par match sur les `n` derniers matchs. */
export function averageMinutes(lines: GameLine[], n = lines.length): number | undefined {
  const last = lines.slice(0, n)
  return last.length > 0 ? last.reduce((sum, l) => sum + l.min, 0) / last.length : undefined
}

/** Matchs joués sans ce coéquipier, d'après les matchs que lui a joués. */
export function gamesWithout(lines: GameLine[], teammate: GameLine[]): GameLine[] {
  const played = new Set(teammate.map((l) => l.eventId))
  return lines.filter((l) => !played.has(l.eventId))
}

/** Ce que montre la moyenne d'un joueur : la saison, ses 10 derniers matchs ou ses 5 derniers. */
export type FormMode = 'season' | 'last10' | 'last5'

/** Un clic fait passer à la suite : saison → 10 derniers → 5 derniers → saison. */
export const nextFormMode = (mode: FormMode): FormMode => (mode === 'season' ? 'last10' : mode === 'last10' ? 'last5' : 'season')

/** Nombre de matchs que couvre chaque mode de forme. */
export const FORM_GAMES: Record<Exclude<FormMode, 'season'>, number> = { last10: 10, last5: 5 }

/** Fin de la phrase « points TTFL par match … » affichée au-dessus des listes. */
export const formPeriodText = (mode: FormMode, season: string): string =>
  mode === 'season' ? `sur la saison régulière ${season}` : `sur les ${FORM_GAMES[mode]} derniers matchs joués`
