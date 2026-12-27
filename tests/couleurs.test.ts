import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error : programme Node sans types
import { FRANCHISES } from '../public/releve-termux.mjs'
import { FRANCHISE_COLORS, franchiseColor } from '../src/lib/franchises'

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Variables de couleur des deux thèmes, lues dans la feuille de style. */
function themes(): Record<'clair' | 'sombre', Record<string, string>> {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const read = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]))
  const [light, dark] = css.split('@media (prefers-color-scheme: dark)')
  const clair = read(light.slice(0, light.indexOf('}')))
  return { clair, sombre: { ...clair, ...read(dark.slice(0, dark.indexOf('}'))) } }
}

describe('couleurs des franchises', () => {
  it('une couleur pour chacune des 30 équipes, lisible sous du texte blanc', () => {
    expect(Object.keys(FRANCHISE_COLORS).sort()).toEqual(Object.keys(FRANCHISES).sort())
    const weak = Object.entries(FRANCHISE_COLORS).filter(([, c]) => contrast(c, '#ffffff') < 4.5)
    expect(weak).toEqual([])
  })
  it('sigle inconnu : une couleur neutre, lisible elle aussi', () => {
    expect(contrast(franchiseColor('XXX'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(franchiseColor(undefined)).toBe(franchiseColor('XXX'))
  })
})

describe('contraste des deux thèmes (WCAG AA)', () => {
  // [texte ou trait, fond, minimum]
  const pairs: [string, string, number][] = [
    ['text', 'bg', 4.5],
    ['text', 'surface', 4.5],
    ['muted', 'bg', 4.5],
    ['muted', 'surface', 4.5],
    ['accent-text', 'accent', 4.5],
    ['accent-ink', 'bg', 4.5],
    ['accent-ink', 'surface', 4.5],
    ['live', 'surface', 4.5],
    ['live', 'bg', 4.5],
    ['ok', 'bg', 4.5],
    ['ok', 'surface', 4.5],
    ['warn', 'bg', 4.5],
    ['warn', 'surface', 4.5],
    ['bad', 'bg', 4.5],
    ['bad', 'surface', 4.5],
    ['ok', 'ok-bg', 4.5],
    ['warn', 'warn-bg', 4.5],
    ['bad', 'bad-bg', 4.5],
    ['star', 'surface', 3],
    ['star', 'bg', 3],
    ['field-border', 'surface', 3],
    ['field-border', 'bg', 3],
    ['focus', 'bg', 3],
    ['focus', 'surface', 3],
  ]
  for (const [theme, vars] of Object.entries(themes())) {
    it(`thème ${theme}`, () => {
      const weak = pairs
        .map(([fg, bg, min]) => ({ pair: `${fg} / ${bg}`, ratio: vars[fg] && vars[bg] ? contrast(vars[fg], vars[bg]) : 0, min }))
        .filter((p) => p.ratio < p.min)
      expect(weak).toEqual([])
    })
  }
})
