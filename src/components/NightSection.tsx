import { useEffect, useRef } from 'react'
import { useNight } from '../hooks/useNight'
import { formatDayFr } from '../lib/dates'
import { parisTime } from '../lib/deck'
import { gamesSummary, type NightPhase, type PickGroup } from '../lib/night'

interface Props {
  members: { id: string; name: string; picks: { date: string; player: string; score?: number | null; x2?: boolean }[] }[]
  /** une équipe est liée : on explique l'absence de picks plutôt que de ne rien afficher */
  inTeam: boolean
  /** relit les picks de l'équipe : appelé de temps en temps tant que des picks de la nuit manquent */
  onRefresh?: () => void
}

function status(g: PickGroup): { text: string; live: boolean } | null {
  const game = g.game
  if (!game) return null
  if (game.state === 'pre') return { text: `Coup d’envoi à ${parisTime(game.startUtc)}`, live: false }
  const idle = !g.played || g.minutes === 0
  if (game.state === 'in') return { text: `${game.detail ?? 'En cours'}${idle ? ' · pas encore entré' : ''}`, live: true }
  return { text: `Terminé${idle ? ' · n’a pas joué' : ''}`, live: false }
}

const TITLE: Record<NightPhase, string> = { before: 'Direct', live: 'Direct', results: 'Résultats de la nuit' }

/**
 * Les picks de l'équipe pour la nuit : en direct dès la fermeture du deck, puis résultats une fois
 * tous les matchs terminés. Les membres qui ont pické le même joueur sont regroupés : « 47 × 3 ».
 */
export function NightSection({ members, inTeam, onRefresh }: Props) {
  const { view, failed } = useNight(members)
  const live = !!view && view.night.phase !== 'results'
  const waiting = live && inTeam && (view.groups.length === 0 || view.missing.length > 0)

  // Le relevé des picks peut arriver pendant la nuit (après la fermeture du deck) : on relit l'équipe de temps en temps.
  const refresh = useRef(onRefresh)
  refresh.current = onRefresh
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => document.visibilityState === 'visible' && refresh.current?.(), 120_000)
    return () => clearInterval(id)
  }, [waiting])

  if (!view) return null
  const { night, groups, missing, updatedAt } = view
  if (groups.length === 0 && !(live && inTeam)) return null

  const sub = night.phase === 'before' ? `Coup d’envoi à ${parisTime(night.games.map((g) => g.startUtc).sort()[0])}` : gamesSummary(night.games)

  return (
    <details className="card night" open>
      <summary className="night-head">
        <span className="night-title">
          {live && <span className="night-dot" aria-hidden="true" />}
          {TITLE[night.phase]}
        </span>
        <span className="night-sub">
          {formatDayFr(night.date)} · {sub}
        </span>
      </summary>

      {groups.length === 0 ? (
        <p className="muted small">Les picks de cette nuit n’ont pas encore été relevés pour l’équipe.</p>
      ) : (
        <ul className="night-list">
          {groups.map((g) => {
            const st = status(g)
            return (
              <li key={g.key} className="night-pick">
                <div className="night-line">
                  <span className="night-name">{g.player}</span>
                  <span className="night-score">
                    {g.score ?? '—'}
                    {g.members.length > 1 && <span className="night-times"> × {g.members.length}</span>}
                  </span>
                </div>
                <div className="night-meta">
                  {g.team?.logo && <img className="night-logo" src={g.team.logo} alt="" width={16} height={16} />}
                  {g.team && <span>{g.team.abbr}</span>}
                  {st && (
                    <span className={st.live ? 'night-live' : undefined}>
                      {g.team ? ' · ' : ''}
                      {st.text}
                    </span>
                  )}
                </div>
                <div className="night-members">{g.members.map((m) => (m.x2 ? `${m.name} (x2)` : m.name)).join(', ')}</div>
              </li>
            )
          })}
        </ul>
      )}

      {missing.length > 0 && groups.length > 0 && <p className="muted small">Pick pas encore reçu : {missing.join(', ')}.</p>}
      <p className="muted small night-foot">
        {failed ? 'ESPN injoignable pour le moment — ' : ''}
        {live ? `scores provisoires, mis à jour à ${parisTime(new Date(updatedAt).toISOString())}` : 'scores finaux'}
      </p>
    </details>
  )
}
