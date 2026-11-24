# Raccourcis à vérifier sur clavier suisse romand (QWERTZ)

La documentation officielle écrit ces raccourcis pour un clavier US. Sur un clavier suisse romand, la touche du symbole n'est pas au même endroit, et l'équivalent n'est documenté nulle part. Plutôt que de deviner, l'application les propose **en reconnaissance seulement** tant que la colonne « Touche réelle » est vide.

Comment vérifier :

- **VS Code** : `Ctrl+K Ctrl+S` (éditeur de raccourcis), chercher la commande, regarder la touche affichée. VS Code l'affiche selon ton clavier.
- **Visual Studio** : Outils > Options > Environnement > Clavier, chercher la commande (nom entre parenthèses), lire « Raccourcis pour la commande sélectionnée ».

Remplis la dernière colonne (par exemple `Ctrl+Shift+7`, ou « aucune »), puis on mettra les fichiers à jour.

## VS Code

| Doc US | Action | Commande VS Code | Touche réelle |
|---|---|---|---|
| `Ctrl+]` | Indenter la ligne | `editor.action.indentLines` | |
| `Ctrl+[` | Désindenter la ligne | `editor.action.outdentLines` | |
| `Ctrl+/` | Commenter / décommenter la ligne | `editor.action.commentLine` | |
| `Ctrl+Shift+[` | Replier la région | `editor.fold` | |
| `Ctrl+Shift+]` | Déplier la région | `editor.unfold` | |
| `Ctrl+K Ctrl+/` | Replier tous les commentaires de bloc | `editor.foldAllBlockComments` | |
| `Ctrl+Shift+\` | Aller au crochet correspondant | `editor.action.jumpToBracket` | |
| `Ctrl+.` | Correction rapide | `editor.action.quickFix` | |
| `Ctrl+,` | Ouvrir les paramètres | `workbench.action.openSettings` | |
| `Ctrl+\` | Diviser l'éditeur | `workbench.action.splitEditor` | |
| ``Ctrl+` `` | Afficher / masquer le terminal | `workbench.action.terminal.toggleTerminal` | |
| ``Ctrl+Shift+` `` | Créer un nouveau terminal | `workbench.action.terminal.new` | |

## Visual Studio

| Doc US | Action | Commande Visual Studio | Touche réelle |
|---|---|---|---|
| `Ctrl+/` | Commenter / décommenter la ligne | `Edit.ToggleLineComment` | |
| `Ctrl+-` | Revenir à l'emplacement précédent | `View.NavigateBackward` | |
| `Ctrl+Shift+-` | Avancer à l'emplacement suivant | `View.NavigateForward` | |
| `Ctrl+]` | Atteindre l'accolade correspondante | `Edit.GotoBrace` | |
| `Shift+Alt+.` | Curseur à l'occurrence suivante | `Edit.InsertNextMatchingCaret` | |
| `Shift+Alt+;` | Curseurs à toutes les occurrences | `Edit.InsertCaretsatAllMatching` | |
| `Shift+Alt+=` | Étendre la sélection | `Edit.ExpandSelection` | |
| `Shift+Alt+-` | Réduire la sélection | `Edit.ContractSelection` | |
| `Shift+Alt+]` | Étendre au bloc conteneur | `Edit.ExpandSelectiontoContainingBlock` | |
| `Ctrl+Shift+]` | Sélectionner jusqu'à l'accolade | `Edit.GotoBraceExtend` | |
| `Ctrl+.` | Actions rapides | `View.ShowSmartTag` | |
| `Ctrl+\, Ctrl+E` | Liste d'erreurs | `View.ErrorList` | |
| `Ctrl+;` | Rechercher dans l'Explorateur de solutions | `Window.SolutionExplorerSearch` | |

## Candidats pas encore dans le catalogue

Raccourcis relevés dans la documentation officielle (sources ci-dessous), **non ajoutés** aux fichiers `shortcuts/` tant que la touche suisse romande n'est pas confirmée. Une fois la dernière colonne remplie, ils pourront être ajoutés.

### VS Code

Source : <https://code.visualstudio.com/docs/reference/default-keybindings>

| Doc US | Action | Commande VS Code | Touche réelle |
|---|---|---|---|
| `Ctrl+K Ctrl+[` | Replier toutes les sous-régions | `editor.foldRecursively` | |
| `Ctrl+K Ctrl+]` | Déplier toutes les sous-régions | `editor.unfoldRecursively` | |
| `Ctrl+Shift+.` | Remplacer par la valeur suivante | `editor.action.inPlaceReplace.down` | |
| `Ctrl+Shift+,` | Remplacer par la valeur précédente | `editor.action.inPlaceReplace.up` | |
| `Ctrl+Shift+;` | Focus sur le fil d'Ariane | `breadcrumbs.focus` | |
| `Ctrl+=` | Zoom avant | `workbench.action.zoomIn` | |
| `Ctrl+-` | Zoom arrière | `workbench.action.zoomOut` | |

### Visual Studio

Source : <https://learn.microsoft.com/en-us/visualstudio/ide/default-keyboard-shortcuts-in-visual-studio>

| Doc US | Action | Commande Visual Studio | Touche réelle |
|---|---|---|---|
| `Ctrl+Shift+.` | Zoom avant | `View.ZoomIn` | |
| `Ctrl+Shift+,` | Zoom arrière | `View.ZoomOut` | |
| `Ctrl+K, Ctrl+\` | Supprimer les espaces horizontaux | `Edit.DeleteHorizontalWhiteSpace` | |
| `Ctrl+Alt+-` | Aperçu précédent (Peek) | `Edit.PeekBackward` | |
| `Ctrl+Alt+=` | Aperçu suivant (Peek) | `Edit.PeekForward` | |
| `Ctrl+=` | Sélectionner jusqu'au dernier retour arrière | `Edit.SelectToLastGoBack` | |
| ``Alt+` `` | Recherche de fenêtre | `Window.WindowSearch` | |
| `Ctrl+[, Ctrl+S` | Synchroniser l'Explorateur de solutions avec le document actif | `SolutionExplorer.SyncWithActiveDocument` | |
