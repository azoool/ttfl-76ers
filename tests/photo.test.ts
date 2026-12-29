import { describe, expect, it } from 'vitest'
import { playerPhoto } from '../src/lib/photo'

describe('playerPhoto', () => {
  it('adresse du portrait officiel d’après l’identifiant ESPN, réduit à la taille utile', () => {
    expect(playerPhoto('3112335')).toBe('https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/3112335.png&w=150&h=109')
    expect(playerPhoto('3112335', true)).toBe('https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/3112335.png&w=220&h=160')
  })

  it('aucune adresse sans vrai identifiant (le box score met parfois le nom à la place)', () => {
    expect(playerPhoto(undefined)).toBeUndefined()
    expect(playerPhoto('')).toBeUndefined()
    expect(playerPhoto('Jayson Tatum')).toBeUndefined()
  })
})
