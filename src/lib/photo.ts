/**
 * Portrait officiel NBA d'un joueur, détouré, réduit par le serveur d'images d'ESPN : environ 17 Ko, ou 35 Ko en grand.
 * Le 29 décembre 2026, 526 des 529 joueurs des effectifs en avaient un ; pour les autres, ESPN répond 404.
 * Sans vrai identifiant ESPN (le box score met parfois le nom à la place), pas d'adresse.
 */
export function playerPhoto(id: string | undefined, large = false): string | undefined {
  if (!id || !/^\d+$/.test(id)) return undefined
  return `https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/${id}.png&${large ? 'w=220&h=160' : 'w=150&h=109'}`
}
