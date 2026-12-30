import { useCallback, useEffect, useState } from 'react'
import { currentPlatform } from './lib/install'
import { inviteUrl, parseRoute, TABS, type Route, type Tab } from './lib/team'
import { useTeam } from './hooks/useTeam'
import { fetchOpponentPicks } from './lib/sync'
import { ClassementTab } from './components/ClassementTab'
import { DisposTab } from './components/DisposTab'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Icon } from './components/Icon'
import { InstallCard } from './components/InstallCard'
import { ScoresTab } from './components/ScoresTab'
import { SettingsTab } from './components/SettingsTab'
import { Welcome } from './components/Welcome'

const DISMISS_KEY = 'ttfl76.installBannerDismissed'

export default function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash))
  const team = useTeam()
  const [platform] = useState(currentPlatform)
  const [showInstall, setShowInstall] = useState(false)
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const tab = route.tab
  const go = useCallback((t: Tab) => {
    location.hash = `/${t}`
    setRoute({ tab: t })
    setShowInstall(false)
    window.scrollTo(0, 0)
  }, [])

  // Le lien d'équipe a servi, ou on change de joueur depuis les réglages : l'appli s'ouvrira sur sa page d'accueil.
  const inTeam = team.link !== null
  useEffect(() => {
    if (inTeam ? route.joinCode : route.tab === 'reglages') {
      history.replaceState(null, '', '#/dispos')
      setRoute({ tab: 'dispos' })
    }
  }, [inTeam, route])

  const me = team.members.find((m) => m.me)
  const teamId = team.link?.teamId
  const loadOpponent = useCallback((date: string) => (teamId ? fetchOpponentPicks(teamId, date) : Promise.resolve(null)), [teamId])

  const dismissBanner = () => {
    setBannerDismissed(true)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // sans importance
    }
  }

  const syncedAt = team.syncedAt
    ? new Date(team.syncedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : undefined

  if (!team.link) {
    return (
      <div className="app">
        <header className="topbar">
          <h1>TTFL 76ersFR</h1>
        </header>
        <main className="content alone">
          <Welcome team={team} joinCode={route.joinCode} />
        </main>
      </div>
    )
  }

  // « Profil » : le choix des membres comptés est mémorisé pour ce joueur, sur cet appareil.
  const countedScope = `team:${team.link.teamId}:${team.link.memberId}`
  const url = inviteUrl(`${location.origin}${location.pathname}`, team.inviteCode ?? team.link.inviteCode)
  const showBanner = !bannerDismissed && tab !== 'reglages' && !platform.standalone

  return (
    <div className="app">
      <header className="topbar">
        <h1>TTFL 76ersFR</h1>
        {(tab === 'dispos' || tab === 'scores') && (
          <button className={`sync${team.status === 'loading' ? ' loading' : ''}`} onClick={() => void team.refresh()}>
            <span className="sr-only">Actualiser les picks de l’équipe. {syncedAt && 'À jour à '}</span>
            {syncedAt ?? (team.status === 'loading' ? 'Mise à jour…' : 'Pas à jour')}
            <Icon name="actualiser" />
          </button>
        )}
        <button className="me" onClick={() => go('reglages')} aria-current={tab === 'reglages' ? 'page' : undefined}>
          <Icon name="joueur" />
          <span className="me-name">{me?.name ?? 'Réglages'}</span>
          {me && <span className="sr-only"> : réglages</span>}
        </button>
      </header>

      <main className="content">
        {showBanner && (
          <div className="banner">
            <span>Installe l’appli sur ton écran d’accueil</span>
            <span className="banner-actions">
              <button className="btn small primary" onClick={() => setShowInstall(!showInstall)} aria-expanded={showInstall}>
                Comment ?
              </button>
              <button className="btn small icon-only" onClick={dismissBanner} aria-label="Masquer">
                <Icon name="fermer" />
              </button>
            </span>
          </div>
        )}
        {showBanner && showInstall && <InstallCard platform={platform} url={url} />}

        {(tab === 'dispos' || tab === 'scores') && team.error && (
          <div className="notice bad" role="alert">
            {team.error}
          </div>
        )}
        <ErrorBoundary key={tab}>
          {tab === 'dispos' && <DisposTab members={team.members} loading={!team.error} meId={me?.id} scope={countedScope} />}
          {tab === 'scores' && (
            <ScoresTab
              members={team.members}
              onRefresh={() => void team.refresh()}
              teamName={team.teamName}
              loadOpponent={loadOpponent}
            />
          )}
          {tab === 'classement' && <ClassementTab key={team.link.teamId} teamId={team.link.teamId} myName={me?.name} />}
          {tab === 'reglages' && <SettingsTab team={team} myName={me?.name} url={url} />}
        </ErrorBoundary>
      </main>

      <nav className="tabbar" aria-label="Navigation">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <Icon name={t.id} />
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
