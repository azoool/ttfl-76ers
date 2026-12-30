import { useCallback, useEffect, useRef, useState } from 'react'
import type { RankingsSnapshot } from '../lib/rankings'
import { fetchRankings, loadRankingsCache, saveRankingsCache } from '../lib/sync'
import { friendlyError, isMissingTable } from '../lib/team'

export interface RankingsState {
  /** les derniers relevés connus, ceux de l'appareil en attendant le réseau ; absent : pas encore de réponse */
  snapshots?: RankingsSnapshot[]
  /** `schema.sql` n'a pas été relancé depuis la mise à jour de l'appli */
  outdated?: boolean
  error?: string
  retry: () => void
}

/** Classements TTFL de l'équipe : lus à l'ouverture de l'onglet, au retour sur l'appli et au retour du réseau. */
export function useRankings(teamId: string): RankingsState {
  const [state, setState] = useState<Omit<RankingsState, 'retry'>>(() => ({ snapshots: loadRankingsCache(teamId) }))
  const latest = useRef(0)

  const load = useCallback(async () => {
    const turn = ++latest.current
    try {
      const snapshots = await fetchRankings(teamId)
      if (turn !== latest.current) return
      saveRankingsCache({ teamId, snapshots })
      setState({ snapshots })
    } catch (e) {
      if (turn !== latest.current) return
      setState((s) => (isMissingTable(e) ? { outdated: true } : { snapshots: s.snapshots, error: friendlyError(e) }))
    }
  }, [teamId])

  useEffect(() => {
    void load()
    const onVisible = () => document.visibilityState === 'visible' && void load()
    const onOnline = () => void load()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      latest.current++ // une lecture en cours sera ignorée
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [load])

  return { ...state, retry: () => void load() }
}
