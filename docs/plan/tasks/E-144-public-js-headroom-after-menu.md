---
id: E-144
title: "Regagner de la marge sur le JavaScript initial des invités après E-96"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: todo
owner: agent
depends_on: [E-96]
touches: [frontend/src/App.tsx, frontend/src/App.test.tsx, frontend/src/components/layout/AdminLayout.tsx, frontend/src/components/layout/AdminLayout.test.tsx, frontend/src/i18n/bundles.test.ts]
sources: ["14-audit.md §S1", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Sur une construction locale de [E-96](E-96-menu-names-cut.md) à `5bd8b9f349ea44138b9a46d95c08ecaefc743ca6` sur `70f932683119772d68df6378ab96bcdbed842022`, les six scripts initiaux totalisent 139 920 octets gzip au niveau 9, calculés fichier par fichier, soit 80 octets de marge. Refaire la mesure après intégration de E-96.

## Problème constaté

Les pages admin se chargent à la demande. Dans le seul fichier d’entrée de cette construction, la table de préchargement Vite contient 73 références de fichiers. Parmi leurs indices, 51 apparaissent uniquement dans les listes de préchargement des pages admin déclarées dans [App](../../../frontend/src/App.tsx). Ce comptage ne mesure ni le nombre de requêtes ni le gain d’une version fonctionnelle. Le découpage et les empreintes peuvent changer.

## Ce qu'il faut faire

Essayer en priorité de déplacer le registre des pages dans [AdminLayout](../../../frontend/src/components/layout/AdminLayout.tsx), déjà chargé avec les messages avant la page choisie. Garder une seule définition des chemins. Comparer les résultats avant de retenir une solution. Si le gain est incertain ou le comportement change, consigner les essais et laisser le produit inchangé.

## Critères d'acceptation

- [ ] Pour toute modification retenue, le gain dépasse la variation observée entre constructions. La PR donne les SHA, poids par script, totaux et marge minimale sous le plafond inchangé de 140 000 octets gzip niveau 9.
- [ ] Aucune requête supplémentaire ni nouvelle étape séquentielle à froid ou en navigation. Les pages admin restent chargées individuellement, hors entrée invitée et précache.
- [ ] Les accès directs, paramètres, gardes de session et d’iframe, erreurs, retours après connexion et brouillons restent fonctionnels. La carte et la recette se rouvrent hors ligne et se rafraîchissent à la reconnexion.

## Tests à ajouter ou adapter

Depuis `frontend`, comparer au moins deux constructions propres avant et après sur la même base avec les mêmes versions sous Node 26. Lancer `npm run build -- --sourcemap hidden` puis `node ../.github/scripts/bundle-budget.mjs dist 140`. Le contrôle additionne les gzip individuels de l’entrée et des modules préchargés. Comparer aussi le graphe émis, le CSS, le précache et les traces réseau à froid et à chaud.

Adapter les tests de routage et de séparation des messages. Vérifier que `/admin/nope` garde son URL et affiche la 404 publique. Avec le vrai cadre admin, tester la création et l’édition de cocktails, `/admin/menus/42/bottles`, un import lent ou en échec et les messages avant rendu. Rejouer sur piles isolées les parcours invités, admin, historique, brouillons et [hors ligne](../../../e2e/tests/offline.public.spec.ts).

## Points d'attention

Préserver les contrats et caches de [C-79](C-79-public-performance-baseline.md), les contrôles de [E-108](E-108-public-js-headroom.md) et les clés de [E-138](E-138-public-query-keys.md). Écarter le remplacement du détecteur de langue. Conserver les dépendances et la détection actuelles.

## Journal

- 2026-12-29 — Proposition issue de l’étude du chargement invité pendant E-96. Gain à établir sur la base intégrée.
