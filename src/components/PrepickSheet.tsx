import { useEffect, useRef, useState } from 'react'
import type { Candidate } from '../lib/availability'
import { avgFormat } from '../lib/format'
import { matchupLabel, matchupSymbol, matchupTime, matchupWhen } from '../lib/matchups'
import { type Option, type PlanDay } from '../lib/plan'
import { playerKey } from '../lib/ttfl'
import { PlayerPhoto } from './PlayerPhoto'
import { PrepickBadge } from './PrepickBadge'
import { injuryBadge } from './PlayerRow'

/** Joueurs montrés sans recherche, et résultats montrés au plus. */
const SHOWN = 15

interface Props {
  date: string
  today: string
  /** joueurs libres ce soir-là, du plus grand score attendu au plus petit */
  options: Option[]
  plan: PlanDay[]
  onChoose: (candidate: Candidate) => void
  onClose: () => void
}

/** Le choix d'un prépick : les joueurs libres d'un soir, avec le jour où chacun est déjà prévu. */
export function PrepickSheet({ date, today, options, plan, onChoose, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  const close = () => ref.current?.close()

  const q = playerKey(query)
  const found = options.map((option, i) => ({ option, rank: i + 1 })).filter(({ option }) => playerKey(option.player.candidate.name).includes(q))
  return (
    // Toucher le fond ferme la fenêtre ; Échap et « retour » passent par `onClose`.
    <dialog ref={ref} className="sheet" aria-labelledby="prepick-titre" onClose={onClose} onClick={(e) => e.target === ref.current && close()}>
      <div className="sheet-head">
        <h2 id="prepick-titre">Ton prépick, {matchupWhen(date, today).toLowerCase()}</h2>
        <button type="button" className="btn small" onClick={close}>
          Fermer
        </button>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher un joueur libre…" aria-label="Chercher un joueur libre" />
      </div>
      {found.length === 0 && (
        <p className="muted sheet-empty" role="status">
          {options.length === 0 ? 'Aucun joueur libre ce soir-là.' : 'Aucun joueur libre à ce nom ce soir-là.'}
        </p>
      )}
      <ol className="plain advice-list">
        {found.slice(0, SHOWN).map(({ option, rank }) => {
          const { candidate, key } = option.player
          const { opponent } = option
          const injury = candidate.injury && injuryBadge(candidate.injury.status)
          return (
            <li key={key}>
              <button
                type="button"
                className="advice-row"
                onClick={() => {
                  onChoose(candidate)
                  close()
                }}
              >
                <span className="advice-rank">{rank}</span>
                <PlayerPhoto id={candidate.id} />
                <span className="player-id">
                  <span className="player-name">
                    <strong>{candidate.name}</strong>
                    <span className="player-pos">{[candidate.team, candidate.position].filter(Boolean).join(' ')}</span>
                  </span>
                  <span className="tonight" title={matchupLabel(opponent)}>
                    <span>{matchupSymbol(opponent)}</span>
                    <strong>{opponent.team.abbr}</strong>
                    <span>à {matchupTime(opponent)}</span>
                    <PrepickBadge plan={plan} playerKey={key} date={date} />
                    {injury && <span className={`badge ${injury.cls}`}>{injury.label}</span>}
                  </span>
                </span>
                <span className="avg">
                  <strong>{avgFormat.format(option.expected)}</strong>
                  <small>attendus</small>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </dialog>
  )
}
