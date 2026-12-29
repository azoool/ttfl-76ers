// Logique de l'onglet « Scores » : sans accès réseau, donc testable.
// Les scores en direct sont recalculés depuis les box scores ESPN avec la formule TTFL
// (identique au score officiel : 50 joueurs sur 50 vérifiés le 9 décembre).
import { addDays, parisToday } from './dates'
import { deckDeadline } from './deck'
import type { Candidate } from './availability'
import type { Game } from './espn'
import { malusFromBox, playerKey, ttflScore } from './ttfl'

// ── Box score ESPN ──
interface RawAthleteLine {
  athlete?: { id?: string; displayName?: string }
  didNotPlay?: boolean
  stats?: string[]
}
interface RawTeamBox {
  team?: { id?: string }
  statistics?: { keys?: string[]; athletes?: RawAthleteLine[] }[]
}
/** Réponse de `summary?event=ID`, réduite à ce qui sert. */
export interface RawBoxScore {
  boxscore?: { players?: RawTeamBox[] }
}

export interface PlayerLine {
  id: string
  name: string
  teamId?: string
  /** a une ligne de statistiques (sinon : pas entré en jeu / n'a pas joué) */
  played: boolean
  minutes: number
  /** score TTFL à cet instant (0 tant qu'il n'a pas joué) */
  score: number
}

const num = (v: string | undefined): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
/** « 7-15 » → [7, 15] */
const made = (v: string | undefined): [number, number] => {
  const [m, a] = (v ?? '').split('-')
  return [num(m), num(a)]
}

export function parseBoxScore(raw: RawBoxScore): PlayerLine[] {
  const out: PlayerLine[] = []
  for (const team of raw.boxscore?.players ?? []) {
    const block = team.statistics?.[0]
    if (!block?.keys) continue
    const col = (key: string) => block.keys!.indexOf(key)
    const at = {
      min: col('minutes'),
      pts: col('points'),
      fg: col('fieldGoalsMade-fieldGoalsAttempted'),
      fg3: col('threePointFieldGoalsMade-threePointFieldGoalsAttempted'),
      ft: col('freeThrowsMade-freeThrowsAttempted'),
      reb: col('rebounds'),
      ast: col('assists'),
      tov: col('turnovers'),
      stl: col('steals'),
      blk: col('blocks'),
    }
    for (const a of block.athletes ?? []) {
      const name = a.athlete?.displayName
      if (!name) continue
      const base = { id: a.athlete?.id ?? name, name, teamId: team.team?.id }
      const s = a.stats ?? []
      if (s.length === 0 || a.didNotPlay) {
        out.push({ ...base, played: false, minutes: 0, score: 0 })
        continue
      }
      const [fgm, fga] = made(s[at.fg])
      const [fg3m, fg3a] = made(s[at.fg3])
      const [ftm, fta] = made(s[at.ft])
      const score = ttflScore({
        pts: num(s[at.pts]),
        reb: num(s[at.reb]),
        ast: num(s[at.ast]),
        stl: num(s[at.stl]),
        blk: num(s[at.blk]),
        ftm,
        fgm,
        fg3m,
        malus: malusFromBox({ tov: num(s[at.tov]), fgm, fga, fg3m, fg3a, ftm, fta }),
      })
      out.push({ ...base, played: true, minutes: num(s[at.min]), score })
    }
  }
  return out
}

// ── Quelle nuit afficher ──
export type NightPhase = 'before' | 'live' | 'results'

export interface NightDay {
  date: string
  games: Game[]
}
export interface ChosenNight extends NightDay {
  /** before : picks verrouillés, aucun match commencé · live : au moins un match commencé et pas tous finis · results : tous finis */
  phase: NightPhase
  deadline: Date
}

/** Un match resté « à venir » plus de 6 h après son coup d'envoi est reporté ou annulé : il ne bloque pas les résultats. */
const STUCK_MS = 6 * 3_600_000
/** Les résultats restent affichés jusqu'à 36 h après la fermeture du deck (ou la nuit suivante). */
const RESULTS_KEEP_MS = 36 * 3_600_000

export function nightPhase(games: Game[], now: Date): NightPhase {
  const over = (g: Game) => g.state === 'post' || (g.state === 'pre' && now.getTime() - new Date(g.startUtc).getTime() > STUCK_MS)
  if (games.every(over)) return 'results'
  return games.some((g) => g.state !== 'pre') ? 'live' : 'before'
}

/**
 * La nuit à afficher : le dernier jour de deck dont la fermeture est passée (et qui a des matchs).
 * Pendant les matchs, `parisToday()` est déjà le lendemain : on ne se fie donc pas à la date du jour.
 */
export function chooseNight(days: NightDay[], now: Date): ChosenNight | null {
  const latestFirst = [...days].sort((a, b) => (a.date < b.date ? 1 : -1))
  for (const d of latestFirst) {
    if (d.games.length === 0) continue
    const deadline = deckDeadline(d.date, d.games)
    if (now < deadline) continue
    const phase = nightPhase(d.games, now)
    if (phase === 'results' && now.getTime() - deadline.getTime() > RESULTS_KEEP_MS) return null
    return { ...d, phase, deadline }
  }
  return null
}

/** Les jours de deck à examiner : aujourd'hui (matchs avant minuit) et les deux précédents. */
export function candidateDates(now: Date): string[] {
  const today = parisToday(now)
  return [today, addDays(today, -1), addDays(today, -2)]
}

// ── Picks regroupés ──
export interface NightPick {
  memberId: string
  memberName: string
  player: string
  x2: boolean
  /** score officiel TTFL, s'il a déjà été relevé */
  officialScore?: number | null
}

interface MemberWithPicks {
  id: string
  name: string
  picks: { date: string; player: string; score?: number | null; x2?: boolean }[]
}

/** Pick de chaque membre pour le jour de deck `date`. */
export function nightPicks(members: MemberWithPicks[], date: string): NightPick[] {
  const out: NightPick[] = []
  for (const m of members) {
    const p = m.picks.find((x) => x.date === date)
    if (p) out.push({ memberId: m.id, memberName: m.name, player: p.player, x2: !!p.x2, officialScore: p.score })
  }
  return out
}

/** Les joueurs des effectifs, par nom : un pick ne donne que le nom, sans équipe ni identifiant ESPN. */
export function rosterIndex(candidates: Candidate[]): Map<string, Candidate> {
  const index = new Map<string, Candidate>()
  for (const c of candidates) if (c.teamId) index.set(playerKey(c.name), c)
  return index
}

const gameOfTeam = (games: Game[], teamId: string | undefined) =>
  teamId ? games.find((g) => g.home.id === teamId || g.away.id === teamId) : undefined

export interface ScoreLine {
  line: PlayerLine
  game: Game
  /** équipe du joueur dans ce match */
  team?: Game['home']
}

/** Les joueurs entrés en jeu, du meilleur score TTFL au moins bon (à égalité : par nom). */
export function bestScores(boxes: Map<string, PlayerLine[]>, games: Game[]): ScoreLine[] {
  const out: ScoreLine[] = []
  for (const game of games) {
    for (const line of boxes.get(game.id) ?? []) {
      if (!line.played || line.minutes === 0) continue
      const team = line.teamId === game.home.id ? game.home : line.teamId === game.away.id ? game.away : undefined
      out.push({ line, game, team })
    }
  }
  return out.sort((a, b) => b.line.score - a.line.score || a.line.name.localeCompare(b.line.name, 'fr'))
}

export interface PickGroup {
  key: string
  /** nom tel qu'écrit dans le pick du premier membre */
  player: string
  /** identifiant ESPN, pour la photo */
  playerId?: string
  members: { id: string; name: string; x2: boolean }[]
  game?: Game
  /** équipe du joueur dans ce match */
  team?: Game['home']
  /** score à cet instant (ESPN), à défaut le score officiel relevé ; absent si on ne sait pas */
  score?: number
  /** a une ligne de statistiques */
  played: boolean
  /** minutes jouées (0 : pas encore entré en jeu ou n'a pas joué) */
  minutes: number
}

/**
 * Regroupe les membres qui ont pické le même joueur. Tri : score décroissant (classement en direct),
 * puis nombre de membres, puis nom ; sans score, par nombre de membres puis nom.
 */
export function groupPicks(
  picks: NightPick[],
  games: Game[],
  roster: Map<string, Candidate>,
  boxes: Map<string, PlayerLine[]>,
): PickGroup[] {
  const lineIndex = new Map<string, Map<string, PlayerLine>>()
  for (const [gameId, lines] of boxes) lineIndex.set(gameId, new Map(lines.map((l) => [playerKey(l.name), l])))

  const groups = new Map<string, PickGroup & { official?: number }>()
  for (const p of picks) {
    const key = playerKey(p.player)
    let g = groups.get(key)
    if (!g) {
      const known = roster.get(key)
      const teamId = known?.teamId
      const game = gameOfTeam(games, teamId)
      const line = game ? lineIndex.get(game.id)?.get(key) : [...lineIndex.values()].map((m) => m.get(key)).find(Boolean)
      // équipe inconnue des effectifs : le box score la donne
      const shownTeam = game ? teamId : line?.teamId
      const shownGame = game ?? gameOfTeam(games, line?.teamId)
      const team = shownGame && shownTeam ? (shownGame.home.id === shownTeam ? shownGame.home : shownGame.away) : undefined
      g = {
        key,
        player: p.player,
        playerId: known?.id ?? line?.id,
        members: [],
        game: shownGame,
        team,
        score: line ? line.score : undefined,
        played: line?.played ?? false,
        minutes: line?.minutes ?? 0,
        official: undefined,
      }
      groups.set(key, g)
    }
    g.members.push({ id: p.memberId, name: p.memberName, x2: p.x2 })
    if (typeof p.officialScore === 'number') g.official = p.officialScore
  }

  // Le score relevé sur TTFL ne sert qu'une fois le match fini (ou s'il est introuvable) : juste après la fermeture
  // du deck, TTFL affiche déjà le pick du soir avec un score de 0, qui n'est pas un vrai score.
  const list = [...groups.values()].map(({ official, ...g }) => ({
    ...g,
    score: g.score ?? (!g.game || g.game.state === 'post' ? official : undefined),
  }))
  return list.sort((a, b) => {
    if (a.score !== b.score) {
      if (a.score === undefined) return 1
      if (b.score === undefined) return -1
      return b.score - a.score
    }
    if (a.members.length !== b.members.length) return b.members.length - a.members.length
    return a.player.localeCompare(b.player, 'fr')
  })
}

/**
 * Le joueur n'est pas (encore) entré en jeu. Un score relevé sur TTFL prouve le contraire, même si le box score
 * d'ESPN ne connaît pas ce joueur.
 */
export const isIdle = (g: Pick<PickGroup, 'played' | 'minutes' | 'score'>): boolean => (!g.played || g.minutes === 0) && !g.score

/** Membres de l'équipe sans pick pour cette nuit (relevé pas encore passé, ou pick oublié). */
export function membersWithoutPick(members: { id: string; name: string }[], picks: NightPick[]): string[] {
  const has = new Set(picks.map((p) => p.memberId))
  return members.filter((m) => !has.has(m.id)).map((m) => m.name)
}

/** « 3 en cours · 5 à venir · 5 terminés » */
export function gamesSummary(games: Game[]): string {
  const count = (state: Game['state']) => games.filter((g) => g.state === state).length
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
  const parts: string[] = []
  if (count('in')) parts.push(plural(count('in'), 'match en cours', 'matchs en cours'))
  if (count('pre')) parts.push(plural(count('pre'), 'à venir', 'à venir'))
  if (count('post')) parts.push(plural(count('post'), 'terminé', 'terminés'))
  return parts.join(', ')
}

// ── Affichage compact ──
/**
 * L'adversaire d'un joueur (« vs ORL » à domicile, « @ ORL » à l'extérieur) et, une fois le match commencé, le score :
 * les points de l'équipe du joueur d'abord. Rien si on ne sait pas dans quelle équipe il joue.
 */
export function matchup(game: Game | undefined, team: Game['home'] | undefined): { opponent: string; score?: string } | undefined {
  if (!game || !team) return undefined
  const home = game.home.id === team.id
  const opponent = `${home ? 'vs' : '@'} ${(home ? game.away : game.home).abbr}`
  const [own, other] = home ? [game.homeScore, game.awayScore] : [game.awayScore, game.homeScore]
  return { opponent, score: own === undefined || other === undefined ? undefined : `${own}-${other}` }
}

const PLAYER_SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i

/** « Jayson Tatum » → « J. Tatum » ; « Jaren Jackson Jr. » → « J. Jackson Jr. » ; un seul mot : inchangé. */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/)
  if (words.length < 2 || (words.length === 2 && PLAYER_SUFFIX.test(words[1]))) return name.trim()
  return `${words[0][0]}. ${words.slice(1).join(' ')}`
}

/**
 * Chrono ESPN (`shortDetail`) en version courte : « 8:42 - 3rd » → « Q3 8:42 », « Halftime » → « Mi-temps »,
 * « End of 3rd » → « Fin Q3 », « 2:00 - OT » → « Prol. 2:00 », « 1:10 - 2OT » → « Prol.2 1:10 ». Sinon : tel quel.
 */
export function compactClock(detail: string | undefined): string {
  const d = (detail ?? '').trim()
  if (!d) return 'En cours'
  if (/^halftime$/i.test(d)) return 'Mi-temps'
  let m = /^([\d:.]+)\s*-\s*(\d)(?:st|nd|rd|th)$/i.exec(d)
  if (m) return `Q${m[2]} ${m[1]}`
  m = /^([\d:.]+)\s*-\s*(\d*)OT$/i.exec(d)
  if (m) return `Prol.${m[2] && m[2] !== '1' ? m[2] : ''} ${m[1]}`
  m = /^end of (\d)(?:st|nd|rd|th)(?: quarter)?$/i.exec(d)
  if (m) return `Fin Q${m[1]}`
  if (/^end of (\d*)OT$/i.test(d)) return 'Fin prol.'
  return d
}

/**
 * Total de l'équipe pour la nuit : score de chaque joueur × nombre de membres qui l'ont pické. Le bonus x2 ne compte
 * pas dans le classement par équipe, il est donc ignoré. Les joueurs sans score ne comptent pas.
 */
export function teamTotal(groups: PickGroup[]): number {
  let total = 0
  for (const g of groups) {
    if (g.score === undefined) continue
    total += g.score * g.members.length
  }
  return total
}
