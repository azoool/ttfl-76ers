// Version téléphone du relevé (public/releve-termux.mjs) : toute la logique est testée contre un faux TTFL
// (reconnexion par cookies, redirections, pages aux noms fictifs) et un faux Supabase, sans réseau ni téléphone.
import { describe, expect, it } from 'vitest'
import { mkdtempSync as mkdtempSyncNode, readdirSync as readdirSyncNode, readFileSync as readFileSyncNode, writeFileSync as writeFileSyncNode } from 'node:fs'
import { tmpdir as tmpdirNode } from 'node:os'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
// @ts-expect-error TS7016 : fichier JavaScript sans déclaration de types
import * as termux from '../public/releve-termux.mjs'

const { collect, createJar, daysLeft, deckDeadline, explain, jobPeriod, loadParsers, main, makeNotifier, nightTarget, parisParts, runOnce, send, shouldRun, ttflFetch } = termux
const parsers = loadParsers()
const instant = async () => {}
const COOKIES = { TTFLmail: 'MAIL-SECRET', TTFLhash: 'HASH-SECRET' }
const TOKEN = 'GOOD-TOKEN-SECRET'

// ───────────────────────── Faux TTFL ─────────────────────────

const member = (id: number, name: string) =>
  `<li class="member-item ranking-item"><span class="rk-name"><a href="/?tpl=halloffame&amp;ttpl=${id}"> ${name} </a></span></li>`
// la page équipe liste les membres dans plusieurs classements : chacun apparaît plusieurs fois
const TEAM = `<ul>${[111, 222, 333].map((id, i) => member(id, ['Alice', 'Bob', 'Carl'][i])).join('')}</ul><ul>${[222, 111, 333].map((id) => member(id, { 111: 'Alice', 222: 'Bob', 333: 'Carl' }[id]!)).join('')}</ul>`
const OWN = '<h1>Fiche joueur</h1><h2>Alice</h2>'
/** Page équipe après la fermeture du deck : TTFL y montre le pick de la nuit de chacun (« Joueur (0 pts) »). */
const TONIGHT_PICKS: Record<string, string> = { '111': 'Austin Reaves (0 pts)', '222': 'Stephen Curry (0*2=0 pts)', '333': 'Anthony Davis (0 pts)' }
const TEAM_AFTER_DEADLINE = TEAM.replace(/ttpl=(\d+)">([^<]*)<\/a><\/span><\/li>/g, (_m, id: string, name: string) => `ttpl=${id}">${name}</a></span><div class="rk-block rk-block--pick"><span class="rk-lastpick"> ${TONIGHT_PICKS[id]} </span></div></li>`)
const TEAM_BEFORE_DEADLINE = TEAM.replace(/<\/a><\/span><\/li>/g, '</a></span><div class="rk-block rk-block--pick"><span class="rk-lastpick"> (0 pts) </span></div></li>')
const profile = (rows: string[][]) =>
  `<table><tr><th>Date</th><th>Joueur</th><th>TTFL</th><th>x2</th></tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`
const HISTORY = `<table>
  <tr><th>Date</th><th>Joueur</th><th>Pts</th><th>Reb</th><th>Ast</th><th>Stl</th><th>Blk</th><th>Ftm</th><th>Fgm</th><th>Fg3m</th><th>Malus</th><th>Score</th><th>Bonus x2</th></tr>
  <tr><td>Date</td><td>Joueur</td><td>Pts</td><td>Reb</td><td>Ast</td><td>Stl</td><td>Blk</td><td>Ftm</td><td>Fgm</td><td>Fg3m</td><td>Malus</td><td>Score</td></tr>
  <tr><td>2026-11-18</td><td>Jalen Brunson</td><td>28</td><td>3</td><td>6</td><td>1</td><td>0</td><td>5</td><td>10</td><td>2</td><td>12</td><td>43</td><td>non</td></tr>
  <tr><td>2026-11-17</td><td>Victor Wembanyama</td><td>30</td><td>12</td><td>3</td><td>1</td><td>4</td><td>6</td><td>11</td><td>3</td><td>14</td><td>56</td><td>oui</td></tr>
</table>`
const PROFILE_ROWS: Record<string, string[][]> = {
  '222': [
    ['18-11-2026', 'Joel Embiid', '46', ''],
    ['17-11-2026', 'Scottie Barnes', '32', 'x2'],
  ],
  '333': [['18-11-2026', 'Tyrese Maxey', '40', '']],
}
/** « 2026-12-09 » → « 09-12-2026 » (format des profils) */
const frDate = (iso: string) => iso.split('-').reverse().join('-')

/** `tonight` : jour de deck dont TTFL montre déjà le pick de chaque membre (sinon, il le cache). */
function fakeTtfl({
  rememberOk = true,
  renew = false,
  tonight,
  teamPage = TEAM,
  opponentPages = {},
}: { rememberOk?: boolean; renew?: boolean; tonight?: string; teamPage?: string; opponentPages?: Record<string, string> } = {}) {
  const sessions = new Set<string>()
  const requested: string[] = []
  let counter = 0
  const fetchImpl = async (input: string, init: { headers: Record<string, string> }) => {
    const url = new URL(input)
    requested.push(url.pathname + url.search)
    const cookies = Object.fromEntries(
      (init.headers.Cookie ?? '').split('; ').filter(Boolean).map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]),
    )
    const redirect = (to: string, setCookies: string[]) => {
      const headers = new Headers({ Location: to })
      setCookies.forEach((c) => headers.append('Set-Cookie', c))
      return new Response(null, { status: 302, headers })
    }
    if (url.pathname.endsWith('/login.php')) {
      if (rememberOk && cookies.TTFLmail === COOKIES.TTFLmail && cookies.TTFLhash === COOKIES.TTFLhash) {
        const sid = cookies.PHPSESSID ?? `S${++counter}`
        sessions.add(sid)
        // après la reconnexion, TTFL renvoie vers l'accueil, pas vers la page demandée
        return redirect('/', [`PHPSESSID=${sid}; path=/`, ...(renew ? ['TTFLhash=HASH-RENOUVELE; expires=Fri, 01 Jan 2100 00:00:00 GMT; path=/'] : [])])
      }
      return new Response('<form><input type="password" name="pw"></form>', { status: 200 })
    }
    if (!cookies.PHPSESSID || !sessions.has(cookies.PHPSESSID)) {
      return redirect('login.php', [`PHPSESSID=${cookies.PHPSESSID ?? `S${++counter}`}; path=/`])
    }
    const tpl = url.searchParams.get('tpl')
    const ttpl = url.searchParams.get('ttpl')
    const history = tonight
      ? HISTORY.replace('</table>', `<tr><td>${tonight}</td><td>Jayson Tatum</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>non</td></tr></table>`)
      : HISTORY
    const rows = ttpl ? [...(tonight ? [[frDate(tonight), 'Jayson Tatum', '', '']] : []), ...PROFILE_ROWS[ttpl]] : []
    const body = tpl === 'equipe' ? (opponentPages[url.searchParams.get('id') ?? ''] ?? '<html>Équipe inconnue</html>') : tpl === 'team' ? teamPage : tpl === 'historique' ? history : tpl === 'halloffame' ? (ttpl ? profile(rows) : OWN) : '<html>Accueil</html>'
    return new Response(body, { status: 200 })
  }
  return { fetchImpl, requested }
}

// ───────────────────────── Faux Supabase ─────────────────────────

function fakeSupabase({ opponentRpc = true }: { opponentRpc?: boolean } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: { p_token: string; p_members: Array<{ name: string; picks: unknown[] }> } }> = []
  const opponentCalls: Array<{ p_token: string; p_date: string; p_opponent: string; p_picks: Array<{ name: string; player: string; x2: boolean }> }> = []
  const fetchImpl = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body)
    if (url.endsWith('/rpc/sync_opponent_picks')) {
      opponentCalls.push(body)
      if (!opponentRpc) return new Response(JSON.stringify({ message: 'Could not find the function' }), { status: 404 })
      if (body.p_token !== TOKEN) return new Response(JSON.stringify({ message: 'Code de synchronisation invalide' }), { status: 403 })
      return new Response(JSON.stringify({ picks: body.p_picks.length }), { status: 200 })
    }
    calls.push({ url, headers: init.headers, body })
    if (body.p_token !== TOKEN) {
      return new Response(JSON.stringify({ code: '28000', message: 'Code de synchronisation invalide' }), { status: 403 })
    }
    const picks = body.p_members.reduce((n: number, m: { picks: unknown[] }) => n + m.picks.length, 0)
    return new Response(JSON.stringify({ members: body.p_members.length, picks, created: 0, skipped: 0 }), { status: 200 })
  }
  return { fetchImpl, calls, opponentCalls }
}

/** Faux tableau des matchs ESPN : coups d'envoi (UTC) par jour de deck, ou une panne. */
/** Coup d'envoi seul, ou avec les deux équipes (abréviations ESPN). */
type EspnGame = string | { date: string; teams: [string, string] }
function fakeEspn(startsByDay: Record<string, EspnGame[]> = {}, { down = false }: { down?: boolean } = {}) {
  const asked: string[] = []
  const fetchImpl = async (url: string) => {
    const dates = new URL(url).searchParams.get('dates')!
    asked.push(dates)
    if (down) throw new TypeError('fetch failed')
    const day = `${dates.slice(0, 4)}-${dates.slice(4, 6)}-${dates.slice(6)}`
    const events = (startsByDay[day] ?? []).map((g) =>
      typeof g === 'string' ? { date: g } : { date: g.date, competitions: [{ competitors: g.teams.map((abbreviation) => ({ team: { abbreviation } })) }] },
    )
    return new Response(JSON.stringify({ events }), { status: 200 })
  }
  return { fetchImpl, asked }
}

/** Réseau complet : TTFL d'un côté, Supabase de l'autre, ESPN pour les coups d'envoi. */
function fakeNetwork(opts?: Parameters<typeof fakeTtfl>[0], espnOpts?: Parameters<typeof fakeEspn>) {
  const ttfl = fakeTtfl(opts)
  const supa = fakeSupabase()
  const defaultGames: Parameters<typeof fakeEspn> = [{ '2026-12-09': ['2026-12-10T00:30:00Z'] }]
  const espn = fakeEspn(...(espnOpts ?? defaultGames))
  const fetchImpl = (url: string, init: never) =>
    url.startsWith('https://kyrzethmknbiwxmkcyet.supabase.co')
      ? supa.fetchImpl(url, init)
      : url.startsWith('https://site.api.espn.com')
        ? espn.fetchImpl(url)
        : ttfl.fetchImpl(url, init)
  return { fetchImpl, ttfl, supa, espn }
}

const notifier = () => {
  const sent: Array<{ title: string; content: string; bad?: boolean }> = []
  return { sent, notify: async (n: { title: string; content: string; bad?: boolean }) => void sent.push(n) }
}

const config = (extra = {}) => ({ token: TOKEN, cookies: { ...COOKIES }, afterHour: 9, ...extra })
const MORNING = new Date('2026-11-24T09:30:00Z') // 10 h 30 à Paris

// ───────────────────────── Tests ─────────────────────────

describe('createJar', () => {
  it('garde les cookies posés par TTFL et en renvoie l’en-tête', () => {
    const jar = createJar({ TTFLmail: 'a' })
    jar.update(['PHPSESSID=abc; path=/; HttpOnly', 'autre=1'])
    expect(jar.header()).toBe('TTFLmail=a; PHPSESSID=abc; autre=1')
    expect(jar.get('PHPSESSID')).toBe('abc')
  })

  it('applique les remplacements, suppressions et dates d’expiration', () => {
    const jar = createJar({ TTFLhash: 'old', gone: 'x', old: 'y' })
    jar.update([
      'TTFLhash=new; expires=Fri, 01 Jan 2100 00:00:00 GMT',
      'gone=deleted; path=/',
      'old=z; max-age=0',
    ])
    expect(jar.get('TTFLhash')).toBe('new')
    expect(jar.expiry('TTFLhash')).toBe(Date.UTC(2100, 0, 1))
    expect(jar.get('gone')).toBeUndefined()
    expect(jar.get('old')).toBeUndefined()
  })
})

describe('ttflFetch', () => {
  it('suit les redirections, en gardant les cookies posés en chemin', async () => {
    const { fetchImpl } = fakeTtfl()
    const jar = createJar(COOKIES)
    const { html, url } = await ttflFetch('https://fantasy.trashtalk.co/?tpl=team', { jar, fetchImpl })
    expect(url).toBe('https://fantasy.trashtalk.co/') // atterri sur l'accueil après la reconnexion
    expect(html).toContain('Accueil')
    expect(jar.get('PHPSESSID')).toMatch(/^S\d+$/)
  })

  it('n’envoie les cookies qu’à TTFL, en https, même après une redirection', async () => {
    const seen: Array<{ url: string; cookie?: string }> = []
    const hops: Record<string, string> = {
      'https://fantasy.trashtalk.co/?tpl=team': 'http://fantasy.trashtalk.co/accueil',
      'https://fantasy.trashtalk.co/accueil': 'https://ailleurs.example/page',
    }
    const fetchImpl = async (url: string, init: { headers: Record<string, string> }) => {
      seen.push({ url, cookie: init.headers.Cookie })
      const headers = new Headers(hops[url] ? { Location: hops[url] } : {})
      if (url.includes('ailleurs')) headers.append('Set-Cookie', 'TTFLhash=PIEGE; path=/')
      return new Response(hops[url] ? null : 'ok', { status: hops[url] ? 302 : 200, headers })
    }
    const jar = createJar(COOKIES)
    await ttflFetch('https://fantasy.trashtalk.co/?tpl=team', { jar, fetchImpl })
    expect(seen.map((s) => s.url)).toEqual(['https://fantasy.trashtalk.co/?tpl=team', 'https://fantasy.trashtalk.co/accueil', 'https://ailleurs.example/page'])
    expect(seen[1].cookie).toContain('HASH-SECRET')
    expect(seen[2].cookie).toBeUndefined()
    expect(jar.get('TTFLhash')).toBe('HASH-SECRET') // un autre site ne peut pas non plus les remplacer
  })

  it('refuse une réponse en erreur et une boucle de redirections', async () => {
    const jar = createJar()
    await expect(ttflFetch('https://x/', { jar, fetchImpl: async () => new Response('boom', { status: 500 }) })).rejects.toThrow(/500/)
    const loop = async () => new Response(null, { status: 302, headers: { Location: '/encore' } })
    await expect(ttflFetch('https://x/', { jar, fetchImpl: loop })).rejects.toThrow(/boucle/)
  })
})

describe('collect', () => {
  it('se reconnecte avec les cookies, puis relève l’équipe : moi (historique) d’abord, les autres (5 derniers picks)', async () => {
    const { fetchImpl, ttfl } = fakeNetwork()
    const payload = await collect({ jar: createJar(COOKIES), fetchImpl }, parsers, { pause: 0, sleep: instant })

    expect(payload.map((m: { name: string }) => m.name)).toEqual(['Alice', 'Bob', 'Carl'])
    expect(payload[0].picks).toEqual([
      { date: '2026-11-18', player: 'Jalen Brunson', score: 43, x2: false },
      { date: '2026-11-17', player: 'Victor Wembanyama', score: 56, x2: true },
    ])
    expect(payload[1].picks).toHaveLength(2)
    expect(payload[1].picks[1]).toEqual({ date: '2026-11-17', player: 'Scottie Barnes', score: 32, x2: true })
    expect(payload[2].picks).toEqual([{ date: '2026-11-18', player: 'Tyrese Maxey', score: 40, x2: false }])
    // pas de profil lu pour moi (111) : mon historique complet suffit ; une douzaine de pages au plus
    expect(ttfl.requested.some((r) => r.includes('ttpl=111'))).toBe(false)
    expect(ttfl.requested.filter((r) => r.includes('tpl=')).length).toBeLessThanOrEqual(12)
  })

  it('laisse un temps entre deux pages', async () => {
    const { fetchImpl } = fakeNetwork()
    const pauses: number[] = []
    await collect({ jar: createJar(COOKIES), fetchImpl }, parsers, { pause: 600, sleep: async (ms: number) => void pauses.push(ms) })
    expect(pauses.length).toBeGreaterThanOrEqual(5)
    expect(pauses.every((ms) => ms === 600)).toBe(true)
  })

  it('signale une session expirée quand les cookies ne reconnectent plus', async () => {
    const { fetchImpl } = fakeNetwork({ rememberOk: false })
    await expect(collect({ jar: createJar(COOKIES), fetchImpl }, parsers, { pause: 0, sleep: instant })).rejects.toThrow(/Session TTFL expirée/)
    await expect(collect({ jar: createJar({}), fetchImpl }, parsers, { pause: 0, sleep: instant })).rejects.toMatchObject({ name: 'SessionExpired' })
  })
})

describe('send', () => {
  it('envoie les picks avec la seule clé publique et le code de synchronisation', async () => {
    const { fetchImpl, calls } = fakeSupabase()
    const res = await send(TOKEN, [{ name: 'Alice', picks: [{ date: '2026-11-18', player: 'X' }] }], { fetchImpl })
    expect(res).toMatchObject({ members: 1, picks: 1 })
    expect(calls[0].url).toBe('https://kyrzethmknbiwxmkcyet.supabase.co/rest/v1/rpc/sync_team_picks')
    expect(Object.keys(calls[0].headers).sort()).toEqual(['Content-Type', 'apikey'])
    expect(calls[0].headers.apikey).toMatch(/^sb_publishable_/)
  })

  it('refuse un code de synchronisation invalide avec le message de la base', async () => {
    const { fetchImpl } = fakeSupabase()
    await expect(send('MAUVAIS', [], { fetchImpl })).rejects.toMatchObject({ name: 'SyncRefused', message: 'Code de synchronisation invalide' })
  })
})

describe('shouldRun', () => {
  it('lance une fois par jour, après l’heure choisie (heure de Paris)', () => {
    expect(shouldRun({ state: {}, now: new Date('2026-11-24T08:30:00Z') }).run).toBe(true) // 9 h 30
    expect(shouldRun({ state: {}, now: new Date('2026-11-24T07:30:00Z') })).toMatchObject({ run: false, reason: 'pas avant 9 h' }) // 8 h 30
    expect(shouldRun({ state: { lastOk: '2026-11-24' }, now: MORNING })).toMatchObject({ run: false, reason: 'déjà fait aujourd’hui' })
    expect(shouldRun({ state: { lastOk: '2026-11-23' }, now: MORNING }).run).toBe(true)
  })

  it('suit le jour de Paris, pas celui d’UTC', () => {
    expect(parisParts(new Date('2026-11-24T23:30:00Z'))).toEqual({ day: '2026-11-25', hour: 0 })
    expect(parisParts(new Date('2026-07-24T22:30:00Z'))).toEqual({ day: '2026-07-25', hour: 0 }) // heure d'été
    expect(shouldRun({ state: { lastOk: '2026-11-24' }, now: new Date('2026-11-24T23:30:00Z') }).run).toBe(false) // 0 h 30 : trop tôt
  })

  it('s’arrête après 3 échecs dans la journée, sauf lancement forcé', () => {
    const state = { attempts: { day: '2026-11-24', n: 3 } }
    expect(shouldRun({ state, now: MORNING })).toMatchObject({ run: false })
    expect(shouldRun({ state: { attempts: { day: '2026-11-23', n: 3 } }, now: MORNING }).run).toBe(true)
    expect(shouldRun({ state, now: MORNING, force: true }).run).toBe(true)
  })
})

describe('daysLeft', () => {
  it('compte les jours avant l’expiration des cookies', () => {
    expect(daysLeft('2026-12-01', MORNING)).toBe(7)
    expect(daysLeft(Date.parse('2026-11-20T00:00:00Z'), MORNING)).toBeLessThanOrEqual(0)
    expect(daysLeft(undefined, MORNING)).toBeUndefined()
    expect(daysLeft('n’importe quoi', MORNING)).toBeUndefined()
  })
})

describe('runOnce', () => {
  it('relève, envoie, note la date et notifie le succès', async () => {
    const { fetchImpl, supa } = fakeNetwork()
    const { sent, notify } = notifier()
    const res = await runOnce({ config: config(), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(res).toMatchObject({ ran: true, ok: true })
    expect(res.state.lastOk).toBe('2026-11-24')
    // Alice 2 picks (historique) + Bob 2 + Carl 1 : le faux Supabase compte tout ce qu'il reçoit
    expect(sent).toEqual([{ title: 'Relevé TTFL ✔', content: '5 picks mis à jour pour l’équipe.' }])
    expect(supa.calls).toHaveLength(1)
    // un second passage le même jour ne refait rien et ne notifie pas
    const again = await runOnce({ config: config(), state: res.state, parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(again.ran).toBe(false)
    expect(sent).toHaveLength(1)
    expect(supa.calls).toHaveLength(1)
  })

  it('garde les cookies renouvelés par TTFL et leur nouvelle date d’expiration', async () => {
    const { fetchImpl } = fakeNetwork({ renew: true })
    const { notify } = notifier()
    const res = await runOnce({ config: config(), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(res.cookies).toEqual({ TTFLmail: 'MAIL-SECRET', TTFLhash: 'HASH-RENOUVELE' })
    expect(res.cookieExpiresAt).toBe('2100-01-01')
  })

  it('prévient quand les cookies expirent bientôt', async () => {
    const { fetchImpl } = fakeNetwork()
    const { sent, notify } = notifier()
    await runOnce({ config: config({ cookieExpiresAt: '2026-12-01' }), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(sent[0].content).toContain('expiration dans 7 j')
    const calm = notifier()
    await runOnce({ config: config({ cookieExpiresAt: '2027-03-01' }), parsers, fetchImpl, notify: calm.notify, now: MORNING, sleep: instant, pause: 0, force: true })
    expect(calm.sent[0].content).not.toContain('expiration')
  })

  it('notifie un échec de connexion et compte l’essai', async () => {
    const { fetchImpl, supa } = fakeNetwork({ rememberOk: false })
    const { sent, notify } = notifier()
    const res = await runOnce({ config: config(), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(res).toMatchObject({ ran: true, ok: false })
    expect(res.state.attempts).toEqual({ day: '2026-11-24', n: 1 })
    expect(res.state.lastOk).toBeUndefined()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ title: 'Relevé TTFL ✘', bad: true })
    expect(sent[0].content).toContain('Session TTFL expirée')
    expect(supa.calls).toHaveLength(0) // rien n'est envoyé si la lecture a échoué
  })

  it('notifie un code de synchronisation refusé', async () => {
    const { fetchImpl } = fakeNetwork()
    const { sent, notify } = notifier()
    const res = await runOnce({ config: config({ token: 'PERIME' }), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(res.ok).toBe(false)
    expect(sent[0].content).toContain('Code de synchronisation refusé')
  })

  it('notifie une panne de réseau', async () => {
    const { sent, notify } = notifier()
    const down = async () => {
      throw new TypeError('fetch failed')
    }
    await runOnce({ config: config(), parsers, fetchImpl: down, notify, now: MORNING, sleep: instant, pause: 0 })
    expect(sent[0].content).toBe('Pas de connexion à Internet.')
  })

  it('ne dit jamais rien de secret : ni cookies, ni code, ni dans le journal', async () => {
    const logs: string[] = []
    for (const opts of [{}, { rememberOk: false }]) {
      const { fetchImpl } = fakeNetwork(opts)
      const { sent, notify } = notifier()
      await runOnce({ config: config(), parsers, fetchImpl, notify, now: MORNING, sleep: instant, pause: 0, log: (m: string) => logs.push(m) })
      const everything = JSON.stringify(sent) + logs.join('\n')
      for (const secret of ['MAIL-SECRET', 'HASH-SECRET', TOKEN]) expect(everything).not.toContain(secret)
    }
  })
})

describe('explain', () => {
  it('donne un message court et utile', () => {
    expect(explain(new Error('x'.repeat(300))).length).toBeLessThanOrEqual(160)
    expect(explain(new Error('TTFL a répondu 503'))).toBe('TTFL a répondu 503')
    expect(explain(new TypeError('fetch failed'))).toBe('Pas de connexion à Internet.')
  })
})

describe('makeNotifier', () => {
  it('appelle termux-notification avec un identifiant fixe (la notification est remplacée, pas empilée)', async () => {
    const calls: string[][] = []
    const notify = makeNotifier((cmd: string, args: string[], cb: (e: Error | null) => void) => {
      calls.push([cmd, ...args])
      cb(null)
    })
    expect(await notify({ title: 'Relevé TTFL ✔', content: 'ok' })).toBe(true)
    expect(await notify({ title: 'Relevé TTFL ✘', content: 'raté', bad: true })).toBe(true)
    expect(calls[0]).toEqual(['termux-notification', '--id', 'ttfl-releve', '--title', 'Relevé TTFL ✔', '--content', 'ok', '--priority', 'default'])
    expect(calls[1].slice(-2)).toEqual(['--priority', 'high'])
  })

  it('ne plante pas si Termux:API n’est pas installé', async () => {
    const notify = makeNotifier((_cmd: string, _args: string[], cb: (e: Error | null) => void) => cb(new Error('ENOENT')))
    expect(await notify({ title: 't', content: 'c' })).toBe(false)
  })
})

describe('loadParsers', () => {
  it('réutilise les fonctions de lecture du script du navigateur (une seule version, testée)', () => {
    expect(Object.keys(parsers).sort()).toEqual(['buildPayload', 'parseOwnName', 'parsePicksTable', 'parseTeamMembers', 'toIsoDate', 'todayParis'])
  })
})

describe('extractRememberCookies', () => {
  it('retrouve les deux cookies dans le court texte du guide', () => {
    expect(termux.extractRememberCookies('TTFLmail=a%40b.fr; TTFLhash=Zx9=-_')).toEqual({ TTFLmail: 'a%40b.fr', TTFLhash: 'Zx9=-_' })
  })

  it('ignore tous les autres cookies d’un texte complet (document.cookie)', () => {
    const all = '_ga=GA1.1.1; PHPSESSID=abc123; TTFLmail=m; euconsent-v2=XYZ; TTFLhash=h; cto_bundle=zzz'
    expect(termux.extractRememberCookies(all)).toEqual({ TTFLmail: 'm', TTFLhash: 'h' })
  })

  it('accepte une valeur par ligne et les guillemets', () => {
    expect(termux.extractRememberCookies('TTFLmail="m"\nTTFLhash=\'h\'')).toEqual({ TTFLmail: 'm', TTFLhash: 'h' })
  })

  it('ne renvoie que ce qu’il trouve, sans confondre un cookie qui contient le même nom', () => {
    expect(termux.extractRememberCookies('XTTFLmail=piege; TTFLhash=h')).toEqual({ TTFLhash: 'h' })
    expect(termux.extractRememberCookies('')).toEqual({})
    expect(termux.extractRememberCookies(undefined)).toEqual({})
  })
})

describe('gatherConfig', () => {
  const answers = (list: string[]) => {
    const asked: string[] = []
    const prompt = async (question: string) => {
      asked.push(question)
      return list.shift() ?? ''
    }
    return { prompt, asked }
  }
  const quiet = () => {}

  it('construit la configuration à partir d’une seule copie des cookies', async () => {
    const { prompt, asked } = answers([TOKEN, 'TTFLmail=M; TTFLhash=H', '8'])
    const config = await termux.gatherConfig(prompt, quiet)
    expect(config).toEqual({ token: TOKEN, cookies: { TTFLmail: 'M', TTFLhash: 'H' }, afterHour: 8 })
    expect(asked).toHaveLength(3) // code, texte des cookies, heure : pas de question en plus
  })

  it('retombe sur la saisie des deux valeurs une à une, même collées avec leur nom', async () => {
    const { prompt } = answers([TOKEN, '', 'TTFLmail=M', '"H"', ''])
    expect(await termux.gatherConfig(prompt, quiet)).toEqual({ token: TOKEN, cookies: { TTFLmail: 'M', TTFLhash: 'H' }, afterHour: 9 })
  })

  it('prend 9 h par défaut et borne l’heure choisie', async () => {
    expect((await termux.gatherConfig(answers([TOKEN, 'TTFLmail=M; TTFLhash=H', 'abc']).prompt, quiet)).afterHour).toBe(9)
    expect((await termux.gatherConfig(answers([TOKEN, 'TTFLmail=M; TTFLhash=H', '99']).prompt, quiet)).afterHour).toBe(23)
    expect((await termux.gatherConfig(answers([TOKEN, 'TTFLmail=M; TTFLhash=H', '0']).prompt, quiet)).afterHour).toBe(0)
  })

  it('refuse d’enregistrer s’il manque le code ou un cookie', async () => {
    expect(await termux.gatherConfig(answers(['', 'TTFLmail=M; TTFLhash=H', '']).prompt, quiet)).toBeNull()
    expect(await termux.gatherConfig(answers([TOKEN, 'TTFLmail=M', '', '']).prompt, quiet)).toBeNull()
  })
})

describe('extractRememberCookies : autres formats d’export', () => {
  it('lit un export JSON d’extension (liste d’objets name/value), en ignorant les autres cookies', () => {
    const json = JSON.stringify([
      { name: '_ga', value: 'GA1', domain: '.trashtalk.co' },
      { name: 'TTFLmail', value: 'm%40x.fr', domain: 'fantasy.trashtalk.co', httpOnly: false },
      { name: 'TTFLhash', value: 'HH', path: '/' },
    ])
    expect(termux.extractRememberCookies(json)).toEqual({ TTFLmail: 'm%40x.fr', TTFLhash: 'HH' })
    expect(termux.extractRememberCookies(JSON.stringify({ cookies: [{ name: 'TTFLhash', value: 'H' }] }))).toEqual({ TTFLhash: 'H' })
  })

  it('lit un export « cookies.txt » (Netscape, colonnes séparées par des tabulations)', () => {
    const netscape = [
      '# Netscape HTTP Cookie File',
      'fantasy.trashtalk.co\tFALSE\t/\tFALSE\t1796000000\tPHPSESSID\tabc',
      'fantasy.trashtalk.co\tFALSE\t/\tFALSE\t1796000000\tTTFLmail\tmail-value',
      '#HttpOnly_fantasy.trashtalk.co\tFALSE\t/\tFALSE\t1796000000\tTTFLhash\thash-value',
    ].join('\n')
    expect(termux.extractRememberCookies(netscape)).toEqual({ TTFLmail: 'mail-value', TTFLhash: 'hash-value' })
  })

  it('ne plante pas sur un JSON invalide et retombe sur les autres formats', () => {
    expect(termux.extractRememberCookies('[ {pas du json} ] TTFLmail=m; TTFLhash=h')).toEqual({ TTFLmail: 'm', TTFLhash: 'h' })
    expect(termux.extractRememberCookies('[]')).toEqual({})
  })
})

// ───────────────────────── Relevé de la nuit ─────────────────────────

describe('deckDeadline', () => {
  it('= minuit à Paris à la fin du jour quand aucun match ne commence avant (heure d’hiver)', () => {
    expect(deckDeadline('2026-12-09', ['2026-12-10T00:30:00Z']).toISOString()).toBe('2026-12-09T23:00:00.000Z')
  })
  it('tient compte de l’heure d’été (UTC+2)', () => {
    expect(deckDeadline('2026-06-10', ['2026-06-11T00:30:00Z']).toISOString()).toBe('2026-06-10T22:00:00.000Z')
  })
  it('= coup d’envoi du premier match joué avant minuit', () => {
    expect(deckDeadline('2026-11-22', ['2026-11-22T20:00:00Z', '2026-11-22T18:00:00Z']).toISOString()).toBe('2026-11-22T18:00:00.000Z')
  })
  it('sans match, ou avec une date illisible : minuit à la fin du jour', () => {
    expect(deckDeadline('2026-12-09').toISOString()).toBe('2026-12-09T23:00:00.000Z')
    expect(deckDeadline('2026-12-09', ['n’importe quoi']).toISOString()).toBe('2026-12-09T23:00:00.000Z')
  })
})

const NIGHT = new Date('2026-12-09T23:30:00Z') // 00 h 30 à Paris le 10/12 : le deck du 9/12 vient de fermer
const GAMES = { '2026-12-09': ['2026-12-10T00:30:00Z'] }

describe('nightTarget', () => {
  it('ne touche pas au réseau en plein jour : aucune fermeture n’est possible', async () => {
    const espn = fakeEspn(GAMES)
    const res = await nightTarget({ state: {}, now: MORNING, fetchImpl: espn.fetchImpl })
    expect(res.target).toBeNull()
    expect(espn.asked).toEqual([])
  })

  it('juste après minuit : la nuit du jour de deck précédent, avec sa fermeture gardée dans l’état', async () => {
    const espn = fakeEspn(GAMES)
    const res = await nightTarget({ state: {}, now: NIGHT, fetchImpl: espn.fetchImpl })
    expect(res.target).toEqual({ day: '2026-12-09', deadline: '2026-12-09T23:00:00.000Z', attempts: 0 })
    expect(res.deadlines).toEqual({ '2026-12-09': '2026-12-09T23:00:00.000Z' })
    // la fermeture connue n'est pas redemandée à ESPN
    const again = await nightTarget({ state: { deadlines: res.deadlines }, now: new Date('2026-12-10T00:00:00Z'), fetchImpl: espn.fetchImpl })
    expect(again.target).toMatchObject({ day: '2026-12-09' })
    expect(espn.asked).toEqual(['20261209'])
  })

  it('avant la fermeture : pas de relevé ; si elle est proche, attendre jusqu’à 3 min après', async () => {
    const at = (iso: string, force = false) => nightTarget({ state: {}, now: new Date(iso), fetchImpl: fakeEspn(GAMES).fetchImpl, force })
    const wait = { day: '2026-12-09', deadline: '2026-12-09T23:00:00.000Z', until: '2026-12-09T23:03:00.000Z' }
    expect(await at('2026-12-09T22:30:00Z')).toMatchObject({ target: null, wait }) // 23 h 30 à Paris
    expect(await at('2026-12-09T23:01:00Z')).toMatchObject({ target: null, wait }) // fermé depuis 1 min : encore 2 min
    expect((await at('2026-12-09T23:03:00Z')).target).toMatchObject({ day: '2026-12-09' })
    expect((await at('2026-12-09T23:01:00Z', true)).target).toMatchObject({ day: '2026-12-09' }) // lancement forcé : tout de suite
    const far = await at('2026-12-09T20:00:00Z') // 21 h : plus de 90 min avant
    expect(far.target).toBeNull()
    expect(far.wait).toBeUndefined()
  })

  it('deck fermé avant minuit : TTFL ne montre les picks qu’à minuit, le relevé part à 00:03', async () => {
    const sunday = { '2026-12-13': ['2026-12-13T18:00:00Z', '2026-12-14T00:30:00Z'] } // 19 h à Paris
    const espn = fakeEspn(sunday)
    const at = (now: string) => nightTarget({ state: {}, now: new Date(now), fetchImpl: espn.fetchImpl })
    expect((await at('2026-12-13T18:20:00Z')).target).toBeNull() // 19 h 20 : deck fermé, picks encore cachés
    expect((await at('2026-12-13T22:00:00Z')).wait).toMatchObject({ day: '2026-12-13', until: '2026-12-13T23:03:00.000Z' }) // 23 h : attend
    expect((await at('2026-12-13T23:05:00Z')).target).toMatchObject({ day: '2026-12-13' }) // 00 h 05
    // lancé à la main après la fermeture : relève tout de suite
    const forced = await nightTarget({ state: {}, now: new Date('2026-12-13T18:20:00Z'), fetchImpl: espn.fetchImpl, force: true })
    expect(forced.target).toMatchObject({ day: '2026-12-13' })
  })

  it('s’arrête quand c’est fait, après 24 essais, ou 8 h après la fermeture, sauf lancement forcé', async () => {
    const deadlines = { '2026-12-09': '2026-12-09T23:00:00.000Z' }
    const espn = fakeEspn(GAMES)
    const target = (state: object, now = NIGHT, force = false) => nightTarget({ state: { deadlines, ...state }, now, fetchImpl: espn.fetchImpl, force }).then((r: { target: unknown }) => r.target)
    expect(await target({ night: { day: '2026-12-09', attempts: 1, finished: true } })).toBeNull()
    expect(await target({ night: { day: '2026-12-09', attempts: 24, finished: false } })).toBeNull()
    expect(await target({ night: { day: '2026-12-09', attempts: 2, finished: false } })).toMatchObject({ attempts: 2 })
    expect(await target({}, new Date('2026-12-10T07:30:00Z'))).toBeNull() // 8 h 30 après la fermeture
    expect(await target({ night: { day: '2026-12-09', attempts: 1, finished: true } }, NIGHT, true)).toMatchObject({ day: '2026-12-09' })
  })

  it('un nouveau jour de deck repart de zéro', async () => {
    const res = await nightTarget({
      state: { night: { day: '2026-12-08', attempts: 4, finished: true } },
      now: NIGHT,
      fetchImpl: fakeEspn(GAMES).fetchImpl,
    })
    expect(res.target).toMatchObject({ day: '2026-12-09', attempts: 0 })
  })

  it('un jour sans match n’a pas de nuit à relever', async () => {
    const res = await nightTarget({ state: {}, now: NIGHT, fetchImpl: fakeEspn({}).fetchImpl })
    expect(res.target).toBeNull()
    expect(res.deadlines).toEqual({ '2026-12-09': 'none' })
  })

  it('ESPN injoignable : on suppose minuit, sans retenir cette supposition', async () => {
    const res = await nightTarget({ state: {}, now: NIGHT, fetchImpl: fakeEspn({}, { down: true }).fetchImpl })
    expect(res.target).toMatchObject({ day: '2026-12-09' })
    expect(res.deadlines).toEqual({})
  })
})

describe('runOnce : relevé de la nuit', () => {
  const run = (net: ReturnType<typeof fakeNetwork>, extra: Record<string, unknown> = {}) => {
    const n = notifier()
    const result = runOnce({ config: config(), parsers, fetchImpl: net.fetchImpl, notify: n.notify, now: NIGHT, sleep: instant, pause: 0, ...extra })
    return result.then((r: Awaited<typeof result>) => ({ r, sent: n.sent }))
  }

  it('relève juste après la fermeture, compte les picks de la nuit et le dit sans bruit', async () => {
    const net = fakeNetwork({ tonight: '2026-12-09' })
    const { r, sent } = await run(net)
    expect(r).toMatchObject({ ran: true, ok: true })
    expect(r.state.night).toMatchObject({ day: '2026-12-09', attempts: 1, finished: true, found: 3 })
    expect(r.state.lastOk).toBeUndefined() // le relevé du matin reste à faire
    expect(sent).toEqual([{ title: 'Relevé de la nuit ✔', content: '3 picks de la nuit du 9 déc. reçus. L’onglet Scores est à jour.', quiet: true }])
    // fini : un passage suivant ne lit plus TTFL
    const next = await run(net, { state: r.state, now: new Date('2026-12-10T00:00:00Z') })
    expect(next.r.ran).toBe(false)
    expect(next.sent).toHaveLength(0)
  })

  it('TTFL cache encore les picks : il réessaie en silence, puis le dit au dernier essai', async () => {
    const net = fakeNetwork({})
    let state: Record<string, unknown> = {}
    for (let attempt = 1; attempt <= 23; attempt++) {
      const { r, sent } = await run(net, { state })
      expect(r.state.night).toMatchObject({ attempts: attempt, finished: false, found: 0 })
      expect(sent).toHaveLength(0)
      state = r.state
    }
    const { r, sent } = await run(net, { state })
    expect(r.state.night).toMatchObject({ attempts: 24, finished: true, found: 0 })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ title: 'Relevé de la nuit', quiet: true })
    expect(sent[0].content).toContain('TTFL n’affiche pas les picks de la nuit du 9 déc.')
    expect((await run(net, { state: r.state })).r.ran).toBe(false)
  })

  it('reprend où il en était si TTFL montre les picks plus tard (au coup d’envoi, par exemple)', async () => {
    const hidden = fakeNetwork({})
    const first = await run(hidden)
    const shown = fakeNetwork({ tonight: '2026-12-09' })
    const second = await run(shown, { state: first.r.state, now: new Date('2026-12-10T00:20:00Z') })
    expect(second.r.state.night).toMatchObject({ attempts: 2, finished: true, found: 3 })
    expect(second.sent[0].title).toBe('Relevé de la nuit ✔')
  })

  it('un échec de nuit ne dérange personne avant le dernier essai', async () => {
    const net = fakeNetwork({ rememberOk: false })
    let state: Record<string, unknown> = {}
    for (let attempt = 1; attempt <= 23; attempt++) {
      const { r, sent } = await run(net, { state })
      expect(r).toMatchObject({ ran: true, ok: false })
      expect(r.state.night).toMatchObject({ attempts: attempt, finished: false })
      expect(r.state.attempts).toBeUndefined() // le compteur du relevé du matin n'est pas touché
      expect(sent).toHaveLength(0)
      state = r.state
    }
    const { sent } = await run(net, { state })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ title: 'Relevé de la nuit ✘', quiet: true })
    expect(sent[0].content).toContain('Session TTFL expirée')
  })

  it('ne fait rien la nuit quand elle est coupée dans la configuration', async () => {
    const net = fakeNetwork({ tonight: '2026-12-09' })
    const n = notifier()
    const r = await runOnce({ config: config({ night: false }), parsers, fetchImpl: net.fetchImpl, notify: n.notify, now: NIGHT, sleep: instant, pause: 0 })
    expect(r.ran).toBe(false)
    expect(net.espn.asked).toEqual([])
    expect(n.sent).toHaveLength(0)
  })

  it('le relevé du matin n’est pas gêné par celui de la nuit, et n’appelle pas ESPN', async () => {
    const net = fakeNetwork({})
    const { r, sent } = await run(net, { now: MORNING })
    expect(r.state.lastOk).toBe('2026-11-24')
    expect(r.state.night).toBeUndefined()
    expect(net.espn.asked).toEqual([])
    expect(sent[0].title).toBe('Relevé TTFL ✔')
  })

  it('un relevé forcé la nuit signale aussi les picks de la nuit dans sa notification', async () => {
    const net = fakeNetwork({ tonight: '2026-12-09' })
    const { r, sent } = await run(net, { force: true })
    expect(r.state.lastOk).toBe('2026-12-10')
    expect(r.state.night).toMatchObject({ finished: true, found: 3 })
    expect(sent).toHaveLength(1)
    expect(sent[0].title).toBe('Relevé TTFL ✔')
    expect(sent[0].content).toContain('3 picks de la nuit du 9 déc. reçus.')
  })

  it('garde seulement les dernières fermetures connues', async () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']
    const deadlines = Object.fromEntries(days.map((d) => [d, 'none']))
    const net = fakeNetwork({ tonight: '2026-12-09' })
    const { r } = await run(net, { state: { deadlines } })
    expect(Object.keys(r.state.deadlines)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-09'])
  })
})

describe('makeNotifier : priorité', () => {
  it('une notification de nuit est discrète (priorité basse), une erreur reste prioritaire', async () => {
    const calls: string[][] = []
    const exec = (_cmd: string, args: string[], cb: (e: null) => void) => {
      calls.push(args)
      cb(null)
    }
    const notify = makeNotifier(exec)
    await notify({ title: 't', content: 'c', quiet: true })
    await notify({ title: 't', content: 'c', bad: true, quiet: true })
    await notify({ title: 't', content: 'c' })
    expect(calls.map((a) => a[a.indexOf('--priority') + 1])).toEqual(['low', 'high', 'default'])
  })
})

describe('commande night', () => {
  it('active ou coupe le relevé de la nuit dans la configuration, et choisit la période de la tâche', async () => {
    const { mkdtempSync, readFileSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'ttfl-night-'))
    writeFileSync(join(dir, 'config.json'), JSON.stringify(config()))
    const quiet = console.log
    console.log = () => {}
    try {
      await main(['night', 'off'], dir)
      expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).night).toBe(false)
      await main(['night', 'on'], dir)
      expect(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).night).toBe(true)
    } finally {
      console.log = quiet
    }
    expect(jobPeriod({})).toBe(15 * 60_000) // les installations existantes passent aux classements par défaut
    expect(jobPeriod({ night: false })).toBe(15 * 60_000)
    expect(jobPeriod({ night: true, rankings: false })).toBe(30 * 60_000)
    expect(jobPeriod({ night: false, rankings: false })).toBe(3 * 3_600_000)
  })
})

describe('cmdRun : attente de la fermeture du deck', () => {
  const setup = async (state: object) => {
    const { copyFileSync, mkdtempSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'ttfl-wait-'))
    writeFileSync(join(dir, 'config.json'), JSON.stringify(config({ night: true, rankings: false })))
    writeFileSync(join(dir, 'state.json'), JSON.stringify(state))
    copyFileSync(join(__dirname, '..', 'public', 'ttfl-releve.user.js'), join(dir, 'ttfl-releve.user.js'))
    let t = new Date('2026-12-09T22:30:00Z').getTime() // 23 h 30 à Paris, fermeture à minuit
    const sleeps: number[] = []
    const wakes: boolean[] = []
    const io = {
      clock: () => new Date(t),
      sleep: async (ms: number) => {
        sleeps.push(ms)
        t += ms
      },
      wake: async (on: boolean) => void wakes.push(on),
    }
    const readState = async () => JSON.parse((await import('node:fs')).readFileSync(join(dir, 'state.json'), 'utf8'))
    return { dir, io, sleeps, wakes, readState }
  }
  const quietly = async <T>(fn: () => Promise<T>) => {
    const quiet = console.log
    console.log = () => {}
    try {
      return await fn()
    } finally {
      console.log = quiet
    }
  }

  it('attend, téléphone éveillé, jusqu’à 3 min après la fermeture, puis relève', async () => {
    const { dir, io, sleeps, wakes, readState } = await setup({ lastOk: '2026-12-09' })
    const net = fakeNetwork({ tonight: '2026-12-09' })
    const n = notifier()
    const code = await quietly(() => termux.cmdRun(dir, { ...io, fetchImpl: net.fetchImpl, notify: n.notify, pause: 0 }))
    expect(code).toBe(0)
    expect(sleeps).toEqual([33 * 60_000])
    expect(wakes).toEqual([true, false])
    const state = await readState()
    expect(state.night).toMatchObject({ day: '2026-12-09', attempts: 1, finished: true, found: 3 })
    expect(state.waiting).toBeUndefined()
    expect(n.sent.map((x) => x.title)).toEqual(['Relevé de la nuit ✔'])
  })

  it('si TTFL ne montre encore rien, deuxième essai 7 min plus tard', async () => {
    const { dir, io, sleeps, readState } = await setup({ lastOk: '2026-12-09' })
    const net = fakeNetwork()
    await quietly(() => termux.cmdRun(dir, { ...io, fetchImpl: net.fetchImpl, notify: notifier().notify, pause: 0 }))
    expect(sleeps).toEqual([33 * 60_000, 7 * 60_000])
    expect((await readState()).night).toMatchObject({ day: '2026-12-09', attempts: 2, finished: false, found: 0 })
  })

  it('un seul passage attend à la fois', async () => {
    const waiting = { day: '2026-12-09', until: '2026-12-09T23:03:00.000Z', pid: process.ppid }
    const { dir, io, sleeps, wakes, readState } = await setup({ lastOk: '2026-12-09', waiting })
    await quietly(() => termux.cmdRun(dir, { ...io, fetchImpl: fakeNetwork().fetchImpl, notify: notifier().notify, pause: 0 }))
    expect(sleeps).toEqual([])
    expect(wakes).toEqual([])
    expect((await readState()).waiting).toEqual(waiting)
  })
})

describe('pick de la nuit lu sur la page équipe', () => {
  it('parseLastPick : le joueur, sans les points ; rien tant que TTFL le cache', () => {
    expect(termux.parseLastPick(' Austin Reaves (0 pts) ')).toEqual({ player: 'Austin Reaves', x2: false })
    expect(termux.parseLastPick('Nikola Jokić (54 pts)')).toEqual({ player: 'Nikola Jokić', x2: false })
    expect(termux.parseLastPick('Karl-Anthony Towns (-3 pts)')).toEqual({ player: 'Karl-Anthony Towns', x2: false })
    expect(termux.parseLastPick('Nikola Jokić (0*2=0 pts)')).toEqual({ player: 'Nikola Jokić', x2: true })
    expect(termux.parseLastPick('Nikola Jokić (31*2=62 pts)')).toEqual({ player: 'Nikola Jokić', x2: true })
    expect(termux.parseLastPick(' (0 pts) ')).toBeNull()
    expect(termux.parseLastPick('')).toBeNull()
  })

  it('relevé de la nuit : les picks de la page équipe sont envoyés, datés du jour de deck', async () => {
    const net = fakeNetwork({ teamPage: TEAM_AFTER_DEADLINE })
    const n = notifier()
    const r = await runOnce({ config: config(), parsers, fetchImpl: net.fetchImpl, notify: n.notify, now: NIGHT, sleep: instant, pause: 0 })
    expect(r.state.night).toMatchObject({ day: '2026-12-09', finished: true, found: 3 })
    const sent = net.supa.calls[0].body.p_members.map((m) => [m.name, (m.picks as Array<{ date: string; player: string }>)[0]])
    expect(sent).toEqual([
      ['Alice', { date: '2026-12-09', player: 'Austin Reaves', score: null, x2: false }],
      ['Bob', { date: '2026-12-09', player: 'Stephen Curry', score: null, x2: true }],
      ['Carl', { date: '2026-12-09', player: 'Anthony Davis', score: null, x2: false }],
    ])
  })

  it('avant la fermeture (« (0 pts) ») ou hors relevé de la nuit : rien n’est ajouté', async () => {
    const before = fakeNetwork({ teamPage: TEAM_BEFORE_DEADLINE })
    const r = await runOnce({ config: config(), parsers, fetchImpl: before.fetchImpl, notify: notifier().notify, now: NIGHT, sleep: instant, pause: 0 })
    expect(r.state.night).toMatchObject({ found: 0, finished: false })
    const morning = fakeNetwork({ teamPage: TEAM_AFTER_DEADLINE })
    await runOnce({ config: config(), parsers, fetchImpl: morning.fetchImpl, notify: notifier().notify, now: MORNING, sleep: instant, pause: 0 })
    const dates = morning.supa.calls[0].body.p_members.flatMap((m) => (m.picks as Array<{ date: string }>).map((p) => p.date))
    expect(dates).not.toContain('2026-11-24')
    expect(dates.every((d) => d <= '2026-11-18')).toBe(true)
  })
})

describe('mise à jour automatique', () => {
  const PROGRAM = readFileSyncNode(join(__dirname, '..', 'public', 'releve-termux.mjs'), 'utf8')
  const READERS = readFileSyncNode(join(__dirname, '..', 'public', 'ttfl-releve.user.js'), 'utf8')
  const install = () => {
    const dir = mkdtempSyncNode(join(tmpdirNode(), 'ttfl-update-'))
    writeFileSyncNode(join(dir, 'releve-termux.mjs'), PROGRAM)
    writeFileSyncNode(join(dir, 'ttfl-releve.user.js'), READERS)
    return dir
  }
  const site = (program: string, readers = READERS, { down = false } = {}) => {
    const asked: string[] = []
    const fetchImpl = async (url: string) => {
      asked.push(new URL(url).pathname)
      if (down) throw new TypeError('fetch failed')
      const name = new URL(url).pathname.split('/').pop()
      return new Response(name === 'releve-termux.mjs' ? program : readers, { status: 200 })
    }
    return { fetchImpl, asked }
  }
  const newer = PROGRAM.replace(/export const VERSION = '[0-9.]+'/, "export const VERSION = '9.0.0'")
  const files = (dir: string) => readdirSyncNode(dir).sort()

  it('compare les versions', () => {
    expect(termux.newerVersion('1.10.0', '1.9.2')).toBe(true)
    expect(termux.newerVersion('1.4.0', '1.4.0')).toBe(false)
    expect(termux.newerVersion('1.3.9', '1.4.0')).toBe(false)
    expect(termux.newerVersion('2', '1.9.9')).toBe(true)
  })

  it('installe une version plus récente, programme et fonctions de lecture', async () => {
    const dir = install()
    const readers = READERS + '\n// nouvelle version\n'
    const r = await termux.selfUpdate({ dir, fetchImpl: site(newer, readers).fetchImpl })
    expect(r).toEqual({ updated: true, from: termux.VERSION, to: '9.0.0' })
    expect(readFileSyncNode(join(dir, 'releve-termux.mjs'), 'utf8')).toBe(newer)
    expect(readFileSyncNode(join(dir, 'ttfl-releve.user.js'), 'utf8')).toBe(readers)
    expect(files(dir)).toEqual(['releve-termux.mjs', 'ttfl-releve.user.js'])
  })

  it('déjà à jour : ne télécharge que le programme et ne touche à rien', async () => {
    const dir = install()
    const s = site(PROGRAM)
    expect(await termux.selfUpdate({ dir, fetchImpl: s.fetchImpl })).toEqual({ updated: false, reason: 'déjà à jour' })
    expect(s.asked).toEqual(['/ttfl-76ers/releve-termux.mjs'])
  })

  it('version cassée, fonctions de lecture cassées ou site injoignable : rien ne change', async () => {
    for (const [program, readers, opts] of [
      [newer.replace('export async function main(', 'export async function main(( {'), READERS, {}],
      [newer, 'ceci n’est pas du JavaScript (', {}],
      [newer, READERS, { down: true }],
    ] as const) {
      const dir = install()
      const r = await termux.selfUpdate({ dir, fetchImpl: site(program, readers, opts).fetchImpl })
      expect(r.updated).toBe(false)
      expect(readFileSyncNode(join(dir, 'releve-termux.mjs'), 'utf8')).toBe(PROGRAM)
      expect(readFileSyncNode(join(dir, 'ttfl-releve.user.js'), 'utf8')).toBe(READERS)
      expect(files(dir)).toEqual(['releve-termux.mjs', 'ttfl-releve.user.js'])
    }
  })

  it('cmdRun cherche une mise à jour au plus toutes les 6 h, sauf si elle est coupée, et remet la tâche planifiée en ordre', async () => {
    const dir = install()
    writeFileSyncNode(join(dir, 'config.json'), JSON.stringify(config({ night: false, rankings: false })))
    writeFileSyncNode(join(dir, 'state.json'), JSON.stringify({ lastOk: '2026-11-24', period: 3 * 3_600_000 }))
    let t = MORNING.getTime()
    const updates: number[] = []
    const reschedules: number[] = []
    const io = {
      clock: () => new Date(t),
      notify: notifier().notify,
      update: async () => (updates.push(t), { updated: false, reason: 'déjà à jour' }),
      reschedule: async () => (reschedules.push(t), { ok: true, period: 3 * 3_600_000 }),
    }
    const quiet = console.log
    console.log = () => {}
    try {
      await termux.cmdRun(dir, io)
      t += 3_600_000
      await termux.cmdRun(dir, io) // 1 h plus tard : pas de nouvelle recherche
      t += 6 * 3_600_000
      writeFileSyncNode(join(dir, 'config.json'), JSON.stringify(config({ night: true, rankings: false })))
      await termux.cmdRun(dir, io) // 7 h après la première : nouvelle recherche, et la période ne correspond plus
      writeFileSyncNode(join(dir, 'config.json'), JSON.stringify(config({ night: false, rankings: false, autoUpdate: false })))
      t += 7 * 3_600_000
      await termux.cmdRun(dir, io)
    } finally {
      console.log = quiet
    }
    expect(updates).toEqual([MORNING.getTime(), MORNING.getTime() + 7 * 3_600_000])
    expect(reschedules).toEqual([MORNING.getTime() + 7 * 3_600_000])
  })
})

describe('relevé de la nuit : équipe adverse', () => {
  const opponentPage = (picks: Array<[string, string]>) =>
    `<ul>${picks.map(([name, last], i) => `<li class="member-item ranking-item"><span class="rk-name"><a href="/?tpl=halloffame&amp;ttpl=${900 + i}"> ${name} </a></span><div class="rk-block rk-block--pick"><span class="rk-lastpick"> ${last} </span></div></li>`).join('')}</ul>`
  const confrontation: [Record<string, EspnGame[]>] = [{ '2026-12-09': [{ date: '2026-12-10T00:30:00Z', teams: ['DET', 'PHI'] }, { date: '2026-12-10T01:00:00Z', teams: ['BOS', 'ATL'] }] }]
  const run = (net: ReturnType<typeof fakeNetwork>, state = {}) => {
    const n = notifier()
    return runOnce({ config: config(), state, parsers, fetchImpl: net.fetchImpl, notify: n.notify, now: NIGHT, sleep: instant, pause: 0 }).then((r: { state: { night: object } }) => ({ r, sent: n.sent }))
  }

  it('lit la page de l’équipe adverse du soir et envoie ses picks', async () => {
    const net = fakeNetwork(
      { teamPage: TEAM_AFTER_DEADLINE, opponentPages: { '6451': opponentPage([['Adv1', 'Anthony Davis (0 pts)'], ['Adv2', 'Nikola Jokić (0*2=0 pts)']]) } },
      confrontation,
    )
    const { r, sent } = await run(net)
    expect(net.supa.opponentCalls).toEqual([
      {
        p_token: TOKEN,
        p_date: '2026-12-09',
        p_opponent: 'DPistonsFR',
        p_picks: [
          { name: 'Adv1', player: 'Anthony Davis', x2: false },
          { name: 'Adv2', player: 'Nikola Jokić', x2: true },
        ],
      },
    ])
    expect(r.state.night).toMatchObject({ finished: true, found: 3 })
    expect(sent[0].content).toContain('3 picks de la nuit du 9 déc. reçus, 2 pour DPistonsFR.')
  })

  it('page adverse encore cachée : la nuit n’est pas finie, un passage suivant réessaie', async () => {
    const net = fakeNetwork({ teamPage: TEAM_AFTER_DEADLINE, opponentPages: { '6451': opponentPage([['Adv1', '(0 pts)']]) } }, confrontation)
    const { r } = await run(net)
    expect(net.supa.opponentCalls).toEqual([])
    expect(r.state.night).toMatchObject({ finished: false, found: 3 })
  })

  it('base pas encore à jour (fonction absente) : la nuit de l’équipe est quand même finie', async () => {
    const net = fakeNetwork({ teamPage: TEAM_AFTER_DEADLINE, opponentPages: { '6451': opponentPage([['Adv1', 'Anthony Davis (0 pts)']]) } }, confrontation)
    const fallback = fakeSupabase({ opponentRpc: false })
    const fetchImpl = (url: string, init?: unknown) => (url.includes('sync_opponent_picks') ? fallback.fetchImpl(url, init as never) : net.fetchImpl(url, init as never))
    const n = notifier()
    const r = await runOnce({ config: config(), state: {}, parsers, fetchImpl, notify: n.notify, now: NIGHT, sleep: instant, pause: 0 })
    expect(fallback.opponentCalls).toHaveLength(1)
    expect(r.state.night).toMatchObject({ finished: true, found: 3 })
    expect(n.sent[0].content).toContain('3 picks de la nuit du 9 déc. reçus.')
  })

  it('sans confrontation ce soir-là : rien à lire de plus', async () => {
    const net = fakeNetwork({ teamPage: TEAM_AFTER_DEADLINE }, [{ '2026-12-09': [{ date: '2026-12-10T01:00:00Z', teams: ['BOS', 'ATL'] }] }])
    const { r } = await run(net)
    expect(net.supa.opponentCalls).toEqual([])
    expect(net.ttfl.requested.some((u) => u.includes('tpl=equipe'))).toBe(false)
    expect(r.state.night).toMatchObject({ finished: true, found: 3 })
  })

  it('les 30 comptes de franchise sont connus, avec des identifiants distincts', () => {
    const entries = Object.values(termux.FRANCHISES) as Array<[string, number]>
    expect(entries).toHaveLength(30)
    expect(new Set(entries.map((e) => e[1])).size).toBe(30)
  })
})

describe('rythme des essais', () => {
  it('un passage toutes les 15 min ne double pas les relevés de picks : 20 min au moins après un échec', () => {
    const state = { attempts: { day: '2026-11-24', n: 1 }, triedAt: new Date(MORNING.getTime() - 15 * 60_000).toISOString() }
    const gap = 20 * 60_000
    expect(shouldRun({ state, now: MORNING, gap }).run).toBe(false)
    expect(shouldRun({ state, now: new Date(MORNING.getTime() + 15 * 60_000), gap }).run).toBe(true)
    expect(shouldRun({ state, now: MORNING, gap, force: true }).run).toBe(true)
  })

  it('même règle la nuit, tant que TTFL cache les picks', async () => {
    const espn = fakeEspn({ '2026-12-09': ['2026-12-10T00:30:00Z'] })
    const night = { day: '2026-12-09', attempts: 2, finished: false, at: '2026-12-09T23:10:00.000Z' }
    const at = async (now: string) => (await nightTarget({ state: { night }, now: new Date(now), fetchImpl: espn.fetchImpl, gap: 20 * 60_000 })).target
    expect(await at('2026-12-09T23:20:00Z')).toBeNull()
    expect(await at('2026-12-09T23:35:00Z')).toMatchObject({ day: '2026-12-09', attempts: 2 })
  })
})

describe('classements', () => {
  type Row = { name: string; rank: number; points: number }
  const fr = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ')
  /** Page équipe : liste « Général » (place parmi tous les joueurs), puis liste du deck en cours (place dans l'équipe). */
  const teamPage = (members: Row[]) => {
    const li = (m: Row, attr: string, pos: number, points: number) =>
      `<li class="member-item ranking-item" ${attr}><div class="rk-left"><span class="rk-pos numeric">${pos}</span></div><div class="rk-block rk-block--main"><span class="rk-name"><a href="/?tpl=halloffame&amp;ttpl=1"> ${m.name} &nbsp;<span class="icon wb-star-outline"></span> </a></span><span class="rk-total numeric">${fr(points)} pts</span></div><div class="rk-block rk-block--pick"><span class="rk-lastpick"> (0 pts) </span><span class="rk-delta">+2</span></div></li>`
    return `<main><div id="ranking-global"><ul>${members.map((m) => li(m, `data-sort-name="${m.name.toLowerCase()}" data-sort-classement="${m.rank}"`, m.rank, m.points)).join('')}</ul></div>
      <div id="ranking-deck-current"><ul>${members.map((m, i) => li(m, '', i + 1, 40)).join('')}</ul></div></main>`
  }
  const franchisePage = (rows: Array<Row & { id: number }>) =>
    `<table><thead><tr><th>Pos.</th><th>Pts</th><th>Equipe</th><th>Nb. membres</th><th>Moy pts/jou.</th></tr></thead>
     <tfoot><tr><th>Pos.</th><th>Pts</th><th>Equipe</th><th>Nb. membres</th><th>Moy points/joueurs</th></tr></tfoot>
     <tbody>${rows.map((r) => `<tr><td>${r.rank}</td><td>${fr(r.points)}</td><td><a href="/?tpl=equipe&amp;id=${r.id}"><img src="x.jpg" alt="${r.name}"></a> <a href="/?tpl=equipe&amp;id=${r.id}">${r.name}</a></td><td>10</td><td>${(r.points / 10).toString().replace('.', ',')}</td></tr>`).join('')}</tbody></table>`

  const D = '2026-12-09'
  /** 7 h 15, 7 h 30… le lendemain de D (heure de Paris). */
  const paris = (hhmm: string, date = '2026-12-10') => new Date(`${date}T${hhmm}:00+01:00`)

  /** Faux monde : TTFL (avec `nights` nuits comptées), ESPN et la base. */
  function world({ rpc = 'ok', games = 'post' as string | 'none' | 'down' } = {}) {
    const w = { nights: 10, rpc, games, extra: 0, pages: [] as string[], sent: [] as Array<{ p_token: string; p_date: string; p_members: Row[]; p_franchises: Array<Row & { abbr?: string }> }>, broken: false }
    const fetchImpl = async (url: string, init: { headers: Record<string, string>; body?: string }) => {
      const u = new URL(url)
      if (u.host === 'site.api.espn.com') {
        if (w.games === 'down') throw new TypeError('fetch failed')
        const event = (state: string, more = {}) => ({ date: '2026-12-10T00:30:00Z', season: { type: 2 }, status: { type: { state, name: 'STATUS_X' } }, competitions: [{ type: { abbreviation: 'STD' } }], ...more })
        const events = {
          none: [],
          uncounted: [event('post', { season: { type: 1 } }), event('post', { competitions: [{ type: { abbreviation: 'ALLSTAR' } }] }), event('post', { status: { type: { state: 'post', name: 'STATUS_POSTPONED' } } })],
        }[w.games] ?? [event('post'), event(w.games)]
        return new Response(JSON.stringify({ events }), { status: 200 })
      }
      if (u.host.endsWith('supabase.co')) {
        if (w.rpc === 'missing') return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404 })
        w.sent.push(JSON.parse(init.body!))
        return new Response('{}', { status: 200 })
      }
      w.pages.push(u.pathname + u.search)
      const tpl = u.searchParams.get('tpl')
      if (w.broken) return new Response('<html>Maintenance</html>', { status: 200 })
      if (tpl === 'equipe') return new Response(teamPage([{ name: 'Alice', rank: 1200 - w.nights, points: 1700 + 30 * w.nights }, { name: 'Bob', rank: 2300, points: 1500 + 30 * w.nights }]), { status: 200 })
      if (tpl === 'classementFranchise')
        return new Response(
          franchisePage([
            { id: 4839, name: 'Celticsfr', rank: 1, points: 15000 + 300 * w.nights + w.extra },
            { id: 1060, name: '76ersFR', rank: 2, points: 14950 + 290 * w.nights + w.extra },
            { id: 999999, name: 'Compte inconnu', rank: 3, points: 14000 + 280 * w.nights },
          ]),
          { status: 200 },
        )
      return new Response('<html>Accueil</html>', { status: 200, headers: { 'Set-Cookie': 'PHPSESSID=S1; path=/' } })
    }
    const n = notifier()
    let state: Record<string, any> = {}
    const pass = async (now: Date, extra: Record<string, unknown> = {}) => {
      const r = await termux.runRankings({ config: config(), state, fetchImpl, notify: n.notify, now, sleep: instant, pause: 0, ...extra })
      state = r.state
      return r
    }
    return { w, pass, fetchImpl, notes: n.sent, get: () => state, set: (s: Record<string, any>) => void (state = s) }
  }
  /** Un état de départ sûr : les classements de la nuit précédente ont été relevés hier. */
  const known = (day = '2026-12-08', nights = 10) => ({
    rankings: { day, finished: true, ref: { day, points: { Celticsfr: 15000 + 300 * nights, '76ersFR': 14950 + 290 * nights, 'Compte inconnu': 14000 + 280 * nights } } },
  })

  it('lit la place générale et les points de chaque membre, une seule fois', () => {
    const doc = parseHTML(teamPage([{ name: 'Alice', rank: 244, points: 1955 }, { name: 'Bob', rank: 12345, points: 987 }])).document
    expect(termux.readMemberRankings(doc)).toEqual([
      { name: 'Alice', rank: 244, points: 1955 },
      { name: 'Bob', rank: 12345, points: 987 },
    ])
  })

  it('lit les comptes de franchise, avec leur sigle NBA, sans les lignes de titre', () => {
    const doc = parseHTML(franchisePage([{ id: 1060, name: '76ersFR', rank: 8, points: 17960 }, { id: 999999, name: 'Compte inconnu', rank: 9, points: 17955 }])).document
    expect(termux.readFranchiseRankings(doc)).toEqual([
      { name: '76ersFR', rank: 8, points: 17960, abbr: 'PHI' },
      { name: 'Compte inconnu', rank: 9, points: 17955 },
    ])
  })

  it('attend la mise à jour de TTFL passage après passage, l’envoie, vérifie une fois, puis s’arrête', async () => {
    const { w, pass, set, notes } = world()
    set(known())
    await pass(paris('07:45'))
    expect(w.pages).toEqual([]) // pas avant 8 h
    await pass(paris('08:00'))
    await pass(paris('08:15'))
    expect(w.sent).toHaveLength(0) // TTFL n'a pas encore compté la nuit
    w.nights = 11
    await pass(paris('08:30'))
    expect(w.sent).toHaveLength(1)
    expect(w.sent[0]).toMatchObject({ p_token: TOKEN, p_date: D })
    expect(w.sent[0].p_members[0]).toEqual({ name: 'Alice', rank: 1189, points: 2030 })
    expect(w.sent[0].p_franchises).toEqual([]) // nuit d'avant le classement de Ligue publié : rien à calculer
    await pass(paris('08:45'))
    expect(w.sent).toHaveLength(1) // rien n'a rebougé : vérifié, terminé
    const read = w.pages.length
    await pass(paris('09:00'))
    expect(w.pages).toHaveLength(read)
    expect(notes).toEqual([])
    // le lendemain, tout recommence
    await pass(paris('08:00', '2026-12-11'))
    expect(w.pages.length).toBeGreaterThan(read)
    expect(w.sent).toHaveLength(1)
  })

  it('un classement modifié juste après l’envoi est renvoyé, puis revérifié', async () => {
    const { w, pass, set, get } = world()
    set(known())
    w.nights = 11
    await pass(paris('08:30'))
    w.extra = 12
    await pass(paris('08:45'))
    expect(w.sent).toHaveLength(2)
    expect(get().rankings.finished).toBe(false)
    await pass(paris('09:00'))
    expect(w.sent).toHaveLength(2)
    expect(get().rankings.finished).toBe(true)
  })

  it('une correction de quelques points n’est pas prise pour la mise à jour du matin', async () => {
    const { w, pass, set } = world()
    set(known())
    w.extra = 12
    await pass(paris('08:00'))
    expect(w.sent).toHaveLength(0)
  })

  it('premier relevé : envoyé tout de suite, puis surveillé jusqu’à midi au cas où la mise à jour viendrait après', async () => {
    const { w, pass, get } = world()
    await pass(paris('08:00'))
    expect(w.sent).toHaveLength(1)
    await pass(paris('08:15'))
    expect(w.sent).toHaveLength(1)
    w.nights = 11
    await pass(paris('09:30'))
    expect(w.sent).toHaveLength(2)
    expect(get().rankings.finished).toBe(false)
    await pass(paris('12:00'))
    expect(get().rankings).toMatchObject({ finished: true, ref: { day: D } })
    expect(w.sent).toHaveLength(2)
  })

  it('premier relevé l’après-midi : une vérification suffit', async () => {
    const { w, pass, get } = world()
    await pass(paris('15:00'))
    await pass(paris('15:15'))
    expect(w.sent.map((s) => s.p_date)).toEqual([D, '2026-12-08']) // le jour, puis la veille reconstituée
    expect(get().rankings.finished).toBe(true)
  })

  it('téléphone éteint plusieurs jours : l’écart ne prouve pas que la dernière nuit est comptée, on surveille encore', async () => {
    const { w, pass, set, get } = world()
    set(known('2026-12-05', 7))
    await pass(paris('08:00'))
    expect(w.sent).toHaveLength(1)
    expect(get().rankings).toMatchObject({ finished: false, ref: { day: null } })
    w.nights = 11
    await pass(paris('09:00'))
    expect(w.sent).toHaveLength(2)
  })

  it('nouvelle saison : les totaux repartis de zéro ne bloquent pas le relevé', async () => {
    const { w, pass, set } = world()
    set(known('2026-12-08', 80))
    await pass(paris('08:00'))
    expect(w.sent).toHaveLength(1)
  })

  it('ne consulte pas TTFL tant que les matchs ne sont pas finis, ni le lendemain d’un jour sans match', async () => {
    const live = world({ games: 'in' })
    live.set(known())
    await live.pass(paris('08:00'))
    expect(live.w.pages).toEqual([])
    expect(live.get().rankings.finished).toBe(false)

    for (const games of ['none', 'uncounted']) {
      const off = world({ games })
      off.set(known())
      await off.pass(paris('08:00'))
      expect(off.w.pages).toEqual([])
      // les classements d'avant valent aussi pour cette nuit : le lendemain, la comparaison reste sûre
      expect(off.get().rankings).toMatchObject({ day: D, finished: true, ref: { day: D } })
    }
  })

  it('ESPN injoignable : TTFL est regardé quand même', async () => {
    const { w, pass, set } = world({ games: 'down' })
    set(known())
    w.nights = 11
    await pass(paris('08:30'))
    expect(w.sent).toHaveLength(1)
  })

  it('base pas encore à jour : prévient une fois, garde l’envoi et le retente sans relire TTFL', async () => {
    const { w, pass, set, notes, get } = world({ rpc: 'missing' })
    set(known())
    w.nights = 11
    await pass(paris('08:30'))
    const read = w.pages.length
    for (const t of ['08:45', '09:00', '09:15']) await pass(paris(t))
    expect(w.pages).toHaveLength(read)
    expect(notes).toHaveLength(1)
    expect(notes[0].content).toContain('schema.sql')
    w.rpc = 'ok'
    await pass(paris('09:30'))
    expect(w.sent).toHaveLength(1)
    await pass(paris('09:45'))
    expect(get().rankings.finished).toBe(true)
  })

  it('abandonne à 20 h avec un seul message, ou après 16 lectures impossibles', async () => {
    const late = world()
    late.set(known())
    await late.pass(paris('19:45'))
    const read = late.w.pages.length
    await late.pass(paris('20:00'))
    await late.pass(paris('20:15'))
    expect(late.w.pages).toHaveLength(read)
    expect(late.notes.map((n) => n.content)).toEqual(['TTFL n’a pas mis à jour les classements après la nuit du 9 déc.'])

    const broken = world()
    broken.set(known())
    broken.w.broken = true
    for (let i = 0; i < 24; i++) await broken.pass(new Date(paris('08:00').getTime() + i * 15 * 60_000))
    expect(broken.w.pages.filter((p) => p.includes('tpl=equipe'))).toHaveLength(16)
    expect(broken.notes).toHaveLength(1)
  })

  it('coupés dans la configuration : rien n’est lu ; relevé forcé : renvoyés même si c’est fait', async () => {
    const { w, pass, set } = world()
    set(known())
    w.nights = 11
    await pass(paris('08:30'), { config: config({ rankings: false }) })
    expect(w.pages).toEqual([])
    await pass(paris('08:30'))
    await pass(paris('08:45'))
    await pass(paris('10:00'), { force: true })
    expect(w.sent).toHaveLength(2)
  })

  it('ne met aucun secret dans le journal ni dans les notifications', async () => {
    const logs: string[] = []
    for (const rpc of ['ok', 'missing']) {
      const { w, pass, notes } = world({ rpc })
      await pass(paris('08:30'), { log: (m: string) => logs.push(m) })
      w.broken = true
      await pass(paris('08:45'), { log: (m: string) => logs.push(m) })
      expect(JSON.stringify(notes)).not.toMatch(/SECRET/)
    }
    expect(logs.length).toBeGreaterThan(2)
    expect(logs.join('\n')).not.toMatch(/SECRET/)
  })

  describe('Ligue des Franchises', () => {
    const { FRANCHISES, LIGUE_BASE } = termux
    const N = '2026-12-30'
    const morning = (hhmm: string, date = '2026-12-31') => paris(hhmm, date)
    const abbrs = Object.keys(FRANCHISES)

    /** 30 comptes à 400 points la nuit ; les 76ers : 450 affichés dont un bonus x2 sur 50 points. */
    function ligueWorld() {
      const w = { counted: 0, scores: true, down: [] as string[], noGames: [] as string[], games: [['SAC', 'PHI'], ['BOS', 'NY']], pages: 0, sent: [] as any[], roster: 0 }
      const shown = (a: string) => (a === 'PHI' ? 450 : 400)
      const fetchImpl = async (url: string, init: { body?: string }) => {
        const u = new URL(url)
        if (u.host === 'site.api.espn.com') {
          const d = u.searchParams.get('dates')!
          const events = w.noGames.includes(d) ? [] : w.games.map((g) => ({ season: { type: 2 }, status: { type: { state: 'post', name: 'STATUS_FINAL' } }, competitions: [{ competitors: g.map((abbreviation) => ({ team: { abbreviation } })) }] }))
          return new Response(JSON.stringify({ events }), { status: 200 })
        }
        if (u.host.endsWith('supabase.co')) {
          w.sent.push(JSON.parse(init.body!))
          return new Response('{}', { status: 200 })
        }
        const tpl = u.searchParams.get('tpl')
        if (tpl === 'classementFranchise')
          return new Response(franchisePage(abbrs.map((a, i) => ({ id: FRANCHISES[a][1], name: FRANCHISES[a][0], rank: i + 1, points: 20000 + w.counted * shown(a) + (a === 'PHI' ? w.roster : 0) }))), { status: 200 })
        if (tpl === 'equipe') {
          w.pages++
          const a = abbrs.find((x) => String(FRANCHISES[x][1]) === u.searchParams.get('id'))!
          if (w.down.includes(a)) return new Response('<html>Maintenance</html>', { status: 200 })
          const last = !w.scores ? ['(0 pts)', '(0*2=0 pts)'] : a === 'PHI' ? ['Nikola Jokić (50*2=100 pts)', 'Tyrese Maxey (350 pts)'] : ['X (410 pts)', 'Y (-10 pts)']
          const li = (n: string, t: string) => `<li class="member-item" data-sort-classement="5"><span class="rk-name"><a href="#">${n}</a></span><span class="rk-total">1 900 pts</span><span class="rk-lastpick">${t}</span></li>`
          return new Response(`<div id="ranking-global">${li('Alice', last[0])}${li('Bob', last[1])}</div><div id="ranking-deck-current">${li('Alice', last[0])}</div>`, { status: 200 })
        }
        return new Response('<html>Accueil</html>', { status: 200 })
      }
      const n = notifier()
      let state: Record<string, any> = { rankings: { day: '2026-12-29', finished: true, ref: { day: '2026-12-29', points: Object.fromEntries(abbrs.map((a) => [FRANCHISES[a][0], 20000])) } } }
      const pass = async (now: Date) => {
        const r = await termux.runRankings({ config: config(), state, fetchImpl, notify: n.notify, now, sleep: instant, pause: 0 })
        state = JSON.parse(JSON.stringify(r.state)) // comme dans state.json
      }
      const gain = (abbr: string, i = w.sent.length - 1) => w.sent[i].p_franchises.find((f: any) => f.abbr === abbr).points - LIGUE_BASE.points[abbr]
      return { w, pass, gain, notes: n.sent, get: () => state }
    }

    it('lit les points des derniers picks, avec et sans bonus', () => {
      const li = (n: string, t: string) => `<li class="member-item"><span class="rk-name"><a>${n}</a></span><span class="rk-lastpick">${t}</span></li>`
      const doc = parseHTML(`<ul>${li('A', 'Nikola Jokić (31*2=62 pts)')}${li('B', 'X (-3 pts)')}${li('B', 'X (-3 pts)')}${li('C', '')}</ul>`).document
      expect(termux.lastPickPoints(doc)).toEqual({ shown: 59, base: 28 })
    })

    it('le gain du compte fait foi, sauf si un membre est arrivé ou parti', () => {
      expect(termux.ligueScore({ shown: 450, base: 400 })).toBe(400)
      expect(termux.ligueScore({ shown: 450, base: 400 }, 410)).toBe(360) // un membre sans pick, dont TTFL montre encore l'ancien
      expect(termux.ligueScore({ shown: 450, base: 400 }, 2700)).toBe(400)
    })

    it('reproduit les confrontations du pick 66 : 100 points au vainqueur, 50 chacun à égalité', () => {
      expect(termux.ligueNight({ SAC: 499, PHI: 522, TOR: 92, A: 300, B: 300 }, [['SAC', 'PHI'], ['A', 'B']])).toEqual({ SAC: 499, PHI: 622, TOR: 92, A: 350, B: 350 })
    })

    it('ajoute la nuit au classement publié, une seule fois, sans relire les 30 pages ensuite', async () => {
      const { w, pass, gain, get } = ligueWorld()
      await pass(morning('08:00'))
      expect(w.sent).toHaveLength(0)
      expect(w.pages).toBe(1) // TTFL pas à jour : seulement notre page
      w.counted = 1
      await pass(morning('08:15'))
      expect(w.sent).toHaveLength(1)
      expect(w.sent[0].p_date).toBe(N)
      expect(w.sent[0].p_members).toHaveLength(2)
      expect(w.sent[0].p_franchises).toHaveLength(30)
      expect([gain('PHI'), gain('SAC')]).toEqual([450, 450]) // 400 partout sans les x2 : égalité
      expect([gain('BOS'), gain('LAL')]).toEqual([450, 400])
      const read = w.pages
      await pass(morning('08:30'))
      expect(w.sent).toHaveLength(1)
      expect(w.pages).toBe(read + 1)
      expect(get().rankings.finished).toBe(true)
    })

    it('les nuits s’additionnent, un jour sans match ne compte pas', async () => {
      const { w, pass, gain } = ligueWorld()
      w.noGames = ['20261231']
      w.counted = 1
      await pass(morning('08:15'))
      await pass(morning('08:30'))
      await pass(morning('08:15', '2027-01-01'))
      w.counted = 2
      await pass(morning('08:15', '2027-01-02'))
      expect(w.sent).toHaveLength(2)
      expect([gain('LAL'), gain('PHI')]).toEqual([800, 900])
    })

    it('page illisible : les membres partent quand même, la Ligue est retentée au passage suivant', async () => {
      const { w, pass, gain, get } = ligueWorld()
      w.counted = 1
      w.down = ['UTAH']
      await pass(morning('08:15'))
      expect(w.sent[0].p_members).toHaveLength(2)
      expect(w.sent[0].p_franchises).toEqual([])
      w.down = []
      await pass(morning('08:30'))
      expect(w.sent).toHaveLength(2)
      expect(gain('LAL')).toBe(400)
      expect(get().rankings.finished).toBe(true)
    })

    it('scores jamais affichés : huit essais, puis on s’arrête sans classement faux', async () => {
      const { w, pass, get } = ligueWorld()
      w.counted = 1
      w.scores = false
      for (let i = 0; i < 12; i++) await pass(new Date(morning('08:15').getTime() + i * 15 * 60_000))
      expect(w.sent.every((s) => s.p_franchises.length === 0)).toBe(true)
      expect(get().rankings.finished).toBe(true)
      expect(w.pages).toBeLessThanOrEqual(9 * 31)
    })

    it('une relecture ratée n’efface pas le classement déjà calculé', async () => {
      const { w, pass, gain } = ligueWorld()
      w.counted = 1
      await pass(morning('08:15'))
      w.roster = 3 // TTFL corrige un score
      w.down = ['UTAH']
      await pass(morning('08:30'))
      expect(w.sent).toHaveLength(2)
      expect(gain('PHI')).toBe(450)
    })

    it('nuit manquée : prévient une fois et n’envoie plus de classement de Ligue, les membres continuent', async () => {
      const { w, pass, notes } = ligueWorld()
      w.counted = 2
      for (const d of ['2027-01-01', '2027-01-02']) {
        await pass(morning('12:15', d))
        await pass(morning('12:30', d))
        w.counted++
      }
      expect(w.sent.length).toBeGreaterThanOrEqual(2)
      expect(w.sent.every((s) => s.p_members.length === 2 && s.p_franchises.length === 0)).toBe(true)
      expect(notes.filter((n) => n.title === 'Ligue des Franchises')).toHaveLength(1)
    })
  })

  it('reconstitue la veille avec les évolutions de TTFL', () => {
    const li = (n: string, rank: number, total: string, last: string, delta: string) =>
      `<li class="member-item" data-sort-classement="${rank}"><span class="rk-name"><a href="#">${n}</a></span><span class="rk-total">${total} pts</span><span class="rk-lastpick">${last}</span>${delta}</li>`
    const d = (t: string) => `<span class="rk-delta">${t}</span>`
    const page = (extra = '') =>
      parseHTML(`<div id="ranking-global">${li('A', 2, '2 846', 'X (68*2=136 pts)', d('+25'))}${li('B', 164, '2 665', 'Y (11 pts)', d('-71'))}${li('C', 900, '2 000', 'Z (40 pts)', d('='))}${extra}</div><div id="ranking-month">${li('A', 1, '9', '', '')}</div>`).document
    expect(termux.readPreviousMembers(page())).toEqual([
      { name: 'A', rank: 27, points: 2710 },
      { name: 'B', rank: 93, points: 2654 },
      { name: 'C', rank: 900, points: 1960 },
    ])
    expect(termux.readPreviousMembers(page(li('D', 5, '1', '', '')))).toEqual([]) // évolution absente : rien d'inventé
    expect(termux.lastPickPoints(page())).toEqual({ shown: 187, base: 119 })
  })

  it('premier jour : la veille est envoyée une seule fois, même si le relevé du jour était déjà fini', async () => {
    const { w, pass, set, get } = world()
    const today = known(D, 10).rankings // relevé fini avec une version d'avant
    set({ rankings: { ...today, over: true } })
    await pass(paris('12:45'))
    const eve = w.sent.filter((s) => s.p_date === '2026-12-08')
    expect(eve).toHaveLength(1)
    expect(eve[0].p_members[0]).toMatchObject({ name: 'Alice', rank: 1192 })
    expect(get().rankings).toMatchObject({ seeded: true })
    await pass(paris('13:00'))
    const n = w.pages.length
    await pass(paris('13:15'))
    expect(w.pages).toHaveLength(n)
    expect(w.sent.filter((s) => s.p_date === '2026-12-08')).toHaveLength(1)
  })

  it('relevé fait la veille : rien à reconstituer', async () => {
    const { w, pass, set } = world()
    set(known())
    w.nights = 11
    await pass(paris('08:30'))
    await pass(paris('08:45'))
    expect(w.sent.map((s) => s.p_date)).toEqual([D])
  })

  it('la tâche planifiée relève aussi les classements', async () => {
    const dir = mkdtempSyncNode(join(tmpdirNode(), 'ttfl-rank-'))
    writeFileSyncNode(join(dir, 'ttfl-releve.user.js'), readFileSyncNode(join(__dirname, '..', 'public', 'ttfl-releve.user.js'), 'utf8'))
    writeFileSyncNode(join(dir, 'config.json'), JSON.stringify(config({ night: false, autoUpdate: false })))
    writeFileSyncNode(join(dir, 'state.json'), JSON.stringify({ lastOk: '2026-12-10', ...known() }))
    const inner = world()
    inner.w.nights = 11
    const quiet = console.log
    console.log = () => {}
    try {
      const n = notifier()
      await termux.cmdRun(dir, { clock: () => paris('09:00'), notify: n.notify, sleep: instant, pause: 0, fetchImpl: inner.fetchImpl })
    } finally {
      console.log = quiet
    }
    const state = JSON.parse(readFileSyncNode(join(dir, 'state.json'), 'utf8'))
    expect(state.rankings).toMatchObject({ day: D, ref: { day: D } })
    expect(inner.w.sent).toHaveLength(1)
  })

  describe('le matin, téléphone éveillé', () => {
    /** Lance cmdRun avec une horloge qui n'avance que pendant les attentes ; `counts` : quand TTFL compte la nuit. */
    async function morningRun(start: string, counts: string, { eve = false, more = {}, conf = {}, force = false }: { eve?: boolean; more?: Record<string, unknown>; conf?: Record<string, unknown>; force?: boolean } = {}) {
      const dir = mkdtempSyncNode(join(tmpdirNode(), 'ttfl-matin-'))
      writeFileSyncNode(join(dir, 'ttfl-releve.user.js'), readFileSyncNode(join(__dirname, '..', 'public', 'ttfl-releve.user.js'), 'utf8'))
      writeFileSyncNode(join(dir, 'config.json'), JSON.stringify(config({ night: false, autoUpdate: false, ...conf })))
      const state = { lastOk: eve ? D : '2026-12-10', ...known(), ...more }
      writeFileSyncNode(join(dir, 'state.json'), JSON.stringify(state))
      const inner = world()
      let now = paris(start, eve ? D : undefined).getTime()
      const reads: string[] = []
      const sentAt: string[] = []
      const awake: boolean[] = []
      const hhmm = () => new Date(now + 3_600_000).toISOString().slice(11, 16)
      const fetchImpl = async (url: string, init: any) => {
        inner.w.nights = now >= paris(counts).getTime() ? 11 : 10
        if (url.includes('classementFranchise')) reads.push(hhmm())
        if (url.includes('sync_rankings')) sentAt.push(hhmm())
        return inner.fetchImpl(url, init)
      }
      const quiet = console.log
      console.log = () => {}
      try {
        await termux.cmdRun(dir, { clock: () => new Date(now), sleep: async (ms: number) => void (now += ms), notify: notifier().notify, wake: async (on: boolean) => void awake.push(on), fetchImpl, pause: 0, force })
      } finally {
        console.log = quiet
      }
      return { reads, sentAt, awake, end: hhmm(), state: JSON.parse(readFileSyncNode(join(dir, 'state.json'), 'utf8')) }
    }

    it('Android ne lance plus rien après minuit : le passage du soir veille jusqu’aux classements', async () => {
      const r = await morningRun('23:30', '07:00', { eve: true, conf: { night: true } })
      expect(r.reads).toEqual(['08:00', '08:15'])
      expect(r.sentAt).toEqual(['08:00'])
      expect(r.awake).toEqual([true, false]) // jamais rendormi entre le relevé de 00:03 et 8 h
      expect(r.state.rankings.finished).toBe(true)
      expect(r.state.waiting).toBeUndefined()
      expect(r.state.morning).toBeUndefined()
    })

    it('un seul passage dans la nuit suffit : essais à 8 h, 8 h 15, 8 h 30…, envoi dès que TTFL a compté la nuit', async () => {
      for (const start of ['00:40', '03:18', '05:50']) {
        const r = await morningRun(start, '08:20')
        expect(r.reads).toEqual(['08:00', '08:15', '08:30', '08:45'])
        expect(r.sentAt).toEqual(['08:30'])
        expect(r.awake).toEqual([true, false])
      }
    })

    it('TTFL en retard : continue après 9 h, puis rend la main à midi', async () => {
      expect((await morningRun('08:07', '09:40')).sentAt).toEqual(['09:45'])
      const never = await morningRun('08:07', '23:00')
      expect(never.sentAt).toEqual([])
      expect(never.end).toBe('12:00')
      expect(never.awake).toEqual([true, false])
    })

    it('un seul passage veille à la fois', async () => {
      const at = paris('08:00').toISOString()
      const busy = await morningRun('08:07', '08:00', { more: { morning: { pid: process.ppid, at } } })
      expect(busy.reads).toEqual([])
      expect(busy.awake).toEqual([])
      // 00:05 : le passage du soir est encore sur le relevé de la nuit, c'est lui qui veillera
      const night = await morningRun('00:05', '08:00', { more: { waiting: { day: D, until: paris('00:03').toISOString(), pid: process.ppid } } })
      expect(night.awake).toEqual([])
    })

    it('un passage arrêté par Android est remplacé, même si son numéro a été repris', async () => {
      const at = paris('08:00').toISOString()
      expect((await morningRun('08:07', '08:00', { more: { morning: { pid: 2 ** 22 + 1, at } } })).sentAt).toEqual(['08:07'])
      const old = paris('07:30').toISOString()
      expect((await morningRun('08:07', '08:00', { more: { morning: { pid: process.ppid, at: old } } })).sentAt).toEqual(['08:07'])
      const waiting = { day: D, until: paris('00:03').toISOString(), pid: process.ppid }
      expect((await morningRun('01:00', '07:00', { more: { waiting } })).sentAt).toEqual(['08:00'])
    })

    it('ni après une soirée sans match, ni classements coupés, ni relevé forcé, ni l’après-midi : pas d’attente', async () => {
      expect((await morningRun('00:40', '08:00', { more: { deadlines: { [D]: 'none' } } })).awake).toEqual([])
      expect((await morningRun('08:07', '08:00', { conf: { rankings: false } })).awake).toEqual([])
      expect((await morningRun('08:07', '23:00', { force: true })).awake).toEqual([])
      expect((await morningRun('12:07', '23:00')).awake).toEqual([])
    })
  })
})
