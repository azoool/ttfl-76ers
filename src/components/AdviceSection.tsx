import { useEffect, useMemo, useRef, useState } from 'react'
import type { Candidate, Member } from '../lib/availability'
import { addDays } from '../lib/dates'
import { dayTitle, tileTag, weekdayShort } from '../lib/duels'
import { fetchFormShifts, fetchPlanData, fetchPlayedGames, type PlanData } from '../lib/espn'
import { averageMinutes, formAverage, gamesWithout, type GameLine } from '../lib/form'
import { favoriteKey } from '../lib/favorites'
import { avgFormat, plural } from '../lib/format'
import { matchupLabel, matchupSymbol, matchupTime, matchupWhen } from '../lib/matchups'
import { rosterIndex } from '../lib/night'
import {
  BACK_TO_BACK,
  createPlanner,
  loadGoal,
  PLAN_DAYS,
  planAverages,
  planChanges,
  plannedLater,
  plannedName,
  saveGoal,
  type Goal,
  type Option,
  type PlanChange,
  type PlanDay,
} from '../lib/plan'
import { loadPrepicks, removePrepicks, savePrepicks, setPrepick, type Prepicks } from '../lib/prepicks'
import type { StatsIndex } from '../lib/seasonStats'
import { friendlyError } from '../lib/team'
import { playerKey } from '../lib/ttfl'
import { Icon } from './Icon'
import { PlayerPhoto } from './PlayerPhoto'
import { injuryBadge } from './PlayerRow'
import { PrepickBadge } from './PrepickBadge'
import { PrepickSheet } from './PrepickSheet'

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: PlanData }

const SHORT_LIST = 5
const LONG_LIST = 10
/** Joueurs libres ce soir dont on lit les derniers matchs : bien plus que ce que le plan peut proposer. */
const FORM_PLAYERS = 40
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

const signedFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/** Joueurs moins bien classés que la liste mais portés ce soir par leur forme ou par les absences dans leur équipe. */
const RISING = 3
const RISING_BONUS = 2
/** En dessous de ce score attendu, même en forme, ce n'est pas une piste sérieuse. */
const RISING_FLOOR = 20
const boost = (o: Option) => (o.form ?? 0) + (o.absent?.bonus ?? 0)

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
  /** équipe et identité sur l'appareil : les prépicks choisis sont rangés par personne */
  scope: string
}

const NO_PREPICKS: Prepicks = {}

/** Ce que le dernier choix a changé, et de quoi revenir en arrière. */
interface Move {
  /** choix d'avant */
  before: Prepicks
  title: string
  /** soir libéré par le joueur choisi, à dire en premier */
  freed?: PlanChange
  others: PlanChange[]
}

/** Les conseils : le pick du jour affiché et le plan des 30 prochains jours. Rien à dire d'un jour hors du plan. */
export function AdviceSection({ date, today, members, meId, stats, onSelectDay, scope }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [reload, setReload] = useState(0)
  const [view, setView] = useState<'day' | 'plan'>('day')
  const [goal, setGoal] = useState<Goal>(loadGoal)
  const [longList, setLongList] = useState(false)
  const [longPlan, setLongPlan] = useState(false)

  const solo = members.length === 1
  const mine = solo && (members[0].id === meId || !meId)
  // Les prépicks sont ceux de la personne qui utilise l'appareil : rien à choisir pour un autre membre ou pour plusieurs.
  const owner = mine ? `${scope}|${members[0].id}` : undefined
  const [stored, setStored] = useState<{ owner?: string; list: Prepicks }>({ list: NO_PREPICKS })
  if (stored.owner !== owner) setStored({ owner, list: owner ? loadPrepicks(owner) : NO_PREPICKS })
  const prepicks = stored.owner === owner ? stored.list : NO_PREPICKS
  const [move, setMove] = useState<Move>()
  const [choosing, setChoosing] = useState<string>()
  const notice = useRef<HTMLDivElement>(null)
  // Le compte rendu ne vaut que pour l'écran où le choix a été fait.
  useEffect(() => setMove(undefined), [date, today, view, goal, owner])
  useEffect(() => {
    // Accolades nécessaires : les navigateurs récents renvoient ici une promesse, que React prendrait pour un nettoyage.
    notice.current?.scrollIntoView({ block: 'nearest' })
  }, [move])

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

  const season = useMemo(
    () => (load.status === 'ok' && stats ? createPlanner({ from: today, ...load.data, stats, members }) : undefined),
    [load, today, stats, members],
  )
  // Les derniers matchs ne sont lus que pour les joueurs libres ce soir les mieux classés.
  const formIds = useMemo(
    () => season && season.options(today).slice(0, FORM_PLAYERS).flatMap((o) => o.player.candidate.id ?? []).sort().join(),
    [season, today],
  )
  const [form, setForm] = useState<{ ids: string; shifts: Map<string, number> }>()
  useEffect(() => {
    if (formIds === undefined) return
    let cancelled = false
    void fetchFormShifts(formIds ? formIds.split(',') : []).then((shifts) => !cancelled && setForm({ ids: formIds, shifts }))
    return () => {
      cancelled = true
    }
  }, [formIds])
  // Un premier classement sans la forme changerait sous les yeux : on attend. Ensuite, l'ancien reste affiché pendant la mise à jour.
  const planner = useMemo(
    () => (load.status === 'ok' && stats && form ? createPlanner({ from: today, ...load.data, stats, members, form: form.shifts }) : undefined),
    [load, today, stats, members, form],
  )
  const formMissing = !!form && form.ids !== '' && form.shifts.size === 0
  const plan = useMemo(() => planner?.plan(goal, prepicks) ?? [], [planner, goal, prepicks])
  const dropped = useMemo(() => planner?.dropped(prepicks) ?? [], [planner, prepicks])
  const options = useMemo(() => planner?.options(date) ?? [], [planner, date])
  const blocked = useMemo(() => planner?.blocked(date) ?? [], [planner, date])

  // D'un pick déjà fait, on ne connaît que le nom : l'effectif donne l'identifiant, pour la photo.
  const roster = useMemo(() => rosterIndex(load.status === 'ok' ? load.data.candidates : []), [load])
  const photoId = (d: PlanDay) => d.pick?.player.candidate.id ?? roster.get(playerKey(plannedName(d) ?? ''))?.id

  const shown = longList ? LONG_LIST : SHORT_LIST
  const rising = options
    .map((option, i) => ({ option, rank: i + 1 }))
    .slice(shown)
    .filter(({ option }) => (option.form ?? 0) >= VISIBLE_BONUS && boost(option) >= RISING_BONUS && option.expected >= RISING_FLOOR)
    .slice(0, RISING)

  if (date < today || date >= addDays(today, PLAN_DAYS)) return null

  const chooseGoal = (g: Goal) => {
    setGoal(g)
    saveGoal(g)
  }
  const store = (list: Prepicks) => {
    if (!owner) return
    setStored({ owner, list })
    savePrepicks(owner, list)
  }
  const change = (day: string, list: Prepicks, title: string) => {
    if (!planner) return
    const after = planner.plan(goal, list)
    const changes = planChanges(plan, after).filter((c) => c.date !== day)
    const now = plannedName(after.find((d) => d.date === day)!)
    const freed = now ? changes.find((c) => c.from === now) : undefined
    setMove({ before: prepicks, title, freed, others: changes.filter((c) => c !== freed) })
    store(list)
  }
  const choose = (day: string, c: Candidate) => {
    const key = favoriteKey(c)
    if (prepicks[day]?.key === key) return
    change(day, setPrepick(prepicks, day, { key, name: c.name }, today), `${c.name} devient ton prépick\u00a0: ${matchupWhen(day, today).toLowerCase()}`)
  }
  const backToAdvice = (day: string) => change(day, removePrepicks(prepicks, [day]), `Retour au joueur conseillé\u00a0: ${matchupWhen(day, today).toLowerCase()}`)
  const undo = () => {
    if (move) store(move.before)
    setMove(undefined)
  }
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

      {(load.status === 'loading' || (load.status === 'ok' && !planner)) && (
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
          {view === 'day' && day && (
            <BestPick day={day} photo={photoId(day)} plan={plan} options={options} mine={mine} onChange={() => setChoosing(date)} onReset={() => backToAdvice(date)} />
          )}
          {move && (
            <div ref={notice} className="move-wrap">
              <MoveNotice move={move} onUndo={undo} />
            </div>
          )}
          {dropped.length > 0 && (
            <div className="notice warn" role="status">
              {dropped.map((d) => (
                <p key={d}>
                  {dayTitle(d)}&nbsp;: {prepicks[d].name} est bloqué par un pick déjà fait. Ce soir-là revient au joueur conseillé.
                </p>
              ))}
              <button type="button" className="btn small" onClick={() => store(removePrepicks(prepicks, dropped))}>
                Compris
              </button>
            </div>
          )}
          <GoalChoice goal={goal} onChoose={chooseGoal} />

          {view === 'day' && options.length > 0 && (
            <>
              <h3>
                {mine ? 'Tes joueurs libres' : solo ? `Joueurs libres pour ${members[0].name}` : `Joueurs libres pour les ${members.length} membres comptés`}, par
                score attendu
              </h3>
              {date === today && formMissing && <p className="muted small">Derniers matchs indisponibles&nbsp;: la forme récente n’est pas comptée.</p>}
              <ol className="plain advice-list">
                {options.slice(0, shown).map((o, i) => (
                  <OptionRow key={o.player.key} rank={i + 1} option={o} plan={plan} date={date} goal={goal} onChoose={mine && !day?.picked ? (c) => choose(date, c) : undefined} />
                ))}
              </ol>
              {options.length > SHORT_LIST && (
                <button type="button" className="btn small advice-more" onClick={() => setLongList((v) => !v)}>
                  {longList ? 'Voir moins' : `Voir ${Math.min(LONG_LIST, options.length) - SHORT_LIST} de plus`}
                </button>
              )}
              {rising.length > 0 && (
                <>
                  <h3>En forme ce soir, plus bas dans le classement</h3>
                  <ol className="plain advice-list">
                    {rising.map(({ option, rank }) => (
                      <OptionRow key={option.player.key} rank={rank} option={option} plan={plan} date={date} goal={goal} onChoose={mine && !day?.picked ? (c) => choose(date, c) : undefined} />
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
          {view === 'day' && solo && <BlockedLine blocked={blocked} floor={options[SHORT_LIST - 1]?.expected ?? 0} mine={mine} />}

          {view === 'plan' && (
            <>
              <Averages plan={plan} />
              <ol className="plain advice-list">
                {plan.slice(0, longPlan ? PLAN_DAYS : SHORT_PLAN).map((d) => (
                  <PlanRow
                    key={d.date}
                    day={d}
                    photo={photoId(d)}
                    onChange={mine && !d.picked ? () => setChoosing(d.date) : undefined}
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
                {mine && ' « Ton choix » ne bouge pas : les autres prépicks se recalculent autour. Les prépicks restent sur cet appareil, le pick se fait toujours sur TTFL.'}
              </p>
            </>
          )}
        </>
      )}
      {planner && choosing && (
        <PrepickSheet
          date={choosing}
          today={today}
          options={planner.options(choosing)}
          plan={plan}
          onChoose={(c) => choose(choosing, c)}
          onClose={() => setChoosing(undefined)}
        />
      )}
    </section>
  )
}

const changeText = (c: PlanChange) => `${dayTitle(c.date)}\u00a0: ${c.to ?? 'personne'} ${c.from ? `remplace ${c.from}` : 'est ajouté'}.`

function MoveNotice({ move, onUndo }: { move: Move; onUndo: () => void }) {
  const { title, freed, others } = move
  return (
    <div className="notice ok move" role="status">
      <p>
        <strong>{title}</strong>
      </p>
      {freed && <p>{changeText(freed)}</p>}
      {!freed && others.length === 0 && <p>Les autres soirs ne changent pas.</p>}
      {others.length > 0 && (
        <details>
          <summary>{others.length > 1 ? `${others.length} autres soirs ajustés` : 'Un autre soir ajusté'}</summary>
          {others.map((c) => (
            <p key={c.date}>{changeText(c)}</p>
          ))}
        </details>
      )}
      <button type="button" className="btn small" onClick={onUndo}>
        Annuler
      </button>
    </div>
  )
}

/** Le soir de confrontation pour lequel le plan garde ce joueur, s'il y en a un après le jour affiché. */
function keptFor(plan: PlanDay[], o: Option, date: string): string | undefined {
  const later = plannedLater(plan, o.player.key, date)
  return later?.duel ? later.date : undefined
}

interface BestPickProps {
  day: PlanDay
  /** identifiant ESPN du joueur prévu */
  photo?: string
  plan: PlanDay[]
  options: Option[]
  /** la personne qui regarde est celle qui picke : elle peut changer son prépick */
  mine: boolean
  onChange: () => void
  onReset: () => void
}

function BestPick({ day, photo, plan, options, mine, onChange, onReset }: BestPickProps) {
  if (day.picked) {
    return (
      <div className="best">
        <PlayerPhoto id={photo} large />
        <span className="best-label">{mine ? 'Ton pick' : 'Pick déjà fait'}</span>
        <strong className="best-name">{day.picked}</strong>
      </div>
    )
  }
  const actions = mine && (
    <div className="best-actions">
      <button type="button" className="btn" onClick={onChange}>
        Changer
      </button>
      {day.chosen && (
        <button type="button" className="btn ghost" onClick={onReset}>
          Revenir au conseil
        </button>
      )}
    </div>
  )
  const best = day.pick
  if (!best && day.chosen) {
    return (
      <div className="best">
        <PlayerPhoto id={photo} large />
        <span className="best-label">Ton prépick, choisi par toi</span>
        <strong className="best-name">{day.chosen.name}</strong>
        <p>{day.chosen.problem === 'absent' ? 'Il est annoncé absent' : 'Il n’a pas de match ce soir-là'}&nbsp;: choisis un autre joueur ou reviens au conseil.</p>
        {actions}
      </div>
    )
  }
  if (!best) return <p className="muted advice-wait">{options.length === 0 ? 'Aucun joueur à conseiller ce jour-là.' : 'Le plan ne propose personne ce jour-là.'}</p>

  const saved = options
    .filter((o) => o.expected > best.expected)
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
      <PlayerPhoto id={photo} large />
      <span className="best-label">{day.chosen ? 'Ton prépick, choisi par toi' : mine ? 'Ton prépick, conseillé' : 'Le pick conseillé'}</span>
      <strong className="best-name">{candidate.name}</strong>
      <strong className="best-avg">
        {avgFormat.format(best.expected)}
        <span className="sr-only"> points TTFL attendus</span>
      </strong>
      <span className="best-match" title={matchupLabel(best.opponent)}>
        {candidate.team} {matchupSymbol(best.opponent)} {best.opponent.team.abbr} à {matchupTime(best.opponent)}
        {injury && `, ${injury.label.toLowerCase()}`}
      </span>
      <p>
        {day.duel && 'C’est un soir de confrontation. '}
        {`Moyenne de la saison\u00a0: ${avgFormat.format(stat.avg)}. `}
        {best.form !== undefined && Math.abs(best.form) >= VISIBLE_BONUS && `Forme récente\u00a0: ${signedFormat.format(best.form)}. `}
        {best.absent && best.absent.bonus >= VISIBLE_BONUS && `${without(best.absent.names)}\u00a0: ${signedFormat.format(best.absent.bonus)}. `}
        {day.chosen
          ? 'Le plan garde ton choix, même si un autre joueur paraît meilleur.'
          : saved.length > 0
            ? `${saved.length > 1 ? 'Mieux classés, mais gardés' : 'Mieux classé, mais gardé'} pour un autre soir\u00a0: ${enumerate(named)}.`
            : 'Aucun joueur mieux classé n’est gardé pour un autre soir.'}
      </p>
      {actions}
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

interface OptionRowProps {
  rank: number
  option: Option
  plan: PlanDay[]
  date: string
  goal: Goal
  /** absent si la personne ne peut pas choisir ce joueur en prépick */
  onChoose?: (candidate: Candidate) => void
}

function OptionRow({ rank, option, plan, date, goal, onChoose }: OptionRowProps) {
  const kept = !onChoose && goal === 'duels' ? keptFor(plan, option, date) : undefined
  const current = plan.find((d) => d.date === date)?.pick?.player.key === option.player.key
  const [open, setOpen] = useState(false)
  const { candidate, stat } = option.player
  const injury = candidate.injury && injuryBadge(candidate.injury.status)
  const { opponent } = option
  return (
    <li>
      <button type="button" className="advice-row" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="advice-rank">{rank}</span>
        <PlayerPhoto id={candidate.id} />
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
            {kept && <span className="badge kept">Gardé {shortDay(kept)}</span>}
            {onChoose && <PrepickBadge plan={plan} playerKey={option.player.key} date={date} />}
            {option.backToBack && <span className="badge muted">Match la veille</span>}
            {option.form !== undefined && Math.abs(option.form) >= VISIBLE_BONUS && (
              <span className={`badge ${option.form > 0 ? 'plus' : 'muted'}`}>
                {option.form > 0 ? 'En forme' : 'En baisse'} {signedFormat.format(option.form)}
              </span>
            )}
            {option.absent && option.absent.bonus >= VISIBLE_BONUS && (
              <span className="badge plus">Équipe diminuée {signedFormat.format(option.absent.bonus)}</span>
            )}
            {injury && <span className={`badge ${injury.cls}`}>{injury.label}</span>}
          </span>
        </span>
        <span className="avg">
          <strong>{avgFormat.format(option.expected)}</strong>
          <small>moy. {avgFormat.format(stat.avg)}</small>
        </span>
        <Icon name="bas" />
      </button>
      {open && <OptionDetail option={option} />}
      {open && onChoose && !current && (
        <div className="advice-choose">
          <button type="button" className="btn" onClick={() => onChoose(candidate)}>
            Choisir en prépick
          </button>
        </div>
      )}
    </li>
  )
}

function OptionDetail({ option }: { option: Option }) {
  const [games, setGames] = useState<GameLine[] | 'loading' | 'error'>('loading')
  const [mate, setMate] = useState<GameLine[]>()
  const { candidate, stat } = option.player
  const { id } = candidate
  const mateId = option.absent?.mainId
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
  useEffect(() => {
    if (!mateId) return
    let cancelled = false
    fetchPlayedGames(mateId).then(
      (g) => !cancelled && setMate(g),
      () => undefined, // la ligne « Sans … » n'est simplement pas montrée
    )
    return () => {
      cancelled = true
    }
  }, [mateId])

  const recent = Array.isArray(games) ? averageMinutes(games, 5) : undefined
  const usual = Array.isArray(games) ? averageMinutes(games) : undefined
  const alone = Array.isArray(games) && mate && mate.length > 0 ? formAverage(gamesWithout(games, mate), games.length) : undefined
  const parts = [
    option.form !== undefined && `forme récente ${signedFormat.format(option.form)}`,
    option.absent && `${without(option.absent.names).replace('Sans', 'sans')} ${signedFormat.format(option.absent.bonus)}`,
    option.backToBack && `match la veille ${signedFormat.format(-BACK_TO_BACK)}`,
  ].filter(Boolean)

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
      <p>
        Score attendu {avgFormat.format(option.expected)}&nbsp;: moyenne de la saison {avgFormat.format(stat.avg)}
        {parts.map((p) => `, ${p}`).join('')}.
      </p>
      {recent !== undefined && usual !== undefined && (
        <p>
          Temps de jeu&nbsp;: {Math.round(recent)} min sur les 5 derniers matchs, {Math.round(usual)} min sur la saison.
        </p>
      )}
      {option.absent && alone && (
        <p>
          Sans {option.absent.names[0]} cette saison&nbsp;: {avgFormat.format(alone.avg)} de moyenne en {plural(alone.games, 'match', 'matchs')}.
        </p>
      )}
      {candidate.injury && <p>Sa présence n’est pas sûre&nbsp;: vérifie avant la fermeture du deck.</p>}
      <p className="muted">La forme compte avec prudence&nbsp;: une bonne série se prolonge rarement en entier au match suivant.</p>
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

function PlanRow({ day, photo, onSelect, onChange }: { day: PlanDay; photo?: string; onSelect: () => void; onChange?: () => void }) {
  const o = day.pick
  return (
    <li className="plan-item">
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
        <PlayerPhoto id={photo} />
        <span className="player-id">
          <strong>{plannedName(day) ?? 'Personne à conseiller'}</strong>
          <small>
            {day.picked
              ? 'Pick déjà fait'
              : o && `${o.player.candidate.team} ${matchupSymbol(o.opponent)} ${o.opponent.team.abbr}${o.backToBack ? ', match la veille' : ''}${o.player.candidate.injury ? `, ${injuryBadge(o.player.candidate.injury.status).label.toLowerCase()}` : ''}`}
            {day.chosen?.problem && (day.chosen.problem === 'absent' ? 'Annoncé absent, à changer' : 'Pas de match, à changer')}
            {day.chosen && <span className="badge mine">Ton choix</span>}
          </small>
        </span>
        {o && <strong className="plan-avg">{avgFormat.format(o.expected)}</strong>}
      </button>
      {onChange && (
        <button type="button" className="link" aria-label={`Changer le prépick du ${shortDay(day.date)}`} onClick={onChange}>
          Changer
        </button>
      )}
    </li>
  )
}
