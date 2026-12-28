import { describe, expect, it } from 'vitest'
import { parsePrepicks, removePrepicks, setPrepick } from '../src/lib/prepicks'

const sga = { key: 'id:1', name: 'Shai' }
const wemby = { key: 'id:2', name: 'Victor' }

describe('prépicks', () => {
  it('un joueur déjà choisi change de jour ; les jours passés sont oubliés', () => {
    const list = { '2026-12-20': wemby, '2027-01-06': sga, '2027-01-08': wemby }
    expect(setPrepick(list, '2026-12-29', sga, '2026-12-28')).toEqual({ '2027-01-08': wemby, '2026-12-29': sga })
  })
  it('remplace le choix du même jour, et revient au conseil', () => {
    const list = setPrepick({ '2026-12-29': wemby }, '2026-12-29', sga, '2026-12-28')
    expect(list).toEqual({ '2026-12-29': sga })
    expect(removePrepicks(list, ['2026-12-29'])).toEqual({})
  })
  it('ignore un stockage illisible ou mal formé', () => {
    for (const raw of [null, 'x', '[]', 'null', '{"a":null}']) expect(parsePrepicks(raw)).toEqual({})
    expect(parsePrepicks(JSON.stringify({ a: { '2026-12-29': sga, demain: sga, '2026-12-30': { key: 1 }, '2026-12-31': null } }))).toEqual({ a: { '2026-12-29': sga } })
  })
})
