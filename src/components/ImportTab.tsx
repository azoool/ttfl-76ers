import { useMemo, useState } from 'react'
import type { Member } from '../lib/availability'
import { parseHistory, type Pick } from '../lib/parseHistory'
import { formatDayFr } from '../lib/dates'
import { plural } from '../lib/format'
import { friendlyError } from '../lib/team'
import { Icon } from './Icon'

interface Props {
  members: Member[]
  onImport: (name: string, picks: Pick[]) => Promise<void> | void
  /** Absent en mode équipe : on ne supprime pas un coéquipier depuis ici. */
  onRemove?: (id: string) => void
  /** Mode équipe : nom de l'équipe et pseudo de la personne sur cet appareil. */
  teamName?: string
  myName?: string
}

export function ImportTab({ members, onImport, onRemove, teamName, myName }: Props) {
  // Tant que rien n'est saisi, le pseudo de l'appareil (en équipe, il arrive après la première synchronisation).
  const [typedName, setTypedName] = useState<string>()
  const name = typedName ?? myName ?? ''
  const [text, setText] = useState('')
  const [done, setDone] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(() => parseHistory(text), [text])

  const changeText = (value: string) => {
    setText(value)
    setDone(undefined)
    setError(undefined)
  }

  const paste = async () => {
    try {
      changeText(await navigator.clipboard.readText())
    } catch {
      setError('Le navigateur n’autorise pas la lecture du presse-papiers : colle le tableau toi-même dans la case ci-dessus.')
    }
  }

  const canImport = name.trim().length > 0 && parsed.picks.length > 0 && !busy
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await onImport(name.trim(), parsed.picks)
      setDone(`${plural(parsed.picks.length, 'pick importé', 'picks importés')} pour ${name.trim()}${teamName ? ` dans ${teamName}` : ''}.`)
      setText('')
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  const first = parsed.picks[parsed.picks.length - 1]
  const last = parsed.picks[0]

  return (
    <>
      <section className="card">
        <h2>Importer un historique</h2>
        <ol className="steps">
          <li>
            Ouvre{' '}
            <a href="https://fantasy.trashtalk.co/?tpl=historique" target="_blank" rel="noopener noreferrer">
              TTFL → Mes decks → Historique
            </a>
            .
          </li>
          <li>Sélectionne tout le tableau (<kbd>Ctrl</kbd>+<kbd>A</kbd>, ou appui long → « Tout sélectionner ») et copie.</li>
          <li>Reviens ici et colle-le ci-dessous.</li>
        </ol>

        <label className="field">
          <span>Pseudo TTFL du joueur</span>
          <input
            value={name}
            onChange={(e) => setTypedName(e.target.value)}
            placeholder="ex. Knicko"
            autoCapitalize="off"
            autoCorrect="off"
            list={teamName ? 'member-names' : undefined}
          />
          {teamName && <datalist id="member-names">{members.map((m) => <option key={m.id} value={m.name} />)}</datalist>}
        </label>

        <label className="field">
          <span>Tableau copié depuis TTFL</span>
          <textarea
            value={text}
            onChange={(e) => changeText(e.target.value)}
            rows={6}
            placeholder="2026-11-16  Yaxel Lendeborg  28  8  3 …"
          />
        </label>
        <div className="row-actions">
          <button className="btn" onClick={paste}>
            Coller depuis le presse-papiers
          </button>
        </div>

        {text.trim() && (
          <div className={parsed.picks.length ? 'notice ok' : 'notice bad'} role="status">
            {parsed.picks.length ? (
              <>
                <strong>{plural(parsed.picks.length, 'pick reconnu', 'picks reconnus')}</strong>,{' '}
                {first.date === last.date ? `le ${formatDayFr(first.date)}` : `du ${formatDayFr(first.date)} au ${formatDayFr(last.date)}`}
              </>
            ) : (
              <>Aucun pick reconnu. Vérifie que tu as copié le tableau « Historique des decks ».</>
            )}
            {parsed.mismatches.length > 0 && (
              <div><Icon name="alerte" /> {plural(parsed.mismatches.length, 'ligne', 'lignes')} dont le score ne correspond pas à la formule TTFL.</div>
            )}
            {parsed.unknown.length > 0 && <div>{plural(parsed.unknown.length, 'ligne ignorée', 'lignes ignorées')}.</div>}
          </div>
        )}

        <button className="btn primary big" disabled={!canImport} onClick={submit}>
          {busy ? 'Envoi…' : teamName ? 'Importer dans l’équipe' : 'Importer'}
        </button>
        {error && (
          <div className="notice bad" role="alert">
            {error}
          </div>
        )}
        {done && (
          <div className="notice ok" role="status">
            {done}
          </div>
        )}
      </section>

      <section className="card">
        <h2>{teamName ? `Membres de ${teamName}` : 'Membres'} ({members.length})</h2>
        {members.length === 0 && <p className="muted">Personne pour l’instant. Importe le premier historique ci-dessus.</p>}
        <ul className="plain">
          {members.map((m) => (
            <li key={m.id} className="member-row">
              <div>
                <strong>{m.name}</strong>
                <div className="muted small">
                  {plural(m.picks.length, 'pick', 'picks')}{m.picks[0] ? `, dernier le ${formatDayFr(m.picks[0].date)}` : ''}
                </div>
              </div>
              {onRemove && (
                <button className="btn small" onClick={() => confirm(`Supprimer ${m.name} ?`) && onRemove(m.id)}>
                  Supprimer
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="muted small">
          {teamName
            ? 'Ces picks sont partagés avec les membres de l’équipe.'
            : 'Les données restent sur cet appareil. Rejoins une équipe (onglet Équipe) pour les partager.'}
        </p>
      </section>
    </>
  )
}
