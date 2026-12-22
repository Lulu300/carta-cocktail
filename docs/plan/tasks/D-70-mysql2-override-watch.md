---
id: D-70
title: "Étendre la veille npm au retrait de la surcharge mysql2 de Prisma"
phase: D
lane: deps
criticite: basse
effort: S
status: done
owner: agent
depends_on: [B-28, D-65]
touches: [scripts/workflow/dependency-watch.mjs, scripts/workflow/dependency-watch.test.mjs, docs/agents/dependencies.md]
sources: []
branch: chore/D-70-mysql2-override-watch
pr: 372
---

## Contexte

B-28 a ajouté à `backend/package.json` la surcharge `"prisma": { "mysql2": "^3.25.0" }` (GHSA-f763-mv98-7rv9), à retirer dès qu'une version stable de Prisma n'en a plus besoin. La veille npm de D-65 (`scripts/workflow/dependency-watch.mjs`) suit déjà les surcharges `minimatch`, `glob` et `effect`, mais pas celle-ci.

## Problème constaté

- Rien ne signale qu'une version stable de Prisma permet le retrait. La surcharge peut rester et imposer `mysql2` 3.x à une version de Prisma qui demanderait autre chose.
- La fonction `override()` de la veille traite un champ de dépendance absent comme une vérification impossible. Or, ici, une version stable de Prisma qui ne dépend plus de `mysql2` permet aussi le retrait.

## Ce qu'il faut faire

1. Ajouter à la veille une condition propre à `mysql2`, avec son historique, rattachée à B-28. Elle signale une version stable de `prisma`, à partir de 7.10.1, dans l'un de ces deux cas :
   - la borne basse de sa dépendance `mysql2` atteint 3.25.0 et une version stable de `mysql2` y répond ;
   - ses métadonnées sont lisibles et sa liste de dépendances ne contient plus `mysql2`.
2. Distinguer la dépendance supprimée des métadonnées absentes ou invalides. Un registre indisponible ou une réponse incomplète reste « vérification impossible » et garde le dernier résultat valide.
3. Donner dans le message le prochain contrôle manuel : arbre et audits sur une copie, CLI Prisma et migrations, puis coupe `prisma:mysql2` de `backend/Dockerfile`.
4. Ajouter la ligne correspondante au tableau de `docs/agents/dependencies.md`.

## Critères d'acceptation

- [x] Une version stable de Prisma qui demande `mysql2` ≥ 3.25.0, ou qui n'en dépend plus, est signalée une seule fois avec sa version et le prochain contrôle.
- [x] Une préversion de Prisma ou de `mysql2`, ou une borne basse inférieure à 3.25.0, ne signale rien.
- [x] Une panne du registre ou des métadonnées incomplètes ne valent jamais confirmation, ni suppression de la dépendance.
- [x] Les conditions déjà suivies et un historique écrit avant l'ajout de cette condition continuent de fonctionner.
- [x] La veille ne modifie aucun manifeste, verrou, Dockerfile ou statut de fiche.

## Tests à ajouter ou adapter

Dans `scripts/workflow/dependency-watch.test.mjs`, hors ligne et avec des métadonnées synthétiques : dépendance corrigée, dépendance supprimée, préversions, borne trop basse, registre indisponible, métadonnées sans liste de dépendances, répétition du même résultat et historique antérieur sans la nouvelle clé.

## Points d'attention

- **Vérification humaine avant tout retrait.** La veille signale, elle n'autorise rien. Avant de retirer la surcharge, une personne vérifie la coupe `prisma:mysql2` de `backend/Dockerfile` : si `mysql2` a quitté l'arbre, la coupe doit partir dans la même PR, sinon le build s'arrête ; s'il y reste, la coupe reste aussi. Le retrait se fait dans une tâche distincte, selon les « Points d'attention » de B-28.
- `runWatch()` refuse aujourd'hui un historique auquel il manque une clé (« Invalid watch history »). Sans adaptation, la première exécution après l'ajout échouerait sur l'historique existant.
- La veille planifiée ne tourne que sur la branche par défaut : l'extension n'est active qu'une fois sur `main`.
- Garder les règles de D-65 : lecture seule, aucune installation des paquets suivis.

## Journal

- 2026-12-22 : tâche créée dans la PR #370 (B-28), à la demande du coordinateur, après la remarque du relecteur sur la veille.
- 2026-12-22 : PR #372. Condition `mysql2` ajoutée à la veille, avec la ligne du tableau et la vérification humaine dans `docs/agents/dependencies.md`. Un `mysql2` déplacé vers `optionalDependencies` ou `peerDependencies` n'est pas compté comme supprimé : sa plage est comparée au même seuil. Seul l'historique sans la clé `mysql2` est accepté, les autres valeurs absentes ou invalides font toujours échouer l'exécution. Tests hors ligne sur données synthétiques. Une exécution en lecture seule sur le registre réel ne signale rien (`mysql2: false`). Aucun manifeste, verrou ni Dockerfile modifié.
- 2026-12-22 : réserves mineures de la relecture de b0641a4e traitées. Test de priorité de `optionalDependencies` dans les deux sens, qui échoue si l'ordre est inversé. Documentation du peer optionnel, du signal par transition, de l'approbation D-47 pour Prisma 8 et de la limite des anciens historiques (une valeur `mysql2` perdue peut répéter un signal). Comportement de la veille et format de l'historique inchangés.
- 2026-12-22 : `develop` (54e27b91, D-67 inclus) intégré par un commit de fusion, sans conflit. `verify.mjs D-70 --targeted` passe sur 87c6b44b. Le bilan complet du commit final est consigné dans la PR #372. Périmètre inchangé : les trois fichiers de `touches` et cette fiche.
