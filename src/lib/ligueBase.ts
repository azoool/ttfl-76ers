// Ligue des Franchises : dernier classement publié par @LigueTTFL repris tel quel, et noms courts des équipes. Le relevé Termux
// (public/releve-termux.mjs) part des mêmes valeurs : tests/rankings.test.ts vérifie que les deux copies sont identiques.

/** Totaux publiés après la nuit `day` (sigles ESPN). */
export const LIGUE_BASE: { day: string; points: Record<string, number> } = {
  day: '2026-12-29', // pick 66
  points: {
    IND: 26778, BOS: 26406, CHI: 26059, MIA: 26003, CHA: 25763, MIL: 25762, WSH: 25621, PHI: 25312, NY: 25204, DET: 25056,
    BKN: 25052, ORL: 25044, ATL: 24822, CLE: 24747, TOR: 24229,
    OKC: 26084, LAC: 26004, MIN: 25807, POR: 25749, GS: 25744, DEN: 25731, MEM: 25595, LAL: 25468, SA: 25416, PHX: 25254,
    HOU: 25075, DAL: 24986, UTAH: 24815, SAC: 24775, NO: 24383,
  },
}

export const TEAM_NAMES: Record<string, string> = {
  ATL: 'Hawks', BKN: 'Nets', BOS: 'Celtics', CHA: 'Hornets', CHI: 'Bulls', CLE: 'Cavaliers', DAL: 'Mavericks', DEN: 'Nuggets',
  DET: 'Pistons', GS: 'Warriors', HOU: 'Rockets', IND: 'Pacers', LAC: 'Clippers', LAL: 'Lakers', MEM: 'Grizzlies', MIA: 'Heat',
  MIL: 'Bucks', MIN: 'Timberwolves', NO: 'Pelicans', NY: 'Knicks', OKC: 'Thunder', ORL: 'Magic', PHI: '76ers', PHX: 'Suns',
  POR: 'Trail Blazers', SA: 'Spurs', SAC: 'Kings', TOR: 'Raptors', UTAH: 'Jazz', WSH: 'Wizards',
}
