---
id: E-68
title: "Imports, restauration et connexion : dire ce qui est attendu et quoi faire"
phase: E
lane: frontend
criticite: moyenne
effort: M
status: done
owner: agent
depends_on: []
touches: [frontend/src/components/import/, frontend/src/pages/admin/SettingsPage.tsx, frontend/src/pages/auth/LoginPage.tsx, frontend/src/utils/bottleImportTemplate.ts, frontend/src/i18n/, frontend/src/types/generated.ts, backend/src/utils/bottlesImport.ts, backend/src/validation/bottleImport.ts, backend/src/i18n/]
sources: []
branch: fix/E-68-imports-login-gaps
pr: 329
---

## Contexte

L'audit d'ergonomie du 2026-12-01 (section E, constats U29 à U33) relève cinq oublis autour des imports, de la restauration et de la connexion : l'admin ne sait pas quoi fournir, ni quoi faire quand ça échoue. E-66 (disponibilité), E-67 (inventaire) et E-69 (côté public) tournent en parallèle sur d'autres zones.

## Problème constaté

- **U29** : l'import de bouteilles dit « Glissez un fichier CSV, JSON ou ZIP » sans nommer les colonnes, les formats de date ni offrir de modèle.
- **U30** : les erreurs de ligne sont en jargon (« name manquant », « capacityMl n'est pas un nombre valide ») ; ni la valeur lue, ni le nom de la bouteille, ni la plage permise ; une seule erreur par ligne ; rien ne dit de corriger le fichier puis de le réimporter.
- **U31** : les étapes « 1 2 3 » des assistants d'import n'ont pas de libellé visible (il était en `sr-only`).
- **U32** : une restauration refusée répond « Fichier de sauvegarde invalide », sans dire qu'il faut le ZIP produit par « Exporter la sauvegarde ».
- **U33** : la page de connexion n'offre aucune piste à l'admin unique qui a oublié son mot de passe, ni lien vers la carte publique.

## Ce qu'il faut faire

1. **U29** : un encart « Format attendu » sur l'étape 1 de l'import de bouteilles : colonnes reconnues (obligatoires marquées), formats de date de la langue et ISO, colonnes oui/non, et un bouton « Télécharger un modèle CSV » (en-tête et une ligne d'exemple, générés côté frontend par `utils/bottleImportTemplate.ts`, relus par l'import sans erreur).
2. **U30** : le backend rapporte toutes les erreurs d'une ligne, chacune avec le nom de la ligne (`rowName`), la valeur lue (`value`) et, hors limites, la borne dépassée (`min` ou `max`, lue dans l'issue zod). Le frontend traduit les champs avec des libellés lisibles (`rowErrors.field.*`), cite la ligne, sa valeur et la borne, compte les lignes (pas les erreurs) et conclut : « Corrigez ces lignes dans le fichier et importez-le de nouveau. Les autres lignes sont importées. » Le contrat (`validation/bottleImport.ts`) et `types/generated.ts` suivent.
3. **U31** : `WizardModal` affiche le libellé de chaque étape à côté de son numéro ; sous `sm`, seule l'étape en cours reste visible, les autres restent lues par les lecteurs d'écran.
4. **U32** : le message du backend (`errors.invalidBackup`, en et fr) dit quoi fournir : l'archive ZIP téléchargée avec « Exporter la sauvegarde » depuis l'application. Un texte « Fichier attendu » s'affiche aussi sous le sélecteur de la restauration, avant tout échec.
5. **U33 (décision de l'humain du 2026-12-01)** : sur la page de connexion, un lien « Mot de passe oublié ? » vers la section « Mot de passe admin perdu » (`ADMIN_RESET_PASSWORD`) de `docs/operations.md` sur GitHub (même mécanisme que les liens `MCP_GUIDE_URL` et `UPGRADING_GUIDE_URL` : une constante d'URL et un `<a target="_blank">`), et un lien « Retour à la carte » vers `/`. Le message d'erreur lui-même ne change pas : un identifiant refusé ne dit toujours pas lequel était faux.

## Critères d'acceptation

- [x] L'étape 1 de l'import de bouteilles liste les colonnes, les dates acceptées et propose le modèle CSV, que l'import relit sans erreur.
- [x] Une erreur d'import nomme le champ avec son libellé, la ligne, le nom de la bouteille, la valeur lue et la borne dépassée ; toutes les erreurs d'une ligne sont listées.
- [x] Les étapes des assistants d'import ont un libellé visible.
- [x] Le refus d'une restauration dit quoi fournir, en et fr.
- [x] La page de connexion a les liens « Mot de passe oublié ? » et « Retour à la carte », en et fr.

## Tests à ajouter ou adapter

- Backend : `bottlesImport.test.ts` (toutes les erreurs d'une ligne, `rowName`, `value`, bornes), `bottles.test.ts` (réponse de l'aperçu), `backup.test.ts` et `backupUploadLimit.test.ts` (nouveau message).
- Frontend : `BottleImportRowErrors.test.tsx`, `ImportBottlesWizard.test.tsx` (encart, modèle, libellés des étapes), `bottleImportTemplate.test.ts`, `LoginPage.test.tsx`, `SettingsPage.test.tsx`.

## Points d'attention

- Une ligne qui avait une seule erreur affichée en a maintenant plusieurs : l'ordre des erreurs d'une ligne suit celui des colonnes. Le titre compte les lignes écartées, pas les erreurs.
- Seule la borne dépassée est donnée (`min` ou `max`), pas la plage entière : une contenance de 0 dit « au moins 1 », un restant de 150 dit « au plus 100 ».
- L'import de cocktails n'a pas d'encart de format : l'audit ne le demande que pour les bouteilles. Ses étapes profitent en revanche des libellés visibles.
- Le lien « Mot de passe oublié ? » pointe vers `main` : l'ancre `#mot-de-passe-admin-perdu` doit rester si le titre du guide est renommé.

## Journal

- 2026-12-01 : tâche créée à partir de l'audit d'ergonomie (U29 à U33) ; l'humain a décidé U33 : lien « Mot de passe oublié ? » vers la procédure `ADMIN_RESET_PASSWORD` de `docs/operations.md`, et lien « Retour à la carte ».
- 2026-12-01 : faite. Backend : erreurs de ligne complètes avec nom, valeur et borne. Frontend : encart de format et modèle CSV, erreurs lisibles, libellés d'étapes, texte de restauration, liens de la page de connexion.
- Notes de version : correction visible, `breaking: false`, aucune action requise. L'import de bouteilles dit quelles colonnes et quelles dates il lit et propose un modèle CSV ; ses erreurs citent la ligne, la bouteille, la valeur lue et la limite ; les étapes des imports ont un libellé ; une sauvegarde refusée dit quel ZIP fournir ; la page de connexion renvoie vers la procédure de mot de passe perdu et vers la carte.
