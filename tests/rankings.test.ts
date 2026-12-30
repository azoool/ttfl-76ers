import { describe, expect, it } from 'vitest'
import { aroundUs, formatPoints, franchiseLogo, ordinal, rankingsView, type RankingsSnapshot } from '../src/lib/rankings'

const snap = (date: string, members: [string, number, number][], franchises: [string, number, number, string?][] = []): RankingsSnapshot => ({
  date,
  updatedAt: `${date}T07:30:00Z`,
  members: members.map(([name, rank, points]) => ({ name, rank, points })),
  franchises: franchises.map(([name, rank, points, abbr]) => ({ name, rank, points, ...(abbr ? { abbr } : {}) })),
})

describe('rankingsView', () => {
  const before = snap('2026-12-27', [['Alice', 250, 1900], ['Bob', 800, 1700]], [['Afr', 1, 19000, 'ATL'], ['76ersFR', 3, 18000, 'PHI'], ['Bfr', 2, 18010, 'BOS']])
  const now = snap(
    '2026-12-28',
    [['Bob', 810, 1720], ['Chloé', 5000, 900], ['Alice', 244, 1955]],
    [['Afr', 1, 19300, 'ATL'], ['Bfr', 3, 18200, 'BOS'], ['76ersFR', 2, 18340, 'PHI']],
  )

  it('trie par place, dit qui je suis et les places gagnées ou perdues', () => {
    const v = rankingsView([before, now], ' alice ')!
    expect(v).toMatchObject({ date: '2026-12-28', since: '2026-12-27', updatedAt: '2026-12-28T07:30:00Z' })
    expect(v.members.map((m) => [m.name, m.ours, m.move])).toEqual([
      ['Alice', true, 6],
      ['Bob', false, -10],
      ['Chloé', false, undefined], // absente du classement précédent
    ])
  })

  it('situe les 76ers entre leurs voisins', () => {
    const v = rankingsView([now, before])!
    expect(v.us).toEqual({
      line: { name: '76ersFR', rank: 2, points: 18340, abbr: 'PHI', ours: true, move: 1 },
      ahead: { name: 'Afr', points: 960 },
      behind: { name: 'Bfr', points: 140 },
    })
  })

  it('un seul relevé : pas d’évolution inventée ; aucun relevé : rien', () => {
    const v = rankingsView([now])!
    expect(v.since).toBeUndefined()
    expect(v.members.every((m) => m.move === undefined)).toBe(true)
    expect(rankingsView([])).toBeNull()
  })

  it('premiers, derniers, ou absents du classement des franchises', () => {
    const first = rankingsView([snap('2026-12-28', [], [['76ersFR', 1, 100, 'PHI'], ['Afr', 2, 90, 'ATL']])])!
    expect(first.us).toMatchObject({ ahead: undefined, behind: { name: 'Afr', points: 10 } })
    expect(rankingsView([snap('2026-12-28', [['Alice', 1, 1]], [['Afr', 1, 90, 'ATL']])])!.us).toBeUndefined()
  })
})

describe('aroundUs', () => {
  const table = (at: number, n = 30) => {
    const s = snap('2026-12-28', [], Array.from({ length: n }, (_, i) => [`T${i + 1}`, i + 1, 1000 - i, i + 1 === at ? 'PHI' : 'ATL']))
    return aroundUs(rankingsView([s])!.franchises).map((r) => r.rank)
  }
  it('montre deux équipes de chaque côté, toujours cinq lignes', () => {
    expect(table(8)).toEqual([6, 7, 8, 9, 10])
    expect(table(1)).toEqual([1, 2, 3, 4, 5])
    expect(table(30)).toEqual([26, 27, 28, 29, 30])
    expect(table(2, 3)).toEqual([1, 2, 3])
    expect(table(99)).toEqual([1, 2, 3, 4, 5])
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
