#!/usr/bin/env node
// TTFL 76ersFR — relevé automatique des picks, version téléphone Android (Termux).
//
// Pour qui : celles et ceux qui n'ont pas de navigateur acceptant les scripts (Chrome sur Android, par exemple).
// Ce que ça fait, en arrière-plan, une fois par jour : se connecte à TTFL avec les deux cookies « se souvenir de moi »
// de TON compte, lit la page équipe, le profil de chaque coéquipier (ses 5 derniers picks), ton profil et ton historique,
// envoie les picks PASSÉS à l'appli d'équipe, puis te notifie : relevé fait, ou pourquoi il a échoué.
// Le matin, il regarde aussi toutes les 15 min si TTFL a mis à jour les classements, et les envoie une fois que c'est fait.
//
// Ce qu'il ne fait pas : aucun mot de passe n'est saisi, aucun captcha n'est contourné (la connexion avec captcha reste
// celle de ton navigateur), et rien ne quitte ton téléphone en dehors des picks et des classements envoyés à l'appli.
// Les cookies et le code de synchronisation sont gardés dans config.json, lisible par toi seul (chmod 600).
// ⚠️ Les cookies TTFLmail / TTFLhash équivalent à ton identifiant TTFL : ne les partage avec personne.
//
// Utilisation : voir « node releve-termux.mjs help », ou le guide dans les réglages de l'appli (toucher son pseudo, en haut).

import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseHTML } from 'linkedom'

export const VERSION = '1.11.0'

const TTFL = 'https://fantasy.trashtalk.co'
/** Site de l'appli d'équipe : le programme y récupère ses mises à jour. */
const SITE = 'https://azoool.github.io/ttfl-76ers/'
/** Au plus une recherche de mise à jour toutes les 6 h. */
const UPDATE_EVERY_MS = 6 * 3_600_000
const SUPABASE_URL = 'https://kyrzethmknbiwxmkcyet.supabase.co'
// Clé publique (faite pour être visible) : le code de synchronisation de l'équipe est le vrai secret.
const SUPABASE_KEY = 'sb_publishable_3Ov7ZQPEb1B2koGlS1odow_gHo25Yoq'
const USER_AGENT = `ttfl-76ers-releve/${VERSION} (Termux; usage personnel)`
const JOB_ID = 76
// Le programme décide lui-même s'il y a quelque chose à faire ; sans rien à faire, il ne touche pas au réseau.
const JOB_PERIOD_MS = 3 * 3_600_000 // relevé du matin seul
export const JOB_PERIOD_NIGHT_MS = 30 * 60_000 // avec le relevé de la nuit : un passage toutes les 30 min
export const JOB_PERIOD_RANKINGS_MS = 15 * 60_000 // avec les classements : toutes les 15 min, le minimum d'Android
/** Écart minimal entre deux essais d'un même relevé de picks (une douzaine de pages) : il garde son rythme de 30 min. */
const RETRY_GAP_MS = 20 * 60_000
const ESPN_SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard'
/**
 * Le relevé de la nuit n'a lieu que dans les 8 h qui suivent l'affichage des picks (minuit). Tant que les picks ne sont pas là,
 * chaque passage (toutes les 30 min) réessaie : TTFL peut les montrer en retard.
 */
const NIGHT_WINDOW_MS = 8 * 3_600_000
const NIGHT_MAX_ATTEMPTS = 24
/**
 * Le relevé de la nuit part à 00:03 (Paris), même quand le deck ferme plus tôt : le 12 décembre 2026, deck fermé à
 * 23:00, TTFL n'affichait encore aucun pick à 23:15.
 */
export const NIGHT_DELAY_MS = 3 * 60_000
/** Un passage qui tombe moins de 90 min avant ce moment attend sur place (téléphone éveillé) au lieu de repasser trop tard. */
export const NIGHT_WAIT_MAX_MS = 90 * 60_000
/** Si TTFL ne montre encore aucun pick, deuxième essai 7 min plus tard, pendant la même attente. */
export const NIGHT_RETRY_MS = 7 * 60_000
/** Classements : premier essai à 8 h (heure de Paris), puis tous les quarts d'heure jusqu'à la mise à jour, 20 h au plus tard. */
const RANKINGS_FROM_HOUR = 8
const RANKINGS_TO_HOUR = 20
/**
 * Android peut ne plus rien lancer quand le téléphone dort (constaté : plus de 6 h sans aucun passage). Après un
 * soir de match, le passage qui a relevé la nuit (sinon le premier après minuit) reste donc sur place, téléphone éveillé, et
 * fait lui-même un passage par quart d'heure pile jusqu'à ce que les classements soient à jour (midi au plus tard).
 */
const MORNING_TO_HOUR = 12
const QUARTER_MS = 15 * 60_000
const MORNING_MAX_PASSES = (MORNING_TO_HOUR * 3_600_000) / QUARTER_MS + 1
/** Une page illisible ou un refus ne doit pas faire interroger TTFL toute la journée : 16 échecs (4 h), puis on attend demain. */
const RANKINGS_MAX_FAILS = 16
/** Points gagnés en une nuit par un compte de franchise (10 picks) : bien plus que 50 ; une correction de score, bien moins. */
const NIGHT_MIN_GAIN = 50
const REMEMBER_COOKIES = ['TTFLmail', 'TTFLhash']
/** Franchise NBA de l'équipe : son adversaire du soir donne l'équipe TTFL adverse. */
const OWN_FRANCHISE = 'PHI'
/** Comptes de franchise TTFL (page « Comptes de franchise ») par abréviation ESPN : nom et identifiant de la page équipe. */
export const FRANCHISES = {
  ATL: ['Hawksperts', 9233],
  BKN: ['Nets_FRA', 14947],
  BOS: ['Celticsfr', 4839],
  CHA: ['HornetsFR_', 9544],
  CHI: ['BullsWin', 4303],
  CLE: ['CAVSTTFL', 4727],
  DAL: ['Mavs Fr', 13627],
  DEN: ['DenverTTFL', 6115],
  DET: ['DPistonsFR', 6451],
  GS: ['Dubnation', 6614],
  HOU: ['RocketsFr', 17466],
  IND: ['PacersTTFL', 30885],
  LAC: ['#ClippsFR', 224],
  LAL: ['LakersTTFL', 11427],
  MEM: ['Grizzlies TTFL', 25094],
  MIA: ['Heat_Fra', 9300],
  MIL: ['Bucks TTFL', 33696],
  MIN: ['TWolvesFr', 22007],
  NO: ['PelicanoFr', 16168],
  NY: ['KnicksFRA', 10813],
  OKC: ['ThunderFR', 20972],
  ORL: ['OrlandoFR', 15675],
  PHI: ['76ersFR', 1060],
  PHX: ['Sunsfr', 19147],
  POR: ['blazersfra', 3555],
  SA: ['SASTTFL', 32542],
  SAC: ['KingsTeam', 10716],
  TOR: ['RaptorsFR', 17087],
  UTAH: ['UtahJazzFr', 22261],
  WSH: ['Wizards_fr', 22877],
}

/**
 * Ligue des Franchises (@LigueTTFL) : dernier classement publié repris tel quel, après la nuit `day`. Les nuits suivantes
 * s'y ajoutent (voir `ligueRanking`). Pour recaler : recopier un classement plus récent ici ET dans src/lib/ligueBase.ts
 * (un test vérifie qu'ils sont identiques), puis augmenter VERSION.
 */
export const LIGUE_BASE = {
  day: '2026-12-29', // pick 66
  points: {
    IND: 26778, BOS: 26406, CHI: 26059, MIA: 26003, CHA: 25763, MIL: 25762, WSH: 25621, PHI: 25312, NY: 25204, DET: 25056,
    BKN: 25052, ORL: 25044, ATL: 24822, CLE: 24747, TOR: 24229,
    OKC: 26084, LAC: 26004, MIN: 25807, POR: 25749, GS: 25744, DEN: 25731, MEM: 25595, LAL: 25468, SA: 25416, PHX: 25254,
    HOU: 25075, DAL: 24986, UTAH: 24815, SAC: 24775, NO: 24383,
  },
}
/** Noms courts des équipes NBA. L'appli reconnaît le classement de la Ligue à ces noms (« 76ers », et non « 76ersFR »). */
export const TEAM_NAMES = {
  ATL: 'Hawks', BKN: 'Nets', BOS: 'Celtics', CHA: 'Hornets', CHI: 'Bulls', CLE: 'Cavaliers', DAL: 'Mavericks', DEN: 'Nuggets',
  DET: 'Pistons', GS: 'Warriors', HOU: 'Rockets', IND: 'Pacers', LAC: 'Clippers', LAL: 'Lakers', MEM: 'Grizzlies', MIA: 'Heat',
  MIL: 'Bucks', MIN: 'Timberwolves', NO: 'Pelicans', NY: 'Knicks', OKC: 'Thunder', ORL: 'Magic', PHI: '76ers', PHX: 'Suns',
  POR: 'Trail Blazers', SA: 'Spurs', SAC: 'Kings', TOR: 'Raptors', UTAH: 'Jazz', WSH: 'Wizards',
}
/** Points ajoutés par la Ligue pour une confrontation gagnée ; la moitié à chacun en cas d'égalité (elle compte une demi-victoire). */
const LIGUE_WIN = 100
/** Écart toléré entre le gain d'un compte et ses picks affichés ; au-delà, l'équipe a changé de membre dans la nuit. */
const LIGUE_MAX_GAP = 200
/** Essais par nuit pour les 30 pages équipe. */
const LIGUE_MAX_TRIES = 8
/** Essais pour envoyer le classement individuel de la veille, reconstitué. */
const SEED_MAX_TRIES = 4

const HERE = dirname(fileURLToPath(import.meta.url))
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ───────────────────────── Lecture des pages : mêmes fonctions que le script du navigateur ─────────────────────────

/** Fonctions de lecture de `ttfl-releve.user.js` (même dossier) : une seule version, testée, pour les deux usages. */
export function loadParsers(path = join(HERE, 'ttfl-releve.user.js')) {
  const holder = { exports: {} }
  new Function('module', readFileSync(path, 'utf8'))(holder)
  return holder.exports
}

// ───────────────────────── Erreurs lisibles ─────────────────────────

export class SessionExpired extends Error {
  constructor() {
    super('Session TTFL expirée : les cookies TTFLmail et TTFLhash ne permettent plus de se connecter.')
    this.name = 'SessionExpired'
  }
}
export class SyncRefused extends Error {
  constructor(message) {
    super(message)
    this.name = 'SyncRefused'
  }
}

/** Message court pour la notification. */
export function explain(e) {
  if (e instanceof SessionExpired) return 'Session TTFL expirée : recopie les cookies TTFLmail et TTFLhash (guide dans l’appli).'
  if (e instanceof SyncRefused && /invalide/i.test(e.message)) {
    return 'Code de synchronisation refusé : génère-en un nouveau dans l’appli (Réglages) puis relance « setup ».'
  }
  const text = String((e && e.message) || e)
  if (e instanceof TypeError || /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(text)) {
    return 'Pas de connexion à Internet.'
  }
  return text.length > 160 ? text.slice(0, 157) + '…' : text
}

// ───────────────────────── Cookies et requêtes ─────────────────────────

/** Mini pot de cookies : TTFL pose un PHPSESSID à la connexion et peut renouveler les cookies « se souvenir de moi ». */
export function createJar(initial = {}) {
  const cookies = { ...initial }
  const expiries = {}
  return {
    header: () => Object.entries(cookies).map(([name, value]) => `${name}=${value}`).join('; '),
    get: (name) => cookies[name],
    /** Date d'expiration (ms) annoncée par TTFL pour ce cookie, si elle l'a annoncée. */
    expiry: (name) => expiries[name],
    snapshot: () => ({ ...cookies }),
    update(setCookieHeaders) {
      for (const line of setCookieHeaders || []) {
        const [pair, ...attrs] = line.split(';')
        const eq = pair.indexOf('=')
        if (eq < 1) continue
        const name = pair.slice(0, eq).trim()
        const value = pair.slice(eq + 1).trim()
        const attr = (key) => {
          const found = attrs.map((a) => a.trim()).find((a) => a.toLowerCase().startsWith(key + '='))
          return found ? found.slice(key.length + 1) : undefined
        }
        const expires = attr('expires') !== undefined ? Date.parse(attr('expires')) : undefined
        const maxAge = attr('max-age') !== undefined ? Number(attr('max-age')) : undefined
        const gone = value === '' || value.toLowerCase() === 'deleted' || (expires !== undefined && expires < Date.now()) || (maxAge !== undefined && maxAge <= 0)
        if (gone) {
          delete cookies[name]
          delete expiries[name]
        } else {
          cookies[name] = value
          if (expires !== undefined && !Number.isNaN(expires)) expiries[name] = expires
        }
      }
    },
  }
}

/**
 * GET avec le pot de cookies, en suivant les redirections à la main (TTFL redirige vers login.php sans session).
 * Les cookies équivalent à l'identifiant TTFL : ils ne partent que vers TTFL, en https. Une redirection vers un autre
 * site est suivie sans eux, et ce site ne peut pas les remplacer.
 */
export async function ttflFetch(url, { jar, fetchImpl = fetch, maxRedirects = 6 }) {
  let current = url
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const trusted = new URL(current).origin === TTFL
    const headers = { 'User-Agent': USER_AGENT, Accept: 'text/html' }
    if (trusted && jar.header()) headers.Cookie = jar.header()
    const res = await fetchImpl(current, { redirect: 'manual', headers })
    if (trusted) jar.update(typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [])
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      const next = new URL(location, current)
      if (next.protocol === 'http:' && next.host === new URL(TTFL).host) next.protocol = 'https:'
      current = next.href
      continue
    }
    if (!res.ok) throw new Error(`TTFL a répondu ${res.status}`)
    return { html: await res.text(), url: current }
  }
  throw new Error('TTFL redirige en boucle')
}

// ───────────────────────── Relevé ─────────────────────────

const rowsOf = (document) => {
  const table = document.querySelector('table')
  if (!table) return []
  return [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent.replace(/\s+/g, ' ').trim()))
}

/**
 * « Austin Reaves (0 pts) » → { player: 'Austin Reaves', x2: false } ; « Nikola Jokić (0*2=0 pts) » → x2 : true.
 * C'est le dernier pick qu'affiche la page équipe de TTFL pour chaque membre. Avant la fermeture du deck, TTFL n'y
 * montre que « (0 pts) » : rien à lire (null).
 */
export function parseLastPick(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const m = /\s*\(([^()]*pts?)\s*\)\s*$/i.exec(t)
  const player = (m ? t.slice(0, m.index) : t).trim()
  if (!player) return null
  return { player, x2: !!m && /\*\s*2\s*=/.test(m[1]) }
}

/** Dernier pick affiché par membre sur une page équipe (pseudo en minuscules → { name, player, x2 }). */
export function lastPicks(teamDoc) {
  const out = {}
  for (const li of teamDoc.querySelectorAll('li.member-item')) {
    const a = li.querySelector('.rk-name a')
    const last = li.querySelector('.rk-lastpick')
    if (!a || !last) continue
    const name = a.textContent.replace(/\s+/g, ' ').trim()
    const pick = parseLastPick(last.textContent)
    if (name && pick && !out[name.toLowerCase()]) out[name.toLowerCase()] = { name, ...pick }
  }
  return out
}

/**
 * Lit TTFL (≈ 12 pages, espacées) et prépare l'envoi : même enchaînement que le script du navigateur.
 * `night` = { day } : relevé de la nuit. TTFL montre le pick de chacun sur la page équipe dès la fermeture du deck,
 * bien avant les profils : il est ajouté, daté de ce jour de deck, pour les membres qui n'en ont pas encore.
 */
export async function collect({ jar, fetchImpl }, parsers, { pause = 600, sleep = defaultSleep, night } = {}) {
  const get = async (query) => {
    const { html } = await ttflFetch(`${TTFL}/${query}`, { jar, fetchImpl })
    return parseHTML(html).document
  }

  // Ouvre la session : avec les cookies « se souvenir de moi », TTFL reconnecte tout seul puis redirige vers l'accueil
  // (et non vers la page demandée), d'où cette première requête avant de lire quoi que ce soit.
  await ttflFetch(`${TTFL}/`, { jar, fetchImpl })
  await sleep(pause)

  const teamDoc = await get('?tpl=team')
  const members = parsers.parseTeamMembers(
    [...teamDoc.querySelectorAll('li.member-item .rk-name a')].map((a) => ({ name: a.textContent, href: a.getAttribute('href') })),
  )
  // Sans session, TTFL affiche la page de connexion : aucune équipe n'apparaît.
  if (members.length === 0) throw new SessionExpired()

  await sleep(pause)
  const ownDoc = await get('?tpl=halloffame')
  const ownName = parsers.parseOwnName([...ownDoc.querySelectorAll('h1,h2,h3')].map((h) => h.textContent))
  if (!ownName) throw new Error('Ton pseudo est introuvable sur TTFL.')

  await sleep(pause)
  const mine = parsers.parsePicksTable(rowsOf(await get('?tpl=historique')))

  const others = []
  for (const member of members) {
    if (member.name.toLowerCase() === ownName.toLowerCase()) continue
    await sleep(pause)
    others.push({ name: member.name, picks: parsers.parsePicksTable(rowsOf(await get(`?tpl=halloffame&ttpl=${member.id}`))) })
  }
  const payload = parsers.buildPayload({ name: ownName, picks: mine }, others)
  if (night && night.day) {
    const tonight = lastPicks(teamDoc)
    for (const m of payload) {
      const pick = tonight[m.name.toLowerCase()]
      if (pick && !(m.picks || []).some((p) => p.date === night.day)) {
        m.picks = [{ date: night.day, player: pick.player, score: null, x2: pick.x2 }, ...(m.picks || [])]
      }
    }
  }
  return payload
}

/** Adversaire NBA de la franchise de l'équipe pour un jour de deck (abréviation ESPN), ou null sans match. */
async function fetchOpponent(day, fetchImpl) {
  const res = await fetchImpl(`${ESPN_SCOREBOARD}?dates=${day.replaceAll('-', '')}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`ESPN a répondu ${res.status}`)
  const data = await res.json()
  for (const e of data.events || []) {
    const teams = ((e.competitions && e.competitions[0] && e.competitions[0].competitors) || []).map((c) => c.team && c.team.abbreviation)
    if (teams.includes(OWN_FRANCHISE)) return teams.find((t) => t !== OWN_FRANCHISE) || null
  }
  return null
}

/**
 * Relevé de la nuit, équipe adverse : la franchise que joue la nôtre ce soir-là donne le compte TTFL adverse, dont la page
 * montre le pick de chaque membre dès la fermeture du deck. Envoyés à l'appli (sync_opponent_picks).
 * Renvoie { none: true } sans confrontation, sinon { opponent, found } ; ne lève jamais d'erreur ({ opponent, error }).
 */
export async function relayOpponent({ jar, fetchImpl, token, day }) {
  let opponent
  try {
    const abbr = await fetchOpponent(day, fetchImpl)
    const franchise = abbr && FRANCHISES[abbr]
    if (!franchise) return { none: true }
    opponent = franchise[0]
    const { html } = await ttflFetch(`${TTFL}/?tpl=equipe&id=${franchise[1]}`, { jar, fetchImpl })
    const picks = Object.values(lastPicks(parseHTML(html).document)).map((p) => ({ name: p.name, player: p.player, x2: p.x2 }))
    if (!picks.length) return { opponent, found: 0 }
    const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/sync_opponent_picks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
      body: JSON.stringify({ p_token: token, p_date: day, p_opponent: opponent, p_picks: picks }),
    })
    if (!res.ok) throw new Error(`l'appli a répondu ${res.status}`)
    return { opponent, found: picks.length }
  } catch (e) {
    return { opponent, found: 0, error: (e && e.message) || String(e) }
  }
}

/** Envoi à l'appli d'équipe (fonction sync_team_picks de Supabase), avec le code de synchronisation. */
export async function send(token, payload, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/sync_team_picks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
    body: JSON.stringify({ p_token: token, p_members: payload }),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // réponse non JSON : on se contente du code HTTP
  }
  if (res.ok) return json || {}
  throw new SyncRefused((json && json.message) || `Erreur ${res.status}`)
}

// ───────────────────────── Quand lancer ─────────────────────────

/** Jour et heure à Paris (le jour de deck de TTFL suit l'heure de Paris). */
export function parisParts(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

/** Dernier essai (ISO) à moins de `gap` ms ? */
const tooSoon = (at, now, gap) => !!at && now.getTime() - Date.parse(at) < gap

/** Une fois par jour, après l'heure choisie, avec au plus 3 essais par jour ; `force` ignore ces règles. */
export function shouldRun({ state = {}, now = new Date(), afterHour = 9, maxAttempts = 3, force = false, gap = 0 }) {
  if (force) return { run: true }
  const { day, hour } = parisParts(now)
  if (state.lastOk === day) return { run: false, reason: 'déjà fait aujourd’hui' }
  if (hour < afterHour) return { run: false, reason: `pas avant ${afterHour} h` }
  const attempts = state.attempts && state.attempts.day === day ? state.attempts.n : 0
  if (attempts >= maxAttempts) return { run: false, reason: 'trop d’échecs aujourd’hui, nouvel essai demain' }
  if (attempts > 0 && tooSoon(state.triedAt, now, gap)) return { run: false, reason: 'échec il y a peu, nouvel essai au prochain passage' }
  return { run: true }
}

// ───────────────────────── Relevé de la nuit : à 00:03, quand TTFL montre les picks ─────────────────────────

const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' })
const MS_DAY = 86_400_000

/** « 2026-12-09 » + n jours. */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) + n * MS_DAY).toISOString().slice(0, 10)
}

/** 00:00 à Paris au début du jour `day` (UTC+1 l'hiver, UTC+2 l'été). */
function parisMidnight(day) {
  const [y, m, d] = day.split('-').map(Number)
  const utc = Date.UTC(y, m - 1, d)
  for (const hours of [1, 2]) {
    const t = new Date(utc - hours * 3_600_000)
    if (parisDay.format(t) === day && parisDay.format(new Date(t.getTime() - 60_000)) !== day) return t
  }
  return new Date(utc - 3_600_000)
}

/**
 * Fermeture du deck du jour `day` : le coup d'envoi du premier match joué avant minuit à Paris ce jour-là,
 * sinon minuit à la fin du jour (même règle que l'appli et que TTFL).
 */
export function deckDeadline(day, startsUtc = []) {
  let earliest
  for (const s of startsUtc) {
    const t = new Date(s)
    if (!Number.isNaN(t.getTime()) && parisDay.format(t) === day && (!earliest || t < earliest)) earliest = t
  }
  return earliest || parisMidnight(addDays(day, 1))
}

/** Heure à laquelle TTFL montre les picks d'un jour de deck : minuit à la fin de ce jour. */
const picksShownAt = (day) => deckDeadline(day).getTime()

/** Coups d'envoi des matchs NBA d'un jour de deck (ESPN, public). */
async function fetchStarts(day, fetchImpl) {
  const res = await fetchImpl(`${ESPN_SCOREBOARD}?dates=${day.replaceAll('-', '')}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`ESPN a répondu ${res.status}`)
  const data = await res.json()
  return (data.events || []).map((e) => e.date)
}

/**
 * La nuit à relever : le dernier jour de deck dont la fermeture est passée depuis moins de 8 h, tant qu'elle n'est pas
 * faite. Le réseau (ESPN, pour connaître les coups d'envoi) n'est consulté que quand une fermeture est possible :
 * la veille avant 6 h, ou aujourd'hui après 12 h ; la réponse est gardée dans l'état. Sinon : aucun accès réseau.
 * `gap` : écart minimal (ms) avec l'essai précédent. `force` ignore ces limites. Renvoie { target, wait, deadlines } (`deadlines` : ce qu'on vient d'apprendre).
 * `target` n'est donné qu'à partir de 00:03 ; avant, si elle est proche (moins de 90 min),
 * `wait` = { day, deadline, until } dit jusqu'à quand attendre sur place.
 */
export async function nightTarget({ state = {}, now = new Date(), fetchImpl = fetch, force = false, gap = 0 }) {
  const { day: today, hour } = parisParts(now)
  const known = state.deadlines || {}
  const learned = {}
  for (const [day, possible] of [[today, hour >= 12], [addDays(today, -1), hour < 6]]) {
    if (!possible && !force) continue
    let iso = known[day]
    if (!iso) {
      try {
        const starts = await fetchStarts(day, fetchImpl)
        iso = starts.length ? deckDeadline(day, starts).toISOString() : 'none' // 'none' : pas de match ce jour-là
        learned[day] = iso
      } catch {
        iso = deckDeadline(day).toISOString() // ESPN injoignable : on suppose aucun match avant minuit, sans le retenir
      }
    }
    if (iso === 'none') continue
    const deadline = new Date(iso)
    const at = picksShownAt(day) + NIGHT_DELAY_MS
    if (now < deadline || (now.getTime() < at && !force)) {
      // Pas encore : un passage qui tombe peu avant attend sur place (voir cmdRun) au lieu de repasser trop tard.
      const finished = state.night && state.night.day === day && state.night.finished
      if (!force && !finished && at - now.getTime() <= NIGHT_WAIT_MAX_MS) {
        return { target: null, wait: { day, deadline: iso, until: new Date(at).toISOString() }, deadlines: learned }
      }
      continue
    }
    // C'est la dernière fermeture passée : soit elle reste à relever, soit il n'y a rien à faire.
    const done = state.night && state.night.day === day ? state.night : { day, attempts: 0, finished: false }
    const over = done.finished || done.attempts >= NIGHT_MAX_ATTEMPTS || now.getTime() - picksShownAt(day) > NIGHT_WINDOW_MS
    const wait = over || (done.attempts > 0 && tooSoon(done.at, now, gap))
    return { target: wait && !force ? null : { day, deadline: iso, attempts: done.attempts }, deadlines: learned }
  }
  return { target: null, deadlines: learned }
}

/** Garde les 4 dernières fermetures connues dans l'état. */
function withDeadlines(state, learned) {
  if (!Object.keys(learned).length) return state
  const all = { ...(state.deadlines || {}), ...learned }
  const keep = Object.keys(all).sort().slice(-4)
  return { ...state, deadlines: Object.fromEntries(keep.map((k) => [k, all[k]])) }
}

/** Heure de Paris, « 00:03 ». */
const hm = (iso) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

/** « 2026-12-09 » → « 9 déc. » */
const shortDay = (day) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))

/** Jours restants avant une date (« 2027-02-12 » ou ms), ou undefined si inconnue. */
export function daysLeft(expiresAt, now = new Date()) {
  if (!expiresAt) return undefined
  const t = typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt)
  return Number.isNaN(t) ? undefined : Math.ceil((t - now.getTime()) / 86_400_000)
}

/** Les cookies « se souvenir de moi » du pot, à garder (TTFL peut les renouveler), et leur expiration si TTFL l'a annoncée. */
function renewedCookies(jar) {
  const cookies = {}
  for (const name of REMEMBER_COOKIES) if (jar.get(name)) cookies[name] = jar.get(name)
  const announced = REMEMBER_COOKIES.map((n) => jar.expiry(n)).filter(Boolean)
  return { cookies, cookieExpiresAt: announced.length ? new Date(Math.min(...announced)).toISOString().slice(0, 10) : undefined }
}

/**
 * Un passage : décide s'il faut relever (relevé du matin, ou relevé de la nuit à 00:03),
 * relève, envoie, puis notifie. Ne lève jamais d'erreur : tout est dans le résultat.
 * Renvoie le nouvel état, et les cookies « se souvenir de moi » éventuellement renouvelés par TTFL.
 */
export async function runOnce({ config, state = {}, parsers, fetchImpl = fetch, notify, now = new Date(), force = false, gap = 0, sleep, pause, log = () => {} }) {
  const daily = shouldRun({ state, now, afterHour: config.afterHour ?? 9, force, gap })
  const plan = config.night === false ? { target: null, deadlines: {} } : await nightTarget({ state, now, fetchImpl, force, gap })
  const target = plan.target
  const known = withDeadlines(state, plan.deadlines)
  if (!daily.run && !target) {
    log(plan.wait ? `Fermeture du deck à ${hm(plan.wait.deadline)} : relevé de la nuit à ${hm(plan.wait.until)}.` : `Rien à faire : ${daily.reason}.`)
    return { ran: false, state: known, wait: plan.wait }
  }

  const { day } = parisParts(now)
  const attempts = daily.run ? { day, n: (state.attempts && state.attempts.day === day ? state.attempts.n : 0) + 1 } : state.attempts
  const night = target ? { day: target.day, attempts: target.attempts + 1, finished: false, at: now.toISOString() } : state.night
  const lastNightTry =
    !!target && (night.attempts >= NIGHT_MAX_ATTEMPTS || now.getTime() - picksShownAt(target.day) > NIGHT_WINDOW_MS - JOB_PERIOD_NIGHT_MS)
  const jar = createJar(config.cookies)
  try {
    const payload = await collect({ jar, fetchImpl }, parsers, { sleep, pause, night: target ? { day: target.day } : undefined })
    const result = await send(config.token, payload, { fetchImpl })

    // Date d'expiration des cookies : celle que TTFL vient d'annoncer, sinon celle saisie à l'installation.
    const announced = REMEMBER_COOKIES.map((n) => jar.expiry(n)).filter(Boolean)
    const expiresAt = announced.length ? Math.min(...announced) : config.cookieExpiresAt
    const left = daysLeft(expiresAt, now)
    const picks = Number(result.picks) || 0

    // Relevé de la nuit : a-t-on reçu des picks datés de ce jour de deck ? (TTFL ne les montre peut-être pas tout de suite)
    let got = 0
    if (target) got = payload.filter((m) => (m.picks || []).some((p) => p.date === target.day)).length
    // Équipe adverse du soir (s'il y a confrontation) : relevée en même temps.
    const opp = target ? await relayOpponent({ jar, fetchImpl, token: config.token, day: target.day }) : null
    // Une erreur (base pas encore à jour, réseau) ne retient pas la nuit : seule une page adverse encore cachée le fait.
    const oppDone = !opp || opp.none || opp.found > 0 || !!opp.error
    if (opp && opp.error) log(`Équipe adverse (${opp.opponent || '?'}) : ${opp.error}`)
    const nightDone = !!target && ((got > 0 && oppDone) || lastNightTry)
    const nightText = target
      ? got > 0
        ? `${got} pick${got > 1 ? 's' : ''} de la nuit du ${shortDay(target.day)} reçu${got > 1 ? 's' : ''}${opp && opp.found > 0 ? `, ${opp.found} pour ${opp.opponent}` : ''}.`
        : `pas encore de pick pour la nuit du ${shortDay(target.day)}.`
      : ''

    if (daily.run) {
      let content = picks ? `${picks} pick${picks > 1 ? 's' : ''} mis à jour pour l’équipe.` : 'Équipe à jour, rien de nouveau.'
      if (nightText) content += ` ${nightText[0].toUpperCase()}${nightText.slice(1)}`
      if (left !== undefined && left <= 14) content += ` ⚠️ Cookies TTFL : expiration dans ${Math.max(left, 0)} j.`
      await notify({ title: 'Relevé TTFL ✔', content })
    } else if (got > 0) {
      await notify({ title: 'Relevé de la nuit ✔', content: `${nightText} L’onglet Scores est à jour.`, quiet: true })
    } else if (lastNightTry) {
      await notify({
        title: 'Relevé de la nuit',
        content: `TTFL n’affiche pas les picks de la nuit du ${shortDay(target.day)} (${night.attempts} essais). Ils arriveront au relevé de ${config.afterHour ?? 9} h.`,
        quiet: true,
      })
    }
    log(`Relevé fait${daily.run ? '' : ' (nuit)'} : ${picks} pick(s) mis à jour, ${result.members ?? '?'} membre(s)${target ? `, nuit du ${target.day} : ${got} pick(s) visible(s)` : ''}${opp && !opp.none ? `, ${opp.opponent} : ${opp.found} pick(s)` : ''}.`)

    return {
      ran: true,
      ok: true,
      wait: plan.wait,
      state: {
        ...known,
        ...(daily.run ? { lastOk: day, attempts: { day, n: 0 }, lastResult: { at: now.toISOString(), picks } } : {}),
        ...(target ? { night: { ...night, finished: nightDone, found: got } } : {}),
      },
      ...renewedCookies(jar),
    }
  } catch (e) {
    log(`Échec${daily.run ? '' : ' (nuit)'} : ${(e && e.message) || e}`)
    // Un échec de nuit n'est signalé qu'au dernier essai : le relevé du matin dira la même chose, sans réveiller personne.
    if (daily.run) await notify({ title: 'Relevé TTFL ✘', content: explain(e), bad: true })
    else if (lastNightTry) await notify({ title: 'Relevé de la nuit ✘', content: explain(e), quiet: true })
    return { ran: true, ok: false, wait: plan.wait, state: { ...known, ...(daily.run ? { attempts, triedAt: now.toISOString() } : {}), ...(target ? { night } : {}) }, error: e }
  }
}

// ───────────────────────── Classements : toutes les 15 min le matin, jusqu'à la mise à jour de TTFL ─────────────────────────

const textOf = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '')

/** « 17 960 pts » → 17960 ; « 244 » → 244 ; « – » ou vide → null. */
function wholeNumber(text) {
  const digits = String(text || '').replace(/\D/g, '')
  return digits && digits.length <= 7 ? Number(digits) : null
}

/**
 * Classement général individuel de chaque membre, sur la page de l'équipe (liste « Général ») : sa place parmi tous les
 * joueurs de TTFL et ses points. Les autres listes de la page (deck, mois) redonnent les mêmes membres : ignorées.
 */
export function readMemberRankings(doc) {
  const scope = (doc.getElementById && doc.getElementById('ranking-global')) || doc
  const out = []
  const seen = new Set()
  for (const li of scope.matches && scope.matches('li.member-item') ? [scope] : scope.querySelectorAll('li.member-item')) {
    const name = textOf(li.querySelector('.rk-name a'))
    const total = li.querySelector('.rk-total')
    if (!name || !total || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push({ name, rank: wholeNumber(li.getAttribute('data-sort-classement')) || wholeNumber(textOf(li.querySelector('.rk-pos'))) || null, points: wholeNumber(total.textContent) })
  }
  return out
}

/**
 * Classement individuel d'avant la dernière nuit, reconstitué : TTFL écrit à côté de chaque membre les places gagnées ou
 * perdues au général (« +25 », « -71 »). Vide si l'évolution d'un seul membre manque.
 */
export function readPreviousMembers(doc) {
  const scope = doc.getElementById('ranking-global') || doc
  const out = []
  for (const li of scope.querySelectorAll('li.member-item')) {
    const member = readMemberRankings(li)[0]
    const delta = li.querySelector('.rk-delta')
    if (!member || !member.rank || member.points === null) continue
    if (!delta) return []
    const text = textOf(delta).replace(/[−–]/g, '-').replace(/\s/g, '')
    const move = /\d/.test(text) ? Number(text) : 0
    if (!Number.isInteger(move) || member.rank + move < 1) return []
    const pick = /(-?\d+)\s*pts?\s*\)\s*$/i.exec(textOf(li.querySelector('.rk-lastpick')))
    out.push({ name: member.name, rank: member.rank + move, points: member.points - (pick ? Number(pick[1]) : 0) })
  }
  return out
}

/** Page « Comptes de franchise » : place et points des 30 comptes, avec le sigle NBA de ceux que l'on connaît. */
export function readFranchiseRankings(doc) {
  const abbrs = Object.fromEntries(Object.entries(FRANCHISES).map(([abbr, [, id]]) => [id, abbr]))
  const rows = [...doc.querySelectorAll('table tr')]
  const header = rows.length ? [...rows[0].children].map(textOf) : []
  const column = (pattern, fallback) => {
    const i = header.findIndex((h) => pattern.test(h))
    return i < 0 ? fallback : i
  }
  const iRank = column(/^pos/i, 0)
  const iPoints = column(/^pts/i, 1)
  const out = []
  for (const tr of rows) {
    const link = [...tr.querySelectorAll('a')].find((a) => /[?&]tpl=equipe\b/.test(a.getAttribute('href') || '') && textOf(a))
    const id = link && /[?&]id=(\d+)/.exec(link.getAttribute('href'))
    const cells = [...tr.children]
    const rank = wholeNumber(textOf(cells[iRank]))
    const points = wholeNumber(textOf(cells[iPoints]))
    if (!id || !rank || points === null) continue
    const abbr = abbrs[Number(id[1])]
    out.push({ name: textOf(link), rank, points, ...(abbr ? { abbr } : {}) })
  }
  return out
}

/** Ouvre la session TTFL, puis lit les deux pages de classement. */
async function readRankings({ jar, fetchImpl }, { pause = 600, sleep = defaultSleep } = {}) {
  const get = async (query) => parseHTML((await ttflFetch(`${TTFL}/${query}`, { jar, fetchImpl })).html).document
  await ttflFetch(`${TTFL}/`, { jar, fetchImpl })
  await sleep(pause)
  const teamDoc = await get(`?tpl=equipe&id=${FRANCHISES[OWN_FRANCHISE][1]}`)
  // Sans session, TTFL affiche la page de connexion : aucun membre n'apparaît.
  if (!teamDoc.querySelector('li.member-item')) throw new SessionExpired()
  const members = readMemberRankings(teamDoc)
  if (!members.length) throw new Error('Le classement des membres est illisible sur la page équipe.')
  await sleep(pause)
  const franchises = readFranchiseRankings(await get('?tpl=classementFranchise'))
  if (!franchises.length) throw new Error('Le classement des comptes de franchise est illisible.')
  return { members, franchises, previous: readPreviousMembers(teamDoc) }
}

/** Les classements comptent-ils une nuit de plus ? Oui quand au moins la moitié des comptes ont gagné les points d'une soirée. */
export function nightCounted(before, after) {
  const names = Object.keys(after).filter((n) => n in before)
  return names.length > 0 && names.filter((n) => after[n] - before[n] >= NIGHT_MIN_GAIN).length * 2 >= names.length
}

/** La plupart des comptes ont perdu des points : nouvelle saison, les anciens totaux ne servent plus de repère. */
const seasonRestarted = (before, after) => nightCounted(after, before)

/** Les matchs d'un jour de deck qui comptent : ni présaison, ni All-Star Game, ni match reporté. */
async function nightEvents(day, fetchImpl) {
  const res = await fetchImpl(`${ESPN_SCOREBOARD}?dates=${day.replaceAll('-', '')}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`ESPN a répondu ${res.status}`)
  return ((await res.json()).events || []).filter((e) => {
    const type = e.competitions && e.competitions[0] && e.competitions[0].type
    const status = e.status && e.status.type && e.status.type.name
    return !(e.season && e.season.type === 1) && !(type && type.abbreviation === 'ALLSTAR') && status !== 'STATUS_POSTPONED' && status !== 'STATUS_CANCELED'
  })
}

/** Où en sont ces matchs : 'none' (aucun), 'playing' (pas tous finis) ou 'over'. */
async function nightGames(day, fetchImpl) {
  const events = await nightEvents(day, fetchImpl)
  if (!events.length) return 'none'
  return events.every((e) => !e.status || !e.status.type || e.status.type.state === 'post') ? 'over' : 'playing'
}

// ─── Ligue des Franchises : les scores de la nuit sans bonus x2, plus 100 points par confrontation gagnée ───

/** Points du dernier pick de chaque membre : { shown, base }, total affiché par TTFL et total sans les bonus x2. */
export function lastPickPoints(teamDoc) {
  let shown = 0
  let base = 0
  const seen = new Set()
  for (const li of teamDoc.querySelectorAll('li.member-item')) {
    const name = textOf(li.querySelector('.rk-name a')).toLowerCase()
    const m = /\((?:(-?\d+)\s*\*\s*2\s*=\s*)?(-?\d+)\s*pts?\s*\)\s*$/i.exec(textOf(li.querySelector('.rk-lastpick')))
    if (!name || !m || seen.has(name)) continue
    seen.add(name)
    shown += Number(m[2])
    base += Number(m[1] ?? m[2])
  }
  return { shown, base }
}

/**
 * Score d'une franchise pour la nuit, sans les bonus x2. Le gain de points du compte (`gain`, si on le connaît) fait foi :
 * on en retire les points doublés. S'il est très loin des picks affichés, un membre est arrivé ou parti : on garde les picks.
 */
export function ligueScore({ shown, base }, gain) {
  return gain === undefined || Math.abs(gain - shown) > LIGUE_MAX_GAP ? base : gain - (shown - base)
}

/** Points de Ligue de la nuit : le score de chacun, plus le bonus de victoire des franchises qui s'affrontaient (`pairs`). */
export function ligueNight(scores, pairs) {
  const out = { ...scores }
  for (const [a, b] of pairs) {
    if (!(a in scores) || !(b in scores)) continue
    const diff = scores[a] - scores[b]
    out[a] += diff > 0 ? LIGUE_WIN : diff === 0 ? LIGUE_WIN / 2 : 0
    out[b] += diff < 0 ? LIGUE_WIN : diff === 0 ? LIGUE_WIN / 2 : 0
  }
  return out
}

/** Affiches de saison régulière d'un jour de deck : [['SAC', 'PHI'], …]. La Ligue change de format aux playoffs. */
async function liguePairs(day, fetchImpl) {
  return (await nightEvents(day, fetchImpl))
    .filter((e) => !e.season || e.season.type === 2)
    .map((e) => (e.competitions[0].competitors || []).map((c) => c.team && c.team.abbreviation))
    .filter((p) => p.length === 2 && p.every((a) => a in FRANCHISES))
}

/** Lit la page des 30 franchises et calcule leurs points de Ligue de la nuit. `gains` : points pris par chaque compte TTFL. */
async function readLigueNight({ day, jar, fetchImpl, gains = {}, pause = 600, sleep = defaultSleep }) {
  const pairs = await liguePairs(day, fetchImpl)
  if (!pairs.length) return {}
  const scores = {}
  let scored = 0
  for (const [abbr, [name, id]] of Object.entries(FRANCHISES)) {
    await sleep(pause)
    const doc = parseHTML((await ttflFetch(`${TTFL}/?tpl=equipe&id=${id}`, { jar, fetchImpl })).html).document
    if (!doc.querySelector('li.member-item')) throw new Error(`page de ${name} illisible`)
    const picks = lastPickPoints(doc)
    if (picks.shown >= NIGHT_MIN_GAIN) scored++
    scores[abbr] = ligueScore(picks, gains[name])
  }
  // « (0 pts) » partout : TTFL n'a pas encore mis les scores de la nuit sur ces pages.
  if (scored * 2 < Object.keys(FRANCHISES).length) throw new Error('scores de la nuit pas encore affichés')
  return ligueNight(scores, pairs)
}

/**
 * Classement de la Ligue après la nuit `day` : la base publiée, plus chaque nuit relevée depuis (`nights` = { jour: points }).
 * Une nuit absente est sans effet si elle n'avait pas de match ; sinon le total serait faux : { missed }, sans classement.
 */
export async function ligueRanking(nights, day, fetchImpl, base = LIGUE_BASE) {
  const kept = {}
  const totals = { ...base.points }
  for (let d = addDays(base.day, 1); d <= day; d = addDays(d, 1)) {
    if (!nights[d] && (await liguePairs(d, fetchImpl)).length) return { nights, missed: d }
    kept[d] = nights[d] || {}
    for (const [abbr, points] of Object.entries(kept[d])) totals[abbr] += points
  }
  if (day < base.day) return { nights }
  const rows = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .map(([abbr, points], i) => ({ name: TEAM_NAMES[abbr], rank: i + 1, points, abbr }))
  return { nights: kept, rows }
}

/** Envoi des classements à l'appli d'équipe (fonction sync_rankings de Supabase). */
async function sendRankings(token, { day, members, ligue = [] }, fetchImpl) {
  const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/rpc/sync_rankings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
    body: JSON.stringify({ p_token: token, p_date: day, p_members: members, p_franchises: ligue }),
  })
  if (res.ok) return
  const json = await res.json().catch(() => null)
  if (res.status === 404 || (json && json.code === 'PGRST202')) throw new SyncRefused('La base n’est pas à jour : relance supabase/schema.sql dans Supabase.')
  throw new SyncRefused((json && json.message) || `l'appli a répondu ${res.status}`)
}

/**
 * Un passage pour les classements, qui comptent la nuit d'hier une fois que TTFL les a mis à jour (dans la matinée, sans
 * heure fixe). De 8 h à 20 h, tant que ce n'est pas fait, chaque passage relit deux pages et les compare aux points
 * d'avant (`ref`). Mis à jour : envoi, puis un dernier passage vérifie que rien n'a encore bougé. TTFL n'est pas consulté
 * les lendemains sans match, ni avant la fin des matchs de la nuit.
 *
 * `ref` = { day, points } : derniers points lus et la dernière nuit qu'ils comptent. `day` null : on ne sait pas laquelle
 * (premier relevé, ou téléphone éteint plusieurs jours). Les classements lus sont alors envoyés tout de suite, et
 * surveillés jusqu'à midi au cas où la mise à jour du jour arriverait ensuite.
 *
 * Les points des comptes de franchise ne servent qu'à voir si TTFL a compté la nuit : ce qui est envoyé, c'est la place de
 * chaque membre et, à part, le classement de la Ligue des Franchises (`ligue` : { nights, tries }). Si la Ligue ne peut pas
 * être calculée, les membres partent quand même.
 *
 * Un envoi refusé est gardé (`pending`) et retenté sans relire TTFL. Ne lève jamais d'erreur. `force` : relève même si c'est fait.
 */
export async function runRankings({ config, state = {}, fetchImpl = fetch, notify = async () => {}, now = new Date(), force = false, sleep, pause, log = () => {} }) {
  const { day: today, hour } = parisParts(now)
  const day = addDays(today, -1)
  const before = state.rankings || {}
  let cur = before.day === day ? before : { day, finished: false, fails: 0, ref: before.ref, ligue: { nights: {}, ...before.ligue, tries: 0, done: false }, seeded: before.day === addDays(day, -1) }
  const result = (extra = {}) => ({ ran: false, ...extra, state: { ...state, rankings: cur } })

  if (config.rankings === false || hour < RANKINGS_FROM_HOUR) return { ran: false, state }
  // Pas de relevé la veille (premier jour, téléphone éteint) : la veille reste à reconstituer pour montrer les évolutions.
  const toSeed = () => !cur.seeded && (cur.seedTries || 0) < SEED_MAX_TRIES && !!cur.ref && cur.ref.day === day
  if (!force && cur.finished && !(toSeed() && hour < RANKINGS_TO_HOUR)) return { ran: false, state }
  if (!force && hour >= RANKINGS_TO_HOUR) {
    // Rien lu aujourd'hui (téléphone éteint) : rien à signaler.
    if (before.day !== day) return { ran: false, state }
    cur = { ...cur, finished: true, pending: undefined }
    log(`Classements : fin des recherches pour la nuit du ${day}.`)
    if (!cur.sent) {
      const content = before.pending ? 'Les classements du jour n’ont pas pu être envoyés à l’appli.' : `TTFL n’a pas mis à jour les classements après la nuit du ${shortDay(day)}`
      await notify({ title: 'Classements TTFL', content, quiet: true })
    }
    return result()
  }

  const publish = async (data) => {
    await sendRankings(config.token, data, fetchImpl)
    cur = { ...cur, pending: undefined, sent: signature(data) }
  }
  const jar = createJar(config.cookies)
  /** Ajoute à `data` le classement de la Ligue ; un échec se retente aux passages suivants (8 essais au plus). */
  const withLigue = async (data, gains) => {
    const ligue = cur.ligue || { nights: {}, tries: 0 }
    try {
      let nights = ligue.nights
      if (day > LIGUE_BASE.day) nights = { ...nights, [day]: await readLigueNight({ day, jar, fetchImpl, gains, pause, sleep }) }
      cur = { ...cur, ligue: { ...ligue, nights } }
      const r = await ligueRanking(nights, day, fetchImpl)
      cur = { ...cur, ligue: { ...ligue, nights: r.nights, done: true, missed: r.missed } }
      if (r.missed) {
        log(`Ligue des Franchises : nuit du ${r.missed} non relevée, classement à recaler.`)
        if (r.missed !== ligue.missed) await notify({ title: 'Ligue des Franchises', content: `La nuit du ${shortDay(r.missed)} n’a pas été relevée : le classement est à recaler dans l’appli.`, quiet: true })
      }
      return { ...data, ligue: r.rows || [] }
    } catch (e) {
      cur = { ...cur, ligue: { ...ligue, tries: (ligue.tries || 0) + 1 } }
      log(`Ligue des Franchises : échec, ${(e && e.message) || e}`)
      // Une relecture ratée ne doit pas effacer le classement déjà calculé pour cette nuit.
      const known = ligue.nights[day] && (await ligueRanking(ligue.nights, day, fetchImpl).catch(() => null))
      return known && known.rows ? { ...data, ligue: known.rows } : data
    }
  }
  /** Envoie la veille reconstituée, si sa ligne de Ligue est connue (l'envoi remplace toute la ligne). Un échec n'arrête rien. */
  const seed = async (members) => {
    if (!toSeed()) return
    cur = { ...cur, seedTries: (cur.seedTries || 0) + 1 }
    const eve = addDays(day, -1)
    try {
      const ligue = eve <= LIGUE_BASE.day ? { rows: [] } : await ligueRanking((cur.ligue && cur.ligue.nights) || {}, eve, fetchImpl)
      if (members.length && ligue.rows) {
        await sendRankings(config.token, { day: eve, members, ligue: ligue.rows }, fetchImpl)
        log(`Classements : places de la veille envoyées (${members.length} membre(s)).`)
      }
      cur = { ...cur, seeded: true }
    } catch (e) {
      log(`Classements : places de la veille non envoyées, ${(e && e.message) || e}`)
    }
  }
  /** Rien de plus à attendre de la Ligue pour cette nuit. */
  const ligueOver = () => !!cur.ligue && (!!cur.ligue.done || (cur.ligue.tries || 0) >= LIGUE_MAX_TRIES)
  try {
    if (cur.pending) {
      await publish(cur.pending)
      log(`Classements : envoi en attente réussi (nuit du ${day}).`)
      return result({ ran: true, ok: true })
    }
    if (!cur.over) {
      const games = await nightGames(day, fetchImpl).catch(() => 'over') // ESPN injoignable : on regarde TTFL quand même
      if (games === 'none') {
        // Aucun match : les classements d'hier comptent aussi cette nuit-là.
        const ref = cur.ref && cur.ref.day === addDays(day, -1) ? { ...cur.ref, day } : cur.ref
        cur = { ...cur, finished: true, ref, seeded: true }
        log(`Classements : pas de match la nuit du ${day}.`)
        return result()
      }
      if (games === 'playing') {
        log('Classements : matchs de la nuit pas encore finis.')
        return result()
      }
      cur = { ...cur, over: true }
    }

    const { previous, ...read } = await readRankings({ jar, fetchImpl }, { sleep, pause })
    const data = { day, ...read }
    const points = Object.fromEntries(data.franchises.map((f) => [f.name, f.points]))
    const ref = cur.ref && !seasonRestarted(cur.ref.points, points) ? cur.ref : undefined
    const kept = renewedCookies(jar)
    cur = { ...cur, fails: 0 }

    if (ref && ref.day === day) {
      // Déjà comptée au passage précédent : fini dès que deux lectures de suite sont identiques.
      const same = cur.sent === signature(data)
      cur = { ...cur, ref: { day, points } }
      const out = !same || force || !ligueOver() ? await withLigue(data, gainsOf(cur.prev, points)) : data
      cur = { ...cur, finished: same && ligueOver() }
      if (!same || force || out.ligue) {
        cur = { ...cur, pending: out }
        await publish(out)
      }
      await seed(previous)
      log(same && cur.finished ? `Classements à jour après la nuit du ${day}.` : same ? `Classements : Ligue des Franchises encore à vérifier (nuit du ${day}).` : `Classements : encore modifiés par TTFL (nuit du ${day}), envoyés.`)
      return result({ ran: true, ok: true, ...kept })
    }

    const counted = !!ref && nightCounted(ref.points, points)
    if (ref && !counted) {
      // Relevé sans repère sûr ce matin et rien n'a bougé depuis : à midi, on considère que la nuit y était déjà.
      // (Ligue pas encore calculée : le passage suivant la retente.)
      if (cur.sent && hour >= 12) cur = { ...cur, finished: ligueOver(), ref: { day, points } }
      log(cur.finished ? `Classements à jour après la nuit du ${day}.` : `Classements : TTFL n'a pas encore compté la nuit du ${day}.`)
      return result({ ran: true, ok: true, ...kept })
    }
    const sure = (counted && ref.day === addDays(day, -1)) || hour >= 12
    const next = counted && ref.day === addDays(day, -1)
    cur = { ...cur, ref: { day: sure ? day : null, points }, prev: next ? ref.points : undefined }
    const out = await withLigue(data, gainsOf(cur.prev, points))
    cur = { ...cur, pending: out }
    await publish(out)
    await seed(previous)
    log(`Classements envoyés (nuit du ${day}) : ${data.members.length} membre(s), Ligue des Franchises ${out.ligue && out.ligue.length ? 'calculée' : 'absente'}.`)
    return result({ ran: true, ok: true, ...kept })
  } catch (e) {
    log(`Classements : échec, ${(e && e.message) || e}`)
    if (cur.pending) {
      // TTFL est lu, seul l'envoi a échoué : les passages suivants le retentent. On ne prévient que si la base refuse, une fois.
      if (e instanceof SyncRefused && !cur.warned) {
        cur = { ...cur, warned: true }
        await notify({ title: 'Classements TTFL ✘', content: explain(e), quiet: true })
      }
      return result({ ran: true, ok: false, error: e, ...(jar.get('PHPSESSID') ? renewedCookies(jar) : {}) })
    }
    const fails = (cur.fails || 0) + 1
    cur = { ...cur, fails, finished: fails >= RANKINGS_MAX_FAILS }
    if (cur.finished) await notify({ title: 'Classements TTFL ✘', content: explain(e), quiet: true })
    return result({ ran: true, ok: false, error: e })
  }
}

/** Points pris par chaque compte depuis `before` ; vide si l'on n'a pas les points de la veille. */
const gainsOf = (before, after) => (before ? Object.fromEntries(Object.keys(after).filter((n) => n in before).map((n) => [n, after[n] - before[n]])) : {})

/** Empreinte courte de ce qui a été envoyé, pour savoir si TTFL a changé quelque chose depuis. */
const signature = ({ members, franchises }) => [...members, ...franchises].map((r) => `${r.name}:${r.rank}:${r.points}`).join('|')

// ───────────────────────── Notifications et planification (Termux:API) ─────────────────────────

/** Notification Android via Termux:API ; renvoie false (sans planter) si Termux:API n'est pas installé. */
export function makeNotifier(execFileImpl = execFile) {
  return ({ title, content, bad, quiet }) =>
    new Promise((resolve) => {
      execFileImpl(
        'termux-notification',
        ['--id', 'ttfl-releve', '--title', title, '--content', content, '--priority', bad ? 'high' : quiet ? 'low' : 'default'],
        (error) => resolve(!error),
      )
    })
}

const run = (cmd, args, execFileImpl = execFile) =>
  new Promise((resolve) => execFileImpl(cmd, args, (error, stdout, stderr) => resolve({ ok: !error, out: String(stdout || '') + String(stderr || '') })))

// ───────────────────────── Mise à jour automatique ─────────────────────────

/** « 1.10.0 » > « 1.9.2 » ? */
export function newerVersion(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (Number.isNaN(x) || Number.isNaN(y)) return false
    if (x !== y) return x > y
  }
  return false
}

/** Vérifie la syntaxe d'un fichier JavaScript sans l'exécuter (node --check). */
const nodeCheck = (file, execFileImpl = execFile) =>
  new Promise((resolve) => execFileImpl(process.execPath, ['--check', file], (error) => resolve(!error)))

/**
 * Récupère sur le site de l'appli la dernière version du programme et des fonctions de lecture
 * (`ttfl-releve.user.js`). Elle n'est installée que si elle est plus récente, complète et lisible : syntaxe vérifiée,
 * fonctions de lecture chargées ; sinon rien ne change. Elle sert à partir du passage suivant.
 * Renvoie { updated, from, to } ou { updated: false, reason }.
 */
export async function selfUpdate({ dir, fetchImpl = fetch, check = nodeCheck, current = VERSION } = {}) {
  const get = async (name) => {
    const res = await fetchImpl(`${SITE}${name}?v=${Date.now()}`, { headers: { 'User-Agent': USER_AGENT } })
    if (!res.ok) throw new Error(`${name} : le site a répondu ${res.status}`)
    return res.text()
  }
  try {
    const program = await get('releve-termux.mjs')
    const m = /export const VERSION = '([0-9.]+)'/.exec(program)
    if (!m) return { updated: false, reason: 'version publiée illisible' }
    if (!newerVersion(m[1], current)) return { updated: false, reason: 'déjà à jour' }
    const readers = await get('ttfl-releve.user.js')
    const newProgram = join(dir, 'releve-termux.new.mjs')
    const newReaders = join(dir, 'ttfl-releve.new.user.js')
    writeFileSync(newProgram, program)
    writeFileSync(newReaders, readers)
    try {
      let readable = /export async function main\(/.test(program) && (await check(newProgram))
      if (readable) {
        try {
          const parsers = loadParsers(newReaders)
          readable = ['parsePicksTable', 'parseTeamMembers', 'parseOwnName', 'buildPayload'].every((k) => typeof parsers[k] === 'function')
        } catch {
          readable = false
        }
      }
      if (!readable) return { updated: false, reason: `version ${m[1]} illisible, non installée` }
      renameSync(newReaders, join(dir, 'ttfl-releve.user.js'))
      renameSync(newProgram, join(dir, 'releve-termux.mjs'))
      return { updated: true, from: current, to: m[1] }
    } finally {
      rmSync(newProgram, { force: true })
      rmSync(newReaders, { force: true })
    }
  } catch (e) {
    return { updated: false, reason: (e && e.message) || String(e) }
  }
}

// ───────────────────────── Fichiers : configuration, état, journal ─────────────────────────

export const paths = (dir) => ({
  config: join(dir, 'config.json'),
  state: join(dir, 'state.json'),
  log: join(dir, 'run.log'),
  runSh: join(dir, 'run.sh'),
})

const readJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writePrivate(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data, { mode: 0o600 })
  try {
    chmodSync(file, 0o600)
  } catch {
    // systèmes de fichiers sans droits Unix : tant pis
  }
}

/** Sortie horodatée : la tâche planifiée la redirige vers run.log (jamais de cookie ni de code dans ces lignes). */
const log = (message) => console.log(`[${new Date().toISOString()}] ${message}`)

/** Garde le journal court : au-delà de 200 Ko, on repart d'un fichier vide. */
function trimLog(file) {
  try {
    if (existsSync(file) && statSync(file).size > 200_000) writeFileSync(file, '')
  } catch {
    // journal indisponible : sans importance
  }
}

// ───────────────────────── Commandes ─────────────────────────

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    rl.question(question, (answer) => {
      rl.close()
      if (hidden) process.stdout.write('\n')
      resolve(answer.trim())
    })
    // Les valeurs secrètes (cookies, code) ne s'affichent pas : une étoile par caractère collé.
    if (hidden) rl._writeToOutput = () => rl.output.write('*')
  })
}

const HELP = `TTFL 76ersFR — relevé des picks (Termux) v${VERSION}

  node releve-termux.mjs setup      installation guidée : code, cookies, planification, premier relevé
  node releve-termux.mjs run        un passage (fait par la tâche planifiée : relevé du matin, classements, relevé de la nuit)
  node releve-termux.mjs run --force   relever maintenant, même si c'est déjà fait aujourd'hui
  node releve-termux.mjs night on|off  active ou coupe le relevé de la nuit (à 00:03)
  node releve-termux.mjs status     état : dernier relevé, tâche planifiée
  node releve-termux.mjs remove     annule la tâche planifiée
  node releve-termux.mjs update     cherche une mise à jour tout de suite (sinon : toute seule, toutes les 6 h ;
                                    « "autoUpdate": false » dans config.json pour la couper)
Classements : cherchés toutes les 15 min à partir de 8 h, jusqu'à leur mise à jour par TTFL
(« "rankings": false » dans config.json pour ne plus les relever).

Fichiers (dossier du programme) : config.json (cookies et code, confidentiels), state.json, run.log.`

/**
 * Retrouve TTFLmail et TTFLhash dans un texte collé, quel que soit le format :
 *  - « TTFLmail=…; TTFLhash=… » (ce que produit le guide de l'appli), le texte complet de `document.cookie`, ou une valeur par ligne ;
 *  - un export JSON d'extension (Cookie-Editor, EditThisCookie… : une liste d'objets avec « name » et « value ») ;
 *  - un export « cookies.txt » (format Netscape : colonnes séparées par des tabulations).
 * Tous les autres cookies sont ignorés.
 */
export function extractRememberCookies(input) {
  const text = String(input || '')
  const found = {}
  const take = (name, value) => {
    const clean = String(value || '').replace(/^["']|["']$/g, '')
    if (REMEMBER_COOKIES.includes(name) && clean && !found[name]) found[name] = clean
  }

  const trimmed = text.trim()
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed)
      const list = Array.isArray(data) ? data : Array.isArray(data && data.cookies) ? data.cookies : [data]
      for (const cookie of list) if (cookie && typeof cookie === 'object') take(cookie.name, cookie.value)
    } catch {
      // pas du JSON valide : on essaie les autres formats
    }
  }
  for (const name of REMEMBER_COOKIES) {
    const pair = new RegExp(`(?:^|[;\\s])${name}=([^;\\s]+)`).exec(text)
    if (pair) take(name, pair[1])
    const netscape = new RegExp(`\\t${name}\\t([^\\t\\r\\n]+)`).exec(text)
    if (netscape) take(name, netscape[1])
  }
  return found
}

/** Une valeur saisie seule : sans espaces ni guillemets, et sans « TTFLmail= » si on l'a collé avec. */
const cleanValue = (name, value) => String(value || '').trim().replace(/^["']|["']$/g, '').replace(new RegExp(`^${name}=`), '')

/** Questions de l'installation → configuration, ou null s'il manque le code ou un cookie. `prompt` est injectable (tests). */
export async function gatherConfig(prompt, say = console.log) {
  const token = String(await prompt('Code de synchronisation (appli, Réglages) : ', { hidden: true })).trim()
  say('\nCookies TTFL : colle le court texte copié depuis TTFL (« TTFLmail=…; TTFLhash=… »).')
  let cookies = extractRememberCookies(await prompt('Texte copié (ou Entrée pour saisir les deux valeurs une à une) : ', { hidden: true }))
  if (!cookies.TTFLmail || !cookies.TTFLhash) {
    say('Les deux cookies n’ont pas été reconnus dans ce texte : saisis-les un par un.')
    cookies = {
      TTFLmail: cleanValue('TTFLmail', await prompt('Valeur de TTFLmail : ', { hidden: true })),
      TTFLhash: cleanValue('TTFLhash', await prompt('Valeur de TTFLhash : ', { hidden: true })),
    }
  }
  const hourText = String(await prompt('Relever à partir de quelle heure, heure de Paris ? [9] : ')).trim()
  if (!token || !cookies.TTFLmail || !cookies.TTFLhash) return null
  const afterHour = /^\d{1,2}$/.test(hourText) ? Math.min(Number(hourText), 23) : 9
  return { token, cookies, afterHour }
}

/** Période de la tâche planifiée : toutes les 15 min avec les classements ; sans eux, 30 min avec le relevé de la nuit, sinon 3 h. */
export const jobPeriod = (config) => {
  if (!config || config.rankings !== false) return JOB_PERIOD_RANKINGS_MS
  return config.night === false ? JOB_PERIOD_MS : JOB_PERIOD_NIGHT_MS
}

async function schedule(dir, config) {
  const period = jobPeriod(config)
  const sched = await run('termux-job-scheduler', ['--job-id', String(JOB_ID), '--script', paths(dir).runSh, '--period-ms', String(period), '--network', 'any', '--persisted', 'true'])
  if (sched.ok) {
    const p = paths(dir)
    writePrivate(p.state, JSON.stringify({ ...readJson(p.state, {}), period }, null, 2))
  }
  return { ...sched, period }
}

const periodText = (period) => (period >= 3_600_000 ? `toutes les ${period / 3_600_000} h` : `toutes les ${period / 60_000} min`)

async function cmdSetup(dir, io = {}) {
  const p = paths(dir)
  const prompt = io.ask || ask
  const notify = io.notify || makeNotifier()
  console.log('Installation du relevé TTFL. Les valeurs secrètes ne s’affichent pas (une étoile par caractère).\n')

  const gathered = await gatherConfig(prompt)
  const config = gathered && { ...gathered, night: true }
  if (!config) {
    console.error('\nIl manque le code de synchronisation ou un cookie : rien n’a été enregistré.')
    return 1
  }
  writePrivate(p.config, JSON.stringify(config, null, 2))
  console.log('\nConfiguration enregistrée (lisible par toi seul).')

  writeFileSync(
    p.runSh,
    `#!/data/data/com.termux/files/usr/bin/sh\nexport PATH=/data/data/com.termux/files/usr/bin:$PATH\nexport HOME=/data/data/com.termux/files/home\ncd "${dir}" && node releve-termux.mjs run >> run.log 2>&1\n`,
    { mode: 0o700 },
  )

  const sched = await schedule(dir, config)
  await primeWake()
  console.log(
    sched.ok
      ? `Tâche planifiée : vérification ${periodText(sched.period)} ; relevé du matin (à partir de ${config.afterHour} h), classements dès leur mise à jour, et relevé de la nuit à 00:03.`
      : `⚠️ Planification impossible (Termux:API est-il installé ?) :\n${sched.out}`,
  )

  console.log('\nPremier relevé, tout de suite…')
  return cmdRun(dir, { force: true, notify })
}

const wakeLock = (on) => run(on ? 'termux-wake-lock' : 'termux-wake-unlock', [])

/**
 * Prend puis rend le verrou d'éveil de Termux pendant que tu es devant l'écran : la première fois, Android peut demander
 * d'autoriser Termux à ignorer l'optimisation de la batterie, ce qui permet ensuite d'attendre minuit.
 */
async function primeWake() {
  const r = await wakeLock(true)
  await wakeLock(false)
  if (r.ok) console.log('Si Android demande d’autoriser Termux à ignorer l’optimisation de la batterie, accepte : c’est ce qui permet au relevé de partir à 00:03.')
}

/** Le processus `pid` tourne-t-il encore ? */
function alive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return !!(e && e.code === 'EPERM')
  }
}

/**
 * Un passage de la tâche planifiée. Quand 00:03 approche (moins de 90 min), le passage reste sur place,
 * téléphone éveillé (verrou de Termux), jusqu'à 00:03, puis relève : TTFL montre alors les picks de
 * tout le monde. Si rien n'est encore visible, deuxième essai 7 min plus tard. Il veille ensuite, un essai par quart
 * d'heure, jusqu'à la mise à jour des classements au matin. Un seul passage reste sur place à la fois.
 */
export async function cmdRun(dir, io = {}) {
  const code = await relever(dir, io)
  await autoUpdate(dir, io)
  return code
}

/**
 * Mise à jour automatique (au plus toutes les 6 h, sauf « autoUpdate »: false dans config.json), puis remise en ordre
 * de la tâche planifiée si sa période ne correspond plus à la configuration. Ne lève jamais d'erreur.
 */
async function autoUpdate(dir, { fetchImpl = fetch, notify = makeNotifier(), clock = () => new Date(), update = selfUpdate, reschedule = schedule } = {}) {
  const p = paths(dir)
  const config = readJson(p.config, null)
  if (!config || config.autoUpdate === false) return
  const state = readJson(p.state, {})
  const now = clock().getTime()
  if (state.updateCheckedAt && now - Date.parse(state.updateCheckedAt) < UPDATE_EVERY_MS) return
  const result = await update({ dir, fetchImpl })
  writePrivate(p.state, JSON.stringify({ ...readJson(p.state, {}), updateCheckedAt: new Date(now).toISOString() }, null, 2))
  log(result.updated ? `Mise à jour installée : ${result.from} → ${result.to}.` : `Mise à jour : ${result.reason}.`)
  if (result.updated) await notify({ title: 'Relevé TTFL mis à jour', content: `Version ${result.to} installée, active dès le prochain passage.`, quiet: true })
  if (readJson(p.state, {}).period !== jobPeriod(config)) {
    const sched = await reschedule(dir, config)
    log(sched.ok ? `Tâche planifiée remise à jour : ${periodText(sched.period)}.` : 'Tâche planifiée : mise à jour impossible.')
  }
}

/** Est-on entre minuit et midi, après un soir de match, avec des classements pas encore à jour ? */
function morningPending(p, config, now) {
  const { day, hour } = parisParts(now)
  if (config.rankings === false || hour >= MORNING_TO_HOUR) return false
  const { rankings: done, deadlines = {} } = readJson(p.state, {})
  const eve = addDays(day, -1)
  return deadlines[eve] !== 'none' && !(done && done.day === eve && done.finished)
}

async function relever(dir, { force = false, notify = makeNotifier(), fetchImpl = fetch, sleep = defaultSleep, clock = () => new Date(), wake = wakeLock, pause } = {}) {
  const p = paths(dir)
  trimLog(p.log)
  const config = readJson(p.config, null)
  if (!config || !config.token || !config.cookies) {
    log('Pas de configuration : lance « node releve-termux.mjs setup ».')
    return 1
  }
  const parsers = loadParsers(join(dir, 'ttfl-releve.user.js'))
  const pass = async (step, opts = {}) => {
    const state = readJson(p.state, {})
    const conf = readJson(p.config, config)
    const result = await step({ config: conf, state, parsers, notify, fetchImpl, now: clock(), log, pause, ...opts })
    if (result.ran || result.state !== state) writePrivate(p.state, JSON.stringify(result.state, null, 2))
    if (result.cookies) {
      // TTFL peut renouveler les cookies « se souvenir de moi » : on garde les plus récents.
      const next = { ...conf, cookies: { ...conf.cookies, ...result.cookies } }
      if (result.cookieExpiresAt) next.cookieExpiresAt = result.cookieExpiresAt
      writePrivate(p.config, JSON.stringify(next, null, 2))
    }
    return result
  }
  const once = (opts) => pass(runOnce, opts)
  const save = (changes) => writePrivate(p.state, JSON.stringify({ ...readJson(p.state, {}), ...changes }, null, 2))
  /** Un autre passage est-il sur place ? Passé `until`, son numéro de processus a pu être repris : on ne s'y fie plus. */
  const busy = (other, until) => !!other && other.pid !== process.pid && clock().getTime() < until && alive(other.pid)
  /** Un autre passage veille-t-il sur les classements ? Il le note à chaque quart d'heure. */
  const watched = () => {
    const { morning } = readJson(p.state, {})
    return busy(morning, Date.parse(morning && morning.at) + 2 * QUARTER_MS)
  }
  if (!force && watched()) {
    log('Un passage suit déjà les classements du matin.')
    return 0
  }

  let result = await once({ force, gap: RETRY_GAP_MS })
  let code = result.ran && !result.ok ? 1 : 0
  await pass(runRankings, { force })
  const wait = result.wait
  const { waiting: other } = readJson(p.state, {})
  if (busy(other, Date.parse(other && other.until) + QUARTER_MS)) {
    if (wait) log(`Relevé de la nuit déjà en attente jusqu'à ${hm(other.until)}.`)
    return code
  }
  const pending = () => !force && !watched() && morningPending(p, config, clock())
  if (!wait && !pending()) return code

  // Un seul verrou pour toute la nuit : le rendre entre le relevé de 00:03 et les classements laisserait le téléphone s'endormir.
  await wake(true)
  try {
    if (wait) {
      save({ waiting: { day: wait.day, until: wait.until, pid: process.pid } })
      log(`Attente jusqu'à ${hm(wait.until)}, téléphone éveillé.`)
      await sleep(Math.max(0, Date.parse(wait.until) - clock().getTime()))
      result = await once()
      const night = result.state && result.state.night
      if (result.ran && night && night.day === wait.day && !night.finished) {
        await sleep(NIGHT_RETRY_MS)
        result = await once()
      }
      code = result.ran && !result.ok ? 1 : 0
    }
    if (pending()) log(`Classements : téléphone éveillé, un essai par quart d’heure à partir de ${RANKINGS_FROM_HOUR} h.`)
    for (let i = 0; i < MORNING_MAX_PASSES && pending(); i++) {
      save({ morning: { pid: process.pid, at: clock().toISOString() }, waiting: undefined })
      await sleep(QUARTER_MS - (clock().getTime() % QUARTER_MS))
      const r = await once({ gap: RETRY_GAP_MS })
      if (r.ran) code = r.ok ? 0 : 1
      await pass(runRankings)
    }
  } finally {
    const { waiting, morning } = readJson(p.state, {})
    const mine = (x) => !!x && x.pid === process.pid
    save({ ...(mine(waiting) && { waiting: undefined }), ...(mine(morning) && { morning: undefined }) })
    if (!watched()) await wake(false)
  }
  return code
}

async function cmdStatus(dir) {
  const p = paths(dir)
  const config = readJson(p.config, null)
  const state = readJson(p.state, {})
  console.log(`Configuration : ${config ? 'présente' : 'absente (lance setup)'}`)
  if (config) {
    console.log(`Relevé du matin à partir de : ${config.afterHour ?? 9} h (Paris)`)
    console.log(`Relevé de la nuit (à 00:03) : ${config.night === false ? 'coupé' : 'activé'}`)
    console.log(`Classements (toutes les 15 min dès ${RANKINGS_FROM_HOUR} h, jusqu'à leur mise à jour) : ${config.rankings === false ? 'coupés' : 'activés'}`)
    const left = daysLeft(config.cookieExpiresAt)
    console.log(`Cookies TTFL : ${left === undefined ? 'expiration inconnue' : left > 0 ? `expirent dans ${left} jour(s)` : 'expirés'}`)
  }
  console.log(`Version : ${VERSION}${config && config.autoUpdate === false ? ' (mise à jour automatique coupée)' : ', mise à jour automatique'}`)
  console.log(`Dernier relevé réussi : ${state.lastOk || 'jamais'}`)
  if (state.waiting) console.log(`Relevé de la nuit en attente jusqu'à ${hm(state.waiting.until)}.`)
  if (state.morning && state.morning.at) console.log(`Téléphone gardé éveillé pour les classements (dernier signe : ${hm(state.morning.at)}).`)
  if (state.night) {
    const n = state.night
    console.log(`Dernière nuit : ${n.day} — ${n.found ? `${n.found} pick(s) reçu(s)` : n.finished ? 'TTFL n’affichait aucun pick' : 'en attente'} (${n.attempts} essai(s))`)
  }
  if (state.rankings) {
    const r = state.rankings
    const text = r.pending ? 'envoi en attente' : r.sent ? (r.finished ? 'à jour' : 'envoyés, à confirmer au prochain passage') : r.finished ? 'pas de mise à jour' : 'TTFL ne les a pas encore mis à jour'
    console.log(`Classements après la nuit du ${r.day} : ${text}${r.fails ? ` (${r.fails} échec(s))` : ''}`)
  }
  if (config && state.period !== jobPeriod(config)) console.log('⚠️ La tâche planifiée n’est pas à jour : lance « node releve-termux.mjs night on ».')
  const pending = await run('termux-job-scheduler', ['--pending'])
  console.log(`Tâche planifiée : ${pending.ok ? (pending.out.includes(`Job ${JOB_ID}`) || pending.out.includes(String(JOB_ID)) ? 'active' : 'absente (relance setup)') : 'inconnue (Termux:API ?)'}`)
  return 0
}

async function cmdNight(dir, flag) {
  const p = paths(dir)
  const config = readJson(p.config, null)
  if (!config) {
    console.error('Pas de configuration : lance d’abord « node releve-termux.mjs setup ».')
    return 1
  }
  if (flag !== 'on' && flag !== 'off') {
    console.log(`Relevé de la nuit : ${config.night === false ? 'coupé' : 'activé'}. Pour changer : « node releve-termux.mjs night on » ou « night off ».`)
    return 0
  }
  const next = { ...config, night: flag === 'on' }
  writePrivate(p.config, JSON.stringify(next, null, 2))
  const sched = await schedule(dir, next)
  if (flag === 'on') await primeWake()
  const word = flag === 'on' ? 'activé' : 'coupé'
  console.log(
    sched.ok
      ? `Relevé de la nuit ${word} : la tâche planifiée passe ${periodText(sched.period)}.`
      : `Relevé de la nuit ${word}, mais la tâche planifiée n’a pas pu être mise à jour (Termux:API est-il installé ?) :\n${sched.out}`,
  )
  return sched.ok ? 0 : 1
}

async function cmdUpdate(dir) {
  const r = await selfUpdate({ dir })
  console.log(r.updated ? `Mise à jour installée : ${r.from} → ${r.to}.` : `Pas de mise à jour : ${r.reason}.`)
  return 0
}

async function cmdRemove() {
  const r = await run('termux-job-scheduler', ['--cancel', '--job-id', String(JOB_ID)])
  console.log(r.ok ? 'Tâche planifiée annulée.' : `Impossible d’annuler : ${r.out}`)
  return r.ok ? 0 : 1
}

export async function main(argv, dir = process.env.TTFL_RELEVE_DIR || HERE) {
  const [command = 'help', ...flags] = argv
  switch (command) {
    case 'setup':
      return cmdSetup(dir)
    case 'run':
      return cmdRun(dir, { force: flags.includes('--force') })
    case 'night':
      return cmdNight(dir, flags[0])
    case 'status':
      return cmdStatus(dir)
    case 'remove':
      return cmdRemove()
    case 'update':
      return cmdUpdate(dir)
    default:
      console.log(HELP)
      return command === 'help' ? 0 : 1
  }
}

// Lancé en ligne de commande (et non importé par les tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code))
}
