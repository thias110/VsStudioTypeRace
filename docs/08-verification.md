# Vérification (Phase 4) — 2026-11-22

`npm run check` passe : données valides, TypeScript sans erreur, ESLint sans erreur, 65 tests Vitest au vert. `npm run build` passe aussi.

## Testé (tests/)

| Fichier | Ce qui est couvert |
|---|---|
| `typing.test.ts` | Comparaison des frappes : casse, retours à la ligne, indentation, faute bloquante puis correction, fautes comptées par caractère attendu, Tab (4 espaces, ou 2 en YAML), limite de 8 caractères après une faute, Ctrl+Retour arrière, chronométrage, WPM en direct |
| `keys.test.ts` | Détection des combinaisons : ordre Ctrl/Shift/Alt, lettres lues selon l'étiquette (Z/Y sur QWERTZ), chiffres et symboles lus par position, flèches et touches F, repli Ctrl+Alt+E (€), AltGr, touche Windows et modificateur seul ignorés |
| `metrics.test.ts` | WPM (5 caractères = 1 mot), précision, cas limites (0 frappe, 0 ms) |
| `session.test.ts` | Raccourcis : validation simple, erreur, accords en deux temps, exclusion des raccourcis réservés ou dépendants du clavier, 4 choix distincts en reconnaissance, résumé de session |
| `schema.test.ts` | Validateur de données : exemple de l'énoncé, accords, ordre des modificateurs, sources officielles, cohérence `browserCapturable` ↔ liste réservée, règles du texte à taper |
| `aggregate.test.ts` | Statistiques : synthèse WPM, symboles les plus ratés, par langage, raccourcis ratés ou lents, moyenne glissante |
| `repository.test.ts` | Sauvegarde : relecture après « rechargement » (nouvelle instance), effacement, stockage corrompu, données embarquées |

## Non testé automatiquement

- **Écrans** (`src/modes`, `src/stats/stats-view.ts`, `src/ui`) : vérifiés à la main dans le navigateur (Phase 3), sans test automatisé.
- **Coloration Prism** : non testée.
- **Vrai clavier suisse romand** : les touches mortes (`^`, `` ` ``, `~`) et AltGr n'ont été essayées qu'à travers des événements simulés.
- **Contenu des extraits** : aucun extrait n'a été exécuté ni compilé ; seul son format est vérifié.

## Limites connues

- La liste des raccourcis non capturables (`BROWSER_RESERVED`) vient de Chrome et Edge sous Windows. Firefox en intercepte d'autres.
- Les raccourcis à symboles restent en mode reconnaissance tant que `data/layout-to-verify.md` n'est pas rempli.
- Une fausse manœuvre sur `Ctrl+W` ou `Ctrl+T` agit sur le navigateur : la page ne peut pas l'empêcher.
- Les résultats sont dans le localStorage de ce navigateur : vider les données du site les efface.
- Lors d'un test, un temps de réponse de 0,05 s a été enregistré alors qu'environ 4 s s'étaient écoulées. Ce cas n'est apparu qu'avec l'outil d'automatisation ; les touches simulées en JavaScript donnent des temps corrects. À surveiller en usage réel.
