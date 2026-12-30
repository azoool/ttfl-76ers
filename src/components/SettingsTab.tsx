import { useState } from 'react'
import type { TeamApi } from '../hooks/useTeam'
import { formatDayFr } from '../lib/dates'
import { plural } from '../lib/format'
import { currentPlatform } from '../lib/install'
import { friendlyError } from '../lib/team'
import { CopyLink, InstallCard } from './InstallCard'
import { SyncCard } from './SyncCard'

interface Props {
  team: TeamApi
  /** le joueur choisi sur cet appareil */
  myName?: string
  /** lien à envoyer à un coéquipier */
  url: string
}

type Card = 'joueur' | 'inviter' | 'quitter'

/** Les réglages, ouverts en touchant son pseudo : ce qui ne sert que rarement, hors du menu. */
export function SettingsTab({ team, myName, url }: Props) {
  const [platform] = useState(currentPlatform)
  /** résultat de la dernière action, affiché dans la carte où elle a été lancée */
  const [msg, setMsg] = useState<{ card: Card; ok: boolean; text: string }>()
  const [busy, setBusy] = useState(false)
  const canShare = typeof navigator.share === 'function'

  const run = async (card: Card, action: () => Promise<void>, okText?: string) => {
    setBusy(true)
    setMsg(undefined)
    try {
      await action()
      if (okText) setMsg({ card, ok: true, text: okText })
    } catch (e) {
      setMsg({ card, ok: false, text: friendlyError(e) })
    } finally {
      setBusy(false)
    }
  }
  const notice = (card: Card) =>
    msg?.card === card && (
      <div className={`notice ${msg.ok ? 'ok' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>
        {msg.text}
      </div>
    )

  const share = async () => {
    try {
      await navigator.share({
        title: `${team.teamName ?? 'L’équipe'} sur TTFL`,
        text: `L’appli de l’équipe ${team.teamName ?? ''} : ouvre le lien et choisis ton nom.`,
        url,
      })
    } catch {
      // partage annulé
    }
  }

  const at = team.syncedAt ? new Date(team.syncedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : undefined

  return (
    <>
      <section className="card">
        <h2>{myName ? `Tu es ${myName}` : 'Ton joueur'}</h2>
        <p>L’appli s’en souvient sur cet appareil.</p>
        {notice('joueur')}
        <button type="button" className="btn" disabled={busy} onClick={() => void run('joueur', () => team.leave(false))}>
          Changer de joueur
        </button>
      </section>

      <section className="card">
        <h2>L’équipe {team.teamName}</h2>
        <p className="muted small">
          {team.status === 'loading' ? 'Synchronisation…' : at ? `À jour à ${at}.` : 'Pas encore synchronisé.'}{' '}
          <button type="button" className="link" onClick={() => void team.refresh()}>
            Actualiser
          </button>
        </p>
        {team.error && (
          <div className="notice bad" role="alert">
            {team.error}
          </div>
        )}
        <details>
          <summary>
            <strong>{plural(team.members.length, 'joueur', 'joueurs')} et leurs derniers picks</strong>
          </summary>
          <ul className="plain">
            {team.members.map((m) => (
              <li key={m.id} className="member-row">
                <div>
                  <strong>{m.name}</strong> {m.me && <span className="badge ok">toi</span>}
                  <div className="muted small">
                    {m.claimed ? '' : 'N’a pas encore ouvert l’appli. '}
                    {m.picks[0]
                      ? `${plural(m.picks.length, 'pick récent', 'picks récents')}, dernier le ${formatDayFr(m.picks[0].date)}`
                      : 'Aucun pick récent'}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className="card">
        <h2>Inviter un coéquipier</h2>
        <p>Envoie-lui le lien de l’équipe : il l’ouvre, touche son nom, et c’est fini.</p>
        <div className="row-actions">
          {canShare && (
            <button type="button" className="btn primary" onClick={share}>
              Partager le lien
            </button>
          )}
          <CopyLink url={url} />
        </div>
        <p className="muted small">
          Ce lien donne accès aux picks de l’équipe : ne le publie pas. S’il a trop circulé,{' '}
          <button
            type="button"
            className="link"
            onClick={() => confirm('Changer le lien ? L’ancien ne fonctionnera plus. Les joueurs déjà entrés dans l’appli le restent.') && void run('inviter', team.rotate, 'Nouveau lien créé.')}
            disabled={busy}
          >
            change-le
          </button>
          .
        </p>
        {notice('inviter')}
      </section>

      {!platform.standalone && <InstallCard platform={platform} url={url} />}

      <SyncCard team={team} />

      <section className="card">
        <h2>Quitter l’équipe</h2>
        <p>Tes picks sont supprimés de l’appli pour tout le monde. Tant que tu restes dans l’équipe sur TTFL, le relevé automatique te rajoutera.</p>
        {notice('quitter')}
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={() =>
            confirm('Quitter l’équipe ET supprimer tous tes picks partagés ? Cette action est définitive.') &&
            void run('quitter', () => team.leave(true))
          }
        >
          Quitter et tout supprimer
        </button>
      </section>
    </>
  )
}
