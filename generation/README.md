# Mise à jour hebdomadaire depuis les cours

Chaque vendredi, une tâche planifiée Claude lit les cours de l'utilisateur sur Google Drive et ajoute, **par une PR fusionnée automatiquement dans `main`** (demande de l'utilisateur du 2026-12-08), de nouveaux extraits de code et de nouvelles questions de quiz sur ce qu'il a fait à l'école dans la semaine. La PR reste dans l'historique de GitHub pour qu'il puisse la relire après coup. L'application reste 100 % locale : la génération se fait hors de l'app.

Configuration : `sources.json` (dossiers lus, dossiers exclus, fichiers ignorés, date du dernier passage, quantités).

## Déroulé d'un passage

1. **Partir de `main` à jour**, sur une branche `claude/cours-AAAA-MM-JJ`.
2. **Lister les fichiers modifiés** depuis `dernierPassage` dans les dossiers de `sources.json` (recherche Drive `'<id>' in ancestors and modifiedTime > '<date>'`).
   - Sauter les dossiers `exclus`, les chemins qui correspondent à `ignorer`, et tout dossier qui contient un fichier `.pas-moi` (code qui n'est pas de l'utilisateur).
   - Ne lire que des fichiers texte de code (`.php`, `.js`, `.ts`, `.cs`, `.sql`, `.py`, `.html`, `.css`, `.yml`, `.yaml`, `Dockerfile`, `.md` de consignes).
3. **Repérer les notions nouvelles** de la semaine (par module), en les comparant à ce qui existe déjà dans `data/snippets/` et `data/quiz/`.
4. **Écrire des extraits nouveaux**, au plus `extraitsMax`.
   - Même style que le code de l'utilisateur : nommage en français, mêmes conventions (`{httpCode, data}`, PDO, MSTest…), mêmes commentaires.
   - Du code **nouveau**, pas une copie de ses fichiers.
   - Tags : `ecole`, `genere`, le module (`aweb`, `m295`, `aprog`…), 5 tags au plus.
   - Identifiant : `<langage>-gen-<module>-<sujet>`.
   - Les règles de `data/README.md` s'appliquent : ASCII, 30 lignes, 1 200 caractères, 100 par ligne, indentation par 4.
5. **Écrire des questions de quiz**, au plus `questionsMax`.
   - Dans la catégorie de `data/quiz/` qui correspond au module. S'il n'y en a pas, créer une catégorie `group: "cfpt"`, et le dire dans la PR.
   - Identifiant : `quiz-<catégorie>-gen-AAAAMMJJ-NN`.
   - Une seule bonne réponse, certaine ; trois mauvaises plausibles ; la bonne en premier (règle du format).
   - Pas de question dont la réponse dépend d'un détail que le cours ne montre pas.
6. **Mettre à jour `dernierPassage`** à la date du jour.
7. **Vérifier** : `npm run check` doit passer, sinon corriger avant de pousser.
8. **Ouvrir une PR vers `main`** :
   - fichiers de cours lus, par module ;
   - notions retenues ;
   - liste des extraits et des questions ajoutés.
9. **La fusionner dans `main`** si `npm run check` passe (la branche part de `main` à jour, donc sans conflit). Si la vérification échoue ou s'il y a un conflit, ne pas fusionner : laisser la PR ouverte et le signaler.
10. **Rien de nouveau** (aucun fichier modifié, ou rien d'utilisable) : ne rien pousser, pas de PR.

## Règles

- **Lecture seule sur Drive** : ne jamais modifier, déplacer, partager ou supprimer un fichier.
- **Ne jamais copier** dans les données un secret, un mot de passe, une adresse e-mail ou un nom de camarade trouvé dans un cours.
- **Source obligatoire inchangée** : raccourcis et commandes ne sont jamais générés.
- **Un dossier ajouté** à la liste ou aux exclusions se règle dans `sources.json`, par une PR normale.
