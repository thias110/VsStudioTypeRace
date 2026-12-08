# Fusion — Phase 2 : plan de fusion

Date : 2026-12-08. Statut : **en attente de ta validation**. Aucun code n'a encore été écrit.

## Décisions prises (tes réponses du 2026-12-08)

| Sujet | Décision |
|---|---|
| Sources | App A = ce dépôt ; App B = `battle-1v1/codeduel/` + `server.js`, en lecture seule. `*.backup.js`, `app.before-modes.js`, `index.backup.html`, `lancer.bat`, `.claude/launch.json` ignorés. |
| Fonctionnalités reprises | a. quiz solo, b. quiz multijoueur LAN, c. modes Classique / Blitz / Mort subite / Marathon, d. jokers, e. réponses tapées, f. défi du jour, g. records |
| Non reprises | XP/niveaux/succès, profil avec photo, réactions et chat, amis/MP/« en ligne », scène 3D/sons/musique, thèmes néon, mode P2P |
| Catégories | 12 langages (`questions.js` + `questions-extra.js`) et 17 modules CFPT (`courses-1/2/3.js`). Pas de Gaming & Esport (`gaming.js`). |
| Questions sans source | Pas de proposition par défaut dans l'analyse, alors j'ai choisi celle-ci : importées telles quelles. Champ `source` **facultatif** dans le schéma et mention « question non sourcée » à l'écran. La règle « jamais sans source » d'`AGENTS.md` reste obligatoire pour les raccourcis et les commandes. Dis-moi si tu préfères une autre option. |
| Multijoueur | Un seul serveur, celui de A (`npm run multi`, WebSocket `/ws`). `PROTOCOL_VERSION` passe de 1 à 2. On garde 6 joueurs par salon et 4 salons. C'est le serveur qui tire les questions, garde les bonnes réponses et compte les points. |
| À ne pas changer | Le moteur de frappe, le schéma et les clés de stockage existantes (`vstr:sessions:v1`, `vstr:prefs:v1`), le comportement des courses de frappe, les règles d'`AGENTS.md`. |
| Style | **Bootstrap**, demandé pour la refonte. Installé avec npm (`bootstrap` 5.3.x, licence MIT) et intégré par Vite. **Pas de CDN** : l'app reste utilisable hors ligne. Seulement le CSS : le JS de Bootstrap et Popper ne sont pas nécessaires (pas de menus déroulants ni d'infobulles Bootstrap). |
| Police | On garde Archivo, embarquée (`@fontsource`). Les Google Fonts de B ne sont pas reprises. |

## Point à noter avant de valider

1. **Réponses tapées (e)** : dans les catégories retenues, **aucune** question n'est à réponse tapée. Les 8 questions `#INPUT` de B sont toutes dans `gaming.js`, qui est exclu. Je code donc le mécanisme (schéma, moteur, écran, tests) mais aucune question n'en profitera tant qu'il n'y en a pas dans `data/quiz/`. Je n'invente pas de questions pour combler ce manque.
2. **Bootstrap et « Reboot »** : le CSS de Bootstrap remet à zéro les styles de base de **toute** la page (marges, titres, boutons, formulaires). Les écrans existants vont donc changer d'aspect dès qu'on l'importe. C'est pour ça que le socle Bootstrap est une étape à part (étape 3), vérifiée écran par écran, avant le quiz. La refonte complète des écrans existants est la dernière étape (étape 8).
3. **Jokers 50/50 et Indice** : dans B, le navigateur retrouve lui-même la bonne réponse dans sa banque locale. Dans A, en multijoueur, c'est le **serveur** qui renvoie les options à retirer. Le client ne connaît jamais la réponse avant la révélation.

## Ordre des étapes

Du moins de fichiers touchés au plus, avec une contrainte de dépendance : les données avant le moteur, le moteur avant les écrans.

| # | Étape | Fonctionnalités | Fichiers touchés |
|---|---|---|---|
| 0 | Phase 9 dans le plan | (règle `AGENTS.md`) | 1 |
| 1 | Moteur de quiz pur | c, d, e (logique) | 2 créés |
| 2 | Données du quiz | catégories | 29 JSON + 5 |
| 3 | Socle Bootstrap | style | 4 |
| 4 | Quiz solo | a, c, d, e | 6 |
| 5 | Records | g | 4 |
| 6 | Défi du jour quiz | f | 4 |
| 7 | Quiz multijoueur LAN | b | 11 |
| 8 | Refonte Bootstrap des écrans existants | style | ~20 |
| 9 | Documentation et récapitulatif | — | 6 |

Après chaque étape : `npm run check` (validation des données, typecheck, lint, tests) et `npm run build`. Je te dis ce qui a changé et ce qui reste, puis je passe à la suivante. Si un build casse, je corrige avant de continuer.

---

### Étape 0 — Phase 9 dans `docs/00-plan.md`

- **Modifié** : `/home/user/VsStudioTypeRace/docs/00-plan.md` (nouvelle section « Phase 9 : quiz battle (fusion CodeDuel) », reprenant le tableau des décisions ci-dessus).
- **Extraits concernés** : aucun.
- **Dépendances** : aucune.
- **Ce qui peut casser** : rien (documentation).

### Étape 1 — Moteur de quiz pur

- **Créés** :
  - `/home/user/VsStudioTypeRace/src/engine/quiz.ts` : TypeScript pur, sans DOM ni stockage. Contenu :
    - `QUIZ_MODES`, avec les valeurs de B : Classique 15 s, révélation 3,2 s, vitesse 1 ; Blitz 7 s / 2,2 s / 1,6 ; Mort subite 15 s / 3,2 s / 1 ; Marathon 25 s / 4,2 s / 0,6, deux fois plus de questions ;
    - `prepareQuestion` : mélange des options avec un générateur aléatoire injectable ; la bonne réponse est en position 0 dans la source ;
    - `normalizeAnswer` : minuscules, sans accents, sans espaces ni ponctuation ;
    - `scoreAnswer` : 500 + 500 × vitesse × (1 − ms / durée), doublé par le joker ×2 ;
    - `resolveQuestion` : points, éliminations en Mort subite ;
    - `isGameOver` : fin en Mort subite quand il reste un seul survivant, ou plus personne en solo ;
    - `jokerRemovals` : options à retirer pour 50/50 (2) et Indice (1) ;
    - `hintMask` : première lettre puis des `•`, avec le nombre de lettres ;
    - `freezeBonusMs` = 5000.
  - `/home/user/VsStudioTypeRace/tests/quiz.test.ts`.
- **Extraits concernés** : `codeduel/js/app.js`, lignes 28–35 (`MODES`), 44 (`normAns`), 623–706 (`prep`, `startGame`, `nextQ`, `hostAnswer`, `hostPower`, `resolveQ`, `finish`), 905–931 (`usePower`), 708–712 (`ranked`). Porté en TypeScript, pas copié.
- **Dépendances** : aucune.
- **Ce qui peut casser** : rien d'existant. Fichiers nouveaux, que rien n'importe encore.

### Étape 2 — Données du quiz

- **Créés** :
  - 29 fichiers `/home/user/VsStudioTypeRace/data/quiz/<id>.json` : les 12 langages (`php`, `csharp`, `js`, `sql`, `html`, `css`, `python`, `network`, `docker`, `linux`, `git`, `slim`) et les 17 modules CFPT (`ajs`, `aweb`, `aprog`, `m114`, `m254`, `agui`, `aprog2`, `awebs2`, `m295`, `nosql`, `m347`, `m110`, `m245`, `devops`, `m321`, `m426`, `tests`).
  - Format :
    ```json
    { "id": "php", "name": "PHP", "group": "langage", "color": "#777BB3",
      "questions": [ { "id": "php-001", "question": "…", "code": "…", "answers": ["bonne", "faux", "faux", "faux"] } ] }
    ```
    `group` vaut `langage` ou `cfpt`. Les modules CFPT ont en plus `badge` (le `code` de B, par exemple `AJS`). `code` et `source` sont facultatifs. Une réponse tapée s'écrit `"typed": ["réponse affichée", "variante"…]` à la place de `answers`.
  - La conversion se fait **une seule fois** avec un script jetable rangé dans mon dossier temporaire, hors du dépôt. Il lit `codeduel/js/*.js` sans les modifier. Les questions de `questions-extra.js` sont ajoutées à leur catégorie, comme dans B.
- **Modifiés** :
  - `/home/user/VsStudioTypeRace/src/data/schema.ts` : types `QuizCategory`, `QuizQuestion`, `QUIZ_GROUPS` et fonction `validateQuizCategory`. Contrôles : identifiants uniques, 2 à 6 réponses distinctes, textes non vides et bornés, couleur `#rrggbb`.
  - `/home/user/VsStudioTypeRace/src/data/catalog.ts` : `import.meta.glob('/data/quiz/*.json')`, fonction `bundledQuizCategories()`.
  - `/home/user/VsStudioTypeRace/scripts/validate-data.ts` : lecture de `data/quiz/` et minimum de 10 questions par catégorie (le nombre d'une partie par défaut).
  - `/home/user/VsStudioTypeRace/data/README.md` : section « Quiz ».
  - `/home/user/VsStudioTypeRace/tests/schema.test.ts` : cas du validateur de quiz.
- **Extraits concernés** : `codeduel/js/questions.js`, `questions-extra.js`, `courses-1.js`, `courses-2.js`, `courses-3.js`.
- **Dépendances** : aucune.
- **Ce qui peut casser** :
  - `npm run validate-data` si une question de B est mal formée (réponses en double, texte vide). Je te listerai ces questions **sans les corriger moi-même**.
  - La taille du bundle augmente d'environ 120 Ko non compressés, toutes questions comprises.
  - Les identifiants doivent rester uniques dans tout `data/`, y compris face aux extraits et aux commandes.

### Étape 3 — Socle Bootstrap

- **Modifiés** :
  - `/home/user/VsStudioTypeRace/package.json` et `package-lock.json` : dépendance `bootstrap` (^5.3.9).
  - `/home/user/VsStudioTypeRace/src/main.ts` : `import 'bootstrap/dist/css/bootstrap.min.css'` **avant** `./ui/styles.css`, pour que les styles existants passent après. Le thème est recopié dans `data-bs-theme`, à côté du `data-theme` déjà en place.
  - `/home/user/VsStudioTypeRace/src/ui/styles.css` : les variables Bootstrap (`--bs-body-bg`, `--bs-body-color`, `--bs-primary`, `--bs-border-color`, `--bs-font-sans-serif`…) sont reliées aux variables « Chronométrage » existantes, en clair et en sombre. On corrige aussi ce que Reboot dérègle.
- **Extraits concernés** : aucun (B chargeait Bootstrap 5.3.3 par CDN dans `codeduel/index.html` ligne 11 : non repris).
- **Dépendances** : `bootstrap` 5.3.x, **à confirmer en validant ce plan**.
- **Ce qui peut casser** :
  - L'aspect de **tous les écrans** à cause de Reboot (marges des titres, `button`, `input`, `select`, `a`).
  - Le focus visible : Bootstrap a son propre anneau de focus.
  - Le contraste en clair/sombre. `tests/contrast.test.ts` vérifie les couleurs que nous définissons, pas celles de Bootstrap : je contrôlerai les nouvelles paires de couleurs.
  - Je contrôle chaque route avec des captures Playwright, avant et après, à 1280 px et 375 px.

### Étape 4 — Quiz solo (a, c, d, e)

- **Créés** :
  - `/home/user/VsStudioTypeRace/src/modes/quiz-mode.ts` : écran `#/quiz` en composants Bootstrap (cartes, groupes de boutons, barre de progression). Il comprend :
    - le choix de la catégorie : une ou toutes, plus « Mélangé » et « Révision CFPT » ;
    - le nombre de questions ;
    - le choix du mode ;
    - les questions avec leur code coloré par Prism (`src/ui/highlight.ts`) ;
    - le minuteur, les touches 1 à 4 / A à D, les jokers ;
    - la révélation, le score, la série en cours et l'écran de fin.

    Le texte venant des données passe toujours par `textContent`.
- **Modifiés** :
  - `/home/user/VsStudioTypeRace/src/main.ts` : route `quiz`.
  - `/home/user/VsStudioTypeRace/index.html` : lien « Quiz » dans la navigation.
  - `/home/user/VsStudioTypeRace/src/storage/repository.ts` :
    - `listQuizCategories()` ;
    - `saveQuizResult()` et `listQuizResults()`, sur une nouvelle clé `vstr:quiz:v1` validée au chargement comme les sessions ;
    - section `quiz` dans `Preferences` (derniers réglages).
  - `/home/user/VsStudioTypeRace/src/ui/labels.ts` : libellés des modes et des groupes.
  - `/home/user/VsStudioTypeRace/src/ui/styles.css` : minuteur circulaire, états juste/faux/retiré. On garde `prefers-reduced-motion`.
  - `/home/user/VsStudioTypeRace/tests/repository.test.ts` : nouvelles méthodes et données corrompues.
- **Extraits concernés** : `codeduel/js/app.js`, lignes 777–931 (`onQuestion`, `startTimer`, `answer`, `submitText`, `renderJokers`, `usePower`), 932–1070 (`onReveal`, `onEnd`). `codeduel/index.html` (structure des écrans de jeu). `codeduel/css/style.css`, `modes.css` (idée de la mise en page, réécrite).
- **Dépendances** : aucune (Bootstrap est ajouté à l'étape 3).
- **Ce qui peut casser** :
  - Les préférences : `sanitizePreferences` doit garder les anciennes sections intactes.
  - Les raccourcis clavier globaux, si 1 à 4 / A à D sont captés hors de l'écran : écoute limitée à la route, retirée au `Cleanup`.
  - Les statistiques : les résultats de quiz vont sur une clé séparée, donc pas dans les WPM.

### Étape 5 — Records (g)

- **Modifiés** :
  - `/home/user/VsStudioTypeRace/src/storage/repository.ts` : `getQuizRecords()`, meilleur score solo par catégorie et par mode, calculé à partir de `vstr:quiz:v1`.
  - `/home/user/VsStudioTypeRace/src/modes/quiz-mode.ts` : « Nouveau record ! » en fin de partie, tableau des records sur l'accueil du quiz.
  - `/home/user/VsStudioTypeRace/src/storage/backup.ts` : l'export inclut les résultats de quiz (champ facultatif `quiz`). Un fichier sans ce champ reste accepté. `BACKUP_VERSION` reste à 1 car le champ est facultatif.
  - `/home/user/VsStudioTypeRace/tests/backup.test.ts`.
- **Extraits concernés** : `codeduel/js/app.js`, lignes 1041–1046 (enregistrement du record), 1172–1175 (affichage).
- **Dépendances** : aucune.
- **Ce qui peut casser** :
  - L'import et l'export de l'historique : les anciens fichiers doivent toujours s'importer, ce que les tests vérifient.
  - « Effacer l'historique » : à décider si cela efface aussi le quiz. Je propose non, et un bouton à part dans l'écran Quiz.

### Étape 6 — Défi du jour quiz (f)

- **Modifiés** :
  - `/home/user/VsStudioTypeRace/src/engine/daily.ts` : `pickDailyQuiz(day, categories)` = une catégorie et 10 questions, tirées par le `seededRandom` déjà en place (pas de second générateur, contrairement au `rng32` de B) ; `quizStreak(results, today)`.
  - `/home/user/VsStudioTypeRace/src/modes/quiz-mode.ts` : bouton « Défi du jour » (catégorie, « ✓ fait », série 🔥).
  - `/home/user/VsStudioTypeRace/src/storage/repository.ts` : marque `daily: true` sur le résultat.
  - `/home/user/VsStudioTypeRace/tests/daily.test.ts`.
- **Extraits concernés** : `codeduel/js/app.js`, lignes 1090–1117 (`dayStr`, `rng32`, `dailyPlan`, `startDaily`, `updateDaily`, `renderDaily`).
- **Dépendances** : aucune.
- **Ce qui peut casser** :
  - Le défi du jour de frappe existant (`pickDailySnippet` etc.) : nouvelles fonctions seulement, sans changer les fonctions existantes.
  - L'objectif quotidien et la série de la carte « Aujourd'hui » restent calculés sur les sessions de frappe seulement.

### Étape 7 — Quiz multijoueur LAN (b)

- **Créés** :
  - `/home/user/VsStudioTypeRace/src/net/quiz-game.ts` : partie de quiz pure côté serveur. Elle tire les questions et les mélange, puis enchaîne question, réponses, révélation et fin. Elle garde les bonnes réponses, applique les jokers ×2, +5 s, 50/50 et Indice, et élimine en Mort subite. Elle utilise `src/engine/quiz.ts`.
  - `/home/user/VsStudioTypeRace/src/net/quiz-view.ts` : client pur (état affiché, classement en direct).
  - `/home/user/VsStudioTypeRace/tests/net-quiz.test.ts`.
- **Modifiés** :
  - `/home/user/VsStudioTypeRace/src/net/protocol.ts` : `PROTOCOL_VERSION = 2`. Le réglage du salon devient `{ game: 'race', … }` ou `{ game: 'quiz', category, count, mode }`. Nouveaux messages :
    - client → serveur : `quiz:answer` (index ou texte de 60 caractères au plus, ms) et `quiz:joker` ;
    - serveur → client : `quiz:question` (**sans la réponse**), `quiz:joker_result`, `quiz:reveal`, `quiz:end`.

    `parseClientMessage` reste strict : clés exactes, bornes, mode et joker dans une liste fermée.
  - `/home/user/VsStudioTypeRace/src/net/room.ts` : la phase `racing` délègue à `quiz-game.ts` quand `game === 'quiz'`. On garde le compte à rebours, les spectateurs, la reprise après déconnexion et le transfert de l'hôte.
  - `/home/user/VsStudioTypeRace/src/net/client.ts` : types des nouveaux messages.
  - `/home/user/VsStudioTypeRace/server/catalog.ts` : `loadQuizCategories(dataDir)`, lecture seule de `data/quiz/`.
  - `/home/user/VsStudioTypeRace/server/multi-server.ts` : routage des messages `quiz:*` et minuteurs de question et de révélation côté serveur.
  - `/home/user/VsStudioTypeRace/src/modes/multi-mode.ts` : choix « Course de frappe » ou « Quiz » dans le salon, écran de jeu du quiz réutilisant les composants de l'étape 4, podium.
  - `/home/user/VsStudioTypeRace/tests/net-protocol.test.ts`, `tests/net-room.test.ts`, `tests/net-server.test.ts`.
- **Extraits concernés** :
  - `codeduel/js/app.js` : lignes 250–360 (`hostReady`, `onData`, `playerHello`), 623–706 (logique hôte), 750–816 (`onStart`, `onQuestion`), 932–1070 (révélation, fin) ;
  - `server.js` : lignes 40–105, seulement le principe « l'hôte fait autorité » ; le transport SSE n'est pas repris.
- **Dépendances** : aucune (`ws` est déjà là).
- **Ce qui peut casser** :
  - **Les courses de frappe en multijoueur** : c'est le plus gros risque. Les tests existants `net-*` doivent passer sans changement de comportement, à part le numéro de version.
  - Un PC qui a encore l'ancienne version reçoit `bad_version` : il faut reconstruire (`npm run multi`) sur les deux PC.
  - La taille des messages : une question avec du code doit tenir dans `MAX_PAYLOAD_BYTES`. Cette limite (4 Ko) ne s'applique qu'aux messages **reçus** par le serveur. Je vérifierai qu'elle ne bride pas les envois.
  - La tricherie : la réponse n'est jamais envoyée avant la révélation, et le temps de réponse est borné côté serveur.

### Étape 8 — Refonte Bootstrap des écrans existants

- **Modifiés** :
  - `/home/user/VsStudioTypeRace/index.html` : barre de navigation en `navbar` Bootstrap, repliable à 375 px sans le JS de Bootstrap (bouton géré en TS, `aria-expanded`).
  - `/home/user/VsStudioTypeRace/src/main.ts`.
  - `/home/user/VsStudioTypeRace/src/ui/dom.ts`.
  - `/home/user/VsStudioTypeRace/src/ui/styles.css` : suppression des règles que Bootstrap couvre désormais.
  - Classes Bootstrap (`btn`, `form-select`, `card`, `table`, `badge`, grille) dans :
    - `src/modes/code-mode.ts`, `exam-mode.ts`, `multi-mode.ts`, `recognition-mode.ts`, `shortcut-drill.ts`, `shortcut-mode.ts`, `today-card.ts`, `tutorial-mode.ts`, `typing-editor.ts` ;
    - `src/stats/stats-view.ts` ;
    - `src/ui/onboarding.ts`, `share.ts`, `srs-view.ts`, `keyboard-lock.ts`.

  Ce ne sont que des changements de classes et de balisage. **Aucune logique n'est touchée.**
- **Extraits concernés** : aucun.
- **Dépendances** : aucune de plus.
- **Ce qui peut casser** :
  - L'aspect et l'accessibilité de chaque écran : focus, contraste, `aria-*`.
  - La zone de frappe : la dalle de code Prism et le curseur rouge gardent leurs styles actuels, Bootstrap ne doit pas les toucher.
  - Le mode « clavier verrouillé ».
  - Les tests ne vérifient pas le DOM : je contrôle avec des captures Playwright de chaque route, en clair et en sombre, à 1280 px et à 375 px.

### Étape 9 — Documentation et récapitulatif

- **Modifiés** :
  - `/home/user/VsStudioTypeRace/README.md` : quiz, Bootstrap, dossier `data/quiz/`.
  - `/home/user/VsStudioTypeRace/AGENTS.md` : quiz, règle des sources facultatives pour le quiz, nouveaux fichiers `src/net/quiz-*`.
  - `/home/user/VsStudioTypeRace/docs/09-multijoueur.md` : essai d'une partie de quiz, protocole v2.
  - `/home/user/VsStudioTypeRace/docs/00-plan.md` : Phase 9 marquée comme terminée.
- **Créé** : `/home/user/VsStudioTypeRace/fusion/03-recap.md` (fichiers modifiés, fonctionnalités ajoutées, points à tester à la main, en particulier le quiz multijoueur sur deux vrais PC).
- **Ce qui peut casser** : rien (documentation).

## Résumé des dépendances

| Paquet | Version | Licence | Pourquoi | Étape |
|---|---|---|---|---|
| `bootstrap` | ^5.3.9 | MIT | style de la refonte, demandé | 3 |

Aucune autre dépendance ne sera ajoutée. PeerJS et les CDN de B ne sont pas repris.
