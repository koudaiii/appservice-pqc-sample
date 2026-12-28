# App Service PQC Design Lab

[日本語](README_ja.md) · [Verification method](site/simulator.html?lang=en) · [Build guide](site/guide.html?lang=en) · [Hypotheses](site/faq.html?lang=en)

**PQC support is not a PQC guarantee.** Compare specification-based predictions, application responses, and TLS evidence from the same connection. This lab covers direct App Service access, not Front Door or Application Gateway.

![Client connects to the App Service front end over TLS; the worker uses a separate connection](site/assets/topology-en.svg)

This diagram describes documented boundaries, not measurements. Inbound hybrid key exchange and worker E2E TLS are separate conditions. Files named `synthetic-*` are fictional fixtures.

## Design questions

| Question | Implication |
|---|---|
| Does App Service accept hybrid key exchange? | Check whether a TLS 1.3 connection to App Service negotiates `X25519MLKEM768` |
| Is the minimum TLS version enforced? | A TLS 1.3 minimum rejects TLS 1.2. A failed connection alone does not establish the reason |
| Does a TLS 1.3 minimum still allow classical key exchange? | TLS 1.3 permits classical key exchange. Minimum TLS and cipher suite settings do not enforce PQC |

Key exchange, cipher suites, and certificate signatures are distinct. An HTTP success, TLS 1.3, or a forwarded header is not PQC evidence. The worker hop is a separate connection that inbound observations cannot verify.

## Measured results on Azure

On December 25, 2026, we connected directly to a Linux App Service in Japan West (B1, configured minimum TLS 1.3).

| Tool | Observation |
|---|---|
| OpenSSL | TLS 1.3 negotiated `X25519MLKEM768`, and certificate verification passed |
| curl | `/api/inspect` returned HTTP 200 on a separate connection from OpenSSL |
| Go CLI | Recorded TLS 1.3 with `X25519MLKEM768`, successful certificate verification, HTTP 200, and a valid inspector response on the same connection |

These results apply to the observed connections to this front end. This run did not test TLS 1.2 rejection, classical-only TLS 1.3, or the separate worker hop.

On December 28, 2026, we compared three groups on a direct connection to a Japan West Linux B1 app with OpenSSL 4.1.0, offering one group at a time. `X25519MLKEM768` negotiated TLS 1.3 and passed certificate verification in 3/3 attempts. `SecP256r1MLKEM768` and `SecP384r1MLKEM1024` each received a `protocol_version` alert (70) in 3/3 attempts. This records what the tested endpoint negotiated, not which groups every App Service endpoint supports. See the [measured results and reproduction steps](https://koudaiii.com/appservice-pqc-sample/faq.html?lang=en#azure-results).

## Run locally

Use Node.js 22+, Python 3, and Go 1.26+. Run these in separate terminals:

The site and app need no npm packages to run. The only npm development dependency is Playwright for browser tests. Registry selection respects settings such as your `~/.npmrc`; without an override, npm uses its default public registry. The repository's `.npmrc` only omits environment-specific download URLs from the lockfile, retaining versions and integrity. A corporate registry or credentials are not required.

```bash
# Static site: http://127.0.0.1:4173/
./script/server
```

To use another port, run `PORT=4174 ./script/server`.

```bash
# Inspector: http://127.0.0.1:8080/ and /api/inspect
node backend/server.mjs
```

Local HTTP only demonstrates application responses. Use HTTPS and the CLI for real connection checks. The verification page organizes conditions and expectations and prepares commands; it never sends requests to your target. Page JavaScript cannot select or inspect the TLS group.

## Verify inbound TLS on App Service

The [LLM skill](.agents/skills/appservice-pqc/SKILL.md) packages the verification commands and explains how to interpret the evidence. Copilot CLI and Codex discover it under `.agents/skills/`; you can also paste the Markdown into an LLM chat.

Use only an owned or authorized target with the inspector deployed. There is no default public demo endpoint.

Set the target, App Service minimum TLS version, and connection method on the verification page. Use the generated OpenSSL command to check TLS and curl to check HTTP on a separate connection. Use the supplementary Go CLI to save both results from the same connection. For example, to check hybrid key exchange:

```bash
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\n' "$run_dir" &&
go -C clients/go run . \
  -url 'https://YOUR-APP.azurewebsites.net/api/inspect?scenario=compatible-client' \
  -mode only -scenario compatible-client -declared-min-tls 1.3 \
  -output "$run_dir/evidence.json"
```

Match `-declared-min-tls` to the Azure setting. This command does not read or change Azure settings. Each run saves its record in a new timestamped directory under `/tmp`, outside the repository.

With `-mode only`, omit `-group` to use `X25519MLKEM768`, or pass `-group SecP256r1MLKEM768` or `-group SecP384r1MLKEM1024` to try that group alone. Evidence records an explicit choice as `requestedGroup`; `tls.group` is the group actually negotiated.

```bash
# After az login, use the only dedicated lab in the active subscription
./scripts/e2e.sh

# Select a resource group, or provide an authorized origin without using Azure CLI
./scripts/e2e.sh --resource-group rg-appsvc-pqc
./scripts/e2e.sh --url https://YOUR-APP.azurewebsites.net --min-tls 1.3

# Request a single JSON document on stdout instead of the terminal report
./scripts/e2e.sh -o json
```

The E2E run requires Go 1.26+, OpenSSL 3.5+, curl, and Python 3. It reads Azure metadata without modifying resources. Without a target, it selects a single group tagged `managed-by=appservice-pqc-sample` in the active subscription. Use `--resource-group` if there is not exactly one tagged group and `--app-name` if a group has more than one web app. Azure mode uses the app's default hostname and reads `minTlsVersion`; `--min-tls` overrides the comparison condition. Direct URL mode defaults to TLS 1.3 and does not use Azure CLI.

Arguments take priority over environment variables: `PQC_URL`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_WEBAPP_NAME`, `PQC_MIN_TLS`, and `PQC_OUTPUT_DIR`. An explicit Azure target argument takes priority over `PQC_URL`. The result goes to stdout, and temporary probe files are deleted. Use `--output-dir` to retain the raw per-tool files in a new directory outside the repository.

OpenSSL checks the TLS policy and offers all three hybrid groups individually. Go records the negotiated group and inspector HTTP response on the same connection in addition to the classical and preferred modes. curl verifies the inspector on a separate connection and does not identify its TLS group. A received `protocol_version` alert is an observation before peer authentication, not proof of why the endpoint refused it. Timeouts, local client errors, and other unclassified failures remain inconclusive.

The default terminal report starts with the UTC start time and OpenSSL version, then lists each check under the target or the separate HTTP section. `PASS` means the check met its condition, `FAIL` means it did not or required evidence is missing, `INFO` is a non-failing observation, and `SKIP` is a check that did not run or did not apply.

Example output (excerpt):

```text
== pq.example:443
  PASS  OpenSSL PQ hybrid (X25519MLKEM768)       TLSv1.3 / X25519MLKEM768
  PASS  OpenSSL server certificate               verify return code 0
  INFO  OpenSSL PQ hybrid (SecP256r1MLKEM768)    peer protocol_version alert (before ServerHello); certificate not reached
  PASS  TLS 1.2 policy                           default minimum TLS 1.3; TLS 1.2 rejected (peer protocol_version alert)
  PASS  Go preferred                             TLS 1.3 / X25519MLKEM768; certificate verified; HTTP 200 (inspector verified)

== HTTP observations (separate connection; TLS group not measured)
  PASS  curl /api/inspect                        HTTP 200 (inspector verified)

RESULT: PASS
```

The TLS policy row distinguishes a match against the Azure setting from a match against an override. The final line is `RESULT: PASS` or `RESULT: FAIL (count)`. With `-o json`, stdout contains only JSON and warnings go to stderr; neither format creates a summary file. Exit 0 means observations completed, not that every group was accepted; 1 means incomplete observations or runtime errors; 2 means input or prerequisite errors. In JSON, `tlsPolicyVerified` compares network observations with the effective minimum, separately from any `azure.minTlsVersion` read from the control plane. Successful classical TLS 1.3 refutes PQC enforcement, not the minimum TLS policy.

## Deploy and publish

The [build guide](site/guide.html?lang=en) covers Azure CLI, Bicep, backend-only ZIP deployment, billing, and cleanup. Use a dedicated demo app: ZIP deployment changes existing application content. Neither the verification page nor the CLI needs CORS configuration.

After `az login`, explicitly select the target to create or redeploy a dedicated environment. **These commands create billable resources at B1 or above.** Check regional quota and budget first.

```bash
./scripts/deploy --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc --location japanwest

./scripts/e2e.sh --subscription YOUR-SUBSCRIPTION-ID --resource-group rg-appsvc-pqc

# Lists ALL group resources; deletion requires typing the exact group name
./scripts/cleanup --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc
```

`deploy` applies Bicep, uploads the backend ZIP, and prints the connection URL. Defaults are minimum app / SCM TLS 1.3 and B1. Options include `--sku B1|S1|P0v3|P1v3` and `--name-prefix`. Reuse the same arguments when redeploying an environment. Omit `--allowed-origin` to disable CORS.

Neither script changes the default subscription. Created groups carry `managed-by=appservice-pqc-sample`; existing unmarked groups cannot be changed or deleted. This tag identifies a dedicated group; it is not access control. Do not mix in other resources: `cleanup` deletes the entire group and reports completion only after Azure reports it absent. E2E does not delete anything, and stopping the app does not stop plan billing. Older manually created environments are not managed by these scripts. Environment details are not saved to files.

CI needs no Azure access. The Pages workflow runs automatically on updates to `main`, including PR merges, and publishes only `site/`, not the inspector app or raw measurement logs and JSON. Manual redeployment is also available. Set the repository's Pages source to GitHub Actions.

## Components and development

| Path | Purpose |
|---|---|
| `site/` | Bilingual verification method, CLI command generation, expectations, topology diagrams |
| `backend/` | GET / HEAD HTML and JSON responses, `/healthz`, restricted CORS |
| `clients/go/` | Same-connection TLS and application evidence |
| `script/` | Local serving and tests, existing deploy and cleanup commands |
| `scripts/` | Azure provisioning and cleanup, evidence collection, OpenSSL probes, local conformance |
| `clients/python/` | Supplemental legacy client: Python 3.15+ linked to OpenSSL 3.5+. Use Go for same-connection evidence v1 |
| `docs/` | [Detailed design](docs/design.md), [evidence schema](docs/contracts/evidence-v1.schema.json) |

```bash
npm ci
npx playwright install chromium
./script/test
```

`script/test` runs all CI checks and stops on error, without automatically installing dependencies. It requires Node.js / npm, Python, Go, OpenSSL 3.5+, `timeout`, Azure CLI, and Bicep. Azure CLI is used only for local template compilation; no login or Azure resource access is needed. All `script/` entry points resolve paths independently of the working directory.

Ubuntu is the reference shell-test environment (`timeout` and some `/proc` checks). Local TLS controls verify hybrid success and rejection of classical / TLS 1.2 endpoints without Azure.

On macOS, install prerequisites such as GNU `timeout` separately. On Windows, run Bash steps in WSL2 / Linux. The optional PowerShell helper changes system-wide group ordering and requires checking the supported build against official documentation. This is not a claim of verified support on every OS.

Regenerating PNG diagrams additionally requires Matplotlib and a Japanese font (Noto Sans CJK JP / Hiragino Sans / YuGothic). Neither is needed to display the static site's SVG diagrams.

Conformance checks use server-side TLS traces, not just client exit codes. A completed classical / TLS 1.2 handshake fails even if HTTP later errors. Failures without observed rejection remain inconclusive. The static-RSA probe likewise does not treat an unexplained disconnect or timeout as successful rejection.

The app reflects UUID, time, method, path, allowlisted dummy query/header values, and a public instance label. It does not reflect Authorization, Cookie, API keys, client IP, or internal environment variables. Never put secrets in paths or markers. Evidence covers that connection, not other front ends, regions, or the worker hop.

## Sources

- [Microsoft Learn: App Service TLS](https://learn.microsoft.com/en-us/azure/app-service/overview-tls)
- [App Service team: Post-quantum TLS](https://azure.github.io/AppService/2026/11/09/post-quantum-tls-app-service-azure-functions.html)
- [App Service team: Ignite 2026 Standup Recap (2026-12-10)](https://azure.github.io/AppService/2026/12/10/app-service-ignite-2026-standup-recap.html)
- [RFC 8446: TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html) (§4.1.3, §4.4.3–4.4.4)
- [Python: ssl](https://docs.python.org/3.15/library/ssl.html#ssl.SSLContext.set_groups)
- [OpenSSL: supported groups](https://docs.openssl.org/3.5/man3/SSL_CTX_set1_curves/)
- [Microsoft Learn: Windows supported groups](https://learn.microsoft.com/en-us/windows/win32/secauthn/tls-supported-groups-in-windows-11-24h2-and-later)

The referenced NSA statement could not be retrieved. This sample makes no claim about its contents, deadlines, or applicability.
