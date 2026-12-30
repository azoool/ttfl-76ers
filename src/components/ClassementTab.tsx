import { useMemo, useState } from 'react'
import { useRankings } from '../hooks/useRankings'
import { formatDayFr } from '../lib/dates'
import { plural } from '../lib/format'
import { aroundUs, formatPoints, franchiseLogo, ordinal, PLAYOFF_SPOTS, rankingsView, type RankingsView, type RankLine, type Standing } from '../lib/rankings'
import { describeWhen } from '../lib/team'
import { Icon } from './Icon'

interface Props {
  /** équipe liée à cet appareil : les classements sont gardés dans sa base */
  teamId?: string
  myName?: string
  goTeam: () => void
}

/** « lun. 28 déc. », sans coupure de ligne */
const day = (date: string) => formatDayFr(date).replace(/ /g, '\u00a0')

/** Places gagnées ou perdues depuis le classement précédent. */
function Move({ move }: { move?: number }) {
  if (move === undefined) return <span className="rank-move" />
  if (move === 0) {
    return (
      <span className="rank-move">
        <span aria-hidden="true">=</span>
        <span className="sr-only">place inchangée</span>
      </span>
    )
  }
  const n = Math.abs(move)
  return (
    <span className={`rank-move ${move > 0 ? 'up' : 'down'}`}>
      <Icon name={move > 0 ? 'hausse' : 'baisse'} filled />
      <span aria-hidden="true">{formatPoints(n)}</span>
      <span className="sr-only">{`${plural(n, 'place', 'places')} ${move > 0 ? 'gagnée' : 'perdue'}${n > 1 ? 's' : ''}`}</span>
    </span>
  )
}

/** Un classement : place, nom, évolution, points. */
const RankList = ({ rows, logos, cut }: { rows: RankLine[]; logos?: boolean; /** place après laquelle un trait sépare les qualifiés */ cut?: number }) => (
  <ul className="rank-list">
    {rows.map((r) => (
      <li key={r.name} className={`rank-row${logos ? ' logos' : ''}${r.ours ? ' ours' : ''}${r.rank === cut ? ' cut' : ''}`}>
        <span className="rank-pos">{ordinal(r.rank)}</span>
        {logos && <span className="rank-logo">{r.abbr && <img src={franchiseLogo(r.abbr)} alt="" width={24} height={24} loading="lazy" />}</span>}
        <span className="rank-name">{r.name}</span>
        <Move move={r.move} />
        <span className="rank-points">
          {formatPoints(r.points)} <small>pts</small>
        </span>
      </li>
    ))}
  </ul>
)

/** « 340 pts derrière Bullsfr, 120 pts devant Heatfr » */
function gapText(us: Standing): string {
  const parts = [
    us.ahead && (us.ahead.points === 0 ? `à égalité avec ${us.ahead.name}` : `${formatPoints(us.ahead.points)} pts derrière ${us.ahead.name}`),
    us.behind && (us.behind.points === 0 ? `à égalité avec ${us.behind.name}` : `${formatPoints(us.behind.points)} pts devant ${us.behind.name}`),
  ].filter((p): p is string => !!p)
  const text = parts.join(', ')
  return text && `${text[0].toUpperCase()}${text.slice(1)}.`
}

/** « Les 8 premiers font les playoffs : 1 040 pts d'avance sur Hawks FR, 9e. » */
const playoffsText = ({ in: qualified, name, points }: NonNullable<RankingsView['playoffs']>): string =>
  `Les ${PLAYOFF_SPOTS} premiers font les playoffs : ${formatPoints(points)} pts ${qualified ? `d’avance sur ${name}, ${ordinal(PLAYOFF_SPOTS + 1)}` : `de retard sur ${name}, ${ordinal(PLAYOFF_SPOTS)}`}.`

function Rankings({ view }: { view: RankingsView }) {
  const [all, setAll] = useState(false)
  const [conference, setConference] = useState(false)
  const { members, franchises, since, east, playoffs } = view
  const inEast = conference && !!east
  const us = inEast ? view.usEast : view.us
  const shown = inEast ? east : all ? franchises : aroundUs(franchises)
  return (
    <>
      <section className="card rank">
        <h2>Classement individuel</h2>
        <p className="rank-note">Place parmi tous les joueurs TTFL, après la nuit du {day(view.date)}</p>
        {members.length > 0 ? <RankList rows={members} /> : <p className="rank-note">Pas encore reçu pour cette nuit.</p>}
      </section>

      <section className="card rank">
        <h2>Ligue des Franchises</h2>
        {east && (
          <div className="views" role="group" aria-label="Classement à afficher">
            <button type="button" aria-pressed={!inEast} onClick={() => setConference(false)}>
              Toute la ligue
            </button>
            <button type="button" aria-pressed={inEast} onClick={() => setConference(true)}>
              Conférence Est
            </button>
          </div>
        )}
        {us && (
          <div className="rank-us">
            <strong>{ordinal(us.line.rank)}</strong>
            <div>
              <span>
                {us.line.name}, {inEast ? 'à l’Est' : `sur ${franchises.length} équipes`}
              </span>
              <p className="rank-note">{gapText(us)}</p>
            </div>
          </div>
        )}
        {inEast && playoffs && <p className="rank-note">{playoffsText(playoffs)}</p>}
        {franchises.length > 0 ? (
          <RankList rows={shown} logos cut={inEast ? PLAYOFF_SPOTS : undefined} />
        ) : (
          <p className="rank-note">Pas encore reçu pour cette nuit.</p>
        )}
        {!inEast && franchises.length > shown.length && (
          <button type="button" className="link leader-more" onClick={() => setAll(true)}>
            Voir les {franchises.length} équipes
          </button>
        )}
        <p className="rank-foot">
          Relevé {describeWhen(view.updatedAt)}.{since && ` Flèches : places gagnées ou perdues depuis la nuit du ${day(since)}`}
        </p>
      </section>
    </>
  )
}

function TeamRankings({ teamId, myName }: { teamId: string; myName?: string }) {
  const { snapshots, outdated, error, retry } = useRankings(teamId)
  const view = useMemo(() => rankingsView(snapshots ?? [], myName), [snapshots, myName])
  return (
    <>
      {error && (
        <div className="notice bad" role="alert">
          {error}{' '}
          <button type="button" className="link" onClick={retry}>
            Réessayer
          </button>
        </div>
      )}
      {view ? (
        <Rankings view={view} />
      ) : outdated ? (
        <section className="card">
          <h2>Classement</h2>
          <div className="notice warn">
            La base n’est pas à jour : relance le fichier <code>supabase/schema.sql</code> dans Supabase (SQL Editor → New query →
            Run), puis reviens ici.
          </div>
        </section>
      ) : snapshots ? (
        <section className="card">
          <h2>Classement</h2>
          <p>
            Aucun classement reçu pour le moment. Le matin, à partir de 7 h, le relevé automatique (version Android, onglet Équipe)
            regarde toutes les 15 min si TTFL a mis à jour les classements, puis les envoie ici.
          </p>
        </section>
      ) : (
        !error && (
          <section className="card">
            <p role="status">Chargement des classements…</p>
          </section>
        )
      )}
    </>
  )
}

/** L'onglet « Classement » : la place de chaque membre au général, et celle de l'équipe dans la Ligue des Franchises. */
export function ClassementTab({ teamId, myName, goTeam }: Props) {
  if (teamId) return <TeamRankings key={teamId} teamId={teamId} myName={myName} />
  return (
    <section className="card">
      <h2>Classement</h2>
      <p>Crée ou rejoins ton équipe pour voir la place de chaque membre et celle de l’équipe, mises à jour chaque matin.</p>
      <button type="button" className="btn primary" onClick={goTeam}>
        Aller à l’onglet Équipe
      </button>
    </section>
  )
}
