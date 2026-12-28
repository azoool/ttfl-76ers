// Prépicks choisis à la main. Sans choix, le prépick d'un soir est le joueur conseillé par le plan : rien à enregistrer.
// Ils restent sur l'appareil, et ne font pas le pick sur le site TTFL.

/** Jour (YYYY-MM-DD) → joueur choisi, avec la même clé que les favoris. */
export type Prepicks = Record<string, { key: string; name: string }>

/**
 * Choisit ce joueur pour ce jour. Un joueur ne sert qu'une fois dans le plan (verrou de 30 jours) : s'il était déjà choisi
 * pour un autre jour, il change de jour. Les jours passés sont oubliés.
 */
export function setPrepick(list: Prepicks, date: string, player: { key: string; name: string }, today: string): Prepicks {
  const others = Object.entries(list).filter(([d, p]) => d >= today && d !== date && p.key !== player.key)
  return { ...Object.fromEntries(others), [date]: { key: player.key, name: player.name } }
}

/** Ces jours reviennent au joueur conseillé. */
export const removePrepicks = (list: Prepicks, dates: string[]): Prepicks =>
  Object.fromEntries(Object.entries(list).filter(([d]) => !dates.includes(d)))

/** `scope` (équipe + identité sur l'appareil, et membre) → ses prépicks. Ce qui est mal formé est ignoré. */
export function parsePrepicks(raw: string | null): Record<string, Prepicks> {
  if (!raw) return {}
  try {
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
    const out: Record<string, Prepicks> = {}
    for (const [scope, days] of Object.entries(data)) {
      if (!days || typeof days !== 'object') continue
      const valid = Object.entries(days as Record<string, { key?: unknown; name?: unknown } | null>).flatMap(([date, p]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(date) && typeof p?.key === 'string' && typeof p.name === 'string' ? [[date, { key: p.key, name: p.name }] as const] : [],
      )
      out[scope] = Object.fromEntries(valid)
    }
    return out
  } catch {
    return {}
  }
}

const STORAGE_KEY = 'ttfl76.prepicks.v1'

function readStore(): Record<string, Prepicks> {
  try {
    return parsePrepicks(localStorage.getItem(STORAGE_KEY))
  } catch {
    return {} // stockage indisponible (navigation privée, etc.)
  }
}

export const loadPrepicks = (scope: string): Prepicks => readStore()[scope] ?? {}

export function savePrepicks(scope: string, list: Prepicks): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readStore(), [scope]: list }))
  } catch {
    // quota dépassé ou stockage bloqué : le choix reste valable jusqu'à la fermeture de la page
  }
}
