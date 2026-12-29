---
id: E-141
title: "Vérifier à la souris le retour à la bouteille suggérée dans le menu natif"
phase: E
lane: frontend
criticite: basse
effort: S
status: blocked
owner: human
depends_on: [E-126]
touches: []
sources: []
branch:
pr:
---

## Contexte

Le 29 décembre 2026, le propriétaire a demandé de suivre séparément le clic sur une option du menu système. [E-126](E-126-invalidated-reuse-apparent-choice.md) couvre le choix explicite par le bouton et le changement de bouteille au clavier. Cette vérification manuelle se fait après E-126 et ne conditionne aucune autre fiche.

## Problème constaté

Sur une ligne `matched`, le bouton « Utiliser existant » suffit à choisir la suggestion #201. Ouvrir la liste ne prouve donc aucun clic sur une option. Pour observer un changement dans les deux sens, choisir à la souris une autre bouteille, puis revenir à la suggestion.

## Ce qu'il faut faire

1. Utiliser une session de test dédiée, une API entièrement simulée et la recette synthétique « Punch » avec deux lignes de 3 cl, « Maison · Rhum » puis « Maison · Sirop ». Préparer Rhum (10) avec Maison #101 et Sirop (20) avec Maison #201 et Canne #202. Les trois bouteilles sont à « Bar », à 90 %. Faire correspondre cl à l’unité 1. Vérifier l’interception de la confirmation avant de commencer. Arrêter si une écriture réelle est possible.
2. Dans l’assistant d’import, rediriger Rhum vers Sirop, choisir de créer Maison sur la ligne 1 et de réutiliser cette création sur la ligne 2. Rétablir Rhum vers Rhum. Ouvrir la seconde ligne si nécessaire. Vérifier « Choix requis », sans action pressée, sans liste ni champs de création. Le bandeau doit signaler une dépendance à résoudre et Suivant doit être désactivé.
3. Cliquer sur « Utiliser existant » sur la ligne 2. Vérifier que #201 est affichée et que Suivant est actif. Ouvrir la liste, repérer et cliquer avec la souris sur l’option Canne #202 dans le menu système. Vérifier la fermeture et la valeur #202. Rouvrir la liste, cliquer sur Maison #201 et vérifier la fermeture et la valeur #201.
4. Passer à la synthèse. Vérifier dans les entités existantes « Maison · Rhum · Ligne 1 » vers #101 et « Maison · Sirop · Ligne 2 » vers #201, ou les libellés anglais correspondants. Confirmer volontairement une seule fois sur l’API simulée.

## Critères d'acceptation

- [ ] En français et en anglais, à 375 et 1 280 px, les quatre parcours montrent le blocage initial puis le choix explicite de #201 par le bouton.
- [ ] Pour chaque parcours, une personne constate les deux clics sur les options visibles du menu système et les changements de valeur #201 → #202 → #201.
- [ ] Les deux lignes de synthèse et l’unique confirmation simulée par parcours correspondent au choix final. Aucune confirmation ne précède l’action volontaire.

## Tests à ajouter ou adapter

Intercepter `POST /api/cocktails/import/confirm` sans le transmettre. Comparer `recipe` au fichier fourni et `resolutions` à l’objet suivant, sans champ historique `bottles`.

```json
{
  "units": { "cl": { "action": "use_existing", "existingId": 1 } },
  "categories": {
    "rhum": { "action": "use_existing", "existingId": 10 },
    "sirop": { "action": "use_existing", "existingId": 20 }
  },
  "ingredients": {},
  "bottleOccurrences": {
    "0": { "action": "use_existing", "existingId": 101 },
    "1": { "action": "use_existing", "existingId": 201, "explicit": true }
  }
}
```

## Points d'attention

- Réserver les deux clics à la personne qui voit les options. Une ouverture seule, une frappe au clavier, `selectOption` ou un événement simulé ne valide pas cette vérification.
- Consigner la révision, le navigateur, le système, la langue, la largeur, les valeurs avant et après chaque clic, la synthèse et le résultat de la comparaison. Laisser le cas ouvert si la cible ou le changement reste incertain.

## Journal

- 2026-12-29 — Décision du propriétaire dans E-126. Reprise après fusion d’E-126 lorsqu’une personne pourra réaliser les quatre parcours à la souris avec les données dédiées et la confirmation interceptée. Aucun essai manuel effectué à la création de cette fiche.
