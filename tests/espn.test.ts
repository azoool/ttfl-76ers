import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** localStorage minimal : les tests tournent sous Node. */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    keys: () => [...map.keys()],
  }
}

const HOUR = 3_600_000
const entry = (ageHours: number, value: unknown = []) => JSON.stringify({ at: Date.now() - ageHours * HOUR, value })

describe('cache ESPN', () => {
  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('retire les entrées périmées, quel que soit leur type, et rien d’autre', async () => {
    const storage = fakeStorage({
      'ttfl76.cache.games3.2026-11-01': entry(500),
      'ttfl76.cache.games.2026-10-20': 'illisible',
      'ttfl76.cache.box1.401': entry(13),
      'ttfl76.cache.box1.402': entry(2),
      'ttfl76.cache.gamelog1.9': entry(30),
      'ttfl76.members.v1': '[]',
      'ttfl76.team.v1': '{"teamId":"t"}',
    })
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ events: [] })))
    const { fetchGames } = await import('../src/lib/espn')
    await fetchGames('2026-12-27')
    expect(storage.keys().sort()).toEqual(['ttfl76.cache.box1.402', 'ttfl76.cache.games3.2026-12-27', 'ttfl76.members.v1', 'ttfl76.team.v1'])
  })

  it('relit le cache tant qu’il est frais, sans redemander à ESPN', async () => {
    const storage = fakeStorage()
    const fetch = vi.fn(async () => new Response(JSON.stringify({ events: [] })))
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('fetch', fetch)
    const { fetchGames } = await import('../src/lib/espn')
    await fetchGames('2026-12-27')
    await fetchGames('2026-12-27')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('n’attend pas indéfiniment une réponse d’ESPN', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal('localStorage', fakeStorage())
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined
      return new Response(JSON.stringify({ events: [] }))
    })
    const { fetchGames } = await import('../src/lib/espn')
    await fetchGames('2026-12-27')
    expect(signal).toBeInstanceOf(AbortSignal)
  })
})
