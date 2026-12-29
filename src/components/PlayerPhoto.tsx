import { useState } from 'react'
import { playerPhoto } from '../lib/photo'
import { Icon } from './Icon'

/** Tête du joueur dans un rond, toujours à côté de son nom. Une silhouette la remplace si ESPN n'a pas sa photo. */
export function PlayerPhoto({ id, large }: { id?: string; large?: boolean }) {
  const src = playerPhoto(id, large)
  const [missing, setMissing] = useState<string>()
  return (
    <span className="photo" aria-hidden="true">
      {src && src !== missing ? (
        <img src={src} alt="" width={55} height={40} loading="lazy" decoding="async" onError={() => setMissing(src)} />
      ) : (
        <Icon name="joueur" />
      )}
    </span>
  )
}
