import { describe, expect, it } from 'vitest'
import { averageMinutes, formAverage, formPeriodText, formShift, gamesWithout, nextFormMode, parseGameLog, type RawGameLog } from '../src/lib/form'

const names = [
  'minutes',
  'fieldGoalsMade-fieldGoalsAttempted',
  'fieldGoalPct',
  'threePointFieldGoalsMade-threePointFieldGoalsAttempted',
  'threePointFieldGoalPct',
  'freeThrowsMade-freeThrowsAttempted',
  'freeThrowPct',
  'totalRebounds',
  'assists',
  'blocks',
  'steals',
  'personalFouls',
  'turnovers',
  'points',
]

// minutes, fg, %, 3pt, %, ft, %, reb, ast, blk, stl, pf, tov, pts
const box = (fg: string, fg3: string, ft: string, reb: number, ast: number, blk: number, stl: number, tov: number, pts: number) =>
  ['30', fg, '0', fg3, '0', ft, '0', reb, ast, blk, stl, 2, tov, pts].map(String)

const raw = (events: Array<{ id: string; date: string; stats: string[] }>, type = 'Regular Season'): RawGameLog => ({
  names,
  events: Object.fromEntries(events.map((e) => [e.id, { gameDate: e.date }])),
  seasonTypes: [{ displayName: `2026-27 ${type}`, categories: [{ events: events.map((e) => ({ eventId: e.id, stats: e.stats })) }] }],
})

describe('parseGameLog', () => {
  // 10 pts + 5 reb + 5 ast + 1 stl + 1 blk + 2 ftm + 4 fgm + 1 3pm = 29 ; malus 2 + (9-4) + (3-1) + (2-2) = 9 → 20
  const game = box('4-9', '1-3', '2-2', 5, 5, 1, 1, 2, 10)

  it('calcule le score TTFL d’un match', () => {
    const lines = parseGameLog(raw([{ id: 'a', date: '2026-11-20T01:00Z', stats: game }]))
    expect(lines).toMatchObject([{ date: '2026-11-20T01:00Z', ttfl: 20, min: expect.any(Number), eventId: expect.any(String) }])
  })

  it('retient l’adversaire quand ESPN le donne', () => {
    const log = raw([{ id: 'a', date: '2026-11-20T01:00Z', stats: game }])
    log.events!.a.opponent = { id: '28' }
    expect(parseGameLog(log)[0].opponentId).toBe('28')
  })

  it('trie du plus récent au plus ancien', () => {
    const lines = parseGameLog(
      raw([
        { id: 'a', date: '2026-11-18T01:00Z', stats: game },
        { id: 'b', date: '2026-11-22T01:00Z', stats: game },
        { id: 'c', date: '2026-11-20T01:00Z', stats: game },
      ]),
    )
    expect(lines.map((l) => l.date)).toEqual(['2026-11-22T01:00Z', '2026-11-20T01:00Z', '2026-11-18T01:00Z'])
  })

  it('ignore les matchs sans statistiques (absent, non utilisé)', () => {
    const dnp = names.map(() => '-')
    const lines = parseGameLog(raw([{ id: 'a', date: '2026-11-20T01:00Z', stats: dnp }, { id: 'b', date: '2026-11-21T01:00Z', stats: game }]))
    expect(lines).toHaveLength(1)
  })

  it('ne garde que la saison régulière', () => {
    expect(parseGameLog(raw([{ id: 'a', date: '2026-04-20T01:00Z', stats: game }], 'Postseason'))).toEqual([])
  })

  it('signale un format inattendu', () => {
    expect(() => parseGameLog({ names: ['points'], seasonTypes: [] })).toThrow(/introuvable/)
  })
})

describe('formAverage', () => {
  const lines = [30, 20, 10, 40].map((ttfl, i) => ({ date: String(10 - i), ttfl }))

  it('moyenne les n derniers matchs, du plus récent au plus ancien', () => {
    expect(formAverage(lines, 2)).toEqual({ avg: 25, games: 2 })
  })

  it('se contente des matchs disponibles s’il y en a moins que demandé', () => {
    expect(formAverage(lines, 10)).toEqual({ avg: 25, games: 4 })
  })

  it('arrondit au centième et ne renvoie rien sans match', () => {
    expect(formAverage([{ ttfl: 10 }, { ttfl: 10 }, { ttfl: 11 }], 3)?.avg).toBe(10.33)
    expect(formAverage([], 5)).toBeUndefined()
  })
})

describe('formPeriodText', () => {
  it('dit sur quels matchs porte la moyenne affichée', () => {
    expect(formPeriodText('season', '2026-27')).toBe('sur la saison régulière 2026-27')
    expect(formPeriodText('last10', '2026-27')).toBe('sur les 10 derniers matchs joués')
    expect(formPeriodText('last5', '2026-27')).toBe('sur les 5 derniers matchs joués')
  })
})

describe('nextFormMode', () => {
  it('passe de la saison aux 10 derniers, puis aux 5 derniers, puis revient à la saison', () => {
    expect(nextFormMode('season')).toBe('last10')
    expect(nextFormMode('last10')).toBe('last5')
    expect(nextFormMode('last5')).toBe('season')
  })
})

describe('formShift', () => {
  const lines = (scores: number[], min = 30) => scores.map((ttfl, i) => ({ date: String(100 - i), ttfl, min, eventId: `e${i}` }))

  it('récompense une bonne série récente, sans la prolonger en entier', () => {
    const shift = formShift(lines([40, 40, 40, 40, 40, ...Array(15).fill(20)]))
    expect(shift).toBeGreaterThan(1)
    expect(shift).toBeLessThan(5)
  })

  it('retire des points après une mauvaise série, rien si tout est stable', () => {
    expect(formShift(lines([10, 10, 10, ...Array(15).fill(30)]))).toBeLessThan(-0.5)
    expect(formShift(lines(Array(12).fill(25)))).toBeCloseTo(0)
  })

  it('ignore un joueur qui a trop peu joué', () => {
    expect(formShift(lines([60, 10, 10, 10]))).toBe(0)
  })

  it('minutes récentes et matchs joués sans un coéquipier', () => {
    const own = lines([40, 30, 20, 10])
    expect(averageMinutes(own, 2)).toBe(30)
    expect(averageMinutes([])).toBeUndefined()
    expect(gamesWithout(own, own.slice(2)).map((l) => l.ttfl)).toEqual([40, 30])
  })
})
