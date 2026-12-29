import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Game, TeamRef } from '../src/lib/espn'
import { deckDeadline } from '../src/lib/deck'
import {
  candidateDates,
  chooseNight,
  gamesSummary,
  bestScores,
  groupPicks,
  isIdle,
  matchup,
  membersWithoutPick,
  nightPhase,
  nightPicks,
  parseBoxScore,
  rosterIndex,
  type NightPick,
  type PlayerLine,
  type RawBoxScore,
} from '../src/lib/night'

const team = (id: string, abbr: string): TeamRef => ({ id, abbr, name: abbr, logo: `${abbr}.png` })
const BOS = team('2', 'BOS')
const ATL = team('1', 'ATL')
const SAS = team('24', 'SAS')
const MEM = team('29', 'MEM')

const game = (id: string, home: TeamRef, away: TeamRef, startUtc: string, state: Game['state'] = 'pre'): Game => ({
  id,
  startUtc,
  home,
  away,
  state,
})

describe('parseBoxScore (vrai box score ESPN du 9 décembre)', () => {
  const lines = parseBoxScore(JSON.parse(readFileSync(new URL('./fixtures/box-sample.json', import.meta.url), 'utf8')) as RawBoxScore)
  const byName = (n: string) => lines.find((l) => l.name === n)!

  it('retrouve le score officiel TTFL (Jayson Tatum : 55)', () => {
    expect(byName('Jayson Tatum')).toMatchObject({ played: true, minutes: 37, score: 55, teamId: '2' })
  })

  it('calcule aussi les petits scores (Paul George : 9+5+3+3+0+2+3+1 − (2+12+7+0) = 5)', () => {
    expect(byName('Paul George').score).toBe(5)
  })

  it('un joueur qui n’a pas joué vaut 0 et n’a pas de minutes', () => {
    expect(byName('Chris Cenac Jr.')).toMatchObject({ played: false, minutes: 0, score: 0 })
  })

  it('ignore une réponse sans box score', () => {
    expect(parseBoxScore({})).toEqual([])
  })
})

describe('deckDeadline', () => {
  it('= minuit à Paris à la fin du jour quand aucun match ne commence avant (heure d’hiver)', () => {
    // 19h30 à New York le 10/12 = 01h30 à Paris le 11/12 ; fermeture du deck du 10/12 : 11/12 00:00 Paris = 10/12 23:00 UTC
    expect(deckDeadline('2026-12-10', [{ startUtc: '2026-12-11T00:30:00Z' }]).toISOString()).toBe('2026-12-10T23:00:00.000Z')
  })

  it('tient compte de l’heure d’été (UTC+2)', () => {
    expect(deckDeadline('2026-06-10', [{ startUtc: '2026-06-11T00:30:00Z' }]).toISOString()).toBe('2026-06-10T22:00:00.000Z')
  })

  it('= coup d’envoi du premier match joué avant minuit', () => {
    expect(
      deckDeadline('2026-11-22', [{ startUtc: '2026-11-22T20:00:00Z' }, { startUtc: '2026-11-22T18:00:00Z' }]).toISOString(),
    ).toBe('2026-11-22T18:00:00.000Z')
  })

  it('sans match : minuit à la fin du jour', () => {
    expect(deckDeadline('2026-12-10', []).toISOString()).toBe('2026-12-10T23:00:00.000Z')
  })
})

describe('nightPhase', () => {
  const now = new Date('2026-12-11T03:00:00Z')
  it('before : aucun match commencé', () => {
    expect(nightPhase([game('1', BOS, ATL, '2026-12-11T00:30:00Z'), game('2', SAS, MEM, '2026-12-11T03:30:00Z')], new Date('2026-12-11T00:00:00Z'))).toBe('before')
  })
  it('live : un match en cours ou déjà fini alors que d’autres restent à jouer', () => {
    expect(nightPhase([game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'in'), game('2', SAS, MEM, '2026-12-11T03:30:00Z')], now)).toBe('live')
    expect(nightPhase([game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'post'), game('2', SAS, MEM, '2026-12-11T03:30:00Z')], now)).toBe('live')
  })
  it('results : tous les matchs sont finis', () => {
    expect(nightPhase([game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'post'), game('2', SAS, MEM, '2026-12-11T01:30:00Z', 'post')], now)).toBe('results')
  })
  it('un match resté « à venir » bien après son coup d’envoi (reporté) ne bloque pas les résultats', () => {
    const late = new Date('2026-12-11T09:00:00Z')
    expect(nightPhase([game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'post'), game('2', SAS, MEM, '2026-12-11T01:30:00Z', 'pre')], late)).toBe('results')
  })
})

describe('chooseNight', () => {
  const night10 = [game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'in'), game('2', SAS, MEM, '2026-12-11T03:30:00Z')]
  const results10 = night10.map((g) => ({ ...g, state: 'post' as const }))
  const day11 = [game('3', BOS, SAS, '2026-12-12T00:30:00Z')]

  it('avant la fermeture du deck : rien à montrer', () => {
    expect(chooseNight([{ date: '2026-12-10', games: night10 }], new Date('2026-12-10T22:59:00Z'))).toBeNull()
  })

  it('dès la fermeture : la nuit du jour de deck précédent, alors que parisToday() est déjà le lendemain', () => {
    const c = chooseNight(
      [
        { date: '2026-12-11', games: day11 },
        { date: '2026-12-10', games: night10 },
      ],
      new Date('2026-12-11T01:00:00Z'), // 02h00 à Paris le 11/12
    )
    expect(c).toMatchObject({ date: '2026-12-10', phase: 'live' })
  })

  it('les résultats restent affichés toute la journée suivante', () => {
    const c = chooseNight([{ date: '2026-12-10', games: results10 }], new Date('2026-12-11T14:00:00Z'))
    expect(c).toMatchObject({ date: '2026-12-10', phase: 'results' })
  })

  it('…puis disparaissent au bout de 36 h', () => {
    expect(chooseNight([{ date: '2026-12-10', games: results10 }], new Date('2026-12-12T12:00:01Z'))).toBeNull()
  })

  it('la nuit suivante remplace les résultats dès sa fermeture', () => {
    const c = chooseNight(
      [
        { date: '2026-12-11', games: day11 },
        { date: '2026-12-10', games: results10 },
      ],
      new Date('2026-12-11T23:30:00Z'), // 00h30 à Paris le 12/12
    )
    expect(c).toMatchObject({ date: '2026-12-11', phase: 'before' })
  })

  it('un jour sans match est ignoré', () => {
    expect(chooseNight([{ date: '2026-12-11', games: [] }], new Date('2026-12-12T12:00:00Z'))).toBeNull()
  })

  it('examine aujourd’hui et les deux jours précédents', () => {
    expect(candidateDates(new Date('2026-12-11T01:00:00Z'))).toEqual(['2026-12-11', '2026-12-10', '2026-12-09'])
  })
})

describe('picks de la nuit', () => {
  const members = [
    { id: 'a', name: 'Alice', picks: [{ date: '2026-12-10', player: 'Jayson Tatum' }, { date: '2026-12-09', player: 'X' }] },
    { id: 'b', name: 'Bob', picks: [{ date: '2026-12-10', player: 'Jayson Tatum', x2: true, score: 55 }] },
    { id: 'c', name: 'Chloé', picks: [{ date: '2026-12-09', player: 'Y' }] },
  ]

  it('prend le pick du jour de deck de chaque membre', () => {
    expect(nightPicks(members, '2026-12-10')).toEqual([
      { memberId: 'a', memberName: 'Alice', player: 'Jayson Tatum', x2: false, officialScore: undefined },
      { memberId: 'b', memberName: 'Bob', player: 'Jayson Tatum', x2: true, officialScore: 55 },
    ])
  })

  it('liste ceux dont le pick n’est pas encore là', () => {
    expect(membersWithoutPick(members, nightPicks(members, '2026-12-10'))).toEqual(['Chloé'])
  })
})

describe('bestScores', () => {
  const games = [game('1', BOS, ATL, '2026-12-10T00:00:00Z', 'post'), game('2', SAS, MEM, '2026-12-10T01:00:00Z', 'in')]
  const line = (name: string, teamId: string, score: number, played = true): PlayerLine => ({ id: name, name, teamId, played, minutes: played ? 20 : 0, score })

  it('classe tous les joueurs entrés en jeu, avec leur match et leur équipe', () => {
    const boxes = new Map([
      ['1', [line('Alice', '2', 30), line('Bob', '1', 55), line('Banc', '1', 0, false)]],
      ['2', [line('Chloé', '29', 30), line('Négatif', '24', -3)]],
    ])
    const list = bestScores(boxes, games)
    expect(list.map((l) => [l.line.name, l.line.score, l.team?.abbr, l.game.id])).toEqual([
      ['Bob', 55, 'ATL', '1'],
      ['Alice', 30, 'BOS', '1'],
      ['Chloé', 30, 'MEM', '2'],
      ['Négatif', -3, 'SAS', '2'],
    ])
  })

  it('vide tant qu’aucun box score n’est lu', () => {
    expect(bestScores(new Map(), games)).toEqual([])
  })
})

describe('groupPicks', () => {
  const games = [game('1', BOS, ATL, '2026-12-11T00:30:00Z', 'in'), game('2', SAS, MEM, '2026-12-11T01:30:00Z')]
  const roster = rosterIndex([
    { name: 'Jayson Tatum', team: 'BOS', teamId: '2' },
    { name: 'Jalen Johnson', team: 'ATL', teamId: '1' },
    { name: 'Victor Wembanyama', team: 'SAS', teamId: '24' },
  ])
  const line = (name: string, teamId: string, score: number, played = true, minutes = 30): PlayerLine => ({
    id: name,
    name,
    teamId,
    played,
    minutes,
    score,
  })
  const boxes = new Map([['1', [line('Jayson Tatum', '2', 47), line('Jalen Johnson', '1', 12, false, 0)]]])
  const pick = (memberName: string, player: string, extra: Partial<NightPick> = {}): NightPick => ({
    memberId: memberName,
    memberName,
    player,
    x2: false,
    ...extra,
  })

  it('regroupe ceux qui ont le même joueur, même écrit avec des accents ou des suffixes différents', () => {
    const groups = groupPicks(
      [pick('Alice', 'Jayson Tatum'), pick('Bob', 'jayson tatum'), pick('Chloé', 'Jayson Tatum')],
      games,
      roster,
      boxes,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ player: 'Jayson Tatum', score: 47, played: true })
    expect(groups[0].members.map((m) => m.name)).toEqual(['Alice', 'Bob', 'Chloé'])
    expect(groups[0].game?.id).toBe('1')
    expect(groups[0].team?.abbr).toBe('BOS')
  })

  it('classe par score décroissant, les joueurs sans score à la fin', () => {
    const groups = groupPicks(
      [pick('A', 'Victor Wembanyama'), pick('B', 'Jalen Johnson'), pick('C', 'Jayson Tatum')],
      games,
      roster,
      boxes,
    )
    expect(groups.map((g) => g.player)).toEqual(['Jayson Tatum', 'Jalen Johnson', 'Victor Wembanyama'])
    expect(groups[2].score).toBeUndefined()
  })

  it('à score égal : le plus choisi d’abord', () => {
    const tie = new Map([['1', [line('Jayson Tatum', '2', 10), line('Jalen Johnson', '1', 10)]]])
    const groups = groupPicks([pick('A', 'Jalen Johnson'), pick('B', 'Jayson Tatum'), pick('C', 'Jayson Tatum')], games, roster, tie)
    expect(groups.map((g) => g.player)).toEqual(['Jayson Tatum', 'Jalen Johnson'])
  })

  it('garde le score officiel relevé quand le box score manque, une fois le match fini', () => {
    const over = [games[0], game('2', SAS, MEM, '2026-12-11T01:30:00Z', 'post')]
    const groups = groupPicks([pick('A', 'Victor Wembanyama', { officialScore: 53 })], over, roster, new Map())
    expect(groups[0].score).toBe(53)
  })

  it('ignore le « 0 » que TTFL affiche avant ou pendant le match', () => {
    for (const state of ['pre', 'in'] as const) {
      const notOver = [games[0], game('2', SAS, MEM, '2026-12-11T01:30:00Z', state)]
      const groups = groupPicks([pick('A', 'Victor Wembanyama', { officialScore: 0 })], notOver, roster, new Map())
      expect(groups[0].score).toBeUndefined()
    }
  })

  it('retrouve l’identifiant du joueur (pour sa photo) dans l’effectif, sinon dans le box score', () => {
    const known = rosterIndex([{ id: '5104157', name: 'Victor Wembanyama', team: 'SAS', teamId: '24' }])
    const box = new Map([['1', [{ ...line('Jayson Tatum', '2', 47), id: '4065648' }]]])
    const groups = groupPicks([pick('A', 'Jayson Tatum'), pick('B', 'victor wembanyama'), pick('C', 'Inconnu')], games, known, box)
    expect(groups.map((g) => [g.player, g.playerId])).toEqual([
      ['Jayson Tatum', '4065648'],
      ['Inconnu', undefined],
      ['victor wembanyama', '5104157'],
    ])
  })

  it('signale le bonus x2 de chaque membre', () => {
    const groups = groupPicks([pick('A', 'Jayson Tatum'), pick('B', 'Jayson Tatum', { x2: true })], games, roster, boxes)
    expect(groups[0].members.map((m) => m.x2)).toEqual([false, true])
  })
})

describe('isIdle', () => {
  it('vrai pour un joueur sans minute ni point, pas pour un score relevé sur TTFL', () => {
    expect(isIdle({ played: false, minutes: 0, score: 0 })).toBe(true)
    expect(isIdle({ played: false, minutes: 0, score: undefined })).toBe(true)
    expect(isIdle({ played: true, minutes: 0, score: 0 })).toBe(true)
    expect(isIdle({ played: true, minutes: 31, score: 0 })).toBe(false)
    // introuvable dans le box score d'ESPN, mais TTFL lui donne un score : il a joué
    expect(isIdle({ played: false, minutes: 0, score: 21 })).toBe(false)
  })
})

describe('gamesSummary', () => {
  it('résume l’état des matchs de la nuit', () => {
    const g = (state: Game['state']) => game(state + Math.random(), BOS, ATL, '2026-12-11T00:30:00Z', state)
    expect(gamesSummary([g('in'), g('in'), g('pre'), g('post'), g('post'), g('post')])).toBe('2 matchs en cours, 1 à venir, 3 terminés')
    expect(gamesSummary([g('in')])).toBe('1 match en cours')
  })
})

describe('affichage compact', () => {
  it('abrège le prénom', async () => {
    const { shortName } = await import('../src/lib/night')
    expect(shortName('Jayson Tatum')).toBe('J. Tatum')
    expect(shortName('Shai Gilgeous-Alexander')).toBe('S. Gilgeous-Alexander')
    expect(shortName('Jaren Jackson Jr.')).toBe('J. Jackson Jr.')
    expect(shortName('Nenê')).toBe('Nenê')
    expect(shortName('Kelly Oubre Jr.')).toBe('K. Oubre Jr.')
  })

  it('raccourcit le chrono ESPN', async () => {
    const { compactClock } = await import('../src/lib/night')
    expect(compactClock('8:42 - 3rd')).toBe('Q3 8:42')
    expect(compactClock('0.4 - 4th')).toBe('Q4 0.4')
    expect(compactClock('Halftime')).toBe('Mi-temps')
    expect(compactClock('End of 1st')).toBe('Fin Q1')
    expect(compactClock('2:00 - OT')).toBe('Prol. 2:00')
    expect(compactClock('1:10 - 2OT')).toBe('Prol.2 1:10')
    expect(compactClock('End of OT')).toBe('Fin prol.')
    expect(compactClock(undefined)).toBe('En cours')
    expect(compactClock('Delayed')).toBe('Delayed')
  })
})

describe('teamTotal', () => {
  it('additionne score × membres, sans tenir compte du bonus x2, et ignore les joueurs sans score', async () => {
    const { teamTotal } = await import('../src/lib/night')
    const g = (score: number | undefined, x2s: boolean[]) => ({
      key: String(Math.random()),
      player: 'X',
      members: x2s.map((x2, i) => ({ id: String(i), name: String(i), x2 })),
      score,
      played: true,
      minutes: 30,
    })
    expect(teamTotal([g(47, [false, true, false]), g(20, [true]), g(undefined, [false]), g(-3, [false])])).toBe(47 * 3 + 20 - 3)
    expect(teamTotal([])).toBe(0)
  })
})

describe('matchup', () => {
  const g: Game = { ...game('1', BOS, ATL, '2026-12-10T00:00:00Z', 'in'), homeScore: 54, awayScore: 48 }

  it('vs à domicile, @ à l’extérieur, les points de l’équipe du joueur d’abord', () => {
    expect(matchup(g, BOS)).toEqual({ opponent: 'vs ATL', score: '54-48' })
    expect(matchup(g, ATL)).toEqual({ opponent: '@ BOS', score: '48-54' })
  })

  it('sans score avant le coup d’envoi ; rien si l’équipe du joueur est inconnue', () => {
    expect(matchup(game('2', SAS, MEM, '2026-12-10T01:00:00Z'), MEM)).toEqual({ opponent: '@ SAS', score: undefined })
    expect(matchup(g, undefined)).toBeUndefined()
    expect(matchup(undefined, BOS)).toBeUndefined()
  })
})
