---
name: appservice-pqc
description: Verify inbound post-quantum (PQC) TLS on direct Azure App Service connections. Use for X25519MLKEM768, minimum TLS tests, and interpreting OpenSSL, curl, or same-connection Go CLI evidence. Azure App Service の受信 TLS と PQC を検証するときに使う。
---

# Verify PQC on Azure App Service

Use this Markdown as an Agent Skill or paste it into any LLM chat with the verification question. Reply in the user's language. No specific LLM, plugin, or MCP server is required.

## Establish scope and permission

- This skill covers a client connecting directly to the Azure App Service TLS front end. If Front Door, Application Gateway, or another TLS-terminating proxy is in front, a client probe measures that endpoint instead. The worker hop and certificate signature are separate from inbound key exchange.
- For a live check, confirm the exact HTTPS hostname and that the user owns it or authorizes the request. Ask for the configured minimum TLS version when testing that policy; do not infer it from one connection. Don't probe a placeholder or reuse a host from an old result.
- Unless the user requests authorized execution and the tools are available, provide commands and describe expected behavior rather than running them. Do not create, change, or delete Azure resources as part of a TLS check.

## Choose the check that answers the question

| Question | What to check |
| --- | --- |
| Does this front end accept hybrid key exchange? | Offer only `X25519MLKEM768`. Confirm TLS 1.3, the negotiated group, and certificate verification. |
| Does this front end accept classical TLS 1.3? | Replace the group list with `X25519:prime256v1:secp384r1`. A certificate-verified connection with a classical group shows that PQC was not required on this path. |
| Is TLS 1.2 refused with a declared minimum of 1.3? | First establish a certificate-verified TLS 1.3 connection to the same hostname. Then test with `-tls1_2 -msg` instead of `-tls1_3 -groups ...` and look for a received `protocol_version` alert. The alert precedes peer authentication; it is evidence for the tested path, not independent proof of the Azure setting. |
| Does the inspector return HTTP successfully? | Try curl separately. HTTP 200, even over TLS 1.3, doesn't identify the negotiated group. |
| Did hybrid key exchange and HTTP success occur on one connection? | Use the repository's Go CLI. Check both the TLS and HTTP fields in its JSON. |

TLS 1.3 permits classical groups. A minimum TLS setting or a cipher suite name is not a PQC requirement. A managed client can require the hybrid group for its own requests; that does not enforce it for other clients. Browser JavaScript, forwarded HTTP headers, and the inspector's worker response cannot identify the original connection's negotiated group.

## Command examples

Replace `YOUR-APP.azurewebsites.net` with an authorized direct App Service hostname. Keep certificate and hostname verification enabled. Use OpenSSL 3.5+ for the hybrid check; verify the executable with `openssl version` before interpreting an unsupported-group error.

```bash
host='YOUR-APP.azurewebsites.net'
openssl s_client -connect "${host}:443" -servername "$host" \
  -verify_hostname "$host" -verify_return_error \
  -tls1_3 -groups X25519MLKEM768 </dev/null
```

Look for `X25519MLKEM768` in the negotiated group and successful certificate verification, not merely a group in the command or `TLS_AES_*` in the output. This command does not send an HTTP request.

If the lab inspector is deployed, this separate connection checks its HTTP response. The command creates a private, timestamped output directory under `/tmp` each time, including on same-second reruns.

```bash
host='YOUR-APP.azurewebsites.net'
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\n' "$run_dir" &&
curl --silent --show-error --max-time 20 \
  --output "$run_dir/observed.json" --write-out 'HTTP %{http_code}\n' \
  "https://$host/api/inspect?scenario=compatible-client"
```

For same-connection evidence, run the following from the root of the lab repository with Go 1.26+. Set `-declared-min-tls` to the Azure setting, or `unknown` if it isn't known.

```bash
host='YOUR-APP.azurewebsites.net'
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\n' "$run_dir" &&
go -C clients/go run . \
  -url "https://$host/api/inspect?scenario=compatible-client" \
  -mode only -scenario compatible-client -declared-min-tls unknown \
  -output "$run_dir/evidence.json"
```

In `only` mode the CLI checks the requested group before sending HTTP. For the default example above, require `tls.handshake = succeeded`, `tls.version = TLS 1.3`, `tls.group = X25519MLKEM768`, `tls.certificateValidation = passed`, `http.requestState = sent`, `http.status = 200`, and `http.responseValidation = valid`. `ok: true` alone does not establish these conditions.

To compare hybrid groups, run `-mode only -group SecP256r1MLKEM768` and `-mode only -group SecP384r1MLKEM1024` on separate connections. Use a fresh output path for each run. `requestedGroup` is the requested restriction, not the negotiated group. The December 28, 2026 OpenSSL comparison observed `protocol_version` (70) for both groups on the tested front end. In Go, check `failure.message` for `remote error: tls: protocol version not supported` and `http.requestState` for `not-sent` rather than assuming the same result on another endpoint.

For a full comparison from the repository root, use Bash, Go 1.26+, Python 3, OpenSSL 3.5+, and curl. Use an HTTPS origin on port 443 without a path, query, or credentials, and substitute the configured minimum.

```bash
origin='https://YOUR-APP.azurewebsites.net'
bash scripts/e2e.sh --url "$origin" --min-tls 1.3
```

For an authorized Azure lab, `./scripts/e2e.sh --resource-group YOUR-LAB-GROUP` reads the default hostname and minimum TLS without changing configuration. Target arguments take priority over environment settings, which take priority over discovery. With neither, it selects a single lab tagged `managed-by=appservice-pqc-sample` in the signed-in subscription; use an explicit group if there are zero or multiple candidates.

By default, stdout lists `PASS`, `FAIL`, `INFO`, or `SKIP` for each check, separates the curl HTTP observations from the TLS checks, and ends with `RESULT: PASS` or `RESULT: FAIL (count)`. `INFO` rows report observations without requiring a particular outcome. Use `./scripts/e2e.sh -o json` for one JSON document and no text report on stdout. Neither format creates a summary file; use `--output-dir` or `PQC_OUTPUT_DIR` only to retain raw probe files.

In JSON, `tlsPolicyVerified` compares connection observations with the effective minimum, independently of any Azure configuration reported in `azure.minTlsVersion`. Compare individual groups in `hybridGroups`; curl checks the HTTP response separately and does not report a negotiated group. Treat a timeout, DNS or certificate error, missing group, or unexplained handshake failure as inconclusive for PQC support. Do not treat missing evidence or a synthetic fixture as a live observation.

## Report only what was observed

State the tested path, date, tool versions, and offered TLS settings. Report the negotiated TLS version, group, and certificate result; say whether HTTP and TLS were observed on the same connection. Mark untested cases explicitly. For example: "This direct connection negotiated TLS 1.3 with X25519MLKEM768 and passed certificate verification. Curl returned HTTP 200 on a separate connection. TLS 1.2 rejection and the worker hop were not tested."

Keep raw logs and JSON local. Share only redacted findings; omit real hostnames, identifiers, credentials, and private request details from public summaries. Move any records needed long-term from `/tmp` to a persistent location outside the repository.

References: [Microsoft Learn: TLS in App Service](https://learn.microsoft.com/en-us/azure/app-service/overview-tls) and the [lab's measured results and reproduction guide](https://koudaiii.com/appservice-pqc-sample/faq.html?lang=en#azure-results). Use current documentation for product capabilities rather than generalizing a dated measurement to all regions or front ends.
