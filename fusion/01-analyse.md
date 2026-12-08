# Fusion — Phase 1 : analyse de l'existant

Date : 2026-12-08. Statut : **analyse terminée, en attente de tes réponses (section 5)**. Aucun code n'a été modifié.

Le tableau « Contexte à compléter » du prompt n'était pas rempli. J'ai pris ces hypothèses, à confirmer :

| Élément | Hypothèse retenue |
|---|---|
| App A (base à conserver) | ce dépôt, `VsStudioTypeRace` (branche `claude/vibrant-keller-6t18t7`) |
| App B (fonctionnalités à reprendre) | `battle-1v1.zip` → dossier `battle-1v1/` = **CodeDuel**, quiz « battle » multijoueur. Extrait hors du dépôt, en lecture seule. |
| Dossier d'extraits | aucun dossier fourni à part. Deux candidats : les fichiers `*.backup.js` / `app.before-modes.js` à la racine du zip, ou les 8 fichiers `data/snippets/*.json` du commit `e7fcc27` « Ajout des extrait de code » (déjà dans l'app A, déjà validés). Voir question 1. |
| Stack A | Vite 8 + TypeScript 6, DOM natif, Prism, localStorage, Vitest, ESLint ; serveur LAN Node 24 + `ws` |
| Stack B | JavaScript « vanilla » sans build (scripts globaux `window.*`), Bootstrap 5.3 et Google Fonts **par CDN**, PeerJS (unpkg) en secours ; serveur Node `http` + Server-Sent Events, zéro dépendance |
| Fonctionnalités à reprendre | non précisées → voir question 2 |
| Ce qui ne doit pas changer | non précisé → je pose par défaut : le moteur de frappe, le schéma de données et la clé `vstr:sessions:v1`, le protocole de course existant, les règles d'`AGENTS.md` |

---

## 1. Architecture de l'app A (VsStudioTypeRace)

- **Point d'entrée** : `index.html` (barre de navigation, `<main id="app">`) → `src/main.ts`, routage par hash : `#/code`, `#/commands`, `#/tutorials`, `#/shortcuts`, `#/exam`, `#/multi`, `#/stats`. Chaque route est une fonction `render…(root, params) → Cleanup`.
- **Données** : `data/snippets/*.json` (8 langages), `data/commands/*.json` (git, bash, powershell), `data/shortcuts/*.json`, `data/tutorials/*.json`. Schéma exécutable `src/data/schema.ts`, chargement `src/data/catalog.ts`, contrôle `npm run validate-data` (`scripts/validate-data.ts`). Règle : toute entrée de raccourci/commande a une URL `source` officielle.
- **Persistance** : uniquement `src/storage/repository.ts` (clés `vstr:sessions:v1`, `vstr:prefs:v1`), sauvegarde/restauration `src/storage/backup.ts`. Les écrans n'importent jamais `catalog.ts` ni `localStorage`.
- **Moteur pur** (`src/engine/`, testé) : `typing`, `keys`, `metrics`, `session`, `daily`, `day`, `exam`, `filters`, `ghost`, `keyboard-lock`, `share`, `srs`, `tutorial`, `weakness`.
- **Écrans** (`src/modes/`) : code, raccourcis (frappe + reconnaissance + drill), examen, tutoriels, carte du jour, multijoueur ; `src/stats/` (agrégats, courbe SVG) ; `src/ui/` (Prism, DOM, contraste, onboarding, partage, SRS, styles).
- **Multijoueur LAN** : protocole pur et strict `src/net/protocol.ts` (`PROTOCOL_VERSION = 1`, 6 joueurs/salon, 4 salons, 4 Ko/message), machine à états `room.ts`, `race-items.ts`, `live.ts`, `race-view.ts` ; seul code WebSocket navigateur `src/net/client.ts` ; transport Node `server/` (`main.ts`, `multi-server.ts`, `catalog.ts`, `addresses.ts`), port 4173, WebSocket `/ws`.
- **Dépendances** : `prismjs`, `ws`, `@fontsource-variable/archivo` (police embarquée, pas de CDN). Tests : 26 fichiers dans `tests/`, dont l'intégration du serveur.
- **Contraintes fortes** : 100 % local, aucun appel Internet, français, noms rendus par `textContent`, pas de fonctionnalité hors `docs/00-plan.md` sans accord.

## 2. Architecture de l'app B (CodeDuel)

- **Point d'entrée** : `codeduel/index.html` (363 lignes, écrans `scr-*` affichés/masqués par `show(id)`), qui charge dans l'ordre des scripts globaux : `questions.js`, `questions-extra.js`, `courses-1/2/3.js`, `gaming.js`, `fx.js`, `app.js`, `social.js`.
- **Données** : tableaux globaux `window.LANGS` (12 langages), `window.COURSES` (17 modules CFPT, 388 questions), `window.FUN` (Gaming & Esport). Format compact `['Question', ['BONNE', 'faux', 'faux', 'faux'], 'code optionnel']` ; réponses tapées `['#INPUT', 'réponse', 'variantes'…]`. 714 questions au total selon le README. **Pas de champ `source`.**
- **Logique** (`js/app.js`, ~1 330 lignes, un seul fichier) : état global `S`, profil `P` ; l'**hôte** fait autorité (tire les questions, reçoit les réponses, calcule les points, révèle). Modes Classique (15 s), Blitz (7 s), Mort subite, Marathon (25 s, 2× questions) ; jokers 50/50, Indice, ×2, +5 s ; défi du jour (graine par date, série 🔥) ; records ; XP/niveaux, 18 succès ; thèmes de couleur ; profil (photo 128×128, emoji, titre) ; réactions emoji ; chat avec commandes `/roll`, `/flip`, `/8ball`…
- **Social** (`js/social.js`) : amis par code, messages privés, liste « en ligne », invitations, via `/api/hub`.
- **Effets** (`js/fx.js` + `css/fx.css`) : scène 3D de fond, intro VS, confettis, sons, musique chiptune générée.
- **Persistance** : `localStorage` direct, clés `cd-profile`, `cd-name`, `cd-social`.
- **Transport** (`server.js`) : Node `http` sans dépendance, port 3000. Sert `codeduel/` (gzip, ETag) ; relais `GET /api/events` (SSE) + `POST /api/send` ; hub social `GET/POST /api/hub`, `GET /api/hub/pic` ; `/api/info`. Jusqu'à 250 invités par salon. Le serveur **relaie sans valider** le contenu des messages (`m` arbitraire, 256 Ko max). Sans serveur : P2P via PeerJS chargé depuis unpkg + serveurs TURN publics de peerjs.com.
- **Style** : Bootstrap 5.3 (CDN jsDelivr) + 6 feuilles CSS ; 39 usages de `innerHTML` dans `app.js`/`social.js`.

## 3. Rôle de chaque extrait fourni

Comme aucun dossier d'extraits n'était désigné, voici le rôle de chaque fichier « isolé » du zip :

| Fichier | Rôle constaté |
|---|---|
| `battle-1v1/server.backup.js` | Ancienne version de `server.js` (~180 lignes de diff) : relais seul, sans hub social. |
| `battle-1v1/app.backup.js` | Ancienne version de `app.js` (28 Ko contre 75 Ko). |
| `battle-1v1/app.before-modes.js` | Version intermédiaire de `app.js`, avant l'ajout des modes Blitz / Mort subite / Marathon. |
| `battle-1v1/questions.backup.js` | Ancienne banque `questions.js` (~420 lignes de diff avec l'actuelle). |
| `battle-1v1/courses.backup.js` | Ancien fichier unique des cours, découpé depuis en `courses-1/2/3.js`. |
| `battle-1v1/index.backup.html` | Ancienne page d'accueil (16 Ko contre 23 Ko). |
| `battle-1v1/lancer.bat` | Lance `node server.js 3000` sous Windows. |
| `battle-1v1/.claude/launch.json` | Configuration de lancement Claude (port 3000). |
| `data/snippets/*.json` (dans l'app A, commit `e7fcc27`) | Extraits de code à taper, déjà intégrés et validés par `npm run validate-data`. Rien à fusionner. |

Conclusion : les `*.backup.js` sont des **versions périmées** de l'app B ; je propose de les ignorer et de ne partir que des fichiers de `codeduel/` (question 1).

## 4. Conflits détectés

| Élément | App A | App B | Résolution proposée |
|---|---|---|---|
| Accès Internet | Interdit : 100 % local, police embarquée | Bootstrap + Google Fonts par CDN, PeerJS sur unpkg, TURN peerjs.com | Ne reprendre aucun CDN ni le mode P2P ; styles réécrits dans `src/ui/styles.css` avec les variables existantes |
| Langage / build | TypeScript strict, modules ES, Vite | JS global (`window.LANGS`, `window.FX`…), sans build | Porter la logique en TS ; pas de copie de fichiers JS |
| Format des données | JSON dans `data/`, schéma + validateur, `source` obligatoire pour raccourcis/commandes | Tableaux JS, pas de `source`, bonne réponse en position 0 | Nouveau dossier `data/quiz/*.json` + type `QuizQuestion` dans `schema.ts` + règle dans `validate-data.ts`. Question : exiger une `source` ? (question 4) |
| Persistance | Tout passe par `repository.ts` | `localStorage` direct (`cd-profile`, `cd-social`, `cd-name`) | Nouvelles méthodes dans `repository.ts`, clé versionnée `vstr:quiz:v1` ; `backup.ts` l'inclut |
| Transport multijoueur | WebSocket `/ws` (`ws`), port 4173, protocole versionné et validé strictement | SSE + POST, port 3000, messages libres relayés | Un seul serveur : ajouter des messages `quiz:*` au protocole existant → `PROTOCOL_VERSION` 1 → 2, validation stricte. `server.js` n'est pas repris tel quel |
| Autorité de jeu | Le serveur fait autorité (`room.ts`) | Le navigateur de l'hôte fait autorité | Le serveur tire les questions, garde la bonne réponse, compte les points (comme le README de B le veut déjà : réponse jamais envoyée avant la révélation) |
| Taille des salons | 6 joueurs, 4 salons | 2 à 250 joueurs | Garder les limites de A (ou les monter, question 6) |
| Sécurité de l'affichage | Noms par `textContent` | 39 `innerHTML`, photos de profil en base64 relayées | Rendu par `textContent` / création de nœuds ; photos : voir question 5 |
| Navigation | Routes hash dans `main.ts` + liens dans `index.html` | Écrans `scr-*` dans une seule page | Nouvelle route `#/quiz` (et lien « Quiz ») |
| Styles / thèmes | `data-theme` clair/sombre, contraste testé (`contrast.test.ts`) | 6 thèmes néon, Bootstrap | Garder clair/sombre ; thèmes B seulement si demandés |
| Défi du jour | `src/engine/daily.ts` (frappe) | `dailyPlan()` graine par date (quiz) | Réutiliser `daily.ts`/`day.ts` si possible, pas de second générateur |
| Statistiques | Sessions de frappe (WPM, précision) | Score, combo, XP, records | Résultats de quiz stockés à part, pas mélangés aux WPM |
| Nom « courses » | « course » = partie de frappe multi | `courses-*.js` = modules de cours CFPT | Renommer côté A en « modules de cours » pour éviter la confusion |
| Fonctions hors plan | Règle `AGENTS.md` : rien hors `docs/00-plan.md` sans accord | Chat, amis, MP, XP, succès, musique, scène 3D | Ne rien reprendre sans ton accord explicite (question 2), puis l'ajouter comme Phase 9 du plan |

### Classement des fichiers

**App A** — tout est **à garder**. Parmi eux, ceux qui seront **à fusionner** (modifiés) selon les fonctionnalités retenues :

| Fichier(s) | Classement |
|---|---|
| `index.html`, `src/main.ts` | à fusionner (lien + route quiz) |
| `src/data/schema.ts`, `src/data/catalog.ts`, `scripts/validate-data.ts`, `data/README.md` | à fusionner (format quiz) |
| `src/storage/repository.ts`, `src/storage/backup.ts` | à fusionner (résultats/profil quiz) |
| `src/net/protocol.ts`, `src/net/room.ts`, `src/net/client.ts`, `server/multi-server.ts`, `server/catalog.ts` | à fusionner (seulement si quiz multijoueur retenu) |
| `src/ui/styles.css`, `src/ui/labels.ts` | à fusionner (styles et libellés quiz) |
| `docs/00-plan.md`, `README.md`, `AGENTS.md`, `docs/09-multijoueur.md` | à fusionner (documentation) |
| `tests/schema.test.ts`, `tests/repository.test.ts`, `tests/net-protocol.test.ts`, `tests/net-room.test.ts`, `tests/net-server.test.ts`, `tests/backup.test.ts` | à fusionner (nouveaux cas) |
| Tous les autres : `src/engine/*` (14), `src/modes/*` (10), `src/net/live.ts`, `race-items.ts`, `race-view.ts`, `src/stats/*` (3), `src/ui/*` restants (8), `server/main.ts`, `server/addresses.ts`, `data/snippets|commands|shortcuts|tutorials/*`, `data/layout-to-verify.md`, autres `tests/*`, `docs/00-README.md`…`08-verification.md`, `docs/samples/*`, `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `vite.config.ts`, `.gitignore`, `.claude/launch.json` | à garder, non modifiés |

**App B** :

| Fichier | Classement | Raison |
|---|---|---|
| `codeduel/js/questions.js`, `questions-extra.js` | à fusionner | convertis en `data/quiz/*.json` |
| `codeduel/js/courses-1.js`, `courses-2.js`, `courses-3.js` | à fusionner | idem (modules CFPT) |
| `codeduel/js/gaming.js` | à fusionner **ou** à ignorer | hors thème « développeur » (question 2) |
| `codeduel/js/app.js` | à fusionner (partiellement) | règles de jeu (modes, minuteur, points, jokers, réponses tapées, défi du jour) portées en TS pur dans `src/engine/quiz.ts` ; le reste (DOM, réseau P2P) ignoré |
| `server.js` | à fusionner (partiellement) | seule la logique « hôte » de partie est reprise, côté serveur A ; SSE, hub, service de fichiers ignorés |
| `codeduel/index.html` | à fusionner (partiellement) | structure des écrans comme modèle pour `src/modes/quiz-mode.ts` |
| `codeduel/css/style.css`, `modes.css`, `fixes.css` | à fusionner (partiellement) | réécrits dans `styles.css` sans Bootstrap |
| `codeduel/js/social.js`, `css/social.css` | à ignorer (sauf avis contraire) | amis, MP, présence : hors plan, et stockage de données sur le serveur |
| `codeduel/css/profile.css` | à ignorer (sauf avis contraire) | profil photo/XP |
| `codeduel/js/fx.js`, `css/fx.css` | à ignorer (sauf avis contraire) | scène 3D, musique |
| `codeduel/README.md` | à ignorer | contenu repris dans la doc de A |
| `server.backup.js`, `app.backup.js`, `app.before-modes.js`, `questions.backup.js`, `courses.backup.js`, `index.backup.html` | à ignorer | versions périmées |
| `lancer.bat`, `.claude/launch.json` | à ignorer | remplacés par `npm run multi` |

## 5. Questions ouvertes

1. **Sources** : confirmes-tu App A = ce dépôt, App B = `codeduel/` du zip, et que les fichiers `*.backup.js` / `app.before-modes.js` / `index.backup.html` sont des anciennes versions à ignorer ? Sinon, où est le « dossier d'extraits » ?
2. **Fonctionnalités à reprendre** (le tableau était vide). Lesquelles parmi :
   a. Quiz **solo** (banque de questions, minuteur, score) ;
   b. Quiz **multijoueur LAN** dans le serveur existant ;
   c. Modes Classique / Blitz / Mort subite / Marathon ;
   d. Jokers ;
   e. Questions à réponse tapée ;
   f. Défi du jour quiz + série ;
   g. Records par catégorie ;
   h. XP, niveaux, 18 succès ;
   i. Profil (photo, emoji, titre, couleur) ;
   j. Réactions emoji et chat de salon ;
   k. Amis, messages privés, liste « en ligne » ;
   l. Effets visuels (scène 3D, confettis, intro VS), sons et musique ;
   m. Thèmes de couleur néon.
   Ma proposition : a, b, c, d, e, f, g (le cœur du jeu) ; le reste non.
3. **Catégories de questions** : reprendre les 12 langages, les 17 modules CFPT, et le Gaming & Esport ? (proposition : langages + CFPT, sans Gaming)
4. **Exactitude des questions** : `AGENTS.md` interdit d'inventer un raccourci ou une option de commande sans `source`. Les 714 questions de B n'ont aucune source. Faut-il (a) les importer telles quelles, marquées « non sourcées », (b) n'importer que celles que je peux relier à une doc officielle, ou (c) ne pas appliquer cette règle au quiz ?
5. **Multijoueur** : accepter de passer `PROTOCOL_VERSION` à 2 (un client de l'ancienne version ne pourra plus rejoindre) ? Garder la limite de 6 joueurs / 4 salons de A, ou la monter (B va jusqu'à 250) ?
6. **Ce qui ne doit pas changer** : confirmes-tu ma liste par défaut (moteur de frappe, schéma et clés de stockage existants, protocole de course, règles d'`AGENTS.md`) ? Autre chose à protéger ?
7. **Plan** : puis-je ajouter ces fonctionnalités comme « Phase 9 » dans `docs/00-plan.md` une fois le plan de fusion validé (obligatoire selon `AGENTS.md`) ?
8. **Dépendances** : je ne prévois **aucune** nouvelle dépendance (Bootstrap et PeerJS non repris). D'accord ?
