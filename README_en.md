# App Service PQC Design Lab

[日本語](README.md) · [Verification method](site/simulator.html?lang=en) · [Build guide](site/guide.html?lang=en) · [Hypotheses](site/faq.html?lang=en)

**PQC support is not a PQC guarantee.** Compare specification-based predictions, application responses, and TLS evidence from the same connection. This lab covers direct App Service access, not Front Door or Application Gateway.

![Client connects to the App Service front end over TLS; the worker uses a separate connection](site/assets/topology-en.svg)

This diagram describes documented boundaries, not measurements. Inbound hybrid key exchange and worker E2E TLS are separate conditions. **Live Azure results are not yet verified.** Files named `synthetic-*` are fictional fixtures.

## Design questions

| Question | Implication |
|---|---|
| How do compatible clients connect? | Compatible front ends can negotiate `X25519MLKEM768`. Inspect the actual group when using default negotiation |
| Does TLS 1.3 require PQC? | No. TLS 1.3 permits classical key exchange. Minimum TLS and cipher suite settings do not enforce PQC |
| Can clients require PQC? | Managed clients can stop before sending HTTP if hybrid negotiation fails. Failure alone does not establish its cause |
| Does PQC extend to the worker? | Inbound evidence cannot establish this. The worker hop is a separate connection, outside this hybrid rollout |

Key exchange, cipher suites, and certificate signatures are distinct. An HTTP success, TLS 1.3, or a forwarded header is not PQC evidence.

## Run locally

Use Node.js 22+, Python 3, and Go 1.25+. Run these in separate terminals:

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

Local HTTP only demonstrates application responses. Use HTTPS and the CLI for real connection checks. The verification page only prepares commands and compares saved evidence; it never sends requests to your target. Page JavaScript cannot select or inspect the TLS group.

## Capture your connection

Use only an owned or authorized target with the inspector deployed. There is no default public demo endpoint.

```bash
go -C clients/go run . \
  -url 'https://YOUR-APP.azurewebsites.net/api/inspect?scenario=client-requires-pqc' \
  -mode only -scenario client-requires-pqc -declared-min-tls 1.3 \
  -output evidence.json
```

Choose a new filename. `only` offers TLS 1.3 and hybrid key exchange only, validates the certificate and negotiated group before HTTP, and never reconnects classically. `preferred` uses default negotiation; `classical` uses classical TLS 1.3; `tls12` provides a TLS 1.2 comparison. The declared minimum is user input, not automatically retrieved Azure configuration.

Select the same target, topic, mode, and minimum TLS on the verification page, then import the JSON saved by the CLI. Files stay in the browser, without upload or default persistence. They are editable user-provided data, not authenticated attestation. Diagrams and expectations prepare verification; they are not measurements.

```bash
# Requires Go and OpenSSL 3.5+. Runs each CLI mode once, plus TLS probes
bash scripts/e2e.sh --url https://YOUR-APP.azurewebsites.net \
  --min-tls 1.3 --output-dir evidence-run
```

A new directory receives evidence, stdout, stderr, and `summary.json`. Exit 0 means the observations completed; 1 means incomplete observations or runtime errors; 2 means missing prerequisites. A successful classical TLS 1.3 connection refutes PQC enforcement; it is not a minimum TLS policy failure. A failed connection alone is not deliberate rejection.

Checking TLS 1.3 minimum rejection requires a received `protocol_version` alert; local configuration errors and timeouts remain inconclusive. The alert precedes peer authentication. `tlsPolicyVerified` compares observations with user-declared conditions, not retrieved or authenticated Azure settings.

## Deploy and publish

The [build guide](site/guide.html?lang=en) covers Azure CLI, Bicep, backend-only ZIP deployment, billing, and cleanup. Use a dedicated demo app: ZIP deployment changes existing application content. Neither the verification page nor the CLI needs CORS configuration.

After `az login`, explicitly select the target to create or redeploy a dedicated environment. **These commands create billable resources at B1 or above.** Check regional quota and budget first.

```bash
./script/deploy --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc --location japaneast

# Lists ALL group resources; deletion requires typing the exact group name
./script/cleanup --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc
```

`deploy` applies Bicep, uploads the backend ZIP, and prints the connection URL. Defaults are minimum app / SCM TLS 1.3 and B1. Options include `--sku B1|S1|P0v3|P1v3` and `--name-prefix`. Reuse the same arguments when redeploying an environment. Omit `--allowed-origin` to disable CORS.

Neither script changes the default subscription. Created groups carry `managed-by=appservice-pqc-sample`; existing unmarked groups cannot be changed or deleted. This tag identifies a dedicated group; it is not access control. Do not mix in other resources: `cleanup` deletes the entire group. Failures do not trigger automatic deletion, and stopping the app does not stop plan billing. Older manually created environments are not managed by these scripts. Environment details are not saved to files.

CI needs no Azure access. The Pages workflow runs automatically on updates to `main`, including PR merges, and publishes only `site/`, not the app or live evidence. Manual redeployment is also available. Set the repository's Pages source to GitHub Actions.

## Components and development

| Path | Purpose |
|---|---|
| `site/` | Bilingual verification method, CLI command generation, local evidence comparison, topology diagrams |
| `backend/` | GET / HEAD HTML and JSON responses, `/healthz`, restricted CORS |
| `clients/go/` | Same-connection TLS and application evidence |
| `script/` | Repeated-work entry points: `server`, `test`, `deploy`, `cleanup` |
| `scripts/` | Deployment, evidence collection, OpenSSL probes, local conformance |
| `clients/python/` | Supplemental legacy client: Python 3.15+ linked to OpenSSL 3.5+. Use Go for evidence v1 accepted by the page |
| `docs/` | [Detailed design](docs/design.md), [evidence schema](docs/contracts/evidence-v1.schema.json), approved spec and plan |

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
