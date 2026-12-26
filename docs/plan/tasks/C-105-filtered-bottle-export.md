---
id: C-105
title: "Exporter exactement les bouteilles filtrées et afficher leur nombre"
phase: C
lane: backend
criticite: moyenne
effort: M
status: blocked
owner: mixed
depends_on: [E-108]
touches: [backend/src/routes/bottles.ts, backend/src/validation/bottles.ts, backend/src/utils/bottlesExport.ts, backend/src/contracts/frontendTypes.ts, backend/src/i18n/, frontend/src/types/generated.ts, frontend/src/services/api.ts, frontend/src/components/admin/bottles/useBottleFilters.ts, frontend/src/components/admin/bottles/ExportMenu.tsx, frontend/src/pages/admin/BottlesPage.tsx, frontend/src/i18n/locales/admin/, frontend/src/pages/admin/BottlesPage.test.tsx, backend/src/routes/bottles.test.ts, backend/src/app.ts, backend/src/middleware/maintenance.ts, backend/src/services/bottleExport.ts, frontend/src/types/index.ts, README.md, docs/plan/tasks/C-111-import-row-quantity-cap.md]
sources: ["14-audit.md §V7", "14-audit.md §Accords"]
branch:
pr:
---

## Contexte

Le bouton d’export propose JSON et CSV sur le stock filtré. L’écran accepte une catégorie saisie librement dans la langue affichée.

## Problème constaté

Le filtre envoyé ne contient que l’identifiant d’une catégorie choisie. Taper un nom sans sélectionner la catégorie peut donc élargir le fichier à tout le stock.

## Ce qu'il faut faire

Faire dériver la sélection et le nombre annoncé de la liste filtrée à l’écran, avant pagination, avec l’ordre affiché. Compter les bouteilles individuelles des groupes et de l’historique filtré. Transporter la sélection sans perte, avec validation serveur, et conserver les formats d’échange.

## Critères d'acceptation

- [ ] Les identifiants, l’ordre et le total annoncés correspondent au contenu des deux exports, quelle que soit la combinaison de filtres.
- [ ] Une liste vide ne déclenche jamais un export intégral. Une sélection devenue invalide est signalée clairement en français et anglais.
- [ ] Une grande sélection ne dépasse pas les limites de transport. Les exports existants sans filtre restent compatibles.

## Tests à ajouter ou adapter

Comparer écran, compteur et fichiers décodés pour catégorie tapée ou choisie, nom traduit, emplacement, filtres combinés, groupes, historique, plusieurs pages, aucun résultat et ligne supprimée entre affichage et export.

## Points d'attention

Ne pas reconstituer indépendamment la recherche dans les deux paquets. Préserver les données de réimport et le contrôle d’accès.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V7, Accords).
- 2026-12-26 — Base `61505cff`, Node 26.15.0, données synthétiques. Défaut reproduit avant correction. Avec « gin » tapé sans choisir la catégorie, l’écran ne montre que le gin et la page demande `GET /api/bottles/export?format=json`, sans aucun filtre, donc tout le stock.
- Décision du propriétaire (accord 12). La page envoie les identifiants des bouteilles que ses propres filtres gardent à `POST /api/bottles/export`, dans l’ordre affiché avant pagination (tri de colonne, groupes ouverts ou non, puis historique). Le serveur ne refait aucune recherche. Le bouton annonce le nombre, « Exporter 12 bouteilles », historique compris même replié. Il est désactivé sans bouteille ou pendant le chargement.
- Sélection entière ou refusée. Liste vide, absente ou avec doublon : 400. Bouteille supprimée depuis l’affichage : 409 traduit avec `details.missingIds`, puis la page relit la liste. Une bouteille modifiée entre-temps est exportée avec ses valeurs actuelles, faute de version sur `Bottle` (aucun changement de schéma).
- Fichiers. Dans une sélection, seules les bouteilles identiques qui se suivent partagent une ligne, sinon l’ordre serait perdu. Une ligne s’arrête à 50, car l’import plafonne sans prévenir une quantité supérieure. Le `GET` garde filtres, ordre et format. Seule différence, sa clé de regroupement ne confond plus deux bouteilles dont le nom et la catégorie contiennent « | ».
- Transport. 50 000 bouteilles au plus, au-delà 400 traduit avec la limite. Même avec des identifiants de 16 chiffres, la requête tient sous la limite de 1 Mo propre à cette route, elle-même sous les 20 Mo de nginx. Essai réussi sur 33 000 bouteilles, au-delà des 100 Ko par défaut et des 32 766 paramètres d’une requête SQLite.
- Accès et restauration (C-97). La route compte comme lecture, permise pendant la préparation et refusée (503) pendant la bascule. Un jeton en lecture seule reçoit 403, comme sur les autres POST, et garde le `GET`.
- `touches` étendu à `app.ts` (limite de la requête), `middleware/maintenance.ts` (lecture en POST), `services/bottleExport.ts` (chargement et refus, hors d’une route déjà longue), `types/index.ts` (réexport du type généré) et `README.md` (table des routes). Tests associés dans `bottleSelectionExport.test.ts`, `BottlesPage.export.test.tsx`, contrats, OpenAPI, messages, restauration, client API et simulateur MSW.
- Tailles avant et après. `routes/bottles.ts` 382 → 419, `utils/bottlesExport.ts` 197 → 222, `BottlesPage.tsx` 214 → 224, `services/api.ts` 428 → 423. Ces fichiers dépassaient déjà 150 lignes et gardent leur découpage, l’ajout reste à côté du `GET` et des formats qu’il partage. Les nouveaux tests comptent 285 et 245 lignes pour couvrir les deux formats et les combinaisons de filtres. Aucune fonction modifiée ne dépasse un score de 10.
- Contrôles locaux sans Docker, navigateur ni banc. Backend, 2 851 tests réussis, les 3 scénarios de performance écartés, 99,64 % des lignes et 96,52 % des branches. Frontend, 2 616 tests réussis, 99,58 % et 95,49 %. Lignes modifiées couvertes, 51 sur 51 et 10 sur 10. Lint, formatage, types, compilations, contrats et `db:check` réussis. JavaScript public à 139 860 octets gzip sur 140 000. Restent la parité Compose, les essais isolés, le contrôle visuel à 375 px, la validation complète et la relecture.
- Constat hors périmètre, suivi par [C-111](C-111-import-row-quantity-cap.md). Le `GET` écrit une seule ligne pour 60 bouteilles identiques. L’aperçu la ramène à 50 et la confirmation en crée 50, sans erreur ni avertissement, en JSON comme en CSV. Le `POST` coupe à 50 et redonne les 60 bouteilles. L’écran n’est donc plus concerné pour ses nouveaux fichiers, un script utilisant le `GET` et les fichiers déjà enregistrés le restent.
- Notes de version. L’export des bouteilles contient exactement la liste affichée, dans son ordre, et le bouton en donne le nombre. Aucune action de mise à niveau.

### 2026-12-26 · En attente de la décision du propriétaire

Relecture indépendante de `7cea2d30`, sans constat bloquant dans le code. Un point demande un choix du propriétaire, que le coordinateur lui a soumis.

**Question posée.** Le filtre affiche les 12 bouteilles du « Bar ». Avant l’export, un autre onglet en déplace une vers « Cave ». L’export réussit, annonce 12 et contient une ligne « Cave ». Faut-il accepter cette limite et l’écrire, ou refuser ou signaler l’export d’une bouteille qui ne correspond plus à ce que montre l’écran ?

Aucun choix n’est fait par défaut. Le comportement décrit plus haut reste en place sans valoir décision.

**Reprise.** Quand le propriétaire a répondu. La réponse est alors consignée ici, la fiche repasse en `todo`, `owner: agent`, et le code et les tests suivent son choix. Les autres constats de la relecture n’en dépendent pas et sont traités entre-temps.
