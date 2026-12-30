import { useEffect, useState, type FormEvent } from 'react'
import type { TeamApi } from '../hooks/useTeam'
import { currentPlatform } from '../lib/install'
import { syncConfigured } from '../lib/supabaseConfig'
import { loadTeamCode, saveTeamCode, type TeamPreview } from '../lib/sync'
import { friendlyError, isUnknownCode, readInvite } from '../lib/team'
import { Icon } from './Icon'
import { InstallCard } from './InstallCard'

interface Props {
  team: TeamApi
  /** Code lu dans le lien d'équipe qui a ouvert l'appli. */
  joinCode?: string
}

/** La première page : qui, dans l'équipe, utilise cet appareil. Une fois choisi, l'appli ne le redemande plus. */
export function Welcome({ team, joinCode }: Props) {
  const [platform] = useState(currentPlatform)
  const [code, setCode] = useState(() => joinCode ?? loadTeamCode() ?? undefined)
  const [unknown, setUnknown] = useState(false)
  useEffect(() => {
    if (!joinCode) return
    setCode(joinCode)
    setUnknown(false)
  }, [joinCode])

  if (!syncConfigured) {
    return (
      <section className="card">
        <h2>Synchronisation non activée</h2>
        <p>L’appli a besoin d’une base Supabase pour connaître l’équipe et ses picks.</p>
        <p className="muted small">Voir supabase/README.md.</p>
      </section>
    )
  }
  return (
    <>
      {/* Choisir son joueur dans WhatsApp ou Instagram ne servirait à rien : le vrai navigateur le redemanderait. */}
      {platform.browser === 'inapp' && <InstallCard platform={platform} />}
      {code ? (
        <WhoAreYou
          key={code}
          team={team}
          code={code}
          onUnknown={() => {
            saveTeamCode(null)
            setCode(undefined)
            setUnknown(true)
          }}
        />
      ) : (
        <TeamLinkForm
          unknown={unknown}
          onCode={(c) => {
            setUnknown(false)
            setCode(c)
          }}
        />
      )}
    </>
  )
}

/** Sans lien d'équipe, l'appli ne sait pas de quels joueurs montrer la liste. */
function TeamLinkForm({ unknown, onCode }: { unknown: boolean; onCode: (code: string) => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(unknown ? 'Ce lien d’équipe ne marche pas ou plus. Demande le lien actuel à un coéquipier.' : undefined)

  const submit = (value: string) => {
    const code = readInvite(value)
    if (code) onCode(code)
    else setError('Ce n’est pas un lien d’équipe. Il se termine par /#/join/ et 8 caractères.')
  }
  const paste = async () => {
    try {
      const value = await navigator.clipboard.readText()
      setText(value)
      submit(value)
    } catch {
      setError('Le navigateur bloque la lecture du presse-papiers : colle le lien toi-même dans la case.')
    }
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    submit(text)
  }

  return (
    <form className="card" onSubmit={onSubmit}>
      <h2>Ouvre le lien de ton équipe</h2>
      <p>Il est dans la discussion de l’équipe. Tu peux aussi le copier et le coller ici : c’est à faire une seule fois.</p>
      {error && (
        <div className="notice bad" role="alert">
          {error}
        </div>
      )}
      <label className="field">
        <span>Lien ou code de l’équipe</span>
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError(undefined)
          }}
          placeholder="https://…/#/join/ABCD2345"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>
      <div className="row-actions">
        {typeof navigator.clipboard?.readText === 'function' && (
          <button type="button" className="btn primary" onClick={paste}>
            Coller le lien
          </button>
        )}
        <button type="submit" className="btn" disabled={!text.trim()}>
          Continuer
        </button>
      </div>
    </form>
  )
}

type Load = { status: 'loading' } | { status: 'error'; message: string } | ({ status: 'ok' } & TeamPreview)

function WhoAreYou({ team, code, onUnknown }: { team: TeamApi; code: string; onUnknown: () => void }) {
  const { preview, join } = team
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  /** joueur déjà choisi sur un autre appareil, à confirmer */
  const [confirming, setConfirming] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState(team.error)

  useEffect(() => {
    let cancelled = false
    setLoad({ status: 'loading' })
    preview(code)
      .then((p) => {
        if (cancelled) return
        saveTeamCode(code)
        const members = [...p.members].sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
        setLoad({ status: 'ok', teamName: p.teamName, members })
      })
      .catch((e) => {
        if (cancelled) return
        if (isUnknownCode(e)) onUnknown()
        else setLoad({ status: 'error', message: friendlyError(e) })
      })
    return () => {
      cancelled = true
    }
    // `onUnknown` ne sert qu'à la réponse : le recréer ne doit pas relancer la lecture.
  }, [code, preview, attempt])

  const choose = async (name: string) => {
    setBusy(name)
    setError(undefined)
    try {
      await join(code, name) // l'appli s'ouvre dès que l'équipe est liée à l'appareil
    } catch (e) {
      setError(friendlyError(e))
      setBusy(undefined)
    }
  }

  if (load.status === 'loading') {
    return (
      <section className="card">
        <h2>Qui es-tu ?</h2>
        <p role="status">Chargement des joueurs de l’équipe…</p>
      </section>
    )
  }
  if (load.status === 'error') {
    return (
      <section className="card">
        <h2>Qui es-tu ?</h2>
        <div className="notice bad" role="alert">
          {load.message}
        </div>
        <button type="button" className="btn primary" onClick={() => setAttempt((n) => n + 1)}>
          Réessayer
        </button>
      </section>
    )
  }

  return (
    <section className="card welcome">
      <h2>Qui es-tu ?</h2>
      <p>Touche ton nom dans l’équipe {load.teamName}. L’appli s’en souviendra sur cet appareil.</p>
      <p className="muted small">Tes picks passés sont visibles par les membres de l’équipe.</p>
      {error && (
        <div className="notice bad" role="alert">
          {error}
        </div>
      )}
      <ul className="plain who-list">
        {load.members.map((m) => (
          <li key={m.name}>
            <button
              type="button"
              className="who-row"
              disabled={busy !== undefined}
              aria-expanded={m.claimed ? confirming === m.name : undefined}
              onClick={() => (m.claimed ? setConfirming(confirming === m.name ? undefined : m.name) : void choose(m.name))}
            >
              <strong>{m.name}</strong>
              {busy === m.name ? <span className="muted small">Connexion…</span> : <Icon name={confirming === m.name ? 'bas' : 'droite'} />}
            </button>
            {confirming === m.name && (
              <div className="who-confirm">
                <p>{m.name} est déjà choisi sur un autre appareil. Si c’est bien toi, continue ici : l’autre te redemandera qui tu es.</p>
                <button type="button" className="btn primary" disabled={busy !== undefined} onClick={() => void choose(m.name)}>
                  Oui, c’est moi
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void choose(typed.trim())
          }}
        >
          <label className="field">
            <span>Ton pseudo TTFL</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="ex. Knicko" autoCapitalize="off" autoCorrect="off" maxLength={40} autoFocus />
          </label>
          <button type="submit" className="btn primary" disabled={!typed.trim() || busy !== undefined}>
            {busy !== undefined ? 'Connexion…' : 'Entrer dans l’équipe'}
          </button>
        </form>
      ) : (
        <button type="button" className="link" onClick={() => setAdding(true)}>
          Je ne suis pas dans la liste
        </button>
      )}
    </section>
  )
}
