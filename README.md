# TTFL 76ersFR

Appli web installable (PWA) pour l'équipe 76ersFR de la [TrashTalk Fantasy League](https://fantasy.trashtalk.co/) :
voir, pour un jour choisi, **quels joueurs chaque membre peut encore prendre** (verrou de 30 jours).

Fonctionne sur Android et iPhone : un lien à partager, rien à télécharger sur un store.

## Ce que fait l'appli aujourd'hui

- **Disponibles** : matchs du jour (ESPN), joueurs des équipes qui jouent, blessures, et pour chaque joueur
  qui, dans l'équipe, peut le prendre (ou dans combien de jours). Filtres « dispo pour tous » et « masquer les absents ».
  Les joueurs sont regroupés par équipe (ordre alphabétique, une liste déroulante par équipe avec logo et nom complet),
  classés par **moyenne TTFL de la saison** décroissante puis par nom. La moyenne est calculée à partir des totaux de
  saison d'ESPN avec la formule TTFL ; elle a été comparée à celle de TTFL Advisor : identique au centième pour 84 %
  des joueurs, écart moyen de 0,02 point (quelques stats corrigées d'un point d'un côté ou de l'autre).
  Un joueur sans match de saison régulière n'a pas de moyenne (« – »).
  **Favoris** : une étoile ☆ sur chaque joueur l'ajoute à la liste déroulante « Favoris », en haut de la page, classée
  comme les équipes (moyenne TTFL décroissante puis nom). Les favoris qui ne jouent pas ce jour-là sont rappelés dessous
  (pastille ✕ pour les retirer). Ils sont enregistrés sur l'appareil (localStorage), pas partagés avec l'équipe.
  Dans « Favoris », les joueurs sont séparés en **disponibles** et **indisponibles** pour les membres comptés, et chaque
  case indique, sous le nom, le match du jour affiché (« Ce soir », « Demain » ou la date) : « vs » + logo + sigle quand le
  joueur joue à domicile, « @ » à l'extérieur, puis l'heure du match (heure de Paris). Dans « Toutes les équipes », ce
  même adversaire (« vs » ou « @ » + logo + sigle) est écrit une seule fois, à côté du nom de chaque équipe.
  **Profil** : dans une équipe, seul ton propre membre est compté par défaut (tu vois tes disponibilités, pas celles de
  tout le monde) ; les pastilles de membres, « Moi seul » et « Toute l'équipe » changent ce choix, qui est mémorisé sur
  l'appareil.
  **Jours de confrontation** : chaque jour où les 76ers jouent en NBA, l'équipe 76ersFR affronte l'équipe TTFL qui
  représente leur adversaire. En haut de la page, une frise de sept jours (comptés à partir d'aujourd'hui) met ces
  jours en rouge, avec le sigle de l'adversaire (« @ » à l'extérieur). Sous la frise : la confrontation du jour affiché,
  la suivante, et les flèches pour avancer ou reculer d'un jour. Source : le calendrier des 76ers d'ESPN (relu au plus
  tard toutes les 3 h), recoupé le 2026-11-27 avec les matchs jour par jour du 20 octobre au 31 décembre, sans écart.
  **Conseils** : au-dessus des listes, le pick conseillé pour le jour affiché, les joueurs libres classés par moyenne de la
  saison, et un **plan de 30 jours** (un joueur par soir, chacun une seule fois). Réglage « Priorité » mémorisé sur
  l'appareil : *Confrontations* garde les meilleurs pour ces soirs-là (ils comptent triple dans le calcul), *Classement
  perso* compte tous les soirs pareil. Le calcul (`src/lib/plan.ts`) est une affectation optimale sur la moyenne de la saison,
  moins 1,6 point quand l'équipe a joué la veille : sur 51 soirées de 2026-27, le domicile et l'adversaire
  n'amélioraient pas la prévision. Le soir même s'y ajoute la **forme récente** : 60 % de l'écart entre la moyenne et une
  moyenne où chaque match pèse moitié moins tous les 12 matchs (mesuré sur 478 matchs ; l'effet sur la qualité du pick est
  trop petit pour être démontré). Un joueur annoncé absent donne le soir même un petit bonus à ses coéquipiers : 5 % de sa moyenne, au prorata des matchs qu'il a
  joués (un changement de rôle et la régularité n'ont, eux, pas montré d'effet net). Les absents
  et ceux qui ont joué moins de 5 matchs ne sont pas dans le plan. Données : une requête ESPN par jour
  (31, en cache 6 h), l'effectif de chaque équipe (en cache 3 h) et les matchs des 40 joueurs libres les mieux classés du
  soir (en cache 2 h).
  **Prépicks** : le joueur conseillé de chaque soir est ton prépick, et « Changer » (sur le jour affiché ou dans le plan) en
  choisit un autre parmi tes joueurs libres. Ce choix est fixe, même si le joueur est incertain ; tout le reste du plan se
  recalcule autour, avec la liste des soirs changés et « Annuler ». « Revenir au conseil » enlève le choix. Un joueur choisi
  pour deux soirs garde le dernier ; un vrai pick relevé passe toujours avant. Enregistrés sur l'appareil
  (`src/lib/prepicks.ts`), sans effet sur le site TTFL. Seulement quand on ne compte que soi.
- **Scores** (onglet) : on change de jour avec la même frise que « Disponibles » ; par défaut, la nuit en cours ou la
  dernière terminée. À partir de la fermeture du deck : les **picks de l'équipe** pour ce jour, regroupés par joueur
  (« 47 × 3 » quand trois membres ont pické le même joueur) et classés par score, avec le total. Les soirs de
  confrontation s'ajoutent ceux de **l'équipe adverse** (le compte de franchise TTFL de l'adversaire NBA des 76ers), que
  le relevé de la nuit lit sur sa page équipe ; on touche un joueur pour voir qui l'a pris. Les autres soirs, la place
  libre sert à écrire les pseudos sous chaque joueur. En bas de page : les **meilleurs scores** TTFL tous joueurs
  confondus (10, puis « Voir plus »).
  Total d'une équipe = somme des scores × nombre de membres qui ont pické le joueur (le bonus x2 ne compte
  pas dans le classement par équipe). À côté de chaque joueur : son adversaire (« vs » à domicile, « @ » à
  l’extérieur) et le score du match, les points de son équipe d’abord.
  Les scores TTFL sont recalculés depuis les box scores ESPN avec la formule TTFL
  (identiques aux scores officiels : 50 joueurs sur 50 vérifiés le 2026-12-09), relus chaque minute tant qu'un match
  n'est pas fini et si la page est visible (≈ 45 Ko par match commencé à chaque fois, pour le classement). Seuls les
  picks déjà relevés dans l'équipe s'affichent (45 derniers jours pour l'équipe) : voir « Relevé automatique ».
- **Classement** (onglet) : deux classements indépendants. **Individuel** : la place de chaque membre parmi tous les joueurs
  TTFL, avec ses points. **Ligue des Franchises** ([@LigueTTFL](https://x.com/LigueTTFL)) : les 30 franchises par conférence,
  avec l'écart des 76ers sur leurs voisins et sur la zone playoffs (6 premiers ; second trait après la 10e place, comme sur le
  classement publié). La Ligue ne reprend pas les totaux de la page TTFL « Comptes de franchise » : elle compte les scores
  **sans les bonus x2** (vérifié sur les 76ers au pick 66), plus **100 points par confrontation gagnée** (vérifié sur les picks 65
  et 66 ; 50 chacun en cas d'égalité, supposé). L'appli part du dernier classement publié recopié (`src/lib/ligueBase.ts`, avec celui de la veille pour les flèches) et le
  relevé Termux y ajoute chaque nuit. Dans les deux
  classements, les flèches comptent les places gagnées ou perdues depuis le classement précédent. Le dernier relevé lu reste
  visible hors connexion.
- **Photos des joueurs** : à côté de chaque nom dans Disponibles, Conseils, Prépicks et Scores (avec le logo de l'équipe
  dans le coin pour Scores). Ce sont les portraits officiels NBA servis par ESPN, trouvés avec l'identifiant ESPN du
  joueur (`src/lib/photo.ts`), environ 17 Ko chacun et chargés seulement quand ils approchent de l'écran. Une silhouette
  remplace les photos qui manquent (3 joueurs sur 529 le 2026-12-29).
- **Première page** (`src/components/Welcome.tsx`) : le lien d'équipe (`#/join/CODE`) ouvre la liste des joueurs, on touche son
  nom et l'appli s'en souvient sur l'appareil. Sans ce lien, elle le demande une fois (on peut coller le lien ou taper le code) :
  le site et ce dépôt sont publics, donc les pseudos ne s'affichent qu'à ceux qui ont le lien. Un joueur n'est lié qu'à un
  appareil à la fois : le reprendre ailleurs demande une confirmation, et le premier appareil redemande alors qui on est. Sur
  iPhone, l'appli installée ne partage pas sa mémoire avec Safari : elle redemande le lien une fois.
- **Réglages** (`src/components/SettingsTab.tsx`), ouverts en touchant son pseudo en haut de l'écran : changer de joueur, voir les
  membres, partager ou changer le lien d'équipe, installer l'appli (bouton sur Android, étapes sur iPhone, QR code sur
  ordinateur ; même aide dans la bannière des autres pages), relevé automatique, quitter en supprimant ses picks.
  Les données de l'équipe sont dans Supabase, voir [supabase/README.md](supabase/README.md).

- **Relevé automatique des picks** (dans les réglages) : un script ([`public/ttfl-releve.user.js`](public/ttfl-releve.user.js)),
  installé avec Tampermonkey dans le navigateur d'**un seul** membre, relève chaque jour les picks de toute l'équipe et les
  envoie à l'appli avec un **code de synchronisation** d'équipe (généré dans les réglages). C'est la seule
  source des picks : l'import à la main a été retiré. Fonctionnement :
  - au premier passage de la journée sur TTFL, le script lit, avec la session déjà ouverte du membre, la page « Mon équipe »,
    le profil de chaque coéquipier (ses 5 derniers picks), le profil du membre et son historique complet : une douzaine
    de pages, espacées de 0,6 s ;
  - il envoie les picks **passés** (ceux du soir sont cachés par TTFL) à la fonction `sync_team_picks` de Supabase ;
  - le code de synchronisation ne permet que d'écrire des picks ; la base n'en garde que l'empreinte (sha256) ;
    en générer un nouveau invalide l'ancien ;
  - les fonctions de lecture du script sont testées (`tests/releve.test.ts`), la base aussi (`tests/schema.test.ts`).
- **Version téléphone Android (Termux)** : Chrome sur téléphone n'accepte pas les scripts. Le programme
  [`public/releve-termux.mjs`](public/releve-termux.mjs) fait le même relevé en arrière-plan dans l'application Termux,
  avec une notification après chaque relevé (réussi ou non). Installation guidée dans les réglages de l'appli.
  - Il se connecte à TTFL avec les cookies « se souvenir de moi » du compte (`TTFLmail`, `TTFLhash`) : jamais de mot
    de passe, jamais de captcha contourné. Ils se copient en une fois depuis Chrome (un court texte
    `TTFLmail=…; TTFLhash=…`, sans les autres cookies : le guide de l'appli donne la ligne à utiliser). Ces cookies
    équivalent à l'identifiant : ils restent dans `config.json`
    (lisible par l'utilisateur seul), n'apparaissent dans aucun journal ni notification (testé), et durent environ
    90 jours ; une notification prévient 14 jours avant, puis en cas d'échec.
  - Une tâche `termux-job-scheduler` se réveille toutes les 15 min (le minimum d'Android) ; le programme décide lui-même, et ne touche pas au
    réseau quand il n'a rien à faire. **Relevé du matin** : un par jour, à partir de l'heure choisie (9 h par défaut), au
    plus 3 essais par jour. **Relevé de la nuit** (pour l’onglet « Scores ») : à 00:03 (TTFL ne montre pas les picks
    avant minuit, même quand le deck ferme plus tôt), les jours de match d'après les coups d'envoi ESPN (au plus 2 appels de 6 Ko par jour, gardés dans `state.json`) ; il
    relève comme le matin, regarde si TTFL montre les picks du jour de deck qui vient de fermer, et s'arrête dès qu'il
    en trouve, ou au bout de 8 h (il réessaie toutes les 30 min environ). Notifications discrètes (priorité basse), les échecs de nuit
    n'étant signalés qu'au dernier essai. Un passage qui tombe dans les 90 min avant ce moment attend sur place, avec le
    verrou d'éveil de Termux (`termux-wake-lock`), relève à 00:03, puis une seconde fois 7 min plus tard si
    TTFL ne montre encore rien ; un seul passage attend à la fois. `node releve-termux.mjs night off` coupe le relevé de la nuit.
    Android peut retarder la tâche quand le téléphone dort (mode Doze) : si aucun passage n'a lieu dans
    l'heure et demie avant minuit, le relevé de la nuit part au passage suivant.
  - **Classements** (version 1.7.0 et suivantes ; Ligue des Franchises : 1.8.0) : à partir de 8 h, une fois les matchs de la nuit finis (scoreboard ESPN),
    le programme lit à chaque passage deux pages TTFL, la page de l'équipe et le classement des comptes de franchise, et les
    compare au relevé précédent. TTFL est « à jour » quand au moins la moitié des comptes ont pris 50 points ou plus (une
    petite correction ne compte pas). Il lit alors la page des 30 franchises (une demi-minute environ) pour calculer les points de Ligue de la nuit,
    envoie les classements à `sync_rankings`, vérifie au passage suivant que
    rien n'a rebougé, et s'arrête jusqu'au lendemain. Si l'envoi échoue, il le retente sans relire TTFL. Il abandonne à 20 h ou
    après 16 lectures impossibles, avec une notification discrète. Au premier lancement, sans point de comparaison, il
    envoie tout de suite les classements du moment et surveille jusqu'à midi. Rien n'est lu un lendemain de jour sans match.
    Si une nuit de matchs manque (téléphone éteint toute la journée), le classement de la Ligue s'arrête à la nuit d'avant :
    recopier un classement publié plus récent dans `LIGUE_BASE` (`public/releve-termux.mjs` et `src/lib/ligueBase.ts`) et
    augmenter `VERSION`. Le classement individuel n'en dépend pas.
    Le premier jour, ou après un jour sans relevé (version 1.9.0), les places de la veille sont reconstituées avec l'évolution que
    TTFL affiche à côté de chaque membre, pour montrer tout de suite les flèches du classement individuel.
    Depuis la version 1.11.0, après un soir de match, le passage qui a relevé la nuit à 00:03 (sinon le premier après minuit) reste
    sur place, téléphone éveillé (verrou de Termux), et essaie lui-même à 8 h, 8 h 15, 8 h 30… jusqu'à la mise à jour : Android peut
    sinon ne plus lancer aucun passage pendant plus de 6 h. Cela consomme un peu de batterie.
    À midi, il rend la main aux passages normaux ; s'il est arrêté, le passage suivant le remplace.
    `"rankings": false` dans `config.json` coupe : la tâche revient alors à un passage toutes les 30 min (3 h sans relevé
    de la nuit).
  - Mise à jour automatique (version 1.4.0 et suivantes) : au plus toutes les 6 h, après le relevé, le programme lit la
    version publiée sur le site de l'appli ; plus récente, elle est téléchargée avec `ttfl-releve.user.js`, vérifiée
    (`node --check`, fonctions de lecture chargées) puis installée, et sert au passage suivant ; sinon rien ne change.
    Une notification discrète le signale. La tâche planifiée est remise en ordre si sa période ne correspond plus.
    `node releve-termux.mjs update` cherche tout de suite ; `"autoUpdate": false` dans `config.json` coupe. Ce qui
    est poussé sur `main` s'exécute donc sur les téléphones équipés dans les 6 h.
  - Relevé de la nuit : TTFL affiche le pick de chaque membre sur la page équipe à minuit (ou à la fermeture du deck)
    (« Austin Reaves (0 pts) », « … (0*2=0 pts) » avec le bonus), bien avant les profils : le relevé de la nuit le lit là.
    Les soirs de confrontation, il lit aussi la page de l'équipe adverse (`?tpl=equipe&id=N`, table `FRANCHISES` des
    30 comptes de franchise, adversaire trouvé sur le scoreboard ESPN) et l'envoie à `sync_opponent_picks`.
  - Il réutilise les fonctions de lecture du script du navigateur (`ttfl-releve.user.js`, même dossier), donc une seule
    logique à maintenir. Testé contre un faux TTFL et un faux Supabase (`tests/releve-termux.test.ts`), et en service sur
    un vrai téléphone depuis le 2026-12-11.
  - Les cookies ne partent que vers `https://fantasy.trashtalk.co` : une redirection vers un autre site est suivie sans eux.

## Commandes

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # tests unitaires (vitest)
npm run build      # vérification TypeScript + build de production dans dist/
npm run icons      # régénère les icônes PNG à partir des SVG
```

## Design

- **Le terrain** (`src/components/Court.tsx`) est le seul élément spectaculaire : les soirs de confrontation, un terrain
  coupé par la ligne médiane, notre moitié en bleu 76ers, l'autre à la couleur de la franchise affrontée.
- **La couleur a un sens** : bleu = nous et ce qui se touche ; rouge = jour de confrontation et direct ; couleur d'une
  franchise (`src/lib/franchises.ts`) = cette équipe-là. Le reste est neutre.
- **Pas de boîtes** : des surfaces bord à bord et des lignes serrées, pour voir le plus de joueurs possible.
- **Archivo** (licence OFL) est servie par l'appli, sans site tiers : largeur normale pour lire, étroite pour les chiffres.
- Icônes dans `src/components/Icon.tsx`, pas d'emojis (leur dessin change d'un téléphone à l'autre).

## Accessibilité

Règles à garder quand on touche à l'interface (WCAG 2.1 AA) : contraste d'au moins 4,5:1 pour le texte et 3:1 pour les
icônes et les champs, en thème clair **et** sombre (vérifié par `tests/couleurs.test.ts`) ; le bleu `--accent` sert de
fond, `--accent-ink` de texte ; contour visible au clavier (`:focus-visible`) ; zone tactile d'environ 40 px au moins, sauf les lignes
de l'onglet Scores, volontairement serrées ; messages d'erreur annoncés (`role="alert"`).

Pour prévisualiser un parcours d'installation depuis un ordinateur : ajouter `?platform=ios`
(ou `ios-chrome`, `ios-inapp`, `android`, `android-firefox`, `android-inapp`, `desktop`, `installed`)
avant le `#` de l'adresse, par exemple `http://127.0.0.1:5173/?platform=ios#/reglages`.

## Mise en ligne (installation la plus simple pour les joueurs)

L'appli doit être servie en HTTPS pour être installable. Le workflow `.github/workflows/deploy.yml`
publie le dossier `dist/` sur GitHub Pages à chaque push sur `main` :

1. Créer un dépôt GitHub et y pousser ce dossier.
2. Dépôt → Settings → Pages → Source : **GitHub Actions**.
3. Partager l'adresse `https://<compte>.github.io/<depot>/` avec le code de l'équipe (`#/join/CODE`) : c'est le lien
   « Inviter un coéquipier » des réglages.

## Règles TTFL prises en compte

- Un joueur pické redevient disponible 30 jours après son pick, donc bloqué les 29 jours suivants (`LOCK_DAYS` dans
  `src/lib/availability.ts`). TTFL affiche « bloqué N jours » avec N = 30 − jours écoulés ; vérifié sur le deck de TTFL
  le 19/11/2026 pour 7 joueurs bloqués et pour Wembanyama (pické le 20/10, disponible le 19/11).
- Un joueur repris avant la fin de son blocage (bonus « Seconde Chance ») est accepté : le compteur repart de ce pick.
- Un pick préparé à l'avance bloque aussi le joueur dans la fenêtre de 30 jours qui le précède.
- Score = Pts + Reb + Ast + Stl + Blk + Lancers francs réussis + Tirs réussis + 3 pts réussis − Malus.
- Date du deck = date à Paris ; fermeture à 00:00 ou au coup d'envoi du premier match s'il a lieu avant minuit.

À faire : playoffs (un joueur ne peut être pické qu'une fois sur toute la période).

## Respect des CGU de TTFL

TTFL n'a pas d'API publique et ses CGU réservent l'usage du site à un cadre personnel et récréatif.
L'appli ne se connecte donc jamais à TTFL avec un identifiant, et aucun mot de passe TTFL n'est demandé ni stocké.

Le relevé automatique tourne en dehors de l'appli : le script tourne dans le navigateur d'un membre, avec sa session, et ne lit que
des pages qu'il peut déjà consulter (une douzaine, une fois par jour), sans contourner la connexion ni la protection
anti-robot. La version Termux va un cran plus loin : un programme se reconnecte seul avec les cookies « se souvenir de
moi » du compte (jamais de mot de passe), et relit deux pages toutes les 15 min le matin jusqu'à la mise à jour des
classements. C'est un accès automatisé, que les CGU de TTFL encadrent : **prévenir
TrashTalk (ttfl@trashtalk.co) et obtenir son accord est conseillé** avant de l'utiliser.
