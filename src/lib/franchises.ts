/**
 * La couleur de chaque franchise NBA (clé : sigle ESPN), prise dans ses couleurs officielles et choisie assez foncée
 * pour porter du texte blanc (≥ 4,5:1, vérifié par tests/couleurs.test.ts). Elle sert à une seule chose : dire
 * « cette équipe-là » (moitié de terrain de l'adversaire, en-tête de l'équipe dépliée).
 */
export const FRANCHISE_COLORS: Record<string, string> = {
  ATL: '#c8102e',
  BKN: '#33373d',
  BOS: '#00753a',
  CHA: '#00778b',
  CHI: '#ba0c2f',
  CLE: '#860038',
  DAL: '#00538c',
  DEN: '#1d3557',
  DET: '#1d428a',
  GS: '#1d428a',
  HOU: '#ba0c2f',
  IND: '#1b3f7a',
  LAC: '#a6192e',
  LAL: '#552583',
  MEM: '#4a6391',
  MIA: '#98002e',
  MIL: '#1b5632',
  MIN: '#236192',
  NO: '#7a5c35',
  NY: '#b34700',
  OKC: '#c23a14',
  ORL: '#0067a8',
  PHI: '#006bb6',
  PHX: '#5b2b82',
  POR: '#b3202a',
  SA: '#4b5359',
  SAC: '#5a2d81',
  TOR: '#b4122c',
  UTAH: '#4b2a7b',
  WSH: '#9e1b32',
}

/** Les 15 équipes de la conférence Est (sigles ESPN) ; les autres sont à l'Ouest. */
export const EAST: readonly string[] = ['ATL', 'BKN', 'BOS', 'CHA', 'CHI', 'CLE', 'DET', 'IND', 'MIA', 'MIL', 'NY', 'ORL', 'PHI', 'TOR', 'WSH']

export const SIXERS_COLOR = FRANCHISE_COLORS.PHI

/** Couleur de l'équipe, ou un gris-bleu neutre si ESPN envoie un sigle inconnu. */
export const franchiseColor = (abbr: string | undefined): string => FRANCHISE_COLORS[abbr ?? ''] ?? '#44546e'
