import { describe, expect, it } from 'vitest'
import { lockInfo, type Candidate, type Member } from '../src/lib/availability'
import { addDays } from '../src/lib/dates'
import type { Game, TeamRef } from '../src/lib/espn'
import { assign, createPlanner, planAverages, planChanges, plannedLater, PLAN_DAYS, type DaySchedule, type PlanInput } from '../src/lib/plan'
import { indexStats } from '../src/lib/seasonStats'

const FROM = '2026-12-28'
const team = (id: string, abbr: string): TeamRef => ({ id, abbr, name: abbr })
const PHI = team('20', 'PHI')
const BOS = team('2', 'BOS')
const OKC = team('25', 'OKC')
const SA = team('24', 'SA')
const game = (home: TeamRef, away: TeamRef, date: string): Game => ({ id: `${date}${home.abbr}`, startUtc: `${date}T23:00Z`, home, away, state: 'pre' })

/** Jour n° i du plan (−1 = la veille) → rencontres. */
const schedule = (days: Record<number, [TeamRef, TeamRef][]>): DaySchedule[] =>
  Array.from({ length: PLAN_DAYS + 1 }, (_, i) => i - 1).map((i) => ({
    date: addDays(FROM, i),
    games: (days[i] ?? []).map(([h, a]) => game(h, a, addDays(FROM, i))),
  }))

const players: [string, TeamRef, number, number?][] = [
  ['Star Un', OKC, 50],
  ['Bon Deux', OKC, 40],
  ['Moyen Trois', SA, 30],
]
const candidate = ([name, t]: (typeof players)[number], injury?: string): Candidate => ({
  id: name,
  name,
  team: t.abbr,
  teamId: t.id,
  ...(injury ? { injury: { status: injury } } : {}),
})
const stats = (list = players) => indexStats({ season: '2026-27', players: list.map(([name, , avg, gp]) => ({ id: name, name, gp: gp ?? 30, avg })) })
const member = (picks: Member['picks'] = []): Member => ({ id: 'm', name: 'Alex', picks })
const planner = (over: Partial<PlanInput>) =>
  createPlanner({ from: FROM, schedule: [], candidates: players.map((p) => candidate(p)), stats: stats(), members: [member()], ...over })
const names = (p: ReturnType<typeof planner>, goal: 'duels' | 'perso', n: number) => p.plan(goal).slice(0, n).map((d) => d.pick?.player.candidate.name)

describe('assign', () => {
  /** Meilleur total par essai de toutes les combinaisons. */
  const brute = (g: (number | undefined)[][], i = 0, used = new Set<number>()): [number, number] => {
    if (i === g.length) return [0, 0]
    let best = brute(g, i + 1, used)
    g[i].forEach((v, j) => {
      if (v === undefined || used.has(j)) return
      const [n, t] = brute(g, i + 1, new Set([...used, j]))
      if (n + 1 > best[0] || (n + 1 === best[0] && t + v > best[1])) best = [n + 1, t + v]
    })
    return best
  }

  it('trouve le meilleur total, comme en essayant tout', () => {
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let k = 0; k < 150; k++) {
      const rows = 1 + Math.floor(random() * 5)
      const cols = Math.floor(random() * 6)
      const g = Array.from({ length: rows }, () => Array.from({ length: cols }, () => (random() < 0.3 ? undefined : Math.round(random() * 60))))
      const chosen = assign(g).flatMap((j, i) => (j === undefined ? [] : [[i, j]]))
      expect(new Set(chosen.map(([, j]) => j)).size).toBe(chosen.length)
      expect([chosen.length, chosen.reduce((s, [i, j]) => s + g[i][j]!, 0)]).toEqual(brute(g))
    }
  })
})

describe('plan', () => {
  // Ce soir sans confrontation, puis PHI–BOS le surlendemain ; OKC joue les deux soirs.
  const two = schedule({ 0: [[OKC, SA]], 2: [[PHI, BOS], [SA, OKC]] })

  it('garde la star pour la confrontation', () => {
    const p = planner({ schedule: two })
    expect(names(p, 'duels', 3)).toEqual(['Bon Deux', undefined, 'Star Un'])
    expect(p.plan('duels')[2].duel).toEqual({ abbr: 'BOS', atHome: true })
  })

  it('classement perso : la star sert tout de suite', () => {
    expect(names(planner({ schedule: two }), 'perso', 3)).toEqual(['Star Un', undefined, 'Bon Deux'])
  })

  it('un joueur ne sert qu’une fois, même s’il faut laisser un soir vide', () => {
    const every = schedule(Object.fromEntries(Array.from({ length: PLAN_DAYS }, (_, i) => [i, [[OKC, SA]] as [TeamRef, TeamRef][]])))
    const used = planner({ schedule: every }).plan('duels').flatMap((d) => (d.pick ? [d.pick.player.key] : []))
    expect(used.sort()).toEqual(['id:Bon Deux', 'id:Moyen Trois', 'id:Star Un'])
  })

  it('respecte le verrou de 30 jours, jour par jour', () => {
    // Star pickée 28 jours avant le début : libre au 3e jour du plan seulement.
    const p = planner({ schedule: two, members: [member([{ date: addDays(FROM, -28), player: 'Star Un' }])] })
    expect(p.options(FROM).map((o) => o.player.candidate.name)).toEqual(['Bon Deux', 'Moyen Trois'])
    expect(p.blocked(FROM)).toMatchObject([{ player: { candidate: { name: 'Star Un' } }, daysLeft: 2 }])
    expect(names(p, 'duels', 3)).toEqual(['Bon Deux', undefined, 'Star Un'])
  })

  it('laisse de côté les absents, garde les incertains', () => {
    const injured = [candidate(players[0], 'Out'), candidate(players[1], 'Day-To-Day'), candidate(players[2])]
    expect(planner({ schedule: two, candidates: injured }).options(FROM).map((o) => o.player.candidate.name)).toEqual(['Bon Deux', 'Moyen Trois'])
  })

  it('ne se fie pas à une moyenne de deux matchs', () => {
    const few: typeof players = [['Star Un', OKC, 50, 2], players[1], players[2]]
    expect(planner({ schedule: two, stats: stats(few) }).plan('perso').some((d) => d.pick?.player.candidate.name === 'Star Un')).toBe(false)
  })

  it('compte un match la veille, y compris la veille du premier jour', () => {
    const [o] = planner({ schedule: schedule({ '-1': [[OKC, BOS]], 0: [[OKC, SA]] }) }).options(FROM)
    expect(o).toMatchObject({ backToBack: true, expected: 48.4 })
  })

  it('un coéquipier absent rapporte un bonus le soir même, au prorata de ses matchs joués', () => {
    const candidates = [candidate(players[0], 'Out'), candidate(players[1]), candidate(players[2])]
    const half: typeof players = [['Star Un', OKC, 50, 15], players[1], players[2]]
    const p = planner({ schedule: two, candidates, stats: stats(half) })
    const [bon, moyen] = p.options(FROM)
    expect(bon.absent).toEqual({ names: ['Star Un'], mainId: 'Star Un', bonus: 1.25 })
    expect(bon.expected).toBe(41.25)
    expect(moyen.absent).toBeUndefined()
    expect(p.options(addDays(FROM, 2))[0]).toMatchObject({ expected: 40 })
  })

  it('la forme récente change le classement du premier soir, pas des suivants', () => {
    const p = planner({ schedule: schedule({ 0: [[OKC, SA]], 2: [[SA, OKC]] }), form: new Map([['Bon Deux', 6], ['Star Un', -5]]) })
    expect(p.options(FROM).map((o) => [o.player.candidate.name, o.expected])).toEqual([['Bon Deux', 46], ['Star Un', 45], ['Moyen Trois', 30]])
    expect(p.options(addDays(FROM, 2))[0]).toMatchObject({ expected: 50 })
    expect(p.options(addDays(FROM, 2))[0].form).toBeUndefined()
  })

  it('un pick déjà connu remplace la proposition du jour', () => {
    const [first, , third] = planner({ schedule: two, members: [member([{ date: FROM, player: 'Star Un' }])] }).plan('duels')
    expect(first).toMatchObject({ picked: 'Star Un' })
    expect(first.pick).toBeUndefined()
    expect(third.pick?.player.candidate.name).toBe('Bon Deux')
  })

  describe('prépick choisi à la main', () => {
    const pre = (name: string) => ({ key: `id:${name}`, name })

    it('fixe ce soir-là ; les autres soirs se recalculent (la star était prévue le surlendemain)', () => {
      const p = planner({ schedule: two })
      const before = p.plan('duels')
      const after = p.plan('duels', { [FROM]: pre('Star Un') })
      expect(after[0]).toMatchObject({ chosen: { name: 'Star Un' }, pick: { expected: 50 } })
      expect(planChanges(before, after)).toEqual([
        { date: FROM, from: 'Bon Deux', to: 'Star Un' },
        { date: addDays(FROM, 2), from: 'Star Un', to: 'Bon Deux' },
      ])
    })

    it('un incertain reste ; un absent ou un joueur sans match reste aussi, mais signalé et sans score', () => {
      const hurt = (status: string) => [candidate(players[0], status), candidate(players[1]), candidate(players[2])]
      const day = (over: Partial<PlanInput>, date = FROM) => planner({ schedule: two, ...over }).plan('duels', { [date]: pre('Star Un') }).find((d) => d.date === date)!
      expect(day({ candidates: hurt('Day-To-Day') }).pick?.expected).toBe(50)
      expect(day({ candidates: hurt('Out') })).toMatchObject({ chosen: { problem: 'absent' } })
      expect(day({ candidates: hurt('Out') }).pick).toBeUndefined()
      expect(day({}, addDays(FROM, 1))).toMatchObject({ chosen: { problem: 'sans match' } })
    })

    it('un vrai pick passe avant : même jour, ou joueur désormais bloqué', () => {
      const same = planner({ schedule: two, members: [member([{ date: FROM, player: 'Bon Deux' }])] })
      expect(same.plan('duels', { [FROM]: pre('Star Un') })[0]).toMatchObject({ picked: 'Bon Deux' })
      expect(same.dropped({ [FROM]: pre('Star Un') })).toEqual([])
      const used = planner({ schedule: two, members: [member([{ date: addDays(FROM, -1), player: 'Star Un' }])] })
      const list = { [FROM]: pre('Star Un'), [addDays(FROM, -3)]: pre('Star Un') }
      expect(used.plan('duels', list)[0].chosen).toBeUndefined()
      expect(used.dropped(list)).toEqual([FROM])
    })
  })

  it('plusieurs membres comptés : libre pour chacun', () => {
    const other: Member = { id: 'n', name: 'Sam', picks: [{ date: addDays(FROM, -3), player: 'Bon Deux' }] }
    expect(planner({ schedule: two, members: [member(), other] }).options(FROM).map((o) => o.player.candidate.name)).toEqual(['Star Un', 'Moyen Trois'])
  })

  it('moyennes attendues et jour où un joueur est gardé', () => {
    const plan = planner({ schedule: two }).plan('duels')
    expect(planAverages(plan)).toEqual({ duels: 50, others: 40 })
    expect(plannedLater(plan, 'id:Star Un', FROM)?.date).toBe(addDays(FROM, 2))
    expect(plannedLater(plan, 'id:Bon Deux', FROM)).toBeUndefined()
  })
})

describe('joueur repris avant la fin de son blocage', () => {
  it('le compteur repart du pick le plus récent, quel que soit l’ordre', () => {
    const picks = [
      { date: '2026-12-01', player: 'Star Un' },
      { date: '2026-12-10', player: 'Star Un' },
    ]
    for (const p of [picks, [...picks].reverse()]) {
      expect(lockInfo(p, 'Star Un', FROM)).toMatchObject({ state: 'locked', daysLeft: 12, pickDate: '2026-12-10' })
    }
  })
})
