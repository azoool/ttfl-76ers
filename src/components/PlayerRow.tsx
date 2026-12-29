import { useEffect, useState } from 'react'
import type { LockInfo, Member } from '../lib/availability'
import { fetchPlayedGames } from '../lib/espn'
import { FORM_GAMES, formAverage, type FormMode, type GameLine } from '../lib/form'
import { avgFormat, plural } from '../lib/format'
import type { RankedRow } from '../lib/groups'
import { matchupLabel, matchupSymbol, matchupTime, type Opponent } from '../lib/matchups'
import { Icon } from './Icon'
import { PlayerPhoto } from './PlayerPhoto'

export function injuryBadge(status: string): { label: string; cls: string } {
  const s = status.toLowerCase()
  if (s === 'out') return { label: 'Absent', cls: 'bad' }
  if (s.includes('day')) return { label: 'Incertain', cls: 'warn' }
  return { label: status, cls: 'muted' }
}

function lockLabel(info: LockInfo): string {
  if (info.state === 'picked') return 'pick du jour'
  if (info.daysLeft !== undefined) return `${info.daysLeft} j`
  return 'réservé'
}

/** Un seul membre compté : une phrase suffit, « 1/1 dispo » n'apprend rien. */
function soloLabel(info: LockInfo): string {
  if (info.state === 'free') return 'Dispo'
  if (info.state === 'picked') return 'Pick du jour'
  return info.daysLeft !== undefined ? `Bloqué encore ${info.daysLeft} j` : 'Réservé'
}

interface Props {
  ranked: RankedRow
  /** membres comptés pour la disponibilité */
  active: Member[]
  favorite: boolean
  onToggleFavorite: () => void
  /** équipe du joueur, à afficher quand la liste mélange plusieurs équipes (favoris) */
  teamLabel?: string
  /** adversaire du jour : « vs » + logo à domicile, « @ » + logo à l'extérieur */
  opponent?: Opponent
  /** jour de ce match, devant l'adversaire : « Ce soir », « Demain » ou la date */
  when?: string
  /** période des moyennes, la même pour tous les joueurs */
  mode: FormMode
  /** toucher une moyenne change la période de tous les joueurs */
  onCycleAverage: () => void
}

type Recent = GameLine[] | 'loading' | 'error' | undefined

/** Ce que la case de moyenne affiche pour le mode choisi : valeur, légende et phrase d'aide. */
function averageView(mode: FormMode, stat: RankedRow['stat'], recent: Recent): { value: string; caption: string; title: string } {
  if (mode === 'season') {
    return {
      value: stat ? avgFormat.format(stat.avg) : '–',
      caption: stat ? plural(stat.gp, 'match', 'matchs') : 'moy. TTFL',
      title: stat
        ? `Moyenne TTFL : ${avgFormat.format(stat.avg)} points par match, sur ${plural(stat.gp, 'match joué', 'matchs joués')} cette saison`
        : 'Pas encore de match joué cette saison',
    }
  }
  const n = FORM_GAMES[mode]
  if (recent === 'loading' || recent === undefined) return { value: '…', caption: `${n} derniers`, title: 'Chargement des derniers matchs' }
  if (recent === 'error') return { value: '–', caption: 'indisponible', title: 'Impossible de charger les derniers matchs' }
  const f = formAverage(recent, n)
  if (!f) return { value: '–', caption: 'aucun match', title: 'Pas encore de match joué cette saison' }
  return {
    value: avgFormat.format(f.avg),
    caption: f.games === n ? `${n} derniers` : plural(f.games, 'match', 'matchs'),
    title: `Moyenne TTFL : ${avgFormat.format(f.avg)} points par match, sur ${plural(f.games, 'dernier match joué', 'derniers matchs joués')}`,
  }
}

export function PlayerRow({ ranked: { row: r, stat }, active, favorite, onToggleFavorite, teamLabel, opponent, when, mode, onCycleAverage }: Props) {
  const inj = r.candidate.injury ? injuryBadge(r.candidate.injury.status) : undefined
  const blocked = active.filter((m) => r.perMember[m.id].state !== 'free')
  const name = r.candidate.name
  const [recent, setRecent] = useState<Recent>(undefined)
  const view = averageView(mode, stat, recent)
  const id = r.candidate.id

  // Les derniers matchs ne sont demandés que hors moyenne de saison ; un échec est retenté au changement de période.
  useEffect(() => {
    if (mode === 'season') return
    if (!id) return setRecent('error')
    let cancelled = false
    setRecent((prev) => (Array.isArray(prev) ? prev : 'loading'))
    fetchPlayedGames(id).then(
      (games) => !cancelled && setRecent(games),
      () => !cancelled && setRecent('error'),
    )
    return () => {
      cancelled = true
    }
  }, [mode, id])

  const allFree = r.freeCount === r.total
  // Dans les favoris, le titre « Disponibles » le dit déjà.
  const showState = r.total > 0 && !(allFree && opponent)
  return (
    <li className={`player${r.total > 0 && r.freeCount === 0 ? ' blocked' : ''}`}>
      <button
        type="button"
        className={`star ${favorite ? 'on' : ''}`}
        aria-pressed={favorite}
        aria-label={favorite ? `Retirer ${name} des favoris` : `Ajouter ${name} aux favoris`}
        onClick={onToggleFavorite}
      >
        <Icon name="etoile" filled={favorite} />
      </button>
      <PlayerPhoto id={id} />
      <div className="player-id">
        <div className="player-name">
          <strong>{name}</strong>
          <span className="player-pos">{[teamLabel, r.candidate.position].filter(Boolean).join(' ')}</span>
          {inj && (
            <span className={`badge ${inj.cls}`} title={r.candidate.injury?.comment}>
              {inj.label}
            </span>
          )}
        </div>
        {opponent && (
          <div className="tonight" title={matchupLabel(opponent)}>
            {when} <span className="vs">{matchupSymbol(opponent)}</span>
            {opponent.team.logo ? (
              <img className="opp-logo" src={opponent.team.logo} alt={opponent.team.name} width={20} height={20} loading="lazy" />
            ) : null}
            <strong>{opponent.team.abbr}</strong>
            <span>à {matchupTime(opponent)}</span>
          </div>
        )}
        {showState && (
          <div className="player-avail">
            {r.total === 1 ? (
              <span className={`state ${allFree ? 'ok' : 'none'}`}>{soloLabel(r.perMember[active[0].id])}</span>
            ) : (
              <span className={`state ${allFree ? 'ok' : r.freeCount === 0 ? 'none' : 'some'}`}>
                {allFree ? 'Dispo pour tous' : r.freeCount === 0 ? 'Dispo pour personne' : `${r.freeCount} dispo${r.freeCount > 1 ? 's' : ''} sur ${r.total}`}
              </span>
            )}
            {r.total > 1 &&
              blocked.map((m) => (
                <span key={m.id} className="lock">
                  {m.name} <b>{lockLabel(r.perMember[m.id])}</b>
                </span>
              ))}
          </div>
        )}
      </div>
      <button
        type="button"
        className={`avg ${mode !== 'season' ? 'form' : ''}`}
        title={`${view.title} (toucher pour changer, pour tous les joueurs : saison, 10 derniers, 5 derniers)`}
        aria-label={`${view.value}, ${view.caption}. Changer la période des moyennes de tous les joueurs`}
        onClick={onCycleAverage}
      >
        <strong>{view.value}</strong>
        <small>{view.caption}</small>
      </button>
    </li>
  )
}
