# Security monitoring

[CI](../../.github/workflows/ci.yml) still blocks high and critical findings in the
backend and frontend production audits. The [monitor](../../.github/workflows/security.yml)
adds informational summaries for all three npm lockfiles, including E2E. No exception
can change the CI threshold, dismiss an alert or approve a release.

## Read the summary

The Tuesday run (06:23 UTC) and manual runs on `main` compare npm with open
[Dependabot alerts](https://docs.github.com/en/rest/dependabot/alerts#list-dependabot-alerts-for-a-repository).
Only that job has [read access to alerts](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions).
The job gives the temporary token to the API step, keeps all pages on the runner
and removes them after the report. Relevant PRs and manual runs on other refs
check npm alone. They receive no release secret or alert data.

- **Full** counts distinct dependency and advisory pairs in each package.
  **Production** uses a second audit with `--omit=dev`. **Development only**
  counts remaining pairs when both reports agree on the production subset.
- **Added names** counts dependency names new to each lockfile since the first
  parent of the checked commit (the base of a PR merge). This includes transitive
  dependencies and ignores upgrades and moves. **Findings on additions** counts
  active pairs affecting those names.
- **Also in Dependabot** matches active pairs by directory, dependency and GHSA.
  **Dependabot only** counts open pairs absent from the full audit. npm advisories
  without a GHSA use their npm source ID and cannot match automatically.
- **0** means the check returned no matching results. **unavailable** means evidence
  is missing, inconsistent, unreadable or intentionally withheld. Check the run
  status too. A missing summary requires investigation.

The [release workflow](../../.github/workflows/release.yml) waits for both test
image checks before the existing publication job. CI keeps only its build cache.
The checks reuse that cache and export local Linux amd64 OCI archives. Grype
reads each archive and the [report](../../.github/scripts/security.mjs) verifies
the platform and manifest digest against Buildx before counting matches. The
summary covers the test images only. The later multi-platform release builds
include the release version, arm64, SBOM and provenance and have different digests.
A scan, download or database error leaves this check informational.

## Private triage and exceptions

Review the details privately with the repository owner in GitHub **Security**
under Dependabot alerts or a private repository security advisory. Keep raw
reports, identifiers, affected versions, evidence and exception records out of
public issues, PRs, logs and artifacts. Handle fixes in separate reviewed PRs.

For a private review, run `node .github/scripts/security.mjs npm` from the root with
Node 26 and both commits available. No package install is needed. To include
Dependabot, use an existing authorized session on a trusted checkout.

```sh
(
  set -eu
  umask 077
  alerts=$(mktemp "${TMPDIR:-/tmp}/carta.XXXXXX")
  trap 'rm "$alerts"' EXIT
  gh api --paginate --slurp 'repos/{owner}/{repo}/dependabot/alerts?state=open&ecosystem=npm&per_page=100' > "$alerts"
  DEPENDABOT_ALERTS="$alerts" node .github/scripts/security.mjs npm
)
```

With a local test archive and the pinned Grype version from the release workflow,
run `node .github/scripts/security.mjs image backend linux/amd64 "$DIGEST" "$ARCHIVE"`
using the manifest digest from Buildx. Neither command publishes or uploads results.

For an accepted exception, record the affected package, scope, dependency,
advisory, named owner, justification and expiry in a restricted JSON file outside
the checkout. Set `SECURITY_EXCEPTIONS` to that file path for the private rerun.
Keep CI reporting all findings. A fictional example follows.

```json
[
  {
    "package": "frontend",
    "scope": "development",
    "dependency": "example-tool",
    "advisory": "GHSA-test-only-0001",
    "owner": "Example maintainer",
    "reason": "The affected command is disabled pending an upgrade.",
    "expires": "2027-01-01"
  }
]
```

Scopes are `production`, `development` or `image/linux/amd64` (also `image/linux/arm64`
locally). Use the exact GHSA, `npm:<source>` or Grype ID. Matching pairs move to
**Excepted** until 00:00 UTC on the expiry date. An expired or incomplete entry
suppresses nothing. The owner must reassess the risk before renewing an exception.
