import { Component, type ReactNode } from 'react'
import { removeCache } from '../lib/espn'

/**
 * Une erreur d'affichage laisserait un écran vide, sans bouton pour en sortir dans l'appli installée.
 * Recharger vide aussi le cache ESPN, au cas où l'erreur viendrait d'une donnée enregistrée.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="card warn" role="alert">
        <h2>Cette page n’a pas pu s’afficher</h2>
        <p>Recharge l’appli. Ton équipe, tes favoris et tes historiques sont conservés.</p>
        <button
          className="btn"
          onClick={() => {
            removeCache()
            location.reload()
          }}
        >
          Recharger
        </button>
      </section>
    )
  }
}
