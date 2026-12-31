---
id: E-116
title: "Nommer les recettes écartées dans une archive partiellement lisible"
phase: E
lane: frontend
criticite: basse
effort: S
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/import/ImportStepUpload.tsx, frontend/src/components/import/ImportCocktailWizard.tsx, frontend/src/components/import/ImportCocktailWizard.test.tsx, frontend/src/components/import/ImportCocktailWizard.skipped.test.tsx, frontend/src/i18n/locales/admin/]
sources: ["14-audit.md §V8"]
branch: fix/E-116-recipe-import-skipped-files
pr: 524
---

## Contexte

L’assistant lit les fichiers JSON d’une archive avant validation des recettes par l’API.

## Problème constaté

Si au moins un fichier est reconnu, les autres JSON invalides disparaissent du bilan sans explication.

## Ce qu'il faut faire

Conserver le nom de chaque entrée écartée et annoncer les nombres acceptés et écartés avant de continuer. Utiliser une alerte traduite lisible sur petit écran.

## Critères d'acceptation

- [x] Une archive mixte laisse importer les recettes valides en identifiant les fichiers ignorés.
- [x] Les erreurs globales restent distinctes et le changement de fichier efface le précédent bilan.

## Tests à ajouter ou adapter

Tester JSON malformé, structure non reconnue, archive mixte avec sous-dossier, aucun JSON, tous invalides, nouveau fichier valide et nom long en français et anglais.

## Points d'attention

Ne pas afficher les contenus fautifs ni modifier la validation serveur. Garder JSZip chargé à la demande.

## Journal

- 2026-12-25 — Fiche issue de l’audit du 24 décembre (V8).
- 2026-12-31 — Départ de `cf09c220`. Le propriétaire a autorisé ce jour l’essai 3/3, le dernier, pour ce changement à faible risque limité à un bilan affiché. Des contrôles précis y remplacent seulement le passage réel de `verify --targeted`. Les deux simulations, le complet sur la tête finale, la CI, les seuils et la relecture indépendante restent obligatoires. Arrêt pour requalification si la correction touche au choix des fichiers lus, à `parseRecipe`, aux blocages, au remplacement de la sélection, au réducteur, à un composant partagé ou à un contrat.
- 2026-12-31 — Contrôles précis retenus avant de modifier le code : tests de l’assistant de recettes, de l’étape de dépôt, de l’abandon, du réducteur et des traductions, avec un seul worker, puis types, lint, format, plan, liens, diff, les deux simulations et un passage Chromium à 375 px sur API simulée. Les nouveaux cas vont dans `ImportCocktailWizard.skipped.test.tsx`, ajouté à `touches`, car les fichiers de test existants remplacent JSZip et ces cas demandent de vraies archives.
- 2026-12-31 — Défaut mesuré avant correction, avec de vraies archives JSZip. Deux recettes et trois JSON inutilisables (contenu cassé, structure inconnue, fichier `__MACOSX/._*.json`) donnent l’aperçu des deux recettes et aucun bilan. Sur l’ancien code, 26 des 34 nouveaux tests échouent faute de bilan. Les 8 témoins passent : erreurs globales et archive sans fichier écarté. Un premier passage donnait 20 échecs. Trois tests ne vérifiaient pas la présence du bilan avant de contrôler sa disparition, et un autre prenait l’alerte de l’étape suivante pour le bilan. J’ai corrigé ces attentes avant de toucher au code.
- 2026-12-31 — Correction sur `66e6e300`. L’étape de dépôt annonce « 2 recettes acceptées · 3 fichiers JSON écartés », puis le chemin de chaque fichier écarté, sans son contenu. Est écarté un fichier déjà lu par le filtre existant et refusé par `parseRecipe`, y compris dans `__MACOSX`. L’assistant garde cette liste à côté de la sélection. Elle survit donc à « Retour » et à un remplacement refusé, et change avec la sélection. Filtre, `parseRecipe`, réducteur, remplacement, envois et composants partagés inchangés. JSZip reste chargé à la demande.
- 2026-12-31 — Vérifié en français et en anglais : singulier et pluriel, même nom dans deux dossiers, nom de 200 caractères, 100 fichiers écartés, retour de l’étape suivante, remplacement refusé puis accepté, archive invalide ou extension refusée après une archive mixte, première lecture en échec avec une archive en attente, lecture trop tardive, fermeture puis réouverture. La liste a une hauteur limitée et prend le focus, sans quoi Safari ne la ferait pas défiler au clavier.
- 2026-12-31 — Contrôles précis réussis avec Node 26.15.0 : 310 tests dans 6 fichiers avec un seul worker, types, lint, format, plan, liens, diff et les deux simulations. Le ciblé réel n’a pas été lancé, selon la dérogation de l’essai 3/3.
- 2026-12-31 — Contrôle Chromium à 375 px dans les deux langues, sur le build de `66e6e300` et une API simulée : 22 points sur 22. Le nom long tient sur six lignes sans être coupé, rien ne déborde et aucun envoi ne part. Un premier passage avait échoué sur un seul point, l’absence de requête imprévue : la sonde ne simulait pas deux lectures que la page fait déjà sur la base (`/shortages` et `/category-types`). Je les ai ajoutées sans changer une attente. Restent non vérifiés l’annonce par un lecteur d’écran, le défilement d’une longue liste au clavier et les autres navigateurs. Clôture documentaire pour la PR #524, qui porte le complet sur le dernier commit, la CI et la relecture.
- 2026-12-31 — Premier complet, sur `0fa79e05`, en échec : 41 commandes sur 42 et 88 exécutions Playwright sur 89 réussies. Le parcours `api-docs.spec.ts` s’est arrêté sur un JSON illisible à la position 65538. Il n’emprunte pas les écrans de l’import et passe en CI sur le même commit. Cause non établie. Ni ce parcours ni le lanceur n’ont été modifiés.
- 2026-12-31 — Limite trouvée par la coordination : les deux tests d’archive tardive attendaient son ouverture, pas la lecture de ses fichiers. Dans une copie à part, ils restaient verts sans la garde qui écarte une sélection dépassée. Avec l’attente des cinq lectures, le test de remplacement échoue sans la garde dans les deux langues et repasse avec elle. Celui de la fermeture passe dans les deux cas, car la réouverture monte un nouvel assistant.
- 2026-12-31 — Tests corrigés sur `ae54cc24`, sans toucher au produit : ils attendent les cinq lectures faites par l’assistant et comparent leur contenu à celui de l’archive avant de vérifier le bilan. Contrôles précis repris avec un worker par passage : 93 tests dans 3 fichiers, types, lint, format, plan, liens, diff et les deux simulations. Un premier contrôle des types avait échoué sur une annotation manquante dans le test. La PR #524 porte le second complet, sur le dernier commit.
