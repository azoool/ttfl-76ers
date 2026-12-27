import { useEffect, useState, type ReactNode } from 'react'
import { addDays, formatDayFr } from '../lib/dates'
import { duelFollowUp, duelHeadline, stripDays, theTeam, tileTag, weekdayShort, type Duel } from '../lib/duels'
import { fetchSixersDuels } from '../lib/espn'
import { matchupWhen } from '../lib/matchups'
import { Court, type Side } from './Court'
import { Icon } from './Icon'

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ok'; duels: Duel[] }

interface Props {
  /** jour affiché */
  date: string
  today: string
  onSelect: (date: string) => void
  /** ce qui se passe ce jour-là, sous la date */
  note?: ReactNode
  /** picks connus : les deux équipes TTFL et leur total, à la place des noms des franchises */
  score?: { us: Side; them: Partial<Side> }
}

/** Choix du jour (frise de sept jours et flèches), puis la confrontation TTFL de ce jour-là. */
export function DuelStrip({ date, today, onSelect, note, score }: Props) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    fetchSixersDuels().then(
      (duels) => !cancelled && setLoad({ status: 'ok', duels }),
      () => !cancelled && setLoad({ status: 'error' }),
    )
    return () => {
      cancelled = true
    }
  }, [reload])

  const duels = load.status === 'ok' ? load.duels : undefined
  const duelOn = (day: string) => duels?.find((d) => d.date === day)
  const shown = duelOn(date)

  return (
    <>
      <div className="duelstrip" role="group" aria-label="Choix du jour">
        {stripDays(date, today).map((day) => {
          const duel = duelOn(day)
          const about = !duels ? '' : duel ? `, confrontation contre ${theTeam(duel.nickname)}` : ', pas de confrontation'
          return (
            <button
              key={day}
              type="button"
              className={`duelday ${duel ? 'duel' : ''} ${day === date ? 'selected' : ''}`}
              aria-pressed={day === date}
              aria-current={day === today ? 'date' : undefined}
              aria-label={`${formatDayFr(day)}${about}`}
              onClick={() => onSelect(day)}
            >
              <span>{weekdayShort(day)}</span>
              <strong>{Number(day.slice(8))}</strong>
              {/* tant que le calendrier n'est pas là, on n'annonce pas « pas de confrontation » */}
              <small>{duel ? tileTag(duel) : duels ? '' : load.status === 'error' ? '?' : '…'}</small>
            </button>
          )
        })}
      </div>

      <div className="dayline">
        <button type="button" className="arrow" onClick={() => onSelect(addDays(date, -1))} aria-label="Jour précédent">
          <Icon name="gauche" />
        </button>
        <div className="dayline-text">
          <div className="dayline-head">
            <h2 aria-live="polite">{matchupWhen(date, today)}</h2>
            {date !== today && (
              <button type="button" className="link" onClick={() => onSelect(today)}>
                Revenir à ce soir
              </button>
            )}
          </div>
          <p>{note}</p>
        </div>
        <button type="button" className="arrow" onClick={() => onSelect(addDays(date, 1))} aria-label="Jour suivant">
          <Icon name="droite" />
        </button>
      </div>

      {shown ? (
        <Court
          label={duelHeadline(shown, date, today)}
          us={score?.us ?? { name: '76ers' }}
          them={{ name: score?.them.name ?? shown.nickname, total: score?.them.total, abbr: shown.abbr, logo: shown.logo }}
        />
      ) : (
        <p className="noduel">
          {duels ? (
            `Pas de confrontation. ${duelFollowUp(duels, date, today).replace(' :', '\u00a0:')}.`
          ) : load.status === 'loading' ? (
            'Chargement du calendrier des 76ers…'
          ) : (
            <>
              Calendrier des 76ers indisponible.{' '}
              <button type="button" className="link" onClick={() => setReload((n) => n + 1)}>
                Réessayer
              </button>
            </>
          )}
        </p>
      )}
    </>
  )
}
