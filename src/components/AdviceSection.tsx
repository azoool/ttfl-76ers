import { useEffect, useMemo, useState } from 'react'
import type { Member } from '../lib/availability'
import { addDays } from '../lib/dates'
import { tileTag, weekdayShort } from '../lib/duels'
import { fetchPlanData, fetchPlayedGames, type PlanData } from '../lib/espn'
import { formAverage, type GameLine } from '../lib/form'
import { avgFormat, plural } from '../lib/format'
import { matchupLabel, matchupSymbol, matchupTime, matchupWhen } from '../lib/matchups'
import {
  BACK_TO_BACK,
  createPlanner,
  loadGoal,
  PLAN_DAYS,
  planAverages,
  plannedLater,
  saveGoal,
  type Goal,
  type Option,
  type PlanDay,
} from '../lib/plan'
import type { StatsIndex } from '../lib/seasonStats'
import { friendlyError } from '../lib/team'
import { Icon } from './Icon'
import { injuryBadge } from './PlayerRow'

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: PlanData }

const SHORT_LIST = 5
const LONG_LIST = 10
/** Jours du plan montrés d'emblée : deux semaines. */
const SHORT_PLAN = 14

const GOALS: { id: Goal; label: string; help: string }[] = [
  {
    id: 'duels',
    label: 'Confrontations',
    help: 'Une star marque autant tous les soirs. Le plan la garde pour une confrontation, où ton score aide l’équipe à gagner.',
  },
  { id: 'perso', label: 'Classement perso', help: 'Tous les soirs comptent pareil, confrontation ou non.' },
]

/** « sam. 9 » */
const shortDay = (date: string) => `${weekdayShort(date)}. ${Number(date.slice(8))}`

/** « A, B et C » */
const enumerate = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} et ${list[list.length - 1]}` : (list[0] ?? ''))

/** Bonus trop petit pour être montré : il s'arrondirait à presque rien. */
const VISIBLE_BONUS = 1

/** « Sans A et B » : les deux absents qui comptent le plus. */
const without = (names: string[]) => `Sans ${enumerate(names.length > 2 ? [...names.slice(0, 2), plural(names.length - 2, 'autre', 'autres')] : names)}`

interface Props {
  /** jour affiché */
  date: string
  today: string
  /** membres comptés : un joueur conseillé est libre pour chacun d'eux */
  members: Member[]
  meId?: string
  /** absentes pendant leur chargement */
  stats?: StatsIndex
  onSelectDay: (date: string) => void
}

/** Les conseils : le pick du jour affiché et le plan des 30 prochains jours. Rien à dire d'un jour hors du plan. */
export function AdviceSection({ date, today, members, meId, stats, onSelectDay }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const [view, setView] = useState<'day' | 'plan'>('day')
  const [goal, setGoal] = useState<Goal>(loadGoal)
  const [longList, setLongList] = useState(false)
  const [longPlan, setLongPlan] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    fetchPlanData(today).then(
      (data) => !cancelled && setLoad({ status: 'ok', data }),
      (e) => !cancelled && setLoad({ status: 'error', message: friendlyError(e) }),
    )
    return () => {
      cancelled = true
    }
  }, [today, reload])

  const planner = useMemo(
    () => (load.status === 'ok' && stats ? createPlanner({ from: today, ...load.data, stats, members }) : undefined),
    [load, today, stats, members],
  )
  const plan = useMemo(() => planner?.plan(goal) ?? [], [planner, goal])
  const options = useMemo(() => planner?.options(date) ?? [], [planner, date])
  const blocked = useMemo(() => planner?.blocked(date) ?? [], [planner, date])

  if (date < today || date >= addDays(today, PLAN_DAYS)) return null

  const chooseGoal = (g: Goal) => {
    setGoal(g)
    saveGoal(g)
  }
  const solo = members.length === 1
  const mine = solo && (members[0].id === meId || !meId)
  const day = plan.find((d) => d.date === date)

  return (
    <section className="card advice">
      <h2>Conseils</h2>
      <div className="advice-views" role="group" aria-label="Conseils à afficher">
        <button type="button" aria-pressed={view === 'day'} onClick={() => setView('day')}>
          {matchupWhen(date, today)}
        </button>
        <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>
          Plan {PLAN_DAYS} jours
        </button>
      </div>

      {(load.status === 'loading' || (load.status === 'ok' && !stats)) && (
        <p className="muted advice-wait" role="status">
          Calcul du plan sur {PLAN_DAYS} jours…
        </p>
      )}
      {load.status === 'error' && (
        <div className="notice warn" role="alert">
          <p>Conseils indisponibles. {load.message}</p>
          <button type="button" className="btn small" onClick={() => setReload((n) => n + 1)}>
            Réessayer
          </button>
        </div>
      )}

      {planner && (
        <>
          {view === 'day' && day && <BestPick day={day} plan={plan} options={options} mine={mine} />}
          <GoalChoice goal={goal} onChoose={chooseGoal} />

          {view === 'day' && options.length > 0 && (
            <>
              <h3>
                {mine ? 'Tes joueurs libres' : solo ? `Joueurs libres pour ${members[0].name}` : `Joueurs libres pour les ${members.length} membres comptés`}, par
                moyenne de la saison
              </h3>
              <ol className="plain advice-list">
                {options.slice(0, longList ? LONG_LIST : SHORT_LIST).map((o, i) => (
                  <OptionRow key={o.player.key} rank={i + 1} option={o} keptFor={goal === 'duels' ? keptFor(plan, o, date) : undefined} />
                ))}
              </ol>
              {options.length > SHORT_LIST && (
                <button type="button" className="btn small advice-more" onClick={() => setLongList((v) => !v)}>
                  {longList ? 'Voir moins' : `Voir ${Math.min(LONG_LIST, options.length) - SHORT_LIST} de plus`}
                </button>
              )}
            </>
          )}
          {view === 'day' && solo && <BlockedLine blocked={blocked} floor={options[SHORT_LIST - 1]?.player.stat.avg ?? 0} mine={mine} />}

          {view === 'plan' && (
            <>
              <Averages plan={plan} />
              <ol className="plain advice-list">
                {plan.slice(0, longPlan ? PLAN_DAYS : SHORT_PLAN).map((d) => (
                  <PlanRow
                    key={d.date}
                    day={d}
                    onSelect={() => {
                      onSelectDay(d.date)
                      setView('day')
                    }}
                  />
                ))}
              </ol>
              <button type="button" className="btn small advice-more" onClick={() => setLongPlan((v) => !v)}>
                {longPlan ? 'Voir moins' : `Voir les ${PLAN_DAYS - SHORT_PLAN} jours suivants`}
              </button>
              <p className="muted small">
                En rouge, les soirs de confrontation. Le plan est recalculé après chaque pick relevé et à chaque blessure annoncée ; les joueurs annoncés
                absents n’y sont pas. Chaque joueur n’y sert qu’une fois, à cause du blocage de 30 jours.
              </p>
            </>
          )}
        </>
      )}
    </section>
  )
}

/** Le soir de confrontation pour lequel le plan garde ce joueur, s'il y en a un après le jour affiché. */
function keptFor(plan: PlanDay[], o: Option, date: string): string | undefined {
  const later = plannedLater(plan, o.player.key, date)
  return later?.duel ? later.date : undefined
}

function BestPick({ day, plan, options, mine }: { day: PlanDay; plan: PlanDay[]; options: Option[]; mine: boolean }) {
  if (day.picked) {
    return (
      <div className="best">
        <span className="best-label">{mine ? 'Ton pick' : 'Pick déjà fait'}</span>
        <strong className="best-name">{day.picked}</strong>
      </div>
    )
  }
  const best = day.pick
  if (!best) return <p className="muted advice-wait">{options.length === 0 ? 'Aucun joueur à conseiller ce jour-là.' : 'Le plan ne propose personne ce jour-là.'}</p>

  const saved = options
    .filter((o) => o.player.stat.avg > best.player.stat.avg)
    .flatMap((o) => {
      const later = plannedLater(plan, o.player.key, day.date)
      return later ? [`${o.player.candidate.name} (${shortDay(later.date)})`] : []
    })
  const named = saved.slice(0, 2)
  if (saved.length > 2) named.push(plural(saved.length - 2, 'autre', 'autres'))
  const { candidate, stat } = best.player
  const injury = candidate.injury && injuryBadge(candidate.injury.status)
  return (
    <div className="best">
      <span className="best-label">Le pick conseillé</span>
      <strong className="best-name">{candidate.name}</strong>
      <strong className="best-avg">
        {avgFormat.format(stat.avg)}
        <span className="sr-only"> de moyenne TTFL</span>
      </strong>
      <span className="best-match" title={matchupLabel(best.opponent)}>
        {candidate.team} {matchupSymbol(best.opponent)} {best.opponent.team.abbr} à {matchupTime(best.opponent)}
        {injury && `, ${injury.label.toLowerCase()}`}
      </span>
      <p>
        {day.duel && 'C’est un soir de confrontation. '}
        {best.absent && best.absent.bonus >= VISIBLE_BONUS && `${without(best.absent.names)}, il devrait marquer environ ${avgFormat.format(best.absent.bonus)} de plus. `}
        {saved.length > 0
          ? `${saved.length > 1 ? 'Mieux classés, mais gardés' : 'Mieux classé, mais gardé'} pour un autre soir\u00a0: ${enumerate(named)}.`
          : 'Aucun joueur mieux classé n’est gardé pour un autre soir.'}
      </p>
    </div>
  )
}

function GoalChoice({ goal, onChoose }: { goal: Goal; onChoose: (g: Goal) => void }) {
  return (
    <div className="goal">
      <h3 id="priorite">Priorité</h3>
      <div className="chips" role="group" aria-labelledby="priorite">
        {GOALS.map((g) => (
          <button key={g.id} type="button" className={`chip toggle ${goal === g.id ? 'on' : 'off'}`} aria-pressed={goal === g.id} onClick={() => onChoose(g.id)}>
            {g.label}
          </button>
        ))}
      </div>
      <p className="muted small">{GOALS.find((g) => g.id === goal)!.help}</p>
    </div>
  )
}

function OptionRow({ rank, option, keptFor }: { rank: number; option: Option; keptFor?: string }) {
  const [open, setOpen] = useState(false)
  const { candidate, stat } = option.player
  const injury = candidate.injury && injuryBadge(candidate.injury.status)
  const { opponent } = option
  return (
    <li>
      <button type="button" className="advice-row" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="advice-rank">{rank}</span>
        <span className="player-id">
          <span className="player-name">
            <strong>{candidate.name}</strong>
            <span className="player-pos">{[candidate.team, candidate.position].filter(Boolean).join(' ')}</span>
          </span>
          <span className="tonight" title={matchupLabel(opponent)}>
            <span>{matchupSymbol(opponent)}</span>
            {opponent.team.logo && <img className="opp-logo" src={opponent.team.logo} alt="" width={20} height={20} loading="lazy" />}
            <strong>{opponent.team.abbr}</strong>
            <span>à {matchupTime(opponent)}</span>
            {keptFor && <span className="badge kept">Gardé {shortDay(keptFor)}</span>}
            {option.backToBack && <span className="badge muted">Match la veille</span>}
            {option.absent && option.absent.bonus >= VISIBLE_BONUS && (
              <span className="badge plus">Équipe diminuée +{avgFormat.format(option.absent.bonus)}</span>
            )}
            {injury && <span className={`badge ${injury.cls}`}>{injury.label}</span>}
          </span>
        </span>
        <span className="avg">
          <strong>{avgFormat.format(stat.avg)}</strong>
          <small>{plural(stat.gp, 'match', 'matchs')}</small>
        </span>
        <Icon name="bas" />
      </button>
      {open && <OptionDetail option={option} />}
    </li>
  )
}

function OptionDetail({ option }: { option: Option }) {
  const [games, setGames] = useState<GameLine[] | 'loading' | 'error'>('loading')
  const { candidate } = option.player
  const { id } = candidate
  useEffect(() => {
    if (!id) return setGames('error')
    let cancelled = false
    fetchPlayedGames(id).then(
      (g) => !cancelled && setGames(g),
      () => !cancelled && setGames('error'),
    )
    return () => {
      cancelled = true
    }
  }, [id])

  const figure = (label: string, lines: GameLine[], n = lines.length) => {
    const f = formAverage(lines, n)
    return (
      <div>
        <dt>{label}</dt>
        <dd>
          <strong>{f ? avgFormat.format(f.avg) : '–'}</strong>
          <small>{f ? plural(f.games, 'match', 'matchs') : 'aucun match'}</small>
        </dd>
      </div>
    )
  }
  return (
    <div className="advice-detail">
      {games === 'loading' && (
        <p className="muted" role="status">
          Chargement des derniers matchs…
        </p>
      )}
      {games === 'error' && <p className="muted">Derniers matchs indisponibles.</p>}
      {Array.isArray(games) && (
        <dl>
          {figure('5 derniers', games, 5)}
          {figure('10 derniers', games, 10)}
          {figure(
            `Contre ${option.opponent.team.abbr}`,
            games.filter((g) => g.opponentId === option.opponent.team.id),
          )}
        </dl>
      )}
      {option.backToBack && <p>Son équipe joue aussi la veille&nbsp;: compte environ {avgFormat.format(BACK_TO_BACK)} point de moins.</p>}
      {option.absent && option.absent.bonus >= VISIBLE_BONUS && (
        <p>
          {without(option.absent.names)}&nbsp;: compte environ {avgFormat.format(option.absent.bonus)} de plus.
        </p>
      )}
      {candidate.injury && <p>Sa présence n’est pas sûre&nbsp;: vérifie avant la fermeture du deck.</p>}
      <p className="muted">Pour information seulement&nbsp;: la moyenne de la saison prédit mieux le score que ces chiffres.</p>
    </div>
  )
}

function BlockedLine({ blocked, floor, mine }: { blocked: ReturnType<ReturnType<typeof createPlanner>['blocked']>; floor: number; mine: boolean }) {
  const best = blocked.filter((b) => b.player.stat.avg >= floor).slice(0, 3)
  if (best.length === 0) return null
  const names = best.map((b) => b.player.candidate.name + (b.daysLeft !== undefined ? ` (${b.daysLeft} j)` : ''))
  return (
    <p className="muted small">
      {best.length > 1 ? 'Bien classés, mais bloqués' : 'Bien classé, mais bloqué'}{mine && ' pour toi'}&nbsp;: {enumerate(names)}.
    </p>
  )
}

function Averages({ plan }: { plan: PlanDay[] }) {
  const { duels, others } = planAverages(plan)
  return (
    <div className="advice-means">
      <h3>Moyenne attendue par pick</h3>
      {duels !== undefined && (
        <p>
          <strong>{avgFormat.format(duels)}</strong> les soirs de confrontation
        </p>
      )}
      {others !== undefined && (
        <p>
          <strong>{avgFormat.format(others)}</strong> les autres soirs
        </p>
      )}
    </div>
  )
}

function PlanRow({ day, onSelect }: { day: PlanDay; onSelect: () => void }) {
  const o = day.pick
  return (
    <li>
      <button type="button" className="plan-row" onClick={onSelect}>
        <span className={`plan-day${day.duel ? ' duel' : ''}`}>
          <span>
            {weekdayShort(day.date)} {Number(day.date.slice(8))}
          </span>
          {day.duel && (
            <small>
              <span className="sr-only">confrontation </span>
              {tileTag(day.duel)}
            </small>
          )}
        </span>
        <span className="player-id">
          <strong>{day.picked ?? o?.player.candidate.name ?? 'Personne à conseiller'}</strong>
          <small>
            {day.picked
              ? 'Pick déjà fait'
              : o && `${o.player.candidate.team} ${matchupSymbol(o.opponent)} ${o.opponent.team.abbr}${o.backToBack ? ', match la veille' : ''}`}
          </small>
        </span>
        {o && <strong className="plan-avg">{avgFormat.format(o.player.stat.avg)}</strong>}
      </button>
    </li>
  )
}
