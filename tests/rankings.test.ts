import { describe, expect, it } from 'vitest'
// @ts-expect-error programme JavaScript sans types
import * as termux from '../public/releve-termux.mjs'
import { FRANCHISE_COLORS, EAST } from '../src/lib/franchises'
import { LIGUE_BASE, TEAM_NAMES } from '../src/lib/ligueBase'
import { formatPoints, franchiseLogo, ordinal, rankingsView, type RankingsSnapshot, type RankRow } from '../src/lib/rankings'

const snap = (date: string, members: [string, number, number][], franchises: RankRow[] = []): RankingsSnapshot => ({
  date,
  updatedAt: `${date}T07:30:00Z`,
  members: members.map(([name, rank, points]) => ({ name, rank, points })),
  franchises,
})
/** Classement de la Ligue tel que le relevé l'envoie : la base, plus `gains`. */
const ligue = (gains: Record<string, number> = {}): RankRow[] =>
  Object.entries(LIGUE_BASE.points).map(([abbr, p], i) => ({ name: TEAM_NAMES[abbr], rank: i + 1, points: p + (gains[abbr] ?? 0), abbr }))

describe('classement individuel', () => {
  const before = snap('2026-12-30', [['Alice', 250, 1900], ['Bob', 800, 1700]])
  const now = snap('2026-12-31', [['Bob', 810, 1720], ['Chloé', 5000, 900], ['Alice', 244, 1955]])

  it('trie par place, dit qui je suis et les places gagnées ou perdues', () => {
    const v = rankingsView([before, now], ' alice ').individual!
    expect(v).toMatchObject({ date: '2026-12-31', since: '2026-12-30', updatedAt: '2026-12-31T07:30:00Z' })
    expect(v.rows.map((m) => [m.name, m.ours, m.move])).toEqual([
      ['Alice', true, 6],
      ['Bob', false, -10],
      ['Chloé', false, undefined], // absente du classement précédent
    ])
  })

  it('un seul relevé : pas d’évolution inventée ; aucun relevé : rien, mais la Ligue reste affichée', () => {
    const v = rankingsView([now]).individual!
    expect(v.since).toBeUndefined()
    expect(v.rows.every((m) => m.move === undefined)).toBe(true)
    expect(rankingsView([]).individual).toBeUndefined()
    expect(rankingsView([]).ligue.date).toBe(LIGUE_BASE.day)
  })
})

describe('Ligue des Franchises', () => {
  it('le relevé et l’appli partent du même classement publié, 15 équipes par conférence', () => {
    expect(termux.LIGUE_BASE).toEqual(LIGUE_BASE)
    expect(termux.TEAM_NAMES).toEqual(TEAM_NAMES)
    expect(Object.keys(LIGUE_BASE.points).sort()).toEqual(Object.keys(FRANCHISE_COLORS).sort())
    expect(Object.keys(TEAM_NAMES).sort()).toEqual(Object.keys(FRANCHISE_COLORS).sort())
    expect(EAST).toHaveLength(15)
  })

  it('reproduit le classement publié du pick 66', () => {
    const v = rankingsView([]).ligue
    expect(v.east.map((r) => r.name)).toEqual(['Pacers', 'Celtics', 'Bulls', 'Heat', 'Hornets', 'Bucks', 'Wizards', '76ers', 'Knicks', 'Pistons', 'Nets', 'Magic', 'Hawks', 'Cavaliers', 'Raptors'])
    expect(v.west.map((r) => r.name)).toEqual(['Thunder', 'Clippers', 'Timberwolves', 'Trail Blazers', 'Warriors', 'Nuggets', 'Grizzlies', 'Lakers', 'Spurs', 'Suns', 'Rockets', 'Mavericks', 'Jazz', 'Kings', 'Pelicans'])
    expect(v.us).toEqual({
      line: { name: '76ers', rank: 8, points: 25312, abbr: 'PHI', ours: true, move: 2 },
      ahead: { name: 'Wizards', points: 309 },
      behind: { name: 'Knicks', points: 108 },
    })
    expect(v.playoffs).toEqual({ in: false, name: 'Bucks', points: 450 })
    // colonne « EVO » de la même publication
    expect(v.since).toBe('2026-12-28')
    expect(v.east.map((r) => r.move)).toEqual([0, 0, 1, -1, 0, 0, 0, 2, -1, -1, 1, -1, 1, -1, 0])
    expect(v.west.map((r) => r.move)).toEqual([0, 0, 1, 2, -2, -1, 0, 0, 0, 0, 0, 1, -1, 0, 0])
  })

  it('nuit suivante : places et évolutions recomptées dans la conférence, avance sur la 7e', () => {
    const v = rankingsView([snap('2026-12-30', [], ligue({ PHI: 1000 }))]).ligue
    expect(v).toMatchObject({ date: '2026-12-30', since: LIGUE_BASE.day })
    expect(v.us!.line).toMatchObject({ rank: 3, move: 5 })
    expect(v.playoffs).toEqual({ in: true, name: 'Bucks', points: 550 })
  })

  it('indépendant du classement individuel : une nuit sans Ligue garde la dernière connue', () => {
    const v = rankingsView([snap('2026-12-31', [['Alice', 1, 1]]), snap('2026-12-30', [], ligue({ PHI: 5 }))])
    expect(v.individual!.date).toBe('2026-12-31')
    expect(v.ligue.date).toBe('2026-12-30')
  })

  it('ignore les anciens relevés (totaux TTFL) et ceux que le classement publié remplace', () => {
    const old = ligue({ PHI: 9000 }).map((r) => ({ ...r, name: `${r.name}FR` }))
    expect(rankingsView([snap('2026-12-30', [], old)]).ligue.date).toBe(LIGUE_BASE.day)
    expect(rankingsView([snap(LIGUE_BASE.day, [], ligue({ PHI: 9000 }))]).ligue.us!.line.points).toBe(25312)
  })
})

describe('écriture', () => {
  it('places et points à la française', () => {
    expect([1, 2, 244].map(ordinal)).toEqual(['1er', '2e', '244e'])
    expect(ordinal(12345).replace(/\s/g, ' ')).toBe('12 345e')
    expect(formatPoints(17960).replace(/\s/g, ' ')).toBe('17 960')
  })
  it('logo ESPN de la franchise', () => {
    expect(franchiseLogo('UTAH')).toContain('/scoreboard/utah.png&')
    expect(franchiseLogo(undefined)).toBeUndefined()
  })
})
