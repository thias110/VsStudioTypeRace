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

## Questions ouvertes

Points mineurs restants, avec la proposition par défaut si tu ne précises rien :

1. **« ActiveRecord » en PHP** : la bibliothèque `php-activerecord`, ou le patron ActiveRecord en général (modèles `User::find()`, `$user->save()`) ? (le patron en général, écrit à la main, sans dépendre d'une bibliothèque précise)
2. **Vues Slim** : Twig (`slim/twig-view`) ou PHP brut (`slim/php-view`) ? (Twig)
3. **Jeton d'API** : JWT (`firebase/php-jwt`) ou jeton opaque stocké en base ? (JWT)
