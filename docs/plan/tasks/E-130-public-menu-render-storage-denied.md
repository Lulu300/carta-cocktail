---
id: E-130
title: "Diagnostiquer le délai d’affichage de la carte dans le parcours avec setItem refusé"
phase: E
lane: frontend
criticite: basse
effort: S
status: todo
owner: agent
depends_on: [E-111]
touches: [docs/plan/tasks/E-130-public-menu-render-storage-denied.md]
sources: []
branch:
pr:
---

## Contexte

Le parcours invité d’[E-111](E-111-guest-storage-denied.md) ouvre l’accueil, une carte puis une recette en simulant différentes restrictions de stockage. Le premier ciblé de [C-113](C-113-write-lock-waits.md) sur `72a68fa1b94a424ee629da6426e87743143c3613` contre `96d34a5a305227885696d02569d222f19cb0bedf` a échoué dans le cas configuré pour refuser `localStorage.setItem`, sous Chromium ordinateur.

## Problème constaté

Après le clic, l’URL de la carte est atteinte. Playwright ne trouve pas le titre de niveau 1 attendu en 5 s ([assertion du parcours](../../../e2e/tests/storage.public.spec.ts#L62)). Le contexte d’échec montre « Loading... ». Le dernier instantané DOM de la trace précède le GET. On ignore combien de temps cet état a persisté.

Le journal nginx compte un seul GET de détail, 200 en 3 ms, sans 429, 500 ni 503 pendant ce parcours. Les entrées du service worker et de la page renvoient au même corps de 948 octets, avec le nom et le slug attendus. La trace de la page situe la fin de la réponse environ 49 ms après le début de l’attente du titre. Ces entrées ne prouvent pas un second envoi. La trace ne date ni la résolution de `res.json()`, ni la notification de TanStack Query, ni le rendu React. Le test s’arrête avant de vérifier que le refus simulé s’est déclenché.

## Ce qu'il faut faire

Chercher à reproduire le délai et situer la dernière étape vérifiable entre la réponse et le titre. Consigner les résultats et leurs limites ici. Garder les instruments de diagnostic temporaires hors du produit et des tests suivis.

## Critères d'acceptation

- [ ] Les versions, les conditions, les réussites et les échecs de chaque comparaison sont consignés.
- [ ] Si le délai revient, la chronologie distingue réponse réseau, traitement du corps, notification de la requête et affichage, en signalant les étapes non observées.
- [ ] La conclusion distingue faits et hypothèses, y compris en l’absence de reproduction. Toute correction justifiée est suivie séparément.

## Tests à ajouter ou adapter

Sur pile isolée et données synthétiques, comparer la base et la tête de l’incident avec et sans refus de stockage, à parcours et délai identiques. Distinguer une première prise de contrôle du service worker et une page déjà contrôlée. Si le délai revient, relever aussi la progression d’un minuteur de page, le déclenchement du refus et le montage du titre. Conserver les traces hors dépôt, sans publier de données de session.

## Points d'attention

Garder le délai de 5 s et les assertions. Les 13,3 s du test entier incluent les opérations après l’échec. La cause et la fréquence sont inconnues. Aucun lien démontré avec C-113. [E-123](E-123-slow-menu-fallback-test.md) concernait une réponse réseau volontairement tardive et un secours en cache. Ici la réponse directe est rapide.

## Journal

2026-12-28 · Incident isolé au premier ciblé de la PR #471. Les trois autres variantes de stockage sur ordinateur et les quatre variantes mobiles passent, dont `setItem` en 341 ms sur mobile. Une reprise intégrale inchangée sur le même SHA passe, dont ce cas en 325 ms sur ordinateur. Ces témoins ne prouvent pas la disparition de l’incident.
