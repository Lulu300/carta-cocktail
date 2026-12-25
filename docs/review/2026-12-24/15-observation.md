# D-74 · Observation de vingt PR

La [fiche D-74](../../plan/tasks/D-74-observe-twenty-prs.md) entre dans `develop` à la fusion de [#417](https://github.com/Lulu300/carta-cocktail/pull/417) le **2026-12-25 à 13:53:02 UTC** ([`55d4f3d73f4bb66e69557e510699e8e4f29bf5ab`](https://github.com/Lulu300/carta-cocktail/commit/55d4f3d73f4bb66e69557e510699e8e4f29bf5ab)). L’[accord 17](14-audit.md#accords-du-propriétaire) limite le travail à la collecte en lecture seule. Les trois décisions relèvent du propriétaire dans [D-63](../../plan/tasks/D-63-required-checks-review.md).

## Protocole de collecte

1. Paginer les PR du dépôt (`GET /repos/Lulu300/carta-cocktail/pulls?state=all&sort=created&direction=desc&per_page=100`) jusqu’à franchir la borne. Garder les créations strictement postérieures à la fusion, toutes cibles et tous états confondus, y compris brouillons et fermetures sans fusion. Trier par date de création UTC croissante puis par numéro croissant et retenir les vingt premiers numéros distincts. Une réouverture garde son rang.
2. À chaque relevé, relire la cible et `headRefOid` de chaque PR avec `gh pr view N --json baseRefName,headRefOid,statusCheckRollup`. Recouper avec les contrôles du commit (`commits/SHA/check-runs?filter=all`) et les exécutions Actions (`actions/runs?head_sha=SHA`, puis `actions/runs/ID/jobs?filter=all`). Paginer les réponses. Vérifier la PR associée, le SHA de tête, le nom et l’événement. Écarter les autres PR, les anciennes têtes, les push après fusion, les lancements manuels et les planifications.
3. Pour chaque contrôle de la PR, retenir la dernière exécution correspondante par date de création puis identifiant, et sa dernière tentative pour ce job. En cas de relance partielle, garder le dernier résultat des jobs non rejoués. Lier les tentatives utiles au diagnostic sans recompter la PR. Même après avis, une nouvelle tête invalide les trois observations précédentes. Relire le SHA avant de figer le relevé et remplacer la ligne en cas de changement.
4. Si un contrôle manque, le signaler explicitement avec un lien vers les contrôles du SHA. Distinguer une absence constatée d’une source inaccessible ou d’une association incertaine (à vérifier). Une exécution en file ou en cours reste provisoire. Ne publier que les métadonnées et les liens publics.

### Contrôles recherchés

| Contrôle | Repère à la borne | Déclencheur à vérifier sur la PR |
|---|---|---|
| Chromium | [E2E](https://github.com/Lulu300/carta-cocktail/blob/55d4f3d73f4bb66e69557e510699e8e4f29bf5ab/.github/workflows/e2e.yml#L8-L26) · `E2E (Playwright)` | `pull_request` vers `develop` ou `main`. Exclure la matrice de navigateurs. |
| Dépendances arm64 | [CI](https://github.com/Lulu300/carta-cocktail/blob/55d4f3d73f4bb66e69557e510699e8e4f29bf5ab/.github/workflows/ci.yml#L239-L267) · `Docker build (backend arm64 dependencies)` | [`pull_request`](https://github.com/Lulu300/carta-cocktail/blob/55d4f3d73f4bb66e69557e510699e8e4f29bf5ab/.github/workflows/ci.yml#L3-L9) vers `develop` ou `main`. Seul l’étage backend `prod-deps` tourne sous QEMU. Les images natives relèvent de [D-78](../../plan/tasks/D-78-native-arm64-compose.md). |
| CodeQL | Relever le nom exact du résultat d’analyse sur la PR et les jobs associés s’ils existent. | Vérifier le déclencheur observé sur chaque cible. L’[exigence sur `main`](https://github.com/Lulu300/carta-cocktail/blob/55d4f3d73f4bb66e69557e510699e8e4f29bf5ab/README.md#L439) ne prouve aucune exécution sur une PR donnée. |

### Calcul prévu après vingt PR

Par contrôle et par cible, donner le nombre de PR avec résultat exploitable (`success` ou `failure`) sur le nombre de PR de la cible. Compter séparément succès, échecs, annulations, absences, contrôles ignorés et autres états bruts. Identifier les données provisoires ou invérifiables. Pour une branche sans PR, indiquer « non observée ».

Pour chaque échec, distinguer l’infrastructure (incident de service ou d’exécuteur documenté), le défaut avéré (cause reproduite ou correction démontrée), l’intermittence (résultats divergents à tête, base et conditions inchangées sans cause établie) et la cause indéterminée faute de preuve. Documenter aussi les échecs suivis d’une relance réussie, à part du résultat retenu.

Mesurer en secondes entre `started_at` et `completed_at` du job, hors file. Pour CodeQL, utiliser le contrôle de résultat et décrire séparément les jobs d’analyse. Par contrôle, trier les durées des seuls succès et échecs horodatés. Donner l’effectif mesuré sur l’effectif total, la médiane (moyenne des deux valeurs centrales si pair) et le 95e centile (rang ⌈0,95 × n⌉ à partir de 1). Sans durée admissible, indiquer « non calculable ». Présenter ensuite trois bilans distincts avec disponibilité et limites par branche.

### Vérification sur données fictives

Essai hors dépôt, avant collecte. Pour un même contrôle sur cinq PR, une relance réussie en 10 s remplace un échec en 45 s. Une annulation en 25 s et une absence (seul un push existe) restent distinctes. Une nouvelle tête en cours après avis remplace un succès en 90 s. La dernière PR échoue en 30 s. Il reste deux durées sur cinq, soit une médiane de 20 s et un 95e centile de 30 s. Sur les valeurs de 1 à 20 s, le 95e centile vaut 19 s.

## Premier relevé du 25 décembre 2026

**3 PR sur 20** entre la borne et le recensement de 14:20:43 UTC. Recoupement terminé à 14:20:55 UTC. Les trois PR ciblent `develop`. [#416](https://github.com/Lulu300/carta-cocktail/pull/416), ouverte à 12:25:57 UTC vers `main`, précède la borne.

Les six jobs liés ci-dessous portent les noms du tableau des contrôles et l’événement `pull_request`, tentative 1. Pour CodeQL, aucun résultat ni déclencheur visible sur ces têtes. Aucune durée ne lui est attribuée.

| Rang | PR · création UTC | Cible | Dernier SHA | Chromium | Dépendances arm64 | CodeQL |
|---|---|---|---|---|---|---|
| 1 | [#418](https://github.com/Lulu300/carta-cocktail/pull/418) · 14:08:41 | `develop` | [`c2d6233cc880c9b789c196e192fef82ee03e382d`](https://github.com/Lulu300/carta-cocktail/commit/c2d6233cc880c9b789c196e192fef82ee03e382d) | [succès · 166 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51797338458/job/160132391820) | [succès · 26 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51797338338/job/160132327407) | [absent](https://github.com/Lulu300/carta-cocktail/pull/418/checks?sha=c2d6233cc880c9b789c196e192fef82ee03e382d) |
| 2 | [#419](https://github.com/Lulu300/carta-cocktail/pull/419) · 14:10:30 | `develop` | [`bc7b8e785867600bdfb39f5112240df446aa7322`](https://github.com/Lulu300/carta-cocktail/commit/bc7b8e785867600bdfb39f5112240df446aa7322) | [succès · 212 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51797585766/job/160133177472) | [succès · 21 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51797585704/job/160133126225) | [absent](https://github.com/Lulu300/carta-cocktail/pull/419/checks?sha=bc7b8e785867600bdfb39f5112240df446aa7322) |
| 3 | [#420](https://github.com/Lulu300/carta-cocktail/pull/420) · 14:16:23 | `develop` | [`fa4a02bf0ddddc94d210db125f12f5c5013ef1f9`](https://github.com/Lulu300/carta-cocktail/commit/fa4a02bf0ddddc94d210db125f12f5c5013ef1f9) | [succès · 207 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51798324811/job/160135448077) | [succès · 18 s](https://github.com/Lulu300/carta-cocktail/actions/runs/51798324798/job/160135502254) | [absent](https://github.com/Lulu300/carta-cocktail/pull/420/checks?sha=fa4a02bf0ddddc94d210db125f12f5c5013ef1f9) |

Lors de la première lecture, Chromium était encore en cours sur #420. Le résultat terminé sur le même SHA remplace cet état provisoire.

Les deux jobs de chacune des premières têtes ont été annulés. Ces révisions sont exclues des mesures.

- #418 · [`ccac36f4`](https://github.com/Lulu300/carta-cocktail/commit/ccac36f4204751854aba9d0ae53e2578c7c34304) · [Chromium](https://github.com/Lulu300/carta-cocktail/actions/runs/51797301367/job/160132176119) et [dépendances arm64](https://github.com/Lulu300/carta-cocktail/actions/runs/51797301354/job/160132176584)
- #419 · [`78f73938`](https://github.com/Lulu300/carta-cocktail/commit/78f7393822cb018f4182ec92257843a2c1b890fb) · [Chromium](https://github.com/Lulu300/carta-cocktail/actions/runs/51797530593/job/160132896328) et [dépendances arm64](https://github.com/Lulu300/carta-cocktail/actions/runs/51797530712/job/160132897208)
- #420 · [`7e590103`](https://github.com/Lulu300/carta-cocktail/commit/7e5901037a7a5136dd1e28fdf626f70dedcef8b0) · [Chromium](https://github.com/Lulu300/carta-cocktail/actions/runs/51798269696/job/160135239307) et [dépendances arm64](https://github.com/Lulu300/carta-cocktail/actions/runs/51798269688/job/160135240299)

**Reprise** — À la prochaine ouverture de PR, refaire le recensement depuis la borne et actualiser les lignes existantes. Il manque 17 PR distinctes. Attendre les vingt PR et revérifier leurs dernières têtes avant tout bilan pour D-63.
