import { useMemo, useState } from 'react'
import { useRankings } from '../hooks/useRankings'
import { formatDayFr } from '../lib/dates'
import { plural } from '../lib/format'
import { aroundUs, formatPoints, franchiseLogo, ordinal, rankingsView, type RankingsView, type RankLine } from '../lib/rankings'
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
const RankList = ({ rows, logos }: { rows: RankLine[]; logos?: boolean }) => (
  <ul className="rank-list">
    {rows.map((r) => (
      <li key={r.name} className={`rank-row${logos ? ' logos' : ''}${r.ours ? ' ours' : ''}`}>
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
function gapText(us: NonNullable<RankingsView['us']>): string {
  const parts = [
    us.ahead && (us.ahead.points === 0 ? `à égalité avec ${us.ahead.name}` : `${formatPoints(us.ahead.points)} pts derrière ${us.ahead.name}`),
    us.behind && (us.behind.points === 0 ? `à égalité avec ${us.behind.name}` : `${formatPoints(us.behind.points)} pts devant ${us.behind.name}`),
  ].filter((p): p is string => !!p)
  const text = parts.join(', ')
  return text && `${text[0].toUpperCase()}${text.slice(1)}.`
}

function Rankings({ view }: { view: RankingsView }) {
  const [all, setAll] = useState(false)
  const { members, franchises, us, since } = view
  const shown = all ? franchises : aroundUs(franchises)
  return (
    <>
      <section className="card rank">
        <h2>Classement individuel</h2>
        <p className="rank-note">Place parmi tous les joueurs TTFL, après la nuit du {day(view.date)}</p>
        {members.length > 0 ? <RankList rows={members} /> : <p className="rank-note">Pas encore reçu pour cette nuit.</p>}
      </section>

      <section className="card rank">
        <h2>Comptes de franchise TTFL</h2>
        {us && (
          <div className="rank-us">
            <strong>{ordinal(us.line.rank)}</strong>
            <div>
              <span>
                {us.line.name}, sur {franchises.length} équipes
              </span>
              <p className="rank-note">{gapText(us)}</p>
            </div>
          </div>
        )}
        {franchises.length > 0 ? <RankList rows={shown} logos /> : <p className="rank-note">Pas encore reçu pour cette nuit.</p>}
        {franchises.length > shown.length && (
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

/** L'onglet « Classement » : la place de chaque membre au général, et celle de l'équipe parmi les comptes de franchise. */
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
