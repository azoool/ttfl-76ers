import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { addDays } from './dates'
import type { RankingsSnapshot, RankRow } from './rankings'
import { SUPABASE_KEY, SUPABASE_URL, syncConfigured } from './supabaseConfig'
import { buildMembers, type MemberRow, type PickRow, type SyncMember } from './team'

/** Équipe rejointe sur cet appareil. */
export interface TeamLink {
  teamId: string
  teamName: string
  memberId: string
  inviteCode: string
}

export interface TeamData {
  teamName: string
  inviteCode: string
  members: SyncMember[]
}

export interface PushPick {
  date: string
  player: string
  score?: number
  x2?: boolean
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly kind: 'config' | 'not-member' | 'other' = 'other',
  ) {
    super(message)
  }
}

/** Picks lus pour l'équipe : ces derniers jours suffisent au verrou de 30 jours. */
export const WINDOW_DAYS = 45
const CHUNK = 500

// ── Mémoire locale : équipe rejointe + dernier état connu (affichage hors connexion) ──
const LINK_KEY = 'ttfl76.team.v1'
const CACHE_KEY = 'ttfl76.team.cache.v1'
const RANKINGS_KEY = 'ttfl76.rankings.v1'

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // stockage indisponible : l'appli reste utilisable, sans mémoire entre deux ouvertures
  }
}
export const loadTeamLink = () => readJson<TeamLink>(LINK_KEY)
export const saveTeamLink = (l: TeamLink | null) => writeJson(LINK_KEY, l)
export const loadTeamCache = () => readJson<TeamData>(CACHE_KEY)
export const saveTeamCache = (d: TeamData | null) => writeJson(CACHE_KEY, d)

interface RankingsCache {
  teamId: string
  snapshots: RankingsSnapshot[]
}
export const saveRankingsCache = (c: RankingsCache | null) => writeJson(RANKINGS_KEY, c)
/** Derniers classements lus pour cette équipe (pas ceux d'une équipe quittée depuis). */
export const loadRankingsCache = (teamId: string) => {
  const cache = readJson<RankingsCache>(RANKINGS_KEY)
  return cache?.teamId === teamId ? cache.snapshots : undefined
}

// ── Connexion ──
let client: SupabaseClient | null = null
let session: Promise<void> | null = null

function getClient(): SupabaseClient {
  if (!syncConfigured) throw new SyncError('La synchronisation d’équipe n’est pas configurée.', 'config')
  client ??= createClient(SUPABASE_URL!, SUPABASE_KEY!, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'ttfl76.auth' },
  })
  return client
}

/** Connexion anonyme : aucun compte ni mot de passe, l'appareil reçoit une identité locale. */
async function ready(): Promise<SupabaseClient> {
  const sb = getClient()
  session ??= (async () => {
    const { data } = await sb.auth.getSession()
    if (data.session) return
    const { error } = await sb.auth.signInAnonymously()
    if (error) throw error
  })().catch((e) => {
    session = null // permet de réessayer
    throw e
  })
  await session
  return sb
}

// ── Opérations ──
interface CreatedRow {
  out_team_id: string
  out_invite_code: string
  out_member_id: string
}
interface JoinedRow {
  out_team_id: string
  out_team_name: string
  out_invite_code: string
  out_member_id: string
}

export async function createTeam(teamName: string, myName: string): Promise<TeamLink> {
  const sb = await ready()
  const { data, error } = await sb.rpc('create_team', { p_team_name: teamName, p_my_name: myName })
  if (error) throw error
  const r = (data as CreatedRow[])[0]
  return { teamId: r.out_team_id, teamName: teamName.trim(), memberId: r.out_member_id, inviteCode: r.out_invite_code }
}

export async function joinTeam(code: string, myName: string): Promise<TeamLink> {
  const sb = await ready()
  const { data, error } = await sb.rpc('join_team', { p_code: code, p_my_name: myName })
  if (error) throw error
  const r = (data as JoinedRow[])[0]
  return { teamId: r.out_team_id, teamName: r.out_team_name, memberId: r.out_member_id, inviteCode: r.out_invite_code }
}

/** Équipe vue depuis son code d'invitation, avant de la rejoindre : son nom et ses membres (pseudos seulement). */
export interface TeamPreview {
  teamName: string
  members: { name: string; claimed: boolean }[]
}

interface PreviewRow {
  team_name: string
  members: { name: string; claimed: boolean }[]
}

export async function previewTeam(code: string): Promise<TeamPreview> {
  const sb = await ready()
  const { data, error } = await sb.rpc('preview_team', { p_code: code })
  if (error) throw error
  const r = data as PreviewRow
  return { teamName: r.team_name, members: r.members ?? [] }
}

/** Picks de l'équipe adverse pour un jour de deck (déposés par le relevé de la nuit), ou null s'il n'y en a pas. */
export interface OpponentPicks {
  /** nom de l'équipe TTFL adverse, ex. « DPistonsFR » */
  opponent: string
  picks: { member: string; player: string; x2: boolean }[]
}

export async function fetchOpponentPicks(teamId: string, date: string): Promise<OpponentPicks | null> {
  const sb = await ready()
  const res = await sb.from('opponent_picks').select('opponent, member, player, x2').eq('team_id', teamId).eq('date', date)
  if (res.error) throw res.error
  const rows = res.data as { opponent: string; member: string; player: string; x2: boolean }[]
  if (rows.length === 0) return null
  return { opponent: rows[0].opponent, picks: rows.map(({ member, player, x2 }) => ({ member, player, x2 })) }
}

/**
 * Les derniers classements relevés : le précédent sert à montrer les places gagnées ou perdues. Une semaine, parce que celui de
 * la Ligue des Franchises peut manquer certaines nuits.
 */
export async function fetchRankings(teamId: string): Promise<RankingsSnapshot[]> {
  const sb = await ready()
  const res = await sb
    .from('rankings')
    .select('date, members, franchises, updated_at')
    .eq('team_id', teamId)
    .order('date', { ascending: false })
    .limit(7)
  if (res.error) throw res.error
  const rows = res.data as { date: string; members: RankRow[]; franchises: RankRow[]; updated_at: string }[]
  return rows.map(({ date, members, franchises, updated_at }) => ({ date, members, franchises, updatedAt: updated_at }))
}

export async function fetchTeam(link: TeamLink, today: string): Promise<TeamData> {
  const sb = await ready()

  const team = await sb.from('teams').select('name, invite_code').eq('id', link.teamId).maybeSingle()
  if (team.error) throw team.error
  if (!team.data) throw new SyncError('Tu ne fais plus partie de cette équipe.', 'not-member')

  const members = await sb.from('members').select('id, name, user_id').eq('team_id', link.teamId)
  if (members.error) throw members.error
  const rows = members.data as MemberRow[]

  let picks: PickRow[] = []
  if (rows.length > 0) {
    const res = await sb
      .from('picks')
      .select('member_id, date, player, score, x2, updated_at')
      .in('member_id', rows.map((m) => m.id))
      .gte('date', addDays(today, -WINDOW_DAYS))
      .order('date', { ascending: false })
      .limit(1000)
    if (res.error) throw res.error
    picks = res.data as PickRow[]
  }

  return {
    teamName: team.data.name as string,
    inviteCode: team.data.invite_code as string,
    members: buildMembers(rows, picks, link.memberId),
  }
}

/**
 * Enregistre des picks pour un membre de l'équipe, identifié par son pseudo (insensible à la casse).
 * `add_member` retrouve le membre s'il existe déjà (y compris soi-même) et le crée sinon.
 */
export async function pushPicks(link: TeamLink, memberName: string, picks: PushPick[]): Promise<void> {
  const sb = await ready()
  const added = await sb.rpc('add_member', { p_team: link.teamId, p_name: memberName })
  if (added.error) throw added.error
  const memberId = added.data as string
  const rows = picks.map((p) => ({
    member_id: memberId,
    date: p.date,
    player: p.player,
    score: p.score ?? null,
    x2: p.x2 ?? false,
    source: 'import',
  }))
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await sb.from('picks').upsert(rows.slice(i, i + CHUNK), { onConflict: 'member_id,date' })
    if (error) throw error
  }
}

/** État du relevé automatique des picks (script installé dans le navigateur d'un membre). */
export interface SyncStatus {
  /** un code de synchronisation existe pour l'équipe */
  enabled: boolean
  /** dernier relevé reçu (ISO) */
  lastSyncAt?: string
  /** création du code actuel (ISO) */
  createdAt?: string
}

interface SyncStatusRow {
  enabled: boolean
  last_sync_at?: string | null
  created_at?: string | null
}

export async function getSyncStatus(link: TeamLink): Promise<SyncStatus> {
  const sb = await ready()
  const { data, error } = await sb.rpc('sync_status', { p_team: link.teamId })
  if (error) throw error
  const r = data as SyncStatusRow
  return { enabled: !!r.enabled, lastSyncAt: r.last_sync_at ?? undefined, createdAt: r.created_at ?? undefined }
}

/** Crée (ou remplace) le code de synchronisation. Il n'est renvoyé qu'une fois : la base n'en garde que l'empreinte. */
export async function createSyncToken(link: TeamLink): Promise<string> {
  const sb = await ready()
  const { data, error } = await sb.rpc('create_sync_token', { p_team: link.teamId })
  if (error) throw error
  return data as string
}

export async function leaveTeam(link: TeamLink, deleteData: boolean): Promise<void> {
  const sb = await ready()
  const { error } = await sb.rpc('leave_team', { p_team: link.teamId, p_delete: deleteData })
  if (error) throw error
}

export async function rotateInviteCode(link: TeamLink): Promise<string> {
  const sb = await ready()
  const { data, error } = await sb.rpc('rotate_invite_code', { p_team: link.teamId })
  if (error) throw error
  return data as string
}
