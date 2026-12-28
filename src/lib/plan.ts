import { lockInfo, type Candidate, type Member, type PickLite } from './availability'
import { addDays, daysBetween } from './dates'
import { SIXERS_ID } from './duels'
import type { Game } from './espn'
import { favoriteKey } from './favorites'
import { opponentsByTeam, type Opponent } from './matchups'
import type { Prepicks } from './prepicks'
import type { SeasonStat, StatsIndex } from './seasonStats'
import { playerKey } from './ttfl'

/**
 * Le plan de picks : un joueur par soir, sur autant de jours que dure le verrou. Chaque joueur n'y sert donc qu'une fois.
 *
 * Mesuré sur 51 soirées de la saison 2026-27 : la moyenne de la saison est la meilleure base pour prévoir un score ; le
 * domicile et l'adversaire n'apportent rien. On la corrige un peu d'un match la veille et, pour ce soir, de la forme récente
 * (`formShift`) et des coéquipiers absents. Garder les meilleurs pour les
 * confrontations donne environ 40 points par pick ces soirs-là au lieu de 35, et 30 au lieu de 35 les autres soirs.
 */
export const PLAN_DAYS = 30

/** Ce qu'un joueur marque en moins, en moyenne, quand il a aussi joué la veille. */
export const BACK_TO_BACK = 1.6

/**
 * Un coéquipier absent laisse des tirs et des minutes : environ 5 % de sa moyenne reviennent à chacun des autres (mesuré sur
 * 478 matchs de 2026-27, entre 2 et 8 %). S'il manque depuis longtemps, leur moyenne en tient déjà compte : on pondère donc
 * par la part des matchs qu'il a joués.
 */
export const ABSENT_SHARE = 0.05
/** En dessous de cette moyenne, une absence ne change rien de visible. */
const ABSENT_MIN_AVG = 12

/** En dessous, une moyenne de saison ne veut pas encore dire grand-chose : le plan ne s'y fie pas. */
export const MIN_GAMES = 5

/** « duels » : les stars vont aux soirs de confrontation. « perso » : tous les soirs comptent pareil. */
export type Goal = 'duels' | 'perso'

/** Poids d'un soir de confrontation, les autres soirs comptant pour 1. */
const DUEL_WEIGHT: Record<Goal, number> = { duels: 3, perso: 1 }
/** Un pick lointain est moins sûr (blessure, repos) : à valeur égale, le joueur sert plus tôt. */
const DAILY_DISCOUNT = 0.006

export interface DaySchedule {
  date: string
  games: Game[]
}

export interface PlanPlayer {
  key: string
  candidate: Candidate
  stat: SeasonStat
}

/** Un joueur un soir donné. */
export interface Option {
  player: PlanPlayer
  opponent: Opponent
  /** son équipe a joué la veille */
  backToBack: boolean
  /** coéquipiers annoncés absents ce soir et points attendus en plus ; connus pour le premier jour du plan seulement */
  absent?: Absence
  /** points en plus ou en moins pour la forme récente ; connus pour le premier jour du plan seulement */
  form?: number
  /** moyenne de la saison, corrigée d'un match la veille, de la forme et des coéquipiers absents */
  expected: number
}

export interface Absence {
  /** du plus important au moins important */
  names: string[]
  /** identifiant ESPN du plus important */
  mainId?: string
  bonus: number
}

export interface PlanDay {
  date: string
  /** confrontation de ce soir-là : l'adversaire des 76ers */
  duel?: { abbr: string; atHome: boolean }
  /** pick déjà connu pour ce jour : le plan ne propose rien d'autre */
  picked?: string
  /** prépick choisi à la main : le plan le garde et s'organise autour */
  chosen?: { name: string; problem?: 'absent' | 'sans match' }
  /** joueur prévu ce soir-là : conseillé, ou choisi à la main s'il peut jouer */
  pick?: Option
}

export interface PlanInput {
  /** premier jour du plan */
  from: string
  /** matchs de la veille de `from` jusqu'au dernier jour du plan */
  schedule: DaySchedule[]
  candidates: Candidate[]
  stats: StatsIndex
  /** membres pour qui le joueur doit être libre */
  members: Member[]
  /** correction de forme par identifiant ESPN, voir `formShift` */
  form?: Map<string, number>
}

const isOut = (c: Candidate) => c.injury?.status.toLowerCase() === 'out'

/** Joueurs qui ont une moyenne et ne sont pas annoncés absents, du meilleur au moins bon. */
export function planPlayers(candidates: Candidate[], stats: StatsIndex): PlanPlayer[] {
  const seen = new Set<string>()
  const out: PlanPlayer[] = []
  for (const candidate of candidates) {
    const stat = stats.find(candidate.id, candidate.name)
    const key = favoriteKey(candidate)
    if (!stat || isOut(candidate) || seen.has(key)) continue
    seen.add(key)
    out.push({ key, candidate, stat })
  }
  return out.sort((a, b) => b.stat.avg - a.stat.avg || a.candidate.name.localeCompare(b.candidate.name, 'fr'))
}

/** Effet des absents de chaque équipe (par identifiant ESPN) sur leurs coéquipiers. */
export function teamAbsences(candidates: Candidate[], stats: StatsIndex): Map<string, Absence> {
  const teams = new Map<string, { candidate: Candidate; stat: SeasonStat }[]>()
  for (const candidate of candidates) {
    const stat = stats.find(candidate.id, candidate.name)
    if (!stat || !candidate.teamId) continue
    teams.set(candidate.teamId, [...(teams.get(candidate.teamId) ?? []), { candidate, stat }])
  }
  const out = new Map<string, Absence>()
  for (const [id, roster] of teams) {
    const games = Math.max(...roster.map((r) => r.stat.gp))
    const missing = roster
      .filter((r) => isOut(r.candidate) && r.stat.gp >= MIN_GAMES && r.stat.avg >= ABSENT_MIN_AVG)
      .map((r) => ({ id: r.candidate.id, name: r.candidate.name, bonus: (ABSENT_SHARE * r.stat.avg * r.stat.gp) / games }))
      .sort((a, b) => b.bonus - a.bonus)
    if (missing.length > 0) out.set(id, { names: missing.map((m) => m.name), mainId: missing[0].id, bonus: missing.reduce((sum, m) => sum + m.bonus, 0) })
  }
  return out
}

/** Picks de chaque membre rangés par joueur : `lockInfo` n'a plus que les siens à parcourir. */
function lockReader(members: Member[]) {
  const byMember = members.map((m) => {
    const map = new Map<string, PickLite[]>()
    for (const p of m.picks) {
      const key = playerKey(p.player)
      map.set(key, [...(map.get(key) ?? []), p])
    }
    return map
  })
  return (name: string, date: string) => {
    const key = playerKey(name)
    return byMember.flatMap((picks) => {
      const own = picks.get(key)
      return own ? [lockInfo(own, name, date)] : []
    })
  }
}

export interface Planner {
  /** joueurs libres qui jouent ce jour-là, du plus grand score attendu au plus petit */
  options(date: string): Option[]
  /** joueurs qui jouent ce jour-là mais sont bloqués, du meilleur au moins bon */
  blocked(date: string): { player: PlanPlayer; daysLeft?: number }[]
  /** le plan complet, un élément par jour ; les prépicks choisis à la main y sont fixes */
  plan(goal: Goal, prepicks?: Prepicks): PlanDay[]
  /** jours dont le prépick choisi ne tient plus : un vrai pick bloque maintenant ce joueur */
  dropped(prepicks: Prepicks): string[]
}

export function createPlanner({ from, schedule, candidates, stats, members, form }: PlanInput): Planner {
  const players = planPlayers(candidates, stats)
  const locks = lockReader(members)
  const absences = teamAbsences(candidates, stats)
  const opponents = new Map(schedule.map((d) => [d.date, opponentsByTeam(d.games)]))

  const playing = (date: string): Option[] => {
    const tonight = opponents.get(date)
    const before = opponents.get(addDays(date, -1))
    const found = players.flatMap((player): Option[] => {
      const team = player.candidate.teamId ?? ''
      const opponent = tonight?.get(team)
      if (!opponent) return []
      const backToBack = before?.has(team) ?? false
      // Personne ne sait qui manquera ni qui sera en forme dans une semaine : ces effets ne valent que pour ce soir.
      const absent = date === from ? absences.get(team) : undefined
      const shift = date === from && player.stat.gp >= MIN_GAMES ? form?.get(player.candidate.id ?? '') : undefined
      const expected = player.stat.avg - (backToBack ? BACK_TO_BACK : 0) + (absent?.bonus ?? 0) + (shift ?? 0)
      return [{ player, opponent, backToBack, ...(absent ? { absent } : {}), ...(shift !== undefined ? { form: shift } : {}), expected }]
    })
    return found.sort((a, b) => b.expected - a.expected)
  }
  const isFree = (name: string, date: string) => locks(name, date).every((l) => l.state === 'free')
  // Avec plusieurs membres comptés, chacun a son pick : aucun ne vaut pour tous.
  const realPick = (date: string) => (members.length === 1 ? members[0].picks.find((p) => p.date === date)?.player : undefined)
  const options = (date: string) => playing(date).filter((o) => isFree(o.player.candidate.name, date))

  return {
    options,
    blocked: (date) =>
      playing(date).flatMap(({ player }) => {
        const held = locks(player.candidate.name, date).filter((l) => l.state === 'locked')
        return held.length > 0 ? [{ player, daysLeft: held[0].daysLeft }] : []
      }),
    dropped: (prepicks) =>
      Object.keys(prepicks)
        .filter((date) => date >= from && !realPick(date) && !isFree(prepicks[date].name, date))
        .sort(),
    plan(goal, prepicks = {}) {
      const kept = new Set<string>()
      const days = Array.from({ length: PLAN_DAYS }, (_, i): PlanDay => {
        const date = addDays(from, i)
        const sixers = opponents.get(date)?.get(SIXERS_ID)
        const picked = realPick(date)
        const day: PlanDay = { date, ...(sixers ? { duel: { abbr: sixers.team.abbr, atHome: sixers.atHome } } : {}), ...(picked ? { picked } : {}) }
        const own = picked ? undefined : prepicks[date]
        if (!own || !isFree(own.name, date)) return day
        kept.add(own.key)
        const pick = playing(date).find((o) => o.player.key === own.key)
        if (pick) return { ...day, chosen: { name: own.name }, pick }
        const absent = candidates.some((c) => favoriteKey(c) === own.key && isOut(c))
        return { ...day, chosen: { name: own.name, problem: absent ? 'absent' : 'sans match' } }
      })
      const open = days.filter((d) => !d.picked && !d.chosen)
      const column = new Map(players.map((p, i) => [p.key, i]))
      const choices = open.map((day) => {
        const row = new Map<number, Option>()
        for (const o of options(day.date)) if (o.player.stat.gp >= MIN_GAMES && !kept.has(o.player.key)) row.set(column.get(o.player.key)!, o)
        return row
      })
      const gain = choices.map((row, i) => {
        const weight = (open[i].duel ? DUEL_WEIGHT[goal] : 1) * (1 - DAILY_DISCOUNT * daysBetween(from, open[i].date))
        return players.map((_, j) => {
          const o = row.get(j)
          return o ? o.expected * weight : undefined
        })
      })
      assign(gain).forEach((j, i) => {
        if (j !== undefined) open[i].pick = choices[i].get(j)
      })
      return days
    },
  }
}

/**
 * Affectation optimale (algorithme hongrois) : une colonne au plus par ligne et une ligne au plus par colonne, pour le
 * plus grand gain total. `undefined` = impossible. Remplir une ligne de plus passe toujours avant le gain.
 */
export function assign(gain: (number | undefined)[][]): (number | undefined)[] {
  const n = gain.length
  const IMPOSSIBLE = 1e6
  // Autant de colonnes vides que de lignes : chacune peut rester sans joueur.
  const real = gain[0]?.length ?? 0
  const m = real + n
  const cost = (i: number, j: number) => {
    const g = j < real ? gain[i][j] : undefined
    return g === undefined ? IMPOSSIBLE : -g
  }
  const u = new Array<number>(n + 1).fill(0)
  const v = new Array<number>(m + 1).fill(0)
  const rowOf = new Array<number>(m + 1).fill(0) // ligne affectée à la colonne j (0 = aucune), indices à partir de 1
  for (let i = 1; i <= n; i++) {
    const way = new Array<number>(m + 1).fill(0)
    const min = new Array<number>(m + 1).fill(Infinity)
    const used = new Array<boolean>(m + 1).fill(false)
    rowOf[0] = i
    let j0 = 0
    do {
      used[j0] = true
      const i0 = rowOf[j0]
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const c = cost(i0 - 1, j - 1) - u[i0] - v[j]
        if (c < min[j]) {
          min[j] = c
          way[j] = j0
        }
        if (min[j] < delta) {
          delta = min[j]
          j1 = j
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[rowOf[j]] += delta
          v[j] -= delta
        } else min[j] -= delta
      }
      j0 = j1
    } while (rowOf[j0] !== 0)
    while (j0) {
      rowOf[j0] = rowOf[way[j0]]
      j0 = way[j0]
    }
  }
  const out = new Array<number | undefined>(n).fill(undefined)
  for (let j = 1; j <= real; j++) if (rowOf[j] && gain[rowOf[j] - 1][j - 1] !== undefined) out[rowOf[j] - 1] = j - 1
  return out
}

/** Moyenne attendue par pick proposé, soirs de confrontation et autres soirs. */
export function planAverages(plan: PlanDay[]): { duels?: number; others?: number } {
  const mean = (days: PlanDay[]) => {
    const v = days.flatMap((d) => (d.pick ? [d.pick.expected] : []))
    return v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : undefined
  }
  return { duels: mean(plan.filter((d) => d.duel)), others: mean(plan.filter((d) => !d.duel)) }
}

/** Jour, après `date`, où le plan utilise ce joueur. */
export const plannedLater = (plan: PlanDay[], key: string, date: string): PlanDay | undefined =>
  plan.find((d) => d.date > date && d.pick?.player.key === key)

/** Joueur prévu un jour du plan, quelle qu'en soit l'origine. */
export const plannedName = (day: PlanDay | undefined): string | undefined => day?.picked ?? day?.chosen?.name ?? day?.pick?.player.candidate.name

export interface PlanChange {
  date: string
  from?: string
  to?: string
}

/** Soirs dont le joueur prévu change d'un plan à l'autre. */
export function planChanges(before: PlanDay[], after: PlanDay[]): PlanChange[] {
  const old = new Map(before.map((d) => [d.date, plannedName(d)]))
  return after.flatMap((d) => {
    const from = old.get(d.date)
    const to = plannedName(d)
    return from === to ? [] : [{ date: d.date, from, to }]
  })
}

const GOAL_KEY = 'ttfl76.goal.v1'

export function loadGoal(): Goal {
  try {
    return localStorage.getItem(GOAL_KEY) === 'perso' ? 'perso' : 'duels'
  } catch {
    return 'duels'
  }
}

export function saveGoal(goal: Goal): void {
  try {
    localStorage.setItem(GOAL_KEY, goal)
  } catch {
    // stockage bloqué : le choix reste valable jusqu'à la fermeture de la page
  }
}
