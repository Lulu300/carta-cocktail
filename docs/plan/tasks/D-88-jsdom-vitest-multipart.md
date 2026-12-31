---
id: D-88
title: "Reprendre la mise à jour de jsdom quand Vitest sait construire les requêtes multipart"
phase: D
lane: deps
criticite: moyenne
effort: M
status: blocked
owner: agent
depends_on: []
touches: [frontend/package.json, frontend/package-lock.json]
sources: []
branch:
pr:
---

## Contexte

Le [job frontend de la PR 478](https://github.com/Lulu300/carta-cocktail/actions/runs/52359848788/job/161948674245) comptait 119 échecs dans neuf fichiers sur une ancienne base. Après [D-85](D-85-frontend-semver-audit.md), le diagnostic sur `841ee28d` avec Node 26.15.0 et Vitest 5.1.2 donne les résultats suivants.

| jsdom | MSW 3.0.8 | MSW 3.0.13 |
|---|---|---|
| 31.0.1 | 369 succès | 369 succès |
| 31.3.0 | 249 succès, 120 échecs | 249 succès, 120 échecs |

Les 120 noms de tests en échec sont identiques entre les deux colonnes. Le dernier numéro de groupe `[119/119]` du journal local ne compte pas les tests.

Le job de la PR 478 sur la fusion de test `dda3e1b2` comptait 119 échecs sur 368 tests dans ces neuf fichiers. La comparaison avec `841ee28d` retrouve 118 signatures identiques, en prenant le chemin, les titres imbriqués, le nom du test et la première ligne d’erreur. Seul `SettingsPage.test.tsx` a changé. Un scénario de refus de restauration sur `a554d0aa` a été remplacé par deux variantes en anglais et en français. Toutes deux échouent sur le message attendu. On passe donc de 119 à 120 échecs sur 369 tests, sans nouvel échec parmi les cas communs.

## Problème constaté

Avec jsdom 31.3.0, le complément de `Blob.prototype.stream` dans `frontend/src/test/setup.ts` permet au harnais de lire le flux du fichier. Dans le témoin autonome sans MSW ni configuration du dépôt, `stream()` est absent et la lecture par `arrayBuffer()` restitue les octets du ZIP témoin. Dans les deux cas, `new Request` lève `Vitest cannot read the bytes of a jsdom Blob`. Dans le harnais, l’échec survient avant l’entrée dans le gestionnaire MSW. Aucun corps reçu ne peut être comparé. Vitest cherche deux anciens modules privés de jsdom puis un symbole propre au Blob. Les deux chemins sont absents et le Blob n’a aucun symbole propre.

Le témoin JSON passe. À partir de la référence A (jsdom 31.0.1 et MSW 3.0.8), la variante Ac aligne `tough-cookie` sur 6.1.1 et le paquet npm `undici` sur 8.14.1. La variante AcI part de cette référence alignée et change uniquement `@mswjs/interceptors` de 0.45.12 à 0.45.16. Les 369 tests passent sur A, Ac et AcI. La version d’Undici intégrée à Node reste 8.14.1 dans toute la comparaison. [D-87](D-87-frontend-msw.md) isole la mise à jour de MSW.

## Ce qu'il faut faire

À la reprise, comparer sur une même base la référence et une combinaison compatible. Isoler les changements de versions, conserver ensemble Vitest et sa couverture à versions identiques et justifier chaque modification du verrou. Contrôler séparément la transmission effective des octets suivie par [E-140](E-140-multipart-file-content.md).

## Critères d'acceptation

- [ ] La construction de Request avec le ZIP fonctionne sans MSW puis le vrai service atteint le gestionnaire. Les témoins JSON et ZIP passent.
- [ ] Les neuf fichiers et la suite frontend passent sans modifier les délais ou masquer les avertissements. Le bilan distingue les octets lus, la construction et le contenu reçu.
- [ ] Les autres dépendances directes restent fixes hors changements justifiés de compatibilité. Les audits, la couverture, la construction, le budget public et le précache sont vérifiés.

## Tests à ajouter ou adapter

Sous Vitest en environnement jsdom sans MSW, créer `new File(['zip'], 'backup.zip', { type: 'application/zip' })`, l’ajouter sous `backup` à un FormData et construire une Request POST avec une URL absolue et ce formulaire. Puis rejouer les témoins de `test/msw/utils.test.ts` avec la configuration du dépôt et les huit fichiers de tests de `ImportBottlesWizard`, `ImportBottlesWizard.unsaved`, `ImportCocktailWizard.unsaved`, `BottlesPage.import`, `SettingsPage`, `CocktailFormPage`, `pageTransition` et `useUnsavedChanges`.

## Points d'attention

Ne pas contourner l’adaptation en modifiant les modules installés, en forçant une résolution ou en dépendant d’un nouveau chemin privé de jsdom. Une requête construite ne garantit pas la fidélité des octets. Aucune conclusion sur les navigateurs réels.

## Journal

- 2026-12-29 — Blocage technique avec jsdom 31.3.0 et Vitest 5.1.2. Conserver jsdom 31.0.1. Reprendre dès qu’une combinaison publiée compatible avec Node 26 et les contraintes du dépôt permet de construire la Request du témoin sans MSW avec la nouvelle version de jsdom.
