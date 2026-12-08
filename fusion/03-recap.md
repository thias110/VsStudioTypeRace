# Fusion — Phase 3 : récapitulatif

Date : 2026-12-08. App A (ce dépôt, VsStudioTypeRace) reçoit le quiz « battle » de l'app B (CodeDuel, `battle-1v1/`) et passe au style Bootstrap. L'app B et le dossier d'extraits n'ont pas été modifiés.

État final : `npm run check` passe (validation des données, typecheck, lint, 418 tests dans 28 fichiers), `npm run build` aussi.

## Commits, dans l'ordre

| Étape | Commit | Contenu |
|---|---|---|
| Phase 1 | `4c9f2f2` | `fusion/01-analyse.md` |
| Phase 2 | `e3193ee` | `fusion/02-plan.md` |
| 0 et 1 | `24b6daa` | Phase 9 dans `docs/00-plan.md`, moteur pur du quiz `src/engine/quiz.ts` |
| 2 | `19741e5` | 29 catégories converties (688 questions), schéma et validation |
| 3 | `97a67dc` | Socle Bootstrap 5.3 (CSS par npm), variables reliées aux couleurs de l'app |
| 4 | `edc2b46` | Quiz solo `#/quiz` : modes, jokers, réponses tapées, résultats `vstr:quiz:v1` |
| 5 | `d76c35e` | Records par catégorie et par mode, résultats du quiz dans l'export / import |
| 6 | `c0f5398` | Défi du jour du quiz et sa série |
| 7 | `c4b824e` | Quiz multijoueur LAN, protocole v2 |
| 8 | `7e6e2ac` | Refonte Bootstrap des écrans existants |
| Extraits | `0cc012e` | 61 extraits CFPT de l'utilisateur en snippets `ecole` |
| 9 | ce commit | Documentation et ce récapitulatif |

## Fonctionnalités ajoutées

- **a. Quiz solo** (`#/quiz`) : 12 langages et 17 modules CFPT, deux mélanges (tout, CFPT seulement), 5 à 20 questions, touches 1 à 4 ou A à D.
- **b. Quiz multijoueur LAN** : même serveur que les courses (`npm run multi`). Un salon joue soit une course, soit un quiz. Le serveur tire les questions, chronomètre, calcule les jokers et compte les points ; une bonne réponse n'est jamais envoyée avant la révélation.
- **c. Modes** : Classique (15 s), Blitz (7 s, bonus de vitesse ×1,6), Mort subite (une faute = éliminé), Marathon (25 s, deux fois plus de questions).
- **d. Jokers** : 50/50, Indice, Points ×2, +5 s, une fois chacun par partie.
- **e. Réponses tapées** : majuscules, accents, espaces et ponctuation ignorés. Le mécanisme marche et il est testé, mais aucune question des catégories retenues n'en utilise (les 8 de B étaient dans Gaming, non repris).
- **f. Défi du jour** : même catégorie et mêmes 10 questions pour tous ce jour-là, série de jours.
- **g. Records** : par catégorie et par mode, « Nouveau record », effacement séparé de l'historique de frappe.
- **Bootstrap** : navbar repliable sous 992 px (bouton « Menu », géré en TypeScript), boutons, groupes de boutons, listes, champs et tableaux Bootstrap aux couleurs de l'app, clair et sombre.
- **Extraits CFPT** : 61 snippets `ecole` (php 29, javascript 13, csharp 17, yaml 1, dockerfile 1), avec le module en tag (`aweb`, `ajs`, `aprog`, `m165`, `m295`, `m114`, `docker`).

## Fichiers

**Créés** :
- `data/quiz/*.json` (29 catégories) ;
- `src/engine/quiz.ts`, `src/net/quiz-game.ts` (purs) ;
- `src/modes/quiz-mode.ts`, `src/modes/quiz-board.ts`, `src/modes/multi-quiz.ts` ;
- `tests/quiz.test.ts`, `tests/net-quiz.test.ts` ;
- `fusion/01-analyse.md`, `fusion/02-plan.md`, `fusion/03-recap.md`.

**Modifiés (fusionnés, aucun écrasé)** :
- données et validation : `data/README.md`, `data/snippets/{php,javascript,csharp,yaml,dockerfile}.json` (ajouts seulement), `scripts/validate-data.ts`, `src/data/schema.ts`, `src/data/catalog.ts` ;
- stockage : `src/storage/repository.ts`, `src/storage/backup.ts` ;
- moteur : `src/engine/daily.ts` ;
- réseau : `src/net/protocol.ts`, `src/net/room.ts`, `src/net/race-view.ts`, `server/catalog.ts`, `server/main.ts`, `server/multi-server.ts` ;
- écrans : `index.html`, `src/main.ts`, `src/modes/{code,exam,multi,shortcut,tutorial}-mode.ts`, `src/modes/shortcut-drill.ts`, `src/modes/today-card.ts`, `src/stats/stats-view.ts`, `src/ui/{dom,labels,onboarding,share}.ts`, `src/ui/styles.css` ;
- tests : `tests/{backup,daily,net-protocol,net-server,repository,schema}.test.ts` ;
- dépendances : `package.json`, `package-lock.json` (`bootstrap` ^5.3.9) ;
- documentation : `README.md`, `AGENTS.md`, `docs/00-plan.md`, `docs/09-multijoueur.md`.

## Écarts avec le plan, et pourquoi

- **Config de course sans champ `game`** : seule la config de quiz porte `game: 'quiz'`. Les réglages de course déjà enregistrés dans les navigateurs restent ainsi valides.
- **Pas de nouveaux messages pour lancer et rejouer** : le quiz réutilise `race:start` et `race:rematch`.
- **Pas de fichier `quiz-view.ts`** : ses quelques fonctions d'affichage sont dans `multi-quiz.ts` et `race-view.ts`.
- **Tableaux** : deux aides ajoutées dans `src/ui/dom.ts`, `dataTable` et `dataTableWith`, pour que chaque tableau ait `<thead>` et `<tbody>`. Sans elles, les règles Bootstrap touchaient le contenu des cellules (le symbole de « Symboles les plus ratés » devenait invisible).
- **Non converti** : le tableau de résultats d'une course multijoueur garde son style propre.
- **Un test existant modifié** : `tests/net-protocol.test.ts` fixait la version 1 en dur ; il vérifie maintenant qu'un client v1 est refusé.
- **Extraits CFPT** (selon tes réponses) :
  - accents translittérés (`BIBLIOTHÈQUE` → `BIBLIOTHEQUE`, `"Âge"` → `"Age"` dans un `case`, `N° Téléphone` → `No Telephone`), et les cartes `♠♥♦♣` écrites `'♠'`… (même valeur en JavaScript) ;
  - notes « CORRIGÉ », nom d'auteur et tes commentaires de contexte (« Dans le formulaire », « Dans la classe abonnée ») retirés du code à taper ;
  - lignes de plus de 100 caractères repliées : arguments un par ligne, chaîne coupée en deux avec `.` ou `+`, commentaire passé au-dessus de la ligne, `return` à la ligne après un `if` ;
  - indentation corrigée là où elle n'était pas un multiple de 4, et méthodes sorties d'une classe ramenées à la marge ;
  - extraits longs découpés : un morceau qui commence ou finit au milieu d'une fonction garde son indentation d'origine ;
  - code commenté (`// if (!isset($data["ownerId"]))…`, `// A COMPLETER`) gardé tel quel.

## Points de vigilance

- **Questions sans source** : les 688 questions importées n'ont pas d'URL `source` ; elles sont affichées « Question non sourcée ». La règle « source obligatoire » reste entière pour les raccourcis et les commandes.
- **`@popperjs/core`** est installé automatiquement avec Bootstrap (dépendance de Bootstrap), mais il n'est pas utilisé : seul le CSS de Bootstrap est importé.
- **Taille du bundle** : Vite signalait déjà plus de 500 kB avant la fusion (632 kB) ; avec les questions du quiz et les extraits CFPT, le JavaScript fait 869 kB (230 kB compressé). Sans gêne pour une app locale. Un découpage par `import()` dynamique est possible plus tard si tu le veux.
- **Fonctions appelées mais non fournies** dans tes extraits (`selectUser`, `updatePassword`, `userGetByToken`, `LireToutLesMessage`, `AjouterMessage`, `LireUnMessage`, `SupprimerUnMessage`, `ModifierUnMessage`, `ajouterUnFood`, `updateListBox`, `IAvecAvantages`, `Animal`…) : laissées telles quelles, ce n'est pas gênant pour de la frappe.

## À tester à la main

1. **Quiz multijoueur sur deux vrais PC** (Wi-Fi, pare-feu Windows) : la liste « Quiz en salon » de `docs/09-multijoueur.md` (Q1 à Q9). Jusqu'ici, seuls deux navigateurs sur une même machine ont été essayés.
2. **Quiz solo au clavier suisse** : touches 1 à 4 et A à D, réponses tapées, jokers atteints au clavier (Tab).
3. **Défi du jour** : même tirage sur deux PC le même jour, série qui augmente le lendemain.
4. **Export / import** : un export fait avant la fusion s'importe toujours ; un nouvel export garde les résultats du quiz.
5. **Menu mobile** sur un vrai téléphone : « Menu » ouvre et ferme les onglets, Échap le referme.
6. **Lecteur d'écran** (NVDA ou Narrateur) sur le quiz : question annoncée, verdict annoncé une fois.
7. **Extraits CFPT** : relire quelques-uns de tes extraits dans le mode Code (« Style école seulement », recherche « API messages », « Bibliotheque », « Blackjack ») et me signaler un découpage qui ne te convient pas.
