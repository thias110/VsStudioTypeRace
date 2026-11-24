# VsStudioTypeRace

Entraînement à la vitesse pour développeurs, inspiré de TypeRacer : taper du code et des commandes, et exécuter les raccourcis de VS Code et de Visual Studio. Outil local, mono-utilisateur, sans backend.

## Lancer

Prérequis : Node.js 24 ou plus récent.

```powershell
npm install
npm run dev
```

Le site s'ouvre sur http://localhost:5173 (Chrome ou Edge recommandés).

## Ce qu'on peut faire

| Page | Contenu |
|---|---|
| **Code** | Taper un extrait (PHP, SQL, Dockerfile, YAML, HTML/CSS, C#, Python, JavaScript). Coloration syntaxique, fautes en rouge, retour arrière obligatoire, WPM et précision en direct. Un « fantôme » (l'anneau sur la piste) avance au rythme réel de ton meilleur passage sur le même extrait (ralentissements compris, grâce aux points de passage enregistrés à 10 %, 20 %… 100 % du texte ; rythme régulier pour les anciens records), et le résultat dit si tu as battu ton record. L'option « Style école seulement » (cochée par défaut) ne propose que les extraits écrits comme au CFPT (tag `ecole` : Slim + PhpRenderer, Active Record maison, API 3M321, M295, MSTest…). |
| **Tutoriels** | Un parcours de 10 leçons par éditeur (VS Code, Visual Studio) : chaque leçon explique quelques raccourcis qui vont ensemble, puis les fait pratiquer. Une leçon est réussie à 80 % de bonnes réponses ; la suivante est proposée automatiquement. |
| **Commandes** | Même moteur pour Git, bash (WSL Ubuntu) et PowerShell. Chaque commande renvoie à sa documentation officielle. |
| **Raccourcis** | Frappe réelle : l'action s'affiche, on exécute le raccourci, le temps est mesuré. Reconnaissance : choisir la bonne combinaison parmi 4, pour les raccourcis que le navigateur intercepte (`Ctrl+W`, `Ctrl+Tab`…) ou dont la touche suisse n'est pas confirmée. Option **expérimentale** (Chrome / Edge, désactivée par défaut) : « Capturer les raccourcis du navigateur en plein écran » (API Keyboard Lock), voir plus bas. |
| **Examen** | Épreuve chronométrée de 3 ou 5 minutes, sans pause : extraits de code (langage et « style école » au choix) ou commandes à la suite jusqu'à la fin du temps, ou 15 raccourcis mixtes (frappe réelle si possible, sinon reconnaissance). Compte à rebours, barre de temps, progression ; verdict réussi / échoué (≥ 90 % de précision en frappe, ≥ 80 % de bonnes réponses en raccourcis, une question sans réponse compte comme fausse ; un abandon est un échec), détail par extrait ou par question, « Rejouer ». Chaque passage est enregistré comme une session normale avec un `examId`. |
| **Statistiques** | Filtres par type (Code, Commandes, Raccourcis), langage / module / éditeur et période (7 jours, 30 jours, tout). Vitesse et précision sur un axe du temps, extraits et commandes en courbes séparées ; infobulles à la souris et au clavier (flèches dans le graphique). Maîtrise par catégorie de raccourcis et leçons réussies par éditeur. Symboles et raccourcis les plus ratés, transitions les plus lentes entre deux caractères (bi-grammes, à partir des extraits tapés depuis l'étape 3), records, historique avec un lien « Rejouer ». Export / import de l'historique en JSON (fusion sans doublons ou remplacement). Les sessions d'examen sont exclues par défaut (case « Inclure les examens ») pour ne pas fausser les moyennes et les records ; l'historique les marque « examen ». |

**Aujourd'hui** (en haut de la page Code) : objectif du jour (5 extraits OU 20 raccourcis par défaut, réglable), série de jours consécutifs avec au moins une session, et défi du jour (1 extrait, 1 commande, 5 raccourcis), le même toute la journée (date locale).

**Révision du jour** (Raccourcis et Commandes) : répétition espacée en 5 boîtes de Leitner (revues après 0, 1, 3, 7 et 16 jours). Juste et rapide : boîte suivante ; juste mais lent : même boîte ; erreur : boîte 1. Au plus 20 cartes par jour, dont 10 nouvelles au plus. La boîte de chaque raccourci et de chaque commande est affichée.

**Partage** : en fin de session, « Copier le résultat » (texte : vitesse, précision, temps, langage ou éditeur, record) et « Enregistrer en image » (PNG créé dans le navigateur, sans réseau).

Au premier passage, un bandeau présente les pages et le mode reconnaissance ; il se ferme pour de bon. Dans la zone de frappe, Maj+Tab permet d'en sortir au clavier.

Filtres : difficulté, thème (tag) et recherche par titre en Code / Commandes, difficulté en Raccourcis ; les derniers filtres de chaque page sont retenus. « Mes points faibles » (Raccourcis) tire 70 % de raccourcis ratés ou lents et 30 % au hasard ; « Privilégier mes caractères ratés » (Code / Commandes) fait sortir plus souvent les extraits riches en caractères ratés ; après un exercice de tutoriel, « Revoir mes erreurs » reprend les raccourcis manqués.

Le site s'ouvre en mode sombre ; le bouton en haut à droite passe en mode clair, et le choix est retenu.

Les résultats sont enregistrés dans le navigateur (localStorage : `vstr:sessions:v1`, `vstr:theme:v1`, `vstr:prefs:v1` pour les filtres, l'objectif du jour et le bandeau d'accueil, `vstr:srs:v1` pour les boîtes de Leitner, reconstruites depuis l'historique si elles manquent). Ils restent après un rechargement, mais sont propres à ce navigateur : l'export JSON de la page Statistiques sert à les sauvegarder ou à les reprendre ailleurs.

Clavier : Tab insère l'indentation attendue, Retour arrière corrige, Ctrl+Retour arrière efface un mot, Échap recommence (sauf en examen), Entrée passe à la suite.

Accessibilité de l'examen : le temps restant est annoncé aux lecteurs d'écran chaque minute, puis à 30 et 10 secondes (pas chaque seconde) ; la barre de temps ne s'anime pas avec `prefers-reduced-motion`. En développement seulement, `#/exam?vitesse=20` fait tourner le chronomètre de l'examen 20 fois plus vite (1 à 100) pour essayer une épreuve entière ; le paramètre n'existe pas dans le build de production.

**Keyboard Lock (expérimental)** : en Frappe réelle, la case « Capturer les raccourcis du navigateur en plein écran » est désactivée par défaut et n'est pas retenue. Au clic sur « Commencer », la page passe en plein écran et appelle `navigator.keyboard.lock()` sur les seules touches N, T, W, F4, Tab, Page préc. / suiv. (jamais Échap) : `Ctrl+W`, `Ctrl+T`, `Ctrl+N`, `Ctrl+Tab`, `Ctrl+F4`… se tapent alors pour de vrai. `Alt+Tab`, `Alt+F4`, `Ctrl+Maj+Échap` (gardés par le système) et `F11` restent en reconnaissance. Refus du navigateur, plein écran quitté (Échap) ou question en cours : repli automatique sur la reconnaissance, avec un message. Le clavier est rendu et le plein écran quitté à la fin de la session, en revenant aux réglages ou en changeant de page. Firefox et Safari n'ont pas l'API : la case est grisée avec une explication. Les données (`browserCapturable`, `BROWSER_RESERVED`) ne changent pas.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run build` | Vérifie les types et construit `dist/` |
| `npm run validate-data` | Vérifie le schéma de toutes les données (`data/`) |
| `npm run typecheck` | Vérification TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Tests unitaires (Vitest) |
| `npm run check` | Tout ce qui précède, sauf le build |

## Organisation

```
data/        extraits, commandes, raccourcis et tutoriels (JSON) ; format dans data/README.md
scripts/     validate-data.ts
src/
  data/      schéma et validateurs (partagés avec le script), chargement des JSON
  storage/   repository.ts : SEULE couche d'accès aux données et à la sauvegarde
  engine/    logique pure, testée : frappe, combinaisons de touches, métriques, sessions, examen (exam.ts), Keyboard Lock (keyboard-lock.ts)
  modes/     écrans Code / Commandes, Tutoriels, Raccourcis, Examen (partagés : shortcut-drill.ts, typing-editor.ts)
  stats/     agrégations, graphique SVG, page Statistiques
  ui/        helpers DOM, coloration Prism, libellés, styles
docs/        plan (00-plan.md) et rétro-ingénierie de TypeRacer
```

Pour brancher un backend plus tard : fournir une autre implémentation de l'interface `Repository` (`src/storage/repository.ts`). Les écrans n'ont pas à changer.

## Clavier suisse romand

Les raccourcis à base de symboles (`Ctrl+/`, ``Ctrl+` ``, `Ctrl+.`…) sont documentés pour un clavier US. Ils restent en mode reconnaissance tant que leur touche réelle n'est pas confirmée : voir `data/layout-to-verify.md`.
