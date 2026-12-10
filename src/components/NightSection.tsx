import { useEffect, useRef, useState } from 'react'
import { useNight } from '../hooks/useNight'
import { formatDayFr } from '../lib/dates'
import { parisTime } from '../lib/deck'
import { compactClock, gamesSummary, shortName, teamTotal, type NightPhase, type PickGroup } from '../lib/night'

interface Props {
  members: { id: string; name: string; picks: { date: string; player: string; score?: number | null; x2?: boolean }[] }[]
  /** une équipe est liée : on explique l'absence de picks plutôt que de ne rien afficher */
  inTeam: boolean
  /** relit les picks de l'équipe : appelé de temps en temps tant que des picks de la nuit manquent */
  onRefresh?: () => void
  /** nom de l'équipe, pour la ligne du total */
  teamName?: string
}

/** Une ligne : heure du coup d'envoi, chrono court en rouge pendant le match, « Terminé » ensuite. */
function status(g: PickGroup): { text: string; live: boolean } | null {
  const game = g.game
  if (!game) return null
  if (game.state === 'pre') return { text: parisTime(game.startUtc), live: false }
  const idle = !g.played || g.minutes === 0
  if (game.state === 'in') return { text: idle ? 'Pas entré' : compactClock(game.detail), live: !idle }
  return { text: idle ? 'Pas joué' : 'Terminé', live: false }
}

const TITLE: Record<NightPhase, string> = { before: 'Direct', live: 'Direct', results: 'Résultats de la nuit' }

/**
 * Les picks de l'équipe pour la nuit : en direct dès la fermeture du deck, puis résultats une fois
 * tous les matchs terminés. Les membres qui ont pické le même joueur sont regroupés : « 47 × 3 ».
 */
export function NightSection({ members, inTeam, onRefresh, teamName }: Props) {
  const { view, failed } = useNight(members)
  const [open, setOpen] = useState<string>()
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
        <p className="night-foot">Les picks de cette nuit n’ont pas encore été relevés pour l’équipe.</p>
      ) : (
        <ul className="night-list">
          {groups.map((g) => {
            const st = status(g)
            const shown = open === g.key
            const who = g.members.map((m) => (m.x2 ? `${m.name} (x2)` : m.name)).join(', ')
            return (
              <li key={g.key}>
                <button
                  type="button"
                  className="night-row"
                  aria-expanded={shown}
                  title={who}
                  onClick={() => setOpen(shown ? undefined : g.key)}
                >
                  {g.team?.logo ? (
                    <img className="night-logo" src={g.team.logo} alt={g.team.abbr} width={16} height={16} />
                  ) : (
                    <span className="night-logo" aria-hidden="true" />
                  )}
                  <span className="night-name">
                    {shortName(g.player)}
                    {g.members.some((m) => m.x2) && <span className="night-x2"> x2</span>}
                  </span>
                  <span className={`night-status${st?.live ? ' live' : ''}`}>{st?.text}</span>
                  <span className="night-score">
                    {g.score ?? '—'}
                    {g.members.length > 1 && <span className="night-times"> ×{g.members.length}</span>}
                  </span>
                </button>
                {shown && <div className="night-members">{who}</div>}
              </li>
            )
          })}
        </ul>
      )}
      {groups.length > 0 && (
        <div className="night-total">
          <span>Total{teamName ? ` ${teamName}` : ''}</span>
          <span className="night-total-score">{teamTotal(groups)}</span>
        </div>
      )}

      {missing.length > 0 && groups.length > 0 && <p className="night-foot">Pick pas encore reçu : {missing.join(', ')}.</p>}
      <p className="night-foot">
        {failed ? 'ESPN injoignable pour le moment — ' : ''}
        {live ? `scores provisoires, mis à jour à ${parisTime(new Date(updatedAt).toISOString())}` : 'scores finaux'}
      </p>
    </details>
  )
}
