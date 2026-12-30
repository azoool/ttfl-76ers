import { useMemo, useState } from 'react'
import { useRankings } from '../hooks/useRankings'
import { formatDayFr } from '../lib/dates'
import { plural } from '../lib/format'
import { LIGUE_BASE } from '../lib/ligueBase'
import { formatPoints, franchiseLogo, ordinal, PLAYIN_SPOTS, PLAYOFF_SPOTS, rankingsView, type RankingsView, type RankLine, type Standing } from '../lib/rankings'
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
const RankList = ({ rows, logos, cuts }: { rows: RankLine[]; logos?: boolean; /** places après lesquelles tracer un trait */ cuts?: number[] }) => (
  <ul className="rank-list">
    {rows.map((r) => (
      <li key={r.name} className={`rank-row${logos ? ' logos' : ''}${r.ours ? ' ours' : ''}${cuts?.includes(r.rank) ? ' cut' : ''}`}>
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

/** « Zone playoffs (6 premiers) : 450 pts de retard sur Bucks, 6e. » */
const playoffsText = ({ in: qualified, name, points }: NonNullable<RankingsView['ligue']['playoffs']>): string =>
  `Zone playoffs (${PLAYOFF_SPOTS} premiers) : ${formatPoints(points)} pts ${qualified ? `d’avance sur ${name}, ${ordinal(PLAYOFF_SPOTS + 1)}` : `de retard sur ${name}, ${ordinal(PLAYOFF_SPOTS)}`}.`

const arrows = (since?: string) => (since ? ` Flèches : places gagnées ou perdues depuis la nuit du ${day(since)}` : '')

/** Classement individuel : la place de chaque membre parmi tous les joueurs TTFL. */
const Individual = ({ data }: { data: NonNullable<RankingsView['individual']> }) => (
  <section className="card rank">
    <h2>Classement individuel</h2>
    <p className="rank-note">Place parmi tous les joueurs TTFL, après la nuit du {day(data.date)}</p>
    <RankList rows={data.rows} />
    <p className="rank-foot">
      Relevé {describeWhen(data.updatedAt)}.{arrows(data.since)}
    </p>
  </section>
)

/** Classement de la Ligue des Franchises, par conférence comme @LigueTTFL le publie. */
function Ligue({ data }: { data: RankingsView['ligue'] }) {
  const [west, setWest] = useState(false)
  const { us, playoffs } = data
  return (
    <section className="card rank">
      <h2>Ligue des Franchises</h2>
      <p className="rank-note">Après la nuit du {day(data.date)}</p>
      {us && (
        <div className="rank-us">
          <strong>{ordinal(us.line.rank)}</strong>
          <div>
            <span>{us.line.name}, à l’Est</span>
            <p className="rank-note">{gapText(us)}</p>
          </div>
        </div>
      )}
      {playoffs && <p className="rank-note">{playoffsText(playoffs)}</p>}
      <div className="views" role="group" aria-label="Conférence à afficher">
        <button type="button" aria-pressed={!west} onClick={() => setWest(false)}>
          Conférence Est
        </button>
        <button type="button" aria-pressed={west} onClick={() => setWest(true)}>
          Conférence Ouest
        </button>
      </div>
      <RankList rows={west ? data.west : data.east} logos cuts={[PLAYOFF_SPOTS, PLAYIN_SPOTS]} />
      <p className="rank-foot">
        D’après le classement de{' '}
        <a href="https://x.com/LigueTTFL" target="_blank" rel="noreferrer">
          @LigueTTFL
        </a>
        {data.date > LIGUE_BASE.day && `, publié après la nuit du ${day(LIGUE_BASE.day)} puis complété chaque matin`} : scores sans les
        bonus x2, plus 100 pts par confrontation gagnée.{arrows(data.since)}
      </p>
    </section>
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
      {view.individual ? (
        <Individual data={view.individual} />
      ) : outdated ? (
        <section className="card">
          <h2>Classement individuel</h2>
          <div className="notice warn">
            La base n’est pas à jour : relance le fichier <code>supabase/schema.sql</code> dans Supabase (SQL Editor → New query →
            Run), puis reviens ici.
          </div>
        </section>
      ) : snapshots ? (
        <section className="card">
          <h2>Classement individuel</h2>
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
      <Ligue data={view.ligue} />
    </>
  )
}

/** L'onglet « Classement » : la place de chaque membre au général, et le classement de la Ligue des Franchises, sans lien entre les deux. */
export function ClassementTab({ teamId, myName, goTeam }: Props) {
  if (teamId) return <TeamRankings key={teamId} teamId={teamId} myName={myName} />
  return (
    <section className="card">
      <h2>Classement</h2>
      <p>Crée ou rejoins ton équipe pour voir la place de chaque membre et le classement de la Ligue des Franchises, mis à jour chaque matin.</p>
      <button type="button" className="btn primary" onClick={goTeam}>
        Aller à l’onglet Équipe
      </button>
    </section>
  )
}
