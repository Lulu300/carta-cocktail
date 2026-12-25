---
id: E-87
title: "Garder le focus dans l’assistant d’import quand l’écran change"
phase: E
lane: frontend
criticite: basse
effort: M
status: todo
owner: agent
depends_on: [C-83]
touches: [frontend/src/components/import/WizardModal.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/ImportBottlesWizard.tsx, frontend/src/components/import/ImportBottlesWizard.test.tsx, e2e/tests/recipe-import.spec.ts]
sources: []
branch:
pr:
---

## Contexte

Constat fait pendant [C-83](C-83-recipe-import-bottle-resolution.md). L’assistant d’import d’une recette et celui des bouteilles partagent `WizardModal`. Chaque étape remplace le contenu de la fenêtre, avec le bouton qui vient d’être activé.

## Problème constaté

**Observé dans jsdom, avec le même résultat sur `75682280` et sur `45621873`.** C-83 n’a donc rien changé.

- **Après « Refresh matches ».** Le bouton disparaît et le focus passe sur `BODY`, que les bouteilles arrivent avant ou après l’aperçu.
- **Autres étapes de l’import de recette.** Même résultat pour Suivant, Retour, la confirmation acceptée ou refusée, un nouvel essai, la recette suivante d’un lot et le bilan.
- **Import de bouteilles.** Le focus passe sur `BODY` vers l’étape des lignes et vers le résultat. Entre les lignes et la confirmation, il reste sur le même bouton du pied de page, dont le texte passe de « Next » à « Confirm import ». Au retour, il reste sur « Back ».

**Confirmé dans Chromium pour deux étapes de l’import de recette.** Le parcours ajouté par C-83, joué par la CI sur `f4bee8ab` au format ordinateur, relève `BODY` comme élément actif après la confirmation refusée, puis après « Refresh matches ». Le premier bouton est cliqué, le second est activé avec Entrée. Depuis `BODY`, tous les arrêts de Tab du parcours restent ensuite dans la fenêtre, jusqu’au bouton « Refresh matches », puis jusqu’à la ligne de la bouteille. Le focus est donc perdu, mais Tab permet de revenir dans la fenêtre.

**À ne pas confondre avec la conservation du focus.** Une fois l’aperçu actualisé affiché, un clic dans le champ Capacité y place le focus. Il y reste quand les bouteilles arrivent et changent l’état d’une autre ligne. Ce résultat ne dit rien du focus juste après « Refresh matches ». L’état replié de cette ligne relève d’[E-86](E-86-folded-row-required-choice.md).

**Limites.** jsdom ne reproduit ni la fenêtre modale native, ni le point de départ de Tab après le retrait d’un élément. La sonde a trouvé le bouton de fermeture au premier Tab, mais un navigateur peut faire autrement. Le parcours Chromium ne couvre ni Maj+Tab, ni les autres étapes, ni l’import de bouteilles, ni le format téléphone.

**À observer dans un navigateur.**

- L’élément actif après les autres changements d’étape des deux assistants, au clavier et à la souris.
- Les arrêts de Tab et Maj+Tab ensuite : le premier contrôle atteint, et toute sortie de la fenêtre.
- Un double appui sur Entrée à l’étape des lignes de l’import de bouteilles : le même bouton confirme-t-il l’import sans que l’administrateur ait lu le résumé ?
- Ce qu’annonce un lecteur d’écran à l’arrivée sur une étape, sur une erreur et sur le résultat.

## Ce qu'il faut faire

1. Observer d’abord ces points dans un navigateur, sur ordinateur et à 375 px, et les consigner au Journal. Partir des deux étapes déjà relevées par le parcours de C-83.
2. Après chaque changement d’écran, placer le focus dans la fenêtre, à un endroit visible et prévisible, avec une seule règle partagée par les deux assistants.
3. Chercher d’abord un mécanisme existant à réutiliser. Consigner la règle au Journal. Si plusieurs comportements restent défendables, soumettre le choix au coordinateur avant de coder.

## Critères d'acceptation

- [ ] Après chaque changement d’étape des deux assistants, le focus est sur un élément visible de la fenêtre et jamais sur `BODY`, dans un navigateur.
- [ ] Depuis cet élément, chaque arrêt de Tab et de Maj+Tab vérifié sur le chemin des contrôles de l’étape reste dans la fenêtre.
- [ ] Une même touche maintenue ou répétée ne confirme pas un import avant que le résumé ait reçu le focus.
- [ ] Une mise à jour des données sans changement d’étape ne déplace pas le focus et n’interrompt pas la frappe.
- [ ] À la fermeture, le focus revient comme avant sur le contrôle qui a ouvert l’assistant.
- [ ] Les choix, les saisies et le contenu envoyé sont inchangés.

## Tests à ajouter ou adapter

- `ImportCocktailWizard.test.tsx` et `ImportBottlesWizard.test.tsx` : l’élément actif après chaque étape, y compris l’erreur, l’actualisation et la recette suivante d’un lot. Garder un cas où le focus est dans un champ pendant l’arrivée des bouteilles.
- Parcours Playwright : relever l’élément actif après chaque étape, puis vérifier que chaque arrêt de Tab reste dans la fenêtre, avec `tabInDialogTo` de `recipe-import.spec.ts`. Remplacer le simple relevé après « Refresh matches » par un résultat attendu. Couvrir au moins une étape de l’import de bouteilles et mesurer le coût en requêtes.
- Contrôle axe et contour du focus à 375 px. Essayer si possible un lecteur d’écran. À défaut, l’indiquer comme limite.

## Points d'attention

- Ne pas recréer la fenêtre à chaque étape : elle perdrait le piège à focus natif et le retour du focus à la fermeture.
- Un focus déplacé ne doit pas faire défiler la liste hors de vue ni ouvrir le clavier d’un téléphone.
- [E-86](E-86-folded-row-required-choice.md) modifie les mêmes tests. Coordonner l’ordre des deux fiches.
- [E-85](E-85-preference-untick-focus.md) traite un autre focus perdu, dans le formulaire d’un cocktail. Comparer les deux règles.

## Journal

- 2026-12-22 — Créée pendant C-83 (PR #389), identifiant réservé par le coordinateur. Sonde jsdom temporaire, non versionnée, avec des résultats identiques sur `75682280` et `45621873`. Aucun navigateur utilisé pour ce constat. La date d’apparition du défaut n’est pas établie : seul le bouton « Refresh matches » vient de C-71, qui n’est pas publiée.
- 2026-12-23 — Première observation dans un navigateur, par la CI de C-83 sur `f4bee8ab` (run 51177607461, job 158063429203) : `BODY` après la confirmation refusée et après « Refresh matches », puis des arrêts de Tab qui restent dans la fenêtre. La sonde jsdom rejouée sur `1c0f973f` et sur la fusion `2d2a1039` donne les mêmes résultats qu’avant. E-85 est intégrée, son lien est ajouté.
