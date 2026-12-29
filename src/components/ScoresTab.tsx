import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useCurrentNight, useNight, type NightView, type OpponentLoader } from '../hooks/useNight'
import { useToday } from '../hooks/useToday'
import { daysBetween } from '../lib/dates'
import { parisTime } from '../lib/deck'
import { plural } from '../lib/format'
import { franchiseColor, SIXERS_COLOR } from '../lib/franchises'
import { compactClock, gamesSummary, isIdle, matchup, shortName, teamTotal, type PickGroup, type ScoreLine } from '../lib/night'
import { WINDOW_DAYS } from '../lib/sync'
import { DuelStrip } from './DuelStrip'
import { PlayerPhoto } from './PlayerPhoto'

interface Props {
  members: { id: string; name: string; picks: { date: string; player: string; score?: number | null; x2?: boolean }[] }[]
  /** une équipe est liée : on explique l'absence de picks plutôt que de ne rien afficher */
  inTeam: boolean
  /** relit les picks de l'équipe : appelé de temps en temps tant que des picks de la nuit manquent */
  onRefresh?: () => void
  /** nom de l'équipe, pour la ligne du total */
  teamName?: string
  /** lit les picks de l'équipe adverse du jour (équipe liée seulement) */
  loadOpponent?: OpponentLoader
}

/** Nombre de meilleurs scores affichés, puis ajoutés à chaque « Voir plus ». */
const TOP = 10

/**
 * Heure du coup d'envoi, chrono court en rouge pendant le match, « Terminé » ensuite. Quand toute la nuit est finie
 * (`over`), « Terminé » est sous-entendu : la place va au nom et au score du match.
 */
function status(game: PickGroup['game'], idle: boolean, over: boolean): { text: string; live: boolean } | null {
  if (!game) return null
  if (game.state === 'pre') return { text: parisTime(game.startUtc), live: false }
  if (game.state === 'in') return { text: idle ? 'Pas entré' : compactClock(game.detail), live: !idle }
  return { text: idle ? 'Pas joué' : over ? '' : 'Terminé', live: false }
}

/** La photo du joueur, avec le logo de son équipe dans le coin. */
const Face = ({ id, team }: { id?: string; team?: PickGroup['team'] }) => (
  <span className="night-face">
    <PlayerPhoto id={id} />
    {team?.logo && <img className="night-logo" src={team.logo} alt={team.abbr} width={16} height={16} />}
  </span>
)

/** L'adversaire et le score du match, à côté du nom du joueur. */
function Match({ game, team }: { game: PickGroup['game']; team: PickGroup['team'] }) {
  const m = matchup(game, team)
  return (
    <span className="night-match">
      {m?.opponent}
      {m?.score && <span className="night-match-score"> {m.score}</span>}
    </span>
  )
}

interface PickListProps {
  groups: PickGroup[]
  open?: string
  onToggle: (key?: string) => void
  prefix: string
  over: boolean
  /** affiche les membres sous chaque joueur sans avoir à toucher la ligne */
  named?: boolean
}

/** Liste compacte des picks d'une équipe : une ligne par joueur, membres affichés en touchant la ligne (ou toujours). */
function PickList({ groups, open, onToggle, prefix, over, named }: PickListProps) {
  return (
    <ul className="night-list">
      {groups.map((g) => {
        const key = `${prefix}:${g.key}`
        const st = status(g.game, isIdle(g), over)
        const shown = named || open === key
        const who = g.members.map((m) => m.name).join(', ')
        const cells = (
          <>
            <Face id={g.playerId} team={g.team} />
            <span className="night-name">{shortName(g.player)}</span>
            <Match game={g.game} team={g.team} />
            <span className={`night-status${st?.live ? ' live' : ''}`}>{st?.text}</span>
            <span className="night-score">
              {g.score ?? '—'}
              {g.members.length > 1 && <span className="night-times"> ×{g.members.length}</span>}
            </span>
          </>
        )
        return (
          <li key={key}>
            {named ? (
              <div className="night-row">{cells}</div>
            ) : (
              <button type="button" className="night-row" aria-expanded={shown} title={who} onClick={() => onToggle(shown ? undefined : key)}>
                {cells}
              </button>
            )}
            {shown && <div className="night-members">{who}</div>}
          </li>
        )
      })}
    </ul>
  )
}

const Total = ({ label, groups }: { label: string; groups: PickGroup[] }) => (
  <div className="night-total">
    <span>{label}</span>
    <span className="night-total-score">{teamTotal(groups)}</span>
  </div>
)

/** Les meilleurs scores TTFL du jour, tous joueurs confondus. */
function Leaders({ leaders, over }: { leaders: ScoreLine[]; over: boolean }) {
  const [count, setCount] = useState(TOP)
  return (
    <>
      <ol className="night-list">
        {leaders.slice(0, count).map(({ line, game, team }, i) => {
          const st = status(game, false, over)
          return (
            <li key={line.id}>
              <div className="night-row leader-row">
                <span className="leader-rank">{i + 1}</span>
                <Face id={line.id} team={team} />
                <span className="night-name">{shortName(line.name)}</span>
                <Match game={game} team={team} />
                <span className={`night-status${st?.live ? ' live' : ''}`}>{st?.text}</span>
                <span className="night-score">{line.score}</span>
              </div>
            </li>
          )
        })}
      </ol>
      {leaders.length > count && (
        <button type="button" className="link leader-more" onClick={() => setCount((n) => n + TOP)}>
          Voir plus
        </button>
      )}
    </>
  )
}

/** Titre d'une liste de picks, avec un carré à la couleur de sa moitié de terrain. */
const TeamTitle = ({ name, color }: { name: string; color: string }) => (
  <h3 className="night-team" style={{ '--franchise': color } as CSSProperties}>
    <span className="swatch" aria-hidden="true" />
    {name}
  </h3>
)

/** Sous la date : où en est la nuit. */
function phaseNote({ phase, games, deadline }: NightView): string {
  if (phase === 'upcoming') return `${plural(games.length, 'match', 'matchs')}, le deck ferme à ${parisTime(deadline.toISOString())}`
  if (phase === 'results') return `Résultats de la nuit, ${plural(games.length, 'match terminé', 'matchs terminés')}`
  return `En direct, ${phase === 'before' ? `coup d’envoi à ${parisTime(games.map((g) => g.startUtc).sort()[0])}` : gamesSummary(games)}`
}

/**
 * L'onglet « Scores » d'un jour de deck choisi sur la frise : les picks de l'équipe et leur total (les membres qui ont
 * pické le même joueur sont regroupés : « 47 × 3 »), les soirs de confrontation ceux de l'équipe adverse, puis les
 * meilleurs scores TTFL. En direct dès la fermeture du deck.
 */
export function ScoresTab({ members, inTeam, onRefresh, teamName, loadOpponent }: Props) {
  const today = useToday()
  const current = useCurrentNight()
  const [picked, setPicked] = useState<string>()
  const date = picked ?? current
  const { view, failed } = useNight(date, members, loadOpponent)
  const [open, setOpen] = useState<string>()

  const live = view?.phase === 'before' || view?.phase === 'live'
  const played = view && view.games.length > 0 && view.phase !== 'upcoming' ? view : undefined
  const ours = !!played && (inTeam || played.groups.length > 0)
  const versus = ours && !!played.rival
  const ourName = teamName ?? 'Mon équipe'
  const waiting = live && inTeam && (view.groups.length === 0 || view.missing.length > 0)

  // Le relevé des picks peut arriver pendant la nuit (après la fermeture du deck) : on relit l'équipe de temps en temps.
  const refresh = useRef(onRefresh)
  refresh.current = onRefresh
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => document.visibilityState === 'visible' && refresh.current?.(), 120_000)
    return () => clearInterval(id)
  }, [waiting])

  const card = () => {
    if (!view) {
      return (
        <div className="card night">
          <p className="night-foot" role="status">
            {failed ? 'ESPN injoignable pour le moment, nouvel essai dans une minute.' : 'Chargement des scores…'}
          </p>
        </div>
      )
    }
    if (view.games.length === 0 || view.phase === 'upcoming') {
      return (
        <div className="card night">
          <p className="night-foot">
            {view.games.length === 0
              ? 'Pas de match NBA ce jour-là.'
              : 'Les scores commencent à la fermeture du deck.'}
          </p>
        </div>
      )
    }

    const { groups, missing, opponent, rival, leaders, unread, updatedAt } = view
    const over = view.phase === 'results'

    return (
      <div className="card night">
        {ours && (
          <>
            <TeamTitle name={versus ? ourName : 'Picks de l’équipe'} color={SIXERS_COLOR} />
            {groups.length === 0 ? (
              <p className="night-foot">
                {live
                  ? 'Les picks de cette nuit n’ont pas encore été relevés pour l’équipe.'
                  : daysBetween(view.date, today) > WINDOW_DAYS
                    ? `Les picks de l’équipe ne s’affichent que sur les ${WINDOW_DAYS} derniers jours.`
                    : 'Aucun pick relevé ce soir-là pour l’équipe.'}
              </p>
            ) : (
              <>
                <PickList groups={groups} open={open} onToggle={setOpen} prefix="nous" over={over} named={!versus} />
                <Total label={`Total ${teamName ?? ''}`.trim()} groups={groups} />
                {missing.length > 0 && (
                  <p className="night-foot">
                    {live ? 'Pick pas encore reçu' : 'Pas de pick relevé'} : {missing.join(', ')}.
                  </p>
                )}
              </>
            )}

            {rival && opponent ? (
              <>
                <TeamTitle name={opponent.name} color={franchiseColor(rival.abbr)} />
                <PickList groups={opponent.groups} open={open} onToggle={setOpen} prefix="adv" over={over} />
                <Total label={`Total ${opponent.name}`} groups={opponent.groups} />
              </>
            ) : (
              rival &&
              inTeam && (
                <>
                  <TeamTitle name={`Équipe adverse (${rival.name})`} color={franchiseColor(rival.abbr)} />
                  <p className="night-foot">
                    {live ? 'Ses picks arrivent avec le relevé de la nuit, peu après minuit.' : 'Ses picks ne sont pas disponibles pour ce soir-là.'}
                  </p>
                </>
              )
            )}
          </>
        )}

        <h3 className="night-team">Meilleurs scores</h3>
        {leaders.length > 0 ? (
          <Leaders key={view.date} leaders={leaders} over={over} />
        ) : (
          <p className="night-foot">Les scores apparaissent au premier coup d’envoi.</p>
        )}

        <p className="night-foot">
          {failed && 'ESPN injoignable pour le moment. '}
          {unread > 0 && `${unread} match${unread > 1 ? 's' : ''} illisible${unread > 1 ? 's' : ''}. `}
          {over ? 'Scores finaux.' : `Scores provisoires, mis à jour à ${parisTime(new Date(updatedAt).toISOString())}.`}
        </p>
      </div>
    )
  }

  return (
    <>
      <DuelStrip
        date={date ?? today}
        today={today}
        onSelect={setPicked}
        note={
          view &&
          view.games.length > 0 && (
            <>
              {live && <span className="night-dot" aria-hidden="true" />}
              {phaseNote(view)}
            </>
          )
        }
        score={
          versus && played && (played.groups.length > 0 || played.opponent)
            ? {
                us: { name: ourName, total: played.groups.length > 0 ? teamTotal(played.groups) : undefined },
                them: { name: played.opponent?.name, total: played.opponent ? teamTotal(played.opponent.groups) : undefined },
              }
            : undefined
        }
      />
      {card()}
    </>
  )
}
