const PATHS = {
  // Onglets
  dispos: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3v18M5.8 5.5c3 3.6 3 9.4 0 13M18.2 5.5c-3 3.6-3 9.4 0 13',
  scores: 'M4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11A1.5 1.5 0 0 1 4.5 5ZM12 5v14M6.5 9.5h2.5V12H6.5v2.5H9M15 9.5h2.5v5H15M17.5 12h-2',
  classement: 'M3.5 20v-7.5h5.7M9.2 20V6h5.6v14M14.8 10h5.7v10M2.5 20h19',
  import: 'M12 3.5v11M7.5 10.5l4.5 4.5 4.5-4.5M4 15.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-3.5',
  equipe: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 19.5c.4-3.3 3-5.3 6.5-5.3s6.1 2 6.5 5.3M16 5a3.2 3.2 0 0 1 0 6.1M18 14.7c2 .8 3.2 2.5 3.5 4.8',
  installer: 'M8.5 2.5h7A1.5 1.5 0 0 1 17 4v16a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 20V4a1.5 1.5 0 0 1 1.5-1.5ZM12 7v7M9.3 11.5 12 14.2l2.7-2.7M10.5 18h3',
  // Actions et états
  actualiser: 'M20 5v5h-5M4 19v-5h5M19.3 10A8 8 0 0 0 5.6 7.3M4.7 14a8 8 0 0 0 13.7 2.7',
  alerte: 'M12 4 2.8 20h18.4L12 4ZM12 10.5v4M12 17.2v.1',
  gauche: 'M14.5 5.5 8 12l6.5 6.5',
  droite: 'M9.5 5.5 16 12l-6.5 6.5',
  bas: 'M6 9.5l6 6 6-6',
  fermer: 'M6 6l12 12M18 6 6 18',
  hausse: 'M12 7.5 18.5 17h-13L12 7.5Z',
  baisse: 'M12 16.5 5.5 7h13L12 16.5Z',
  /** à la place d'une photo manquante */
  joueur: 'M12 12.5a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4ZM3.8 22c.5-4.4 3.8-6.6 8.2-6.6s7.7 2.2 8.2 6.6',
  etoile: 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1L3.2 9.6l6.1-.8L12 3.2Z',
} as const

export type IconName = keyof typeof PATHS

interface Props {
  name: IconName
  /** intérieur plein (étoile d'un favori) */
  filled?: boolean
  /** à lire à voix haute ; sans lui, l'icône est décorative */
  label?: string
}

/** Icônes de l'appli, dessinées au même trait : contrairement aux emojis, elles suivent la couleur du texte et du thème. */
export const Icon = ({ name, filled, label }: Props) => (
  <svg className={`icon icon-${name}`} viewBox="0 0 24 24" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <path d={PATHS[name]} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
