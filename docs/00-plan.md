# Plan — VsStudioTypeRace (Phase 1 : cadrage)

Statut : **Phase 1 validée le 2026-11-22. Phase 2 terminée le 2026-11-22** : données dans `data/` (format : `data/README.md`), `npm run validate-data` passe. Reste à faire côté données : remplir `data/layout-to-verify.md`. **Phase 3 terminée le 2026-11-22** : application lançable avec `npm run dev` (voir `README.md`). **Phase 4 terminée le 2026-11-22** : `npm run check` passe, voir `docs/08-verification.md`.

## État du dossier

- Aucun code existant. Pas de dépôt git.
- `docs/00-README.md` à `docs/07-gotchas.md` : rétro-ingénierie de `data.typeracer.com` (API `/users`, `/games`, pages `/pit/*`, format de journal de frappe `TLv1`).
- Ce qu'on en reprend : la formule WPM (caractères / 5 / minutes), la précision, le comportement en cas de faute (texte en rouge, retour arrière obligatoire) et l'idée du journal de frappe horodaté (délai par caractère), qui alimente les « symboles les plus ratés / les plus lents ».
- Ce qu'on n'en reprend pas : aucun appel à `data.typeracer.com`. L'application est 100 % locale.

## Décisions (réponses du 2026-11-22)

| Sujet | Décision |
|---|---|
| Langages des extraits | **PHP** (en grand nombre : Slim + ActiveRecord, API avec authentification par jeton, vues), **SQL** MySQL/MariaDB, **Dockerfile**, **YAML** (docker-compose et configuration Traefik), **HTML/CSS** avec Tailwind et Bootstrap, **C#**, **Python**, **JavaScript** |
| Plateforme et clavier | Windows, clavier **QWERTZ suisse romand** |
| Raccourcis en deux temps | Champ optionnel `chord` ajouté au schéma |
| Modules complémentaires MVP | **Git**, **WSL Ubuntu** (bash), **PowerShell** |
| Navigateur | Chrome / Edge (Chromium) |
| Visual Studio | Version actuelle, schéma de clavier par défaut |
| Faute en mode Code | Façon TypeRacer : le texte passe en rouge, retour arrière obligatoire |
| Indentation | Tapée par l'utilisateur, Tab = 4 espaces |

## Stack

**Vite + TypeScript, sans framework d'interface (DOM natif), Prism pour la coloration, localStorage pour la persistance, Vitest + ESLint pour la vérification.**

- Un site local a besoin d'un serveur pour charger les JSON (le `file://` bloque `fetch`) : Vite le fournit en une commande (`npm run dev`) et importe directement `data/*.json`.
- TypeScript apporte les vérifications de types demandées en Phase 4. Trois écrans ne justifient pas de framework. Prism (`Prism.tokenize`) couvre tous les langages retenus (php, sql, docker, yaml, markup, css, csharp, python, javascript, bash, powershell) et donne des jetons qu'on découpe caractère par caractère.
- Node 24 est installé et exécute du TypeScript nativement : `npm run validate-data` lance `node scripts/validate-data.ts` sans outil en plus.

Dépendances prévues : `vite`, `typescript`, `prismjs`, `vitest`, `eslint` + `typescript-eslint`. Graphiques de progression en SVG écrit à la main (pas de bibliothèque).

## Architecture (arborescence)

```
VsStudioTypeRace/
├── README.md                  # lancement en une commande : npm install && npm run dev
├── AGENTS.md
├── package.json               # dev, build, lint, typecheck, test, validate-data
├── index.html
├── tsconfig.json
├── eslint.config.js
├── vite.config.ts
├── data/                      # données, séparées du code
│   ├── snippets/              # ≥ 15 extraits par langage, PHP ≥ 40
│   │   ├── php.json
│   │   ├── sql.json
│   │   ├── dockerfile.json
│   │   ├── yaml.json
│   │   ├── html-css.json
│   │   ├── csharp.json
│   │   ├── python.json
│   │   └── javascript.json
│   ├── commands/              # modules complémentaires, même format que snippets/
│   │   ├── git.json
│   │   ├── bash.json          # WSL Ubuntu
│   │   └── powershell.json
│   └── shortcuts/
│       ├── vscode.json        # ≥ 40 raccourcis, ≥ 5 catégories
│       └── visualstudio.json
├── scripts/
│   └── validate-data.ts       # vérifie le schéma, les id uniques, les minimums
├── docs/                      # ce plan + la rétro-ingénierie TypeRacer
└── src/
    ├── main.ts                # routage par hash : #/code, #/commands, #/shortcuts, #/stats
    ├── data/
    │   ├── schema.ts          # types + validateurs, partagés par l'app et le script
    │   └── catalog.ts         # chargement des JSON
    ├── storage/
    │   └── repository.ts      # SEULE couche de persistance (localStorage, clé versionnée)
    ├── engine/                # logique pure, sans DOM, entièrement testée
    │   ├── typing.ts          # comparaison frappe / attendu, erreurs, curseur
    │   ├── keys.ts            # normalisation des combinaisons (KeyboardEvent → "Ctrl+Shift+P"), accords
    │   ├── metrics.ts         # WPM, précision, temps de réponse
    │   └── session.ts         # déroulé d'une session : exercices → résultats
    ├── modes/
    │   ├── code-mode.ts       # Mode Code (sert aussi aux modules Git / bash / PowerShell)
    │   ├── shortcut-mode.ts   # Mode Raccourcis, frappe réelle
    │   └── recognition-mode.ts# Mode Raccourcis, choix parmi 4 (raccourcis non capturables)
    ├── stats/
    │   ├── stats-view.ts
    │   └── chart.ts           # courbe SVG
    └── ui/
        ├── highlight.ts       # Prism → spans par caractère
        └── styles.css
```

Règles d'architecture :

- `engine/` ne touche jamais au DOM ni au stockage : c'est ce qui est testé en Phase 4.
- `storage/repository.ts` expose une interface (`saveSession`, `listSessions`, `getItemStats`…). Un futur backend la remplace sans toucher à l'interface. Rien d'autre n'est construit pour la mise en ligne.
- Un module complémentaire = un fichier dans `data/commands/` au format des extraits + une entrée de menu. Il réutilise `code-mode.ts` tel quel.

## Schéma des données

Extraits et commandes (même format) :

```json
{
  "id": "php-slim-token-middleware",
  "language": "php",
  "title": "Middleware Slim de vérification de jeton",
  "difficulty": 3,
  "tags": ["slim", "api", "auth"],
  "code": "..."
}
```

Raccourcis : le schéma imposé, plus le champ optionnel `chord` (deuxième combinaison d'un raccourci en deux temps) :

```json
{
  "id": "vscode-add-line-comment",
  "ide": "vscode",
  "os": "windows",
  "keys": ["Ctrl", "K"],
  "chord": ["Ctrl", "C"],
  "action": "Ajouter un commentaire de ligne",
  "category": "édition",
  "difficulty": 2,
  "browserCapturable": true,
  "source": "URL de la documentation officielle"
}
```

Les commandes Git, bash et PowerShell suivent la même règle que les raccourcis : chaque commande doit exister dans la documentation officielle (git-scm.com, manpages Ubuntu, Microsoft Learn) ; un champ `source` est ajouté.

## Clavier QWERTZ suisse romand : conséquences

- **Mode Code** : `^`, `` ` `` et `~` sont des touches mortes, et `{ } [ ] \ |` passent par AltGr. La saisie est lue via les événements `input`/`beforeinput` (caractère produit), pas via `keydown`, pour que ces symboles soient bien reconnus.
- **AltGr** : Windows le signale au navigateur comme Ctrl+Alt. `keys.ts` utilise `getModifierState("AltGraph")` pour ne pas confondre un symbole tapé avec AltGr et un raccourci Ctrl+Alt.
- **Raccourcis avec lettres, chiffres, flèches, F1–F12** : reconnus par la lettre produite (`Ctrl+Z` reste la touche marquée Z, même si Z et Y sont inversés par rapport au QWERTY).
- **Raccourcis avec symboles** (`Ctrl+/`, `` Ctrl+` ``, `Ctrl+]`…) : la documentation officielle les donne pour un clavier US, et leur équivalent suisse n'est pas documenté. Pour ne rien inventer, ils seront marqués comme dépendants du clavier et proposés **en reconnaissance seulement**, jusqu'à ce que tu confirmes la vraie touche dans l'éditeur de raccourcis de VS Code / Visual Studio. Je te donnerai la liste à vérifier en Phase 2.

## Modes MVP

1. **Mode Code**
   - Un extrait est affiché coloré (Prism). L'utilisateur tape dans une zone de saisie cachée.
   - Casse et indentation respectées (Tab = 4 espaces). Caractère attendu surligné, fautes en rouge avec retour arrière obligatoire, progression (%) et WPM en direct.
   - Choix du langage et de la difficulté.
2. **Modules Git, WSL Ubuntu (bash), PowerShell**
   - Même moteur et même écran que le Mode Code, sur les fichiers `data/commands/`.
3. **Mode Raccourcis — frappe réelle** (seulement `browserCapturable: true`)
   - L'action s'affiche (« Dupliquer la ligne vers le bas »), l'utilisateur exécute la combinaison (ou les deux d'un accord), `preventDefault` bloque l'effet navigateur.
   - Validation immédiate, temps de réponse mesuré, la bonne combinaison est montrée après un échec.
   - Choix de l'IDE (VS Code / Visual Studio) et de la catégorie.
4. **Mode Raccourcis — reconnaissance** (raccourcis `browserCapturable: false` et raccourcis à symboles non confirmés)
   - L'action s'affiche avec 4 combinaisons proposées ; l'utilisateur choisit la bonne. Jamais en frappe réelle.
5. **Statistiques**
   - Par session : WPM, précision, temps moyen par raccourci.
   - Historique des sessions et courbe de progression (WPM et temps de réponse dans le temps).
   - Top des symboles les plus ratés (Mode Code et modules) et des raccourcis les plus ratés ou les plus lents.
   - Persistance localStorage ; les résultats survivent au rechargement.

Définitions retenues (à la manière de TypeRacer) :

- WPM = (caractères de l'extrait / 5) / minutes écoulées depuis la première frappe.
- Précision = frappes correctes / frappes totales (une faute corrigée compte quand même comme une erreur).

## Modes plus tard

- Course contre son « fantôme » (sa meilleure session sur le même extrait), inspirée des ghost races de TypeRacer.
- Mode « édition réelle » : réaliser une modification dans un éditeur intégré (ex. Monaco) avec les vrais raccourcis.
- Raccourcis macOS / Linux, autres IDE (JetBrains), TypeScript.
- Mise en ligne, comptes, backend.

## Phase 5 : style école et tutoriels (2026-11-23)

Demande : s'entraîner à écrire le code comme à l'école (projets du Drive, priorité à l'année 2026-2027) et apprendre les raccourcis par des tutoriels.

| Sujet | Décision |
|---|---|
| Extraits PHP | Réécrits au style des cours : M223 = Slim 4 + `slim/php-view` (PhpRenderer + `layout.php`), Active Record maison (`AbstractModel`). Twig et PHP-DI retirés. JWT gardé mais au style 3M321 (`generateJWT` / `requireJWT`, réponse `{success, message, data}`). Remplace les réponses par défaut des questions ouvertes ci-dessous. |
| Autres langages | Extraits `ecole` ajoutés (SQL au schéma du cours, C# MSTest, JS `fetch`, Bootstrap, Compose/Traefik/Prometheus, Dockerfile PHP 8.4). |
| Mode Code | Option « Style école seulement », cochée par défaut quand le langage a des extraits `ecole`. |
| Tutoriels | Nouvel onglet : 10 leçons par IDE, chacune = quelques raccourcis existants + conseils, puis exercice (frappe réelle si possible, sinon reconnaissance). Réussite à 80 %. |
| Dépôt | Git + dépôt GitHub privé. |

## Phase 6 : refonte UX/UI (2026-11-23)

- Direction « chronométrage suisse » : papier gris froid, encre noire, un seul rouge (curseur, aiguille, fautes), code sur plaque sombre aux couleurs Dark+. Police Archivo (variable, largeur élargie pour les chiffres), installée en local par `@fontsource-variable/archivo` ; code en Cascadia Code.
- Mode Code : tableau de chrono (gros chiffres) + piste de progression. Course contre son fantôme (meilleur passage sur le même extrait, rythme supposé constant : le journal ne garde pas le temps de chaque touche), repris des « Modes plus tard ». Logique pure dans `src/engine/ghost.ts`.
- Mode sombre par défaut (préférence de l'utilisateur), mode clair au choix : mêmes rôles de couleur redéfinis sous `:root[data-theme='dark']`, choix enregistré par `repository.getTheme()` / `setTheme()`. Les graphiques prennent leurs couleurs dans les variables CSS.
- Raccourcis : touches dessinées comme des touches de clavier ; libellés sans points médians ni flèches ; bouton « S'entraîner » aussi en haut d'une leçon ; statistiques séparées entre frappe et raccourcis.

## Phase 7 : améliorations (2026-11-24)

Accord de l'utilisateur sur le plan d'amélioration. Étape 1 :

- Contrastes WCAG 2.1 AA dans les deux thèmes (texte à taper, fautes, rouge, marques de fin de ligne), vérifiés par `tests/contrast.test.ts` qui lit `src/ui/styles.css`. Le thème reste sombre par défaut (pas de `prefers-color-scheme`).
- Accessibilité : lien d'évitement, `aria-current` sur l'onglet actif, tableaux défilants, message quand la saisie est bloquée après une faute, touche morte (`Dead`) envoyée à la zone de frappe, états vides avec « Réinitialiser les filtres ».
- Export / import JSON de l'historique : enveloppe `{ version: 1, exportedAt, sessions, theme? }`, logique pure dans `src/storage/backup.ts`.
- Filtres enrichis (tag, recherche, difficulté des raccourcis) mémorisés dans `vstr:prefs:v1` (`Repository.getPreferences` / `setPreferences`), « Rejouer » depuis les statistiques.
- Mode « Mes points faibles » : `src/engine/weakness.ts`.

Étape 2 :

- Répétition espacée en 5 boîtes de Leitner sur les raccourcis et les commandes (pas les extraits de code) : `src/engine/srs.ts` (intervalles 0/1/3/7/16 jours ; juste et rapide = boîte suivante, juste mais lent = même boîte, erreur = boîte 1 ; pas de promotion avant l'échéance ; file du jour de 20 cartes au plus, 10 nouvelles au plus). Rapide = moins de 3 s en frappe réelle, 5 s en reconnaissance ; une commande est juste à 90 % de précision et rapide à 25 mots/min. Stockage `vstr:srs:v1` via `Repository.getSrs` / `saveSrs`, reconstruit depuis l'historique quand il manque ou est illisible, oublié quand l'historique est effacé ou importé.
- « Aujourd'hui » : `src/engine/daily.ts` (dates locales via `src/engine/day.ts`) ; objectif 5 extraits OU 20 raccourcis (bornes 1 à 50 et 5 à 200, `daily` dans `vstr:prefs:v1`) ; série de jours consécutifs, qui continue tant que la journée n'est pas finie ; défi du jour tiré par mulberry32 semé par la date locale ; champ optionnel `dailyKey` sur les sessions.
- Statistiques : filtres (type, langage / module / éditeur, 7 j / 30 j / tout), extraits et commandes jamais moyennés ensemble, axe du temps, courbe de précision, infobulles souris et clavier, maîtrise par catégorie (boîtes 4 et 5) et leçons réussies.
- Partage local du résultat (texte, image PNG) ; bandeau d'accueil fermable (`onboarding` dans `vstr:prefs:v1`).

Étape 3 :

- Journal de frappe compact (pas chaque touche, pour garder `vstr:sessions:v1` léger) : `slowBigrams` (temps cumulé et nombre d'occurrences des transitions entre deux caractères justes, pauses de plus de 3 s ignorées, borné par `MAX_STORED_BIGRAMS`) et `paceCheckpointsMs` (temps écoulé à 10 %, 20 %… 100 % du texte), deux champs optionnels validés par `isSessionResult`. Section « Transitions les plus lentes » dans les statistiques.
- Fantôme au rythme réel : interpolation entre les points de passage du record ; rythme régulier pour les anciens records sans points de passage.
- Mode examen (`#/exam`, `src/engine/exam.ts` : machine à états, chronomètre à horloge injectée, verdict, annonces du temps restant ; `src/modes/exam-mode.ts`) : 3 ou 5 minutes ; extraits ou commandes à la suite (réussi à 90 % de précision, extrait inachevé compris dans la précision mais pas enregistré) ou 15 raccourcis mixtes (réussi à 12 / 15, mauvaise réponse suivie automatiquement après 1,5 s). La zone de frappe du mode Code est extraite dans `src/modes/typing-editor.ts` et partagée (textarea masqué en `position: fixed`, focus `preventScroll`). Champ optionnel `examId` sur les sessions ; les statistiques excluent les examens par défaut (`exams` dans les filtres de `vstr:prefs:v1`), réglages de l'examen dans `exam`. Quitter la page pendant un examen l'arrête sans verdict ; les passages déjà terminés restent enregistrés.
- Keyboard Lock (expérimental, Chromium) dans Raccourcis, frappe réelle : `src/engine/keyboard-lock.ts` (combinaisons capturables, repli, messages) et `src/ui/keyboard-lock.ts` (plein écran, `navigator.keyboard.lock`, libération). Seules les combinaisons réservées par le navigateur lui-même sont promises (`LOCKABLE_RESERVED`, sous-ensemble de `BROWSER_RESERVED`) ; `browserCapturable` et `BROWSER_RESERVED` ne changent pas. Non vérifié sur un vrai Chrome en plein écran (le navigateur de test refuse le plein écran) : logique vérifiée par des tests unitaires et des bouchons.

## Phase 8 : multijoueur en réseau local (2026-11-24)

Demande : jouer avec des amis sur des PC différents du même réseau local, avec des animations inspirées de TypeRacer. L'application solo reste 100 % locale ; le serveur est facultatif.

| Sujet | Décision |
|---|---|
| Serveur | `npm run multi` : Node `node:http` sert `dist/` et un WebSocket `/ws` (paquet `ws`, licence MIT, dépendance du serveur seulement) sur le même port (4173), à l'écoute de `0.0.0.0` (option `--host`). Affiche toutes les adresses IPv4 privées et un rappel pare-feu (réseau privé seulement, jamais d'exposition Internet). |
| Limites | 6 joueurs par salon, 4 salons, 32 connexions (12 par adresse), messages de 4 Ko au plus, 20 messages par seconde par socket, pseudos de 1 à 20 caractères (caractères de contrôle et de mise en forme retirés, affichés par `textContent`), contrôle de l'en-tête Origin. |
| Protocole | JSON versionné `{v:1, type, payload}`, validation stricte (clés exactes, bornes) dans `src/net/protocol.ts`. Client → serveur : `hello`, `time:ping`, `room:list`, `room:create`, `room:join`, `room:leave`, `room:config`, `room:host` (donner la main), `player:ready`, `race:start`, `race:progress` (10 Hz au plus), `race:finish`, `race:rematch`. Serveur → client : `welcome` (jeton de reprise, 15 s), `time:pong`, `room:list_result`, `room:snapshot`, `race:countdown` (`startAtServerMs`), `race:state` (10 Hz), `race:results`, `error`. |
| Salon | Machine à états pure `LOBBY → COUNTDOWN → RACING → RESULTS → LOBBY` (`src/net/room.ts`) : arrivants tardifs spectateurs, joueur parti = « parti » sans bloquer, joueur déconnecté gardé 15 s sans bloquer la fin, maître du salon transféré automatiquement ou donné. Ordre d'arrivée = ordre de réception des `race:finish` par le serveur. |
| Textes | Extraits de code ou commandes (pas les raccourcis), langage / module, longueur, « style école seulement » ; le serveur tire un texte (jamais deux fois de suite le même) et ne transmet que son identifiant. |
| Temps | Compte à rebours de 3 s ; après le premier arrivé, 45 s pour les autres ; course arrêtée après 10 min au plus. Le chrono de chacun part au GO (`TypingSession.startClock`). Horloge : offset de type NTP simplifié (meilleur aller-retour parmi les 5 derniers pings, 4 au départ puis un toutes les 10 s). |
| Plausibilité | 350 mots/min au plus, durée du client à ±1,5 s de celle du serveur, pas de progression avant le départ ni au-delà de 350 mots/min. Pas d'anti-triche robuste (non visé en réseau local). |
| Historique | Champ optionnel `multi: { raceId, rank, players }` sur les sessions de frappe (rétrocompatible, validé par `isSessionResult`). Statistiques : courses exclues par défaut (`multi` dans les filtres, comme `exams`), badge « course multi, 2e sur 4 » dans l'historique. Pseudo et derniers réglages dans `multi` de `vstr:prefs:v1`. |
| Animations | Créées de zéro (aucun code ni image de TypeRacer) : feux de départ (3 rouges puis verts), une voie par joueur avec une voiture SVG maison et une trace de couleur, interpolation par `requestAnimationFrame` entre les états du serveur (lecture 150 ms dans le passé, lissage exponentiel), roues qui tournent, pastille de rang à l'arrivée, ligne d'arrivée en damier, classement en direct, écran de résultats. Sa propre voiture est rouge, les autres prennent six couleurs de voie testées à 3:1. `prefers-reduced-motion` : pas de lissage ni d'animation. |

## Phase 9 : quiz battle et Bootstrap (fusion CodeDuel, 2026-12-08)

Demande : reprendre dans l'application le quiz « battle » de CodeDuel (autre application de l'utilisateur, en JavaScript sans build) et passer le style à Bootstrap. Analyse et plan détaillés : `fusion/01-analyse.md`, `fusion/02-plan.md`.

Statut : **terminée le 2026-12-08** (étapes 0 à 9 du plan de fusion, plus les 61 extraits CFPT fournis par l'utilisateur). Récapitulatif et essais à faire à la main : `fusion/03-recap.md`.

| Sujet | Décision |
|---|---|
| Repris | Quiz solo et multijoueur LAN ; modes Classique (15 s), Blitz (7 s, bonus de vitesse ×1,6), Mort subite (une faute = éliminé), Marathon (25 s, deux fois plus de questions) ; jokers 50/50, Indice, Points ×2, +5 s (une fois par partie) ; réponses tapées (majuscules, accents, espaces et ponctuation ignorés) ; défi du jour (10 questions, même tirage pour tous, série) ; records solo par catégorie et par mode. |
| Non repris | XP, niveaux, succès, profil avec photo, réactions, chat, amis, messages privés, liste « en ligne », scène 3D, sons, musique, thèmes néon, mode P2P (PeerJS) et tout CDN. |
| Questions | `data/quiz/<catégorie>.json` : 12 langages et 17 modules CFPT convertis depuis CodeDuel (Gaming & Esport non repris). Champ `source` facultatif (les questions importées n'en ont pas, affichées « non sourcées ») ; la règle « source obligatoire » reste entière pour raccourcis et commandes. |
| Points | 500 par bonne réponse + jusqu'à 500 de bonus de vitesse (× le facteur du mode), doublés par le joker ×2. |
| Logique | Pure et testée : `src/engine/quiz.ts` (règles), `src/net/quiz-game.ts` (partie côté serveur). En multijoueur le serveur tire les questions, garde les bonnes réponses (jamais envoyées avant la révélation), calcule les jokers 50/50 et Indice et compte les points. |
| Multijoueur | Même serveur (`npm run multi`), `PROTOCOL_VERSION` 2, mêmes limites (6 joueurs, 4 salons). Le salon choisit « Course de frappe » ou « Quiz ». |
| Stockage | Résultats de quiz sous `vstr:quiz:v1` via `repository.ts`, séparés des sessions de frappe (pas dans les statistiques de vitesse), inclus dans l'export (champ facultatif `quiz`). |
| Style | Bootstrap 5.3 (CSS seulement) installé par npm et intégré par Vite, jamais par CDN. Ses variables sont reliées aux couleurs « Chronométrage » (clair et sombre). Navbar repliable sous 992 px, boutons, listes, champs et tableaux Bootstrap sur tous les écrans. |
| Extraits CFPT | 61 snippets `ecole` tirés des 22 extraits fournis par l'utilisateur (aweb, ajs, aprog, M165, M295, M114, Docker), tag du module en plus. Accents translittérés, notes « CORRIGÉ » et nom d'auteur retirés, extraits longs découpés ; le code reste celui de l'utilisateur, qui prime sur le style documenté en Phase 5. |

## Phase 10 : mise à jour hebdomadaire depuis les cours (2026-12-08)

Demande : que l'application suive ce que l'utilisateur fait à l'école, avec des extraits et des questions de quiz nouveaux, écrits dans son style, sans forcément reprendre son code.

| Sujet | Décision |
|---|---|
| Quand | Chaque vendredi soir, par une tâche planifiée Claude (pas d'IA dans l'application, qui reste 100 % locale et hors ligne). |
| Source | Le dossier `Documents` du PC de l'utilisateur sauvegardé sur Google Drive, en lecture seule, limité aux dossiers listés dans `generation/sources.json` (`2026-2027`, `20252026`, `web`, l'export CFPT). Sont ignorés : le reste de `Documents`, `testDeepseek`, les dépendances et le code généré, et tout dossier marqué d'un fichier `.pas-moi` (code qui n'est pas de l'utilisateur). |
| Contenu | Au plus 10 extraits (tags `ecole`, `genere`, module) et 15 questions (`quiz-<catégorie>-gen-…`) par semaine, sur les notions nouvelles. Du code nouveau dans le style de l'utilisateur, pas une copie. |
| Relecture | Toujours par une PR vers `main`, fusionnée automatiquement si `npm run check` passe (demande de l'utilisateur) ; il peut la relire après coup et demander une correction. Exception assumée à « ne rien inventer » pour ce contenu seulement ; raccourcis et commandes gardent leur source officielle obligatoire. |
| Procédure | `generation/README.md`. |

## Questions ouvertes

Points mineurs restants, avec la proposition par défaut si tu ne précises rien :

1. **« ActiveRecord » en PHP** : la bibliothèque `php-activerecord`, ou le patron ActiveRecord en général (modèles `User::find()`, `$user->save()`) ? (le patron en général, écrit à la main, sans dépendre d'une bibliothèque précise)
2. **Vues Slim** : Twig (`slim/twig-view`) ou PHP brut (`slim/php-view`) ? (Twig)
3. **Jeton d'API** : JWT (`firebase/php-jwt`) ou jeton opaque stocké en base ? (JWT)
