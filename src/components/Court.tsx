import type { CSSProperties } from 'react'
import { franchiseColor, SIXERS_COLOR } from '../lib/franchises'

export interface Side {
  name: string
  /** total des picks de la nuit, quand il est connu */
  total?: number
}

interface Props {
  /** phrase complète, pour les lecteurs d'écran */
  label: string
  us: Side
  them: Side & { abbr: string; logo?: string }
}

const SIXERS_LOGO = 'https://a.espncdn.com/i/teamlogos/nba/500/phi.png'

/**
 * La confrontation du soir : un terrain vu de dessus, coupé par la ligne médiane. Notre moitié est en bleu 76ers, l'autre
 * à la couleur de la franchise affrontée. Avec les picks, chaque moitié porte le total de son équipe.
 */
export function Court({ label, us, them }: Props) {
  const scored = us.total !== undefined || them.total !== undefined
  const half = (side: Side, logo: string | undefined, color: string) => (
    <div className="court-half" style={{ '--franchise': color } as CSSProperties}>
      {logo ? <img className="court-logo" src={logo} alt="" width={34} height={34} /> : <span className="court-logo" />}
      <span className="court-name">{side.name}</span>
      {scored && <span className="court-total">{side.total ?? '–'}</span>}
    </div>
  )
  const spoken = scored ? `${label}. ${us.name} : ${us.total ?? 'pas encore de total'}. ${them.name} : ${them.total ?? 'pas encore de total'}.` : label
  return (
    <div className={`court${scored ? ' scored' : ''}`} role="img" aria-label={spoken}>
      <svg className="court-lines" aria-hidden="true">
        <line x1="50%" y1="0" x2="50%" y2="100%" />
        <circle cx="50%" cy="50%" r="20" />
        <circle cx="0" cy="50%" r="64" />
        <circle cx="100%" cy="50%" r="64" />
      </svg>
      {half(us, SIXERS_LOGO, SIXERS_COLOR)}
      {half(them, them.logo, franchiseColor(them.abbr))}
    </div>
  )
}
