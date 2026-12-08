# Données d'entraînement

Les données sont séparées du code de l'interface. Chaque fichier JSON contient **un tableau** d'objets. `npm run validate-data` vérifie tout ce qui suit ; la référence exécutable est `src/data/schema.ts`.

## `snippets/<langage>.json` : extraits de code

```json
{
  "id": "php-slim-route-get-user",
  "language": "php",
  "title": "Route GET Slim qui renvoie un utilisateur en JSON",
  "difficulty": 2,
  "tags": ["slim", "route", "json"],
  "code": "$app->get('/users/{id}', function (Request $request, Response $response, array $args) {\n    ..."
}
```

| Champ | Règle |
|---|---|
| `id` | unique dans tout le dossier `data/`, minuscules, chiffres et `-`, préfixé par le langage (`php-…`) |
| `language` | identique au nom du fichier : `php`, `sql`, `dockerfile`, `yaml`, `html-css`, `csharp`, `python`, `javascript` |
| `title` | court, en français |
| `difficulty` | `1` (1 à 4 lignes), `2` (5 à 12 lignes), `3` (13 à 30 lignes) |
| `tags` | 1 à 5 mots-clés en minuscules |
| `code` | voir « Règles du texte à taper » |

Minimum : 15 extraits par langage, 40 pour `php`, avec les trois difficultés représentées.

## `commands/<module>.json` : modules complémentaires

Même format que les extraits, plus un champ `source` obligatoire (page de documentation officielle de la commande). `language` vaut `git`, `bash` ou `powershell`. Une commande tient sur une ligne (pipes autorisés), donc `difficulty` mesure la longueur et la complexité, pas le nombre de lignes : `1` (≤ 25 caractères), `2` (26 à 60), `3` (> 60).

Sources admises :

- Git : `https://git-scm.com/docs/...`
- bash / WSL Ubuntu : `https://manpages.ubuntu.com/...` ou `https://www.gnu.org/software/bash/manual/...`
- PowerShell : `https://learn.microsoft.com/...`

Minimum : 15 commandes par module.

## Règles du texte à taper (`code`)

- ASCII imprimable uniquement, plus `\n` pour les retours à la ligne (pas d'accents, pas de guillemets typographiques).
- Indentation en espaces, par multiples de 4 (pas de tabulation). Exception : `yaml` et `html-css` peuvent indenter par 2.
- Pas d'espace en fin de ligne, pas de ligne vide en début ou en fin, pas de `\n` final.
- Au plus 30 lignes et 1 200 caractères ; lignes de 100 caractères maximum.
- Du code réaliste et correct, riche en symboles : `{}`, `[]`, `()`, `=>`, `->`, `::`, `!==`, `$`, `@`, etc.

## `shortcuts/<ide>.json` : raccourcis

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
  "source": "https://code.visualstudio.com/docs/..."
}
```

| Champ | Règle |
|---|---|
| `id` | unique, préfixé par l'IDE |
| `ide` | `vscode` ou `visualstudio`, identique au nom du fichier |
| `os` | `windows` |
| `keys` | modificateurs d'abord, dans l'ordre `Ctrl`, `Shift`, `Alt`, puis **une seule** touche principale |
| `chord` | optionnel : deuxième combinaison d'un raccourci en deux temps, même format |
| `action` | ce que fait le raccourci, en français |
| `category` | `édition`, `navigation`, `sélection multiple`, `recherche/remplacement`, `refactoring/debug`, `fichiers/fenêtres` |
| `difficulty` | `1` (incontournable), `2` (courant), `3` (avancé) |
| `browserCapturable` | `false` si le navigateur ou Windows intercepte la combinaison (voir plus bas) |
| `source` | URL de la documentation officielle où le raccourci est écrit tel quel |

Noms de touches principales : lettres en majuscule (`A`), chiffres (`1`), `F1`–`F12`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Enter`, `Escape`, `Tab`, `Space`, `Backspace`, `Delete`, `Home`, `End`, `PageUp`, `PageDown`, `Insert`, ou le symbole lui-même (`/`, `` ` ``, `[`, `]`, `\`, `,`, `.`, `;`, `'`, `-`, `=`).

Pas deux entrées avec la même combinaison (`keys` + `chord`) dans un même IDE.

Minimum : 40 raccourcis par IDE, répartis dans au moins 5 catégories.

### Raccourcis non capturables (`browserCapturable: false`)

Chrome et Edge réservent ces combinaisons : une page ne peut pas les intercepter.

- `Ctrl+N`, `Ctrl+Shift+N`, `Ctrl+T`, `Ctrl+Shift+T`, `Ctrl+W`, `Ctrl+F4`, `Ctrl+Shift+W`, `Alt+F4`
- `Ctrl+Tab`, `Ctrl+Shift+Tab`, `Ctrl+PageUp`, `Ctrl+PageDown`

Windows intercepte aussi les combinaisons avec la touche Windows, `Alt+Tab`, `Ctrl+Alt+Delete`, `Ctrl+Shift+Escape`. Par prudence, `F11` (plein écran) est aussi marqué `false`. `F12`, `Ctrl+Shift+I` et `Ctrl+Shift+J` (outils de développement) restent capturables : une page peut les bloquer. Cette liste vit dans `src/data/schema.ts` (`BROWSER_RESERVED`) ; le validateur refuse une entrée qui la contredit. Elle sera corrigée si un test en Phase 3 montre une différence.

## `tutorials/<ide>.json` : leçons guidées

```json
{
  "id": "vscode-tuto-lignes",
  "ide": "vscode",
  "order": 2,
  "title": "Manipuler des lignes entières",
  "goal": "Copier, déplacer, dupliquer ou supprimer une ligne sans la sélectionner.",
  "steps": [
    { "shortcut": "vscode-copy-line", "tip": "Sans sélection, Ctrl+C copie toute la ligne du curseur." }
  ],
  "tips": ["Conseil facultatif qui n'est pas un raccourci."],
  "source": "https://code.visualstudio.com/docs/..."
}
```

| Champ | Règle |
|---|---|
| `id` | unique, préfixé par `<ide>-tuto-` |
| `order` | entier ≥ 1, unique dans le fichier : ordre du parcours |
| `goal` | ce que l'utilisateur sait faire après la leçon, en une phrase |
| `steps` | 2 à 8 étapes ; `shortcut` = `id` d'un raccourci de `shortcuts/<ide>.json` (pas de doublon), `tip` = quand l'utiliser |
| `tips` | facultatif, au plus 4 conseils |
| `source` | page de documentation officielle (mêmes domaines que les raccourcis) |

Une leçon ne crée aucun raccourci : elle ne fait que référencer ceux qui existent déjà avec leur source. Minimum : 6 leçons par IDE.

## `quiz/<catégorie>.json` : questions du quiz

Une catégorie par fichier (le nom du fichier = `id`). Converties une fois depuis CodeDuel (12 langages et 17 modules CFPT).

```json
{
  "id": "m114",
  "name": "M114 — Codage, compression, chiffrement",
  "group": "cfpt",
  "color": "#06b6d4",
  "badge": "M114",
  "questions": [
    { "id": "quiz-m114-001", "question": "…", "code": "facultatif", "answers": ["bonne réponse", "faux", "faux", "faux"] },
    { "id": "quiz-m114-002", "question": "…", "typed": ["réponse affichée", "variante acceptée"] }
  ]
}
```

| Champ | Règle |
|---|---|
| `group` | `langage` ou `cfpt` |
| `color` | `#rrggbb` (pastille de la catégorie) |
| `badge` | facultatif, 8 caractères au plus (sigle du module) |
| `questions[].id` | unique dans tout `data/`, préfixé par `quiz-<catégorie>-` |
| `answers` | choix multiple : 2 à 6 réponses distinctes, **la bonne en premier** (mélangées à l'affichage) |
| `typed` | réponse tapée : la réponse affichée à la révélation puis les variantes ; majuscules, accents, espaces et ponctuation sont ignorés |
| `source` | facultatif pour le quiz (URL https) ; une question sans source est affichée « non sourcée ». Les raccourcis et commandes, eux, gardent leur source obligatoire. |

Une question a soit `answers`, soit `typed`. Minimum : 10 questions par catégorie.

## Extraits « style école »

Le tag `ecole` marque les extraits écrits comme dans les cours du CFPT (relevé fait sur les projets de l'utilisateur en novembre 2026) : M223 (Slim 4 + `slim/php-view`, Active Record maison avec `AbstractModel`), 3M321 (API PHP sans framework, JWT avec `firebase/php-jwt`, Docker/Traefik/Prometheus), M295 (API REST PHP, fonctions en français), MSTest en C#. Le mode Code les propose seuls par défaut.

S'y ajoutent 61 extraits tirés du code de l'utilisateur (décembre 2026), avec le module en tag : `aweb` (API PHP, session, PDO, liste de contacts en JavaScript), `ajs` (JavaScript), `aprog` et `m165` (C#), `m295`, `m114`, `docker`. Le code est celui fourni, au plus près : accents translittérés (`é` → `e`, `♠` → `'\u2660'`), notes « CORRIGÉ » et nom d'auteur retirés, espaces de fin retirés, indentation ramenée à des multiples de 4, lignes de plus de 100 caractères repliées. Les extraits longs sont découpés en morceaux qui se suivent (`-1`, `-2`… dans l'`id`). Les fonctions qu'ils appellent sans les définir (`selectUser`, `userGetByToken`, `LireToutLesMessage`…) sont laissées telles quelles.

Chaque vendredi, la mise à jour depuis les cours (`generation/README.md`) peut ajouter des extraits **générés** dans le même style : tags `ecole` et `genere`, identifiant `<langage>-gen-…`. Les questions de quiz générées ont un identifiant `quiz-<catégorie>-gen-…`. Tout passe par une PR, fusionnée chaque vendredi si les vérifications passent.

### Clavier suisse romand (QWERTZ)

Les `keys` reprennent la documentation officielle, écrite pour un clavier US. Les raccourcis dont la touche principale est un symbole (`/`, `` ` ``, `[`, `]`, `\`, `,`, `.`, `;`, `'`, `-`, `=`) dépendent du clavier : l'application les détecte elle-même et les propose en reconnaissance seulement, tant que la vraie touche n'a pas été confirmée. Voir `layout-to-verify.md`.
