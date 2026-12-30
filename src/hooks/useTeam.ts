import { useCallback, useEffect, useRef, useState } from 'react'
import { parisToday } from '../lib/dates'
import {
  createSyncToken,
  fetchTeam,
  getSyncStatus,
  joinTeam,
  leaveTeam,
  loadTeamCache,
  loadTeamLink,
  previewTeam,
  rotateInviteCode,
  saveRankingsCache,
  saveTeamCache,
  saveTeamCode,
  saveTeamLink,
  SyncError,
  type TeamData,
  type TeamLink,
} from '../lib/sync'
import { friendlyError, type SyncMember } from '../lib/team'

export type SyncStatus = 'idle' | 'loading' | 'error'

/** Évite de redemander le serveur à chaque retour sur l'appli. */
const MIN_GAP_MS = 20_000

export function useTeam() {
  const [link, setLink] = useState<TeamLink | null>(loadTeamLink)
  const [data, setData] = useState<TeamData | null>(loadTeamCache)
  const [status, setStatus] = useState<SyncStatus>('idle')
  const [error, setError] = useState<string>()
  const [syncedAt, setSyncedAt] = useState<number>()
  const lastFetch = useRef(0)
  const busy = useRef(false)
  /** une relecture demandée pendant qu'une autre était en cours, à refaire ensuite */
  const again = useRef(false)
  /** l'équipe en cours, à jour sans attendre le prochain affichage */
  const current = useRef(link)

  /** Oublie l'équipe sur cet appareil ; son code reste, pour rechoisir un joueur sans redemander le lien. */
  const forget = useCallback(() => {
    saveTeamCode(loadTeamCache()?.inviteCode ?? current.current?.inviteCode ?? null)
    current.current = null
    saveTeamLink(null)
    saveTeamCache(null)
    saveRankingsCache(null)
    setLink(null)
    setData(null)
    setSyncedAt(undefined)
    setStatus('idle') // une lecture en cours pour cette équipe sera ignorée
  }, [])

  const adopt = useCallback((l: TeamLink) => {
    current.current = l
    saveTeamLink(l)
    saveTeamCache(null)
    setLink(l)
    setData(null)
    setError(undefined)
  }, [])

  const refresh = useCallback(
    async function refresh(opts?: { force?: boolean }): Promise<void> {
      const team = current.current
      if (!team) return
      if (busy.current) {
        // La lecture en cours a pu commencer avant ce qu'on vient d'enregistrer.
        if (opts?.force) again.current = true
        return
      }
      if (!opts?.force && Date.now() - lastFetch.current < MIN_GAP_MS) return
      busy.current = true
      lastFetch.current = Date.now()
      setStatus('loading')
      try {
        const d = await fetchTeam(team, parisToday())
        if (current.current !== team) return // équipe quittée ou changée entre-temps
        setData(d)
        saveTeamCache(d)
        setSyncedAt(Date.now())
        setError(undefined)
        setStatus('idle')
      } catch (e) {
        if (current.current !== team) return
        if (e instanceof SyncError && e.kind === 'not-member') forget()
        setError(friendlyError(e))
        setStatus('error')
      } finally {
        busy.current = false
        if (again.current) {
          again.current = false
          void refresh({ force: true })
        }
      }
    },
    [forget],
  )

  // Au démarrage et à chaque changement d'équipe, puis quand l'appli revient au premier plan ou retrouve Internet.
  useEffect(() => {
    void refresh({ force: true })
  }, [refresh, link])
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    const onOnline = () => void refresh({ force: true })
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [refresh])

  const join = useCallback(async (code: string, pseudo: string) => adopt(await joinTeam(code, pseudo)), [adopt])

  // Relevé automatique des picks : état, et création du code de synchronisation de l'équipe.
  const syncStatus = useCallback(() => (link ? getSyncStatus(link) : Promise.resolve({ enabled: false })), [link])
  const newSyncToken = useCallback(() => (link ? createSyncToken(link) : Promise.reject(new Error('Pas d’équipe'))), [link])

  const leave = useCallback(
    async (deleteData: boolean) => {
      if (!link) return
      await leaveTeam(link, deleteData)
      forget()
      setError(undefined)
    },
    [link, forget],
  )

  const rotate = useCallback(async () => {
    if (!link) return
    await rotateInviteCode(link)
    await refresh({ force: true })
  }, [link, refresh])

  const members: SyncMember[] = data?.members ?? []
  return {
    link,
    teamName: data?.teamName ?? link?.teamName,
    inviteCode: data?.inviteCode ?? link?.inviteCode,
    members,
    status,
    error,
    syncedAt,
    refresh: () => refresh({ force: true }),
    join,
    preview: previewTeam,
    syncStatus,
    newSyncToken,
    leave,
    rotate,
  }
}

export type TeamApi = ReturnType<typeof useTeam>
