// Logique d'équipe sans accès réseau (donc testable) : navigation, lien d'équipe,
// assemblage des membres reçus du serveur, messages d'erreur lisibles.
import type { Member } from './availability'

export type Tab = 'dispos' | 'scores' | 'classement' | 'reglages'
/** Le menu du bas. Les réglages n'y sont pas : on les ouvre en touchant son pseudo, en haut. */
export const TABS: { id: Exclude<Tab, 'reglages'>; label: string }[] = [
  { id: 'dispos', label: 'Disponibles' },
  { id: 'scores', label: 'Scores' },
  { id: 'classement', label: 'Classement' },
]

export interface Route {
  tab: Tab
  /** Code lu dans un lien d'équipe (#/join/CODE), en majuscules. */
  joinCode?: string
}

/** `#/dispos`, `#/scores`… ou `#/join/ABCD2345` (lien d'équipe → première page, avec la liste des joueurs). */
export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#\/?/, '')
  const join = /^join\/([A-Za-z0-9]{1,16})\/?$/.exec(h)
  if (join) return { tab: 'dispos', joinCode: join[1].toUpperCase() }
  return { tab: h === 'reglages' ? h : (TABS.find((t) => t.id === h)?.id ?? 'dispos') }
}

/** Lien à partager pour inviter quelqu'un : l'adresse de l'appli + le code. */
export function inviteUrl(base: string, code: string): string {
  return `${base.replace(/#.*$/, '')}#/join/${code}`
}

/** Le code d'équipe contenu dans un texte collé ou tapé : le lien, seul ou au milieu d'un message, ou les 8 caractères du code. */
export function readInvite(input: string): string | undefined {
  const link = /#\/join\/([a-z0-9]{8})(?![a-z0-9])/i.exec(input)
  if (link) return link[1].toUpperCase()
  const typed = input.replace(/[\s-]/g, '')
  return /^[a-z0-9]{8}$/i.test(typed) ? typed.toUpperCase() : undefined
}

export interface MemberRow {
  id: string
  name: string
  user_id: string | null
}
export interface PickRow {
  member_id: string
  date: string
  player: string
  score?: number | null
  x2?: boolean
  updated_at?: string
}

/** Membre d'équipe tel qu'affiché : un `Member` (pour le calcul) + son statut. */
export interface SyncMember extends Member {
  /** Quelqu'un a choisi ce joueur sur son appareil (sinon : ajouté par le relevé). */
  claimed: boolean
  /** C'est moi. */
  me: boolean
}

export function buildMembers(members: MemberRow[], picks: PickRow[], myMemberId: string): SyncMember[] {
  const byMember = new Map<string, PickRow[]>()
  for (const p of picks) {
    const list = byMember.get(p.member_id)
    if (list) list.push(p)
    else byMember.set(p.member_id, [p])
  }
  return members
    .map((m): SyncMember => {
      const mine = (byMember.get(m.id) ?? []).sort((a, b) => (a.date < b.date ? 1 : -1))
      const updated = mine.map((p) => p.updated_at).filter((d): d is string => !!d).sort().pop()
      return {
        id: m.id,
        name: m.name,
        picks: mine.map((p) => ({
          date: p.date,
          player: p.player,
          ...(typeof p.score === 'number' ? { score: p.score } : {}),
          ...(p.x2 ? { x2: true } : {}),
        })),
        updatedAt: updated,
        claimed: m.user_id !== null,
        me: m.id === myMemberId,
      }
    })
    .sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, 'fr'))
}

/** Le code d'équipe n'existe pas (ou plus), par opposition à une panne de réseau ou de serveur. */
export function isUnknownCode(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : ''
  return code === 'P0002' || /code d'invitation inconnu/i.test(errorText(e))
}

/** La fonction demandée n'existe pas encore dans la base : `schema.sql` n'a pas été relancé depuis la mise à jour de l'appli. */
export function isMissingFunction(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : ''
  return code === 'PGRST202' || /could not find the function/i.test(errorText(e))
}

/** Même chose pour une table : PostgREST répond PGRST205 (absente de son plan) ou transmet le 42P01 de PostgreSQL. */
export function isMissingTable(e: unknown): boolean {
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : ''
  return code === 'PGRST205' || code === '42P01' || /could not find the table/i.test(errorText(e))
}

/**
 * Date d'un événement à la française : « aujourd'hui à 09:12 », « hier à 23:40 », « le 15 nov. à 08:05 » (heure de Paris).
 * `iso` absent : « jamais ».
 */
export function describeWhen(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return 'jamais'
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return 'jamais'
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d)
  const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(at)
  const yesterday = new Date(now.getTime() - 86_400_000)
  if (day(at) === day(now)) return `aujourd’hui à ${time}`
  if (day(at) === day(yesterday)) return `hier à ${time}`
  const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' }).format(at)
  return `le ${date} à ${time}`
}

function errorText(e: unknown): string {
  return e instanceof Error
    ? e.message
    : typeof e === 'object' && e !== null && 'message' in e
      ? String((e as { message: unknown }).message)
      : String(e)
}

/** Transforme une erreur réseau / Supabase en phrase compréhensible par un joueur. */
export function friendlyError(e: unknown): string {
  const msg = errorText(e)
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return 'Pas de connexion à Internet. Réessaie dans un instant.'
  }
  if (/timed out|timeout/i.test(msg)) {
    return 'La connexion est trop lente ou coupée. Réessaie dans un instant.'
  }
  if (/anonymous sign-ins are disabled/i.test(msg)) {
    return 'Les connexions anonymes ne sont pas activées dans Supabase (Authentication → Sign In / Providers).'
  }
  if (/invalid api key|apikey/i.test(msg)) {
    return 'La clé Supabase de l’appli est invalide.'
  }
  return msg
}
