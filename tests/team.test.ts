import { describe, expect, it } from 'vitest'
import {
  buildMembers,
  describeWhen,
  friendlyError,
  inviteUrl,
  isMissingFunction,
  isMissingTable,
  isUnknownCode,
  parseRoute,
  readInvite,
  TABS,
} from '../src/lib/team'

describe('parseRoute', () => {
  it('lit les onglets', () => {
    expect(parseRoute('#/dispos')).toEqual({ tab: 'dispos' })
    expect(parseRoute('#/scores')).toEqual({ tab: 'scores' })
    expect(parseRoute('#/classement')).toEqual({ tab: 'classement' })
  })
  it('retombe sur Disponibles pour une adresse inconnue ou vide', () => {
    expect(parseRoute('')).toEqual({ tab: 'dispos' })
    expect(parseRoute('#/nimporte')).toEqual({ tab: 'dispos' })
  })
  it('ouvre les réglages, qui ne sont pas dans le menu', () => {
    expect(parseRoute('#/reglages')).toEqual({ tab: 'reglages' })
    expect(TABS.map((t) => t.id)).toEqual(['dispos', 'scores', 'classement'])
  })
  it('les anciennes pages Importer, Équipe et Installer ramènent à Disponibles', () => {
    for (const old of ['import', 'equipe', 'installer']) expect(parseRoute(`#/${old}`)).toEqual({ tab: 'dispos' })
  })
  it('lit le code d’un lien d’équipe', () => {
    expect(parseRoute('#/join/abcd2345')).toEqual({ tab: 'dispos', joinCode: 'ABCD2345' })
    expect(parseRoute('#/join/ABCD2345/')).toEqual({ tab: 'dispos', joinCode: 'ABCD2345' })
    expect(parseRoute('#/join/')).toEqual({ tab: 'dispos' })
    expect(parseRoute('#/join/../../x')).toEqual({ tab: 'dispos' })
  })
})

describe('inviteUrl / readInvite', () => {
  it('remplace l’éventuel # courant par le lien d’invitation', () => {
    expect(inviteUrl('https://x.github.io/ttfl-76ers/#/equipe', 'ABCD2345')).toBe('https://x.github.io/ttfl-76ers/#/join/ABCD2345')
    expect(inviteUrl('https://x.github.io/ttfl-76ers/', 'ABCD2345')).toBe('https://x.github.io/ttfl-76ers/#/join/ABCD2345')
  })
  it('retrouve le code dans un lien collé, même au milieu d’un message', () => {
    expect(readInvite('https://x.github.io/ttfl-76ers/#/join/ABCD2345')).toBe('ABCD2345')
    expect(readInvite('  Rejoins l’équipe : https://x.github.io/ttfl-76ers/#/join/abcd2345 à ce soir ')).toBe('ABCD2345')
  })
  it('accepte un code tapé à la main, avec ou sans tiret', () => {
    expect(readInvite(' abcd-2345 ')).toBe('ABCD2345')
    expect(readInvite('ABCD 2345')).toBe('ABCD2345')
  })
  it('ne prend pas un code incomplet, un autre lien ou une phrase pour un code', () => {
    expect(readInvite('ABCD234')).toBeUndefined()
    expect(readInvite('https://abc')).toBeUndefined()
    expect(readInvite('https://x.github.io/ttfl-76ers/')).toBeUndefined()
    expect(readInvite('https://x.github.io/ttfl-76ers/#/join/ABCD')).toBeUndefined()
    expect(readInvite('coucou les amis')).toBeUndefined()
    expect(readInvite('')).toBeUndefined()
  })
})

describe('buildMembers', () => {
  const members = [
    { id: 'm2', name: 'Zoé', user_id: 'u2' },
    { id: 'm1', name: 'Alice', user_id: 'u1' },
    { id: 'm3', name: 'Knicko', user_id: null },
  ]
  const picks = [
    { member_id: 'm1', date: '2026-11-10', player: 'A', updated_at: '2026-11-11T10:00:00Z' },
    { member_id: 'm1', date: '2026-11-12', player: 'B', updated_at: '2026-11-13T09:00:00Z' },
    { member_id: 'm3', date: '2026-11-01', player: 'C' },
  ]

  it('range les picks du plus récent au plus ancien et marque qui est moi', () => {
    const r = buildMembers(members, picks, 'm1')
    expect(r.map((m) => m.name)).toEqual(['Alice', 'Knicko', 'Zoé']) // moi d'abord, puis ordre alphabétique
    const alice = r[0]
    expect(alice.me).toBe(true)
    expect(alice.picks).toEqual([
      { date: '2026-11-12', player: 'B' },
      { date: '2026-11-10', player: 'A' },
    ])
    expect(alice.updatedAt).toBe('2026-11-13T09:00:00Z')
  })

  it('distingue les membres inscrits de ceux ajoutés par un coéquipier', () => {
    const r = buildMembers(members, picks, 'm1')
    expect(r.find((m) => m.name === 'Knicko')).toMatchObject({ claimed: false, me: false })
    expect(r.find((m) => m.name === 'Zoé')).toMatchObject({ claimed: true, picks: [] })
  })
})

describe('friendlyError', () => {
  it('traduit les erreurs réseau et de configuration', () => {
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/Pas de connexion/)
    expect(friendlyError({ message: 'Anonymous sign-ins are disabled' })).toMatch(/connexions anonymes/)
    expect(friendlyError(new Error('Invalid API key'))).toMatch(/clé Supabase/)
  })
  it('explique une réponse trop lente', () => {
    expect(friendlyError(new DOMException('signal timed out', 'TimeoutError'))).toMatch(/trop lente/) // Chrome
    expect(friendlyError(new DOMException('The operation timed out.', 'TimeoutError'))).toMatch(/trop lente/) // Safari, Firefox
  })
  it('garde les messages du serveur, déjà en français', () => {
    expect(friendlyError({ message: "Code d'invitation inconnu", code: 'P0002' })).toBe("Code d'invitation inconnu")
  })
})

describe('isUnknownCode', () => {
  it('reconnaît un code d’équipe inconnu, pas une panne', () => {
    expect(isUnknownCode({ code: 'P0002', message: 'x' })).toBe(true)
    expect(isUnknownCode(new Error("Code d'invitation inconnu"))).toBe(true)
    expect(isUnknownCode(new TypeError('Failed to fetch'))).toBe(false)
    expect(isUnknownCode({ code: '500', message: 'boom' })).toBe(false)
  })
})

describe('describeWhen', () => {
  const now = new Date('2026-11-19T10:00:00Z') // 11 h à Paris
  it('dit « aujourd’hui », « hier » ou la date, à l’heure de Paris', () => {
    expect(describeWhen('2026-11-19T08:12:00Z', now)).toBe('aujourd’hui à 09:12')
    expect(describeWhen('2026-11-18T22:40:00Z', now)).toBe('hier à 23:40')
    expect(describeWhen('2026-11-15T07:05:00Z', now)).toMatch(/^le 15 nov\.? à 08:05$/)
  })
  it('dit « jamais » sans date', () => {
    expect(describeWhen(undefined, now)).toBe('jamais')
    expect(describeWhen('pas une date', now)).toBe('jamais')
  })
})

describe('isMissingFunction', () => {
  it('reconnaît une fonction absente de la base, pas les autres erreurs', () => {
    expect(isMissingFunction({ code: 'PGRST202', message: 'x' })).toBe(true)
    expect(isMissingFunction({ message: 'Could not find the function public.sync_status(p_team) in the schema cache' })).toBe(true)
    expect(isMissingFunction({ code: '42501', message: 'Accès refusé' })).toBe(false)
    expect(isMissingFunction(new TypeError('Failed to fetch'))).toBe(false)
  })
})

describe('isMissingTable', () => {
  it('reconnaît une base pas encore mise à jour, pas une panne', () => {
    expect(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.rankings' in the schema cache" })).toBe(true)
    expect(isMissingTable({ code: '42P01', message: 'relation "public.rankings" does not exist' })).toBe(true)
    expect(isMissingTable(new TypeError('Failed to fetch'))).toBe(false)
    expect(isMissingTable({ code: '42501', message: 'permission denied' })).toBe(false)
  })
})
