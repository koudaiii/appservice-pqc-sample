import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]
GROUPS = ("X25519MLKEM768", "SecP256r1MLKEM768", "SecP384r1MLKEM1024")
MODES = ("only", "preferred", "classical")
MINIMUMS = ("1.2", "1.3")
SCENARIO = "compatible-client"
LAB_TAG = "managed-by=appservice-pqc-sample"


class InputError(Exception):
    pass


def argument_parser():
    parser = argparse.ArgumentParser(
        prog="./scripts/e2e.sh", allow_abbrev=False,
        description="Check an owned or authorized App Service using OpenSSL, curl, and Go.",
        epilog=f"With no target, use the signed-in subscription and its single group tagged {LAB_TAG}. "
               "Arguments override environment settings; a URL bypasses Azure discovery.",
    )
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--url", help="authorized HTTPS origin on port 443 (env: PQC_URL)")
    target.add_argument("--resource-group", help="Azure resource group (env: AZURE_RESOURCE_GROUP)")
    parser.add_argument("--subscription", help="Azure subscription ID or name (env: AZURE_SUBSCRIPTION_ID)")
    parser.add_argument("--app-name", help="Azure web app name if the group has several (env: AZURE_WEBAPP_NAME)")
    parser.add_argument("--min-tls", choices=MINIMUMS, help="override App Service minimum TLS (env: PQC_MIN_TLS)")
    parser.add_argument("-o", "--output", choices=("text", "json"), default="text", help="stdout format (default: text)")
    parser.add_argument("--output-dir", help="keep raw probe files in a new directory (env: PQC_OUTPUT_DIR)")
    return parser


def setting(argument, env):
    if argument == "":
        raise InputError(f"Provide a nonempty value instead of overriding {env} with an empty argument.")
    return argument if argument is not None else os.environ.get(env) or None


def origin_and_host(url):
    message = "Provide an HTTPS origin on port 443, without a path, query, fragment or credentials."
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        if (parts.scheme == "https" and parts.path in ("", "/")
                and re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,252}", host)
                and parts.netloc.lower() in (host, f"{host}:443")
                and not any(char.isspace() or ord(char) < 32 or char in "?#" for char in url)):
            return f"https://{parts.netloc.lower()}", host
    except ValueError:
        pass
    raise InputError(message)


def require_tool(env, default):
    tool = os.environ.get(env) or default
    if not shutil.which(tool):
        raise InputError(f"Missing required tool: {tool}")
    return tool


def resolve_azure(args, minimum):
    az = require_tool("AZ", "az")
    subscription = setting(args.subscription, "AZURE_SUBSCRIPTION_ID")
    group = setting(args.resource_group, "AZURE_RESOURCE_GROUP")
    name = setting(args.app_name, "AZURE_WEBAPP_NAME")

    def read(*command, output="json"):
        try:
            response = subprocess.run(
                [az, *command, "--output", output, "--only-show-errors"], check=True, text=True,
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=45,
            ).stdout
            return json.loads(response) if output == "json" else response.strip()
        except (OSError, subprocess.SubprocessError, ValueError) as error:
            raise InputError(f"Azure read failed ({' '.join(command[:2])}). Check az login, subscription and read access.") from error

    account = ["--subscription", subscription] if subscription else []
    try:
        subscription = str(UUID(read("account", "show", *account, "--query", "id", output="tsv")))
    except ValueError as error:
        raise InputError("Azure did not return a valid subscription ID.") from error
    scope = ["--subscription", subscription]
    if group is None:
        groups = read("group", "list", *scope, "--tag", LAB_TAG, "--query", "[].name")
        if not isinstance(groups, list):
            raise InputError("Azure did not return a resource group list.")
        if len(groups) != 1:
            raise InputError(f"Found {len(groups)} groups tagged {LAB_TAG}. Specify --resource-group or --url.")
        group = groups[0]
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,89}", group) or group.endswith("."):
        raise InputError("Use a valid resource group name without a trailing dot.")
    scope += ["--resource-group", group]
    apps = read("webapp", "list", *scope, "--query", "[].{name:name,kind:kind,host:defaultHostName,state:state}")
    if not isinstance(apps, list):
        raise InputError("Azure did not return a web app list.")
    matches = []
    for app in apps:
        kinds = (app["kind"] or "").lower().split(",")
        if "app" in kinds and "functionapp" not in kinds and (name is None or app["name"].lower() == name.lower()):
            matches.append(app)
    if len(matches) != 1:
        raise InputError(f"Found {len(matches)} matching App Service web apps. Specify a valid --resource-group and --app-name.")
    app = matches[0]
    if app["state"] != "Running":
        raise InputError("The selected App Service is not running.")
    if not app["host"]:
        raise InputError("The selected App Service has no default hostname.")
    try:
        configured = read("webapp", "config", "show", *scope, "--name", app["name"], "--query", "minTlsVersion", output="tsv")
    except InputError:
        if minimum is None:
            raise
        configured = None
        print("Warning: could not read Azure minimum TLS; using the explicit minimum.", file=sys.stderr)
    if minimum is None and configured not in MINIMUMS:
        raise InputError("Azure minimum TLS is not 1.2 or 1.3. Specify --min-tls to declare the test condition.")
    if minimum is not None and configured and configured != minimum:
        print(f"Warning: using minimum TLS {minimum}, which differs from the Azure setting.", file=sys.stderr)
    return f"https://{app['host']}", {"resourceGroup": group, "appName": app["name"], "minTlsVersion": configured or None}


def create_directory(requested):
    try:
        path = Path(requested)
        path.mkdir(mode=0o700)
        return path.resolve()
    except OSError as error:
        raise InputError("Provide a new output directory with an existing writable parent.") from error


def run_probe(directory, name, command, *, timeout, env=None, extension="stdout"):
    with (directory / f"{name}.{extension}").open("w") as out, (directory / f"{name}.stderr").open("w") as err:
        try:
            return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=out, stderr=err, timeout=timeout, env=env).returncode
        except OSError:
            print("Unable to start client.", file=err)
            return 127
        except subprocess.TimeoutExpired:
            print("Client timed out.", file=err)
            return 124


def read_record(path, limit=65536):
    try:
        with path.open("rb") as stream:
            data = stream.read(limit + 1)
        parsed = json.loads(data) if len(data) <= limit else None
        return parsed if isinstance(parsed, dict) else {}
    except (OSError, ValueError):
        return {}


def run_curl(curl, directory, origin):
    rc = run_probe(directory, "curl", [
        curl, "-q", "--noproxy", "*", "--proto", "=https", "--silent", "--show-error",
        "--max-time", "20", "--max-filesize", "65536", "--header", "Accept: application/json",
        "--output", str(directory / "curl.json"), "--write-out", "%{http_code}\n%{content_type}\n",
        f"{origin}/api/inspect?scenario={SCENARIO}",
    ], timeout=25)
    metadata = (directory / "curl.stdout").read_text().splitlines()
    code = int(metadata[0]) if metadata and re.fullmatch(r"[1-5][0-9]{2}", metadata[0]) else None
    media_type = metadata[1].split(";")[0].strip().lower() if len(metadata) > 1 else ""
    body = read_record(directory / "curl.json")
    valid = (rc == 0 and code == 200 and media_type == "application/json" and body.get("schemaVersion") == 1
             and body.get("method") == "GET" and body.get("path") == "/api/inspect"
             and body.get("query") == {"scenario": [SCENARIO]} and body.get("tlsObservation") == "unavailable-at-worker")
    return {"outcome": "observed" if valid else "inconclusive", "httpStatus": code,
            "responseValidation": "valid" if valid else "not-received" if code is None else "invalid", "exitCode": rc}


def go_group(value, requested):
    tls, http = value.get("tls", {}), value.get("http", {})
    failure = value.get("failure") or {}
    outcome = "inconclusive"
    if value.get("mode") == "only" and value.get("requestedGroup", GROUPS[0]) == requested:
        if (tls.get("handshake") == "succeeded" and tls.get("version") == "TLS 1.3"
                and tls.get("group") == requested and tls.get("certificateValidation") == "passed"):
            outcome = "negotiated"
        elif (tls.get("handshake") == "failed" and tls.get("certificateValidation") == "not-observed"
              and http.get("requestState") == "not-sent" and failure.get("stage") == "tls"
              and failure.get("message") == "remote error: tls: protocol version not supported"):
            outcome = "peer-protocol-version"
    return {"outcome": outcome, "negotiatedGroup": tls.get("group"), "httpRequestState": http.get("requestState"),
            "httpStatus": http.get("status"), "responseValidation": http.get("responseValidation"), "failure": value.get("failure")}


def openssl_group(checks, requested):
    check = checks.get(f"PQ hybrid ({requested})", {})
    if check.get("result") == "PASS" and (requested != GROUPS[0] or checks.get("server certificate", {}).get("result") == "PASS"):
        return {"outcome": "negotiated", "negotiatedGroup": requested}
    if check.get("result") == "INFO" and check.get("alert") == "protocol_version":
        return {"outcome": "peer-protocol-version", "negotiatedGroup": None}
    return {"outcome": "inconclusive", "negotiatedGroup": None}


def observed_http(value, exit_code):
    tls, http = value.get("tls", {}), value.get("http", {})
    return (exit_code == 0 and value.get("ok") is True and tls.get("handshake") == "succeeded"
            and tls.get("version") == "TLS 1.3" and tls.get("certificateValidation") == "passed"
            and http.get("requestState") == "sent" and http.get("status") == 200 and http.get("responseValidation") == "valid")


def tls_policy_detail(summary, check):
    minimum = summary["declaredMinTLS"]
    configured = summary.get("azure", {}).get("minTlsVersion")
    override = configured is not None and configured != minimum
    if override:
        condition = f"test minimum TLS {minimum} overrides Azure minimum TLS {configured}"
    elif configured is not None:
        condition = f"Azure minimum TLS {configured}"
    else:
        source = "default" if summary["configurationSource"] == "default" else "declared"
        condition = f"{source} minimum TLS {minimum}"
    if not summary["tlsPolicyVerified"]:
        expected = "TLS 1.2 rejection" if minimum == "1.3" else "TLS 1.2 acceptance"
        detail = check.get("detail", "no OpenSSL result")
        if check.get("result") == "PASS":
            detail += "; no verified Go TLS 1.3 inspector response"
        return f"{condition}; expected {expected}; {detail}"
    observed = "TLS 1.2 rejected (peer protocol_version alert)" if minimum == "1.3" else "TLS 1.2 accepted"
    return f"{condition}; {observed}"


def describe_http(status, validation, state=None):
    if state == "not-sent":
        return "HTTP not sent"
    if status is None:
        return "HTTP response not observed"
    return f"HTTP {status} ({'inspector verified' if validation == 'valid' else 'inspector not verified'})"


def print_check(result, name, detail):
    print(f"  {result:<4}  {name:<40} {detail}")


def print_probe_results(summary, evidence, checks, policy_check):
    failed = set(summary["failedChecks"])
    policy_row = ("PASS" if summary["tlsPolicyVerified"] else "FAIL", "TLS 1.2 policy",
                  tls_policy_detail(summary, checks.get(policy_check, {})))
    alternatives = {f'PQ hybrid ({row["requestedGroup"]})': row["openssl"]["outcome"]
                    for row in summary["hybridGroups"][1:]}
    if "OpenSSL probe" in failed:
        print_check("FAIL", "OpenSSL probe", "did not complete; use --output-dir to retain diagnostics")
    for name, check in checks.items():
        if name == policy_check:
            print_check(*policy_row)
            continue
        label = f"OpenSSL {name}"
        detail = check["detail"]
        if check.get("observation") in ("accepted", "rejected"):
            detail = f'{check["observation"]}; {detail}'
        elif alternatives.get(name) == "negotiated":
            detail += "; certificate verified"
        elif alternatives.get(name) == "peer-protocol-version":
            detail += "; certificate not reached"
        print_check("FAIL" if label in failed else check["result"], label, detail)
    for group in GROUPS:
        name = f"PQ hybrid ({group})"
        if name not in checks:
            print_check("FAIL", f"OpenSSL {name}", "no OpenSSL result")
    for name in ("server certificate", "classical groups only (TLS 1.3)"):
        if name not in checks:
            print_check("SKIP", f"OpenSSL {name}", "no OpenSSL result")
    if policy_check not in checks:
        print_check(*policy_row)

    for row in summary["hybridGroups"]:
        group, go = row["requestedGroup"], row["go"]
        filename = "only" if group == GROUPS[0] else f"only-{group}"
        result = "PASS"
        if go["outcome"] == "negotiated":
            tls = f'TLS 1.3 / {go["negotiatedGroup"]}; certificate verified'
        elif go["outcome"] == "peer-protocol-version":
            result, tls = "INFO", "peer protocol_version alert; certificate not reached"
        else:
            tls = "connection or certificate not verified"
        http = describe_http(go["httpStatus"], go["responseValidation"], go["httpRequestState"])
        print_check("FAIL" if f"Go {filename}" in failed else result, f"Go only ({group})", f"{tls}; {http}")
    for row in summary["observations"]:
        mode = row["mode"]
        if mode == "only":
            continue
        tls, http = evidence[mode].get("tls", {}), evidence[mode].get("http", {})
        group = tls.get("group") or "group not observed"
        tls_result = (f'{tls["version"]} / {group}; certificate verified'
                      if tls.get("handshake") == "succeeded" and tls.get("certificateValidation") == "passed"
                      and tls.get("version")
                      else "TLS connection or certificate not verified")
        http_result = describe_http(http.get("status"), http.get("responseValidation"), http.get("requestState"))
        print_check("FAIL" if f"Go {mode}" in failed else "PASS", f"Go {mode}", f"{tls_result}; {http_result}")

    print("\n== HTTP observations (separate connection; TLS group not measured)")
    curl = summary["curl"]
    http = describe_http(curl["httpStatus"], curl["responseValidation"])
    print_check("FAIL" if "curl HTTP" in failed else "PASS", "curl /api/inspect", http)
    print()
    print_check("SKIP", "Cleanup", "not run (E2E is read-only)")


def collect(directory, origin, host, minimum, source, azure, go, openssl, curl, *, output_format):
    started = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    version_rc = run_probe(directory, "openssl-version", [openssl, "version"], timeout=10)
    version = (directory / "openssl-version.stdout").read_text().splitlines() if version_rc == 0 else []
    version = version[0] if version else "unavailable"
    if output_format == "text":
        print(f"UTC start: {started}\nOpenSSL version: {version}\n\n== {host}:443", flush=True)

    evidence, codes = {}, {}
    for mode, group in [(mode, None) for mode in MODES] + [("only", group) for group in GROUPS[1:]]:
        filename = f"only-{group}" if group else mode
        scenario = "tls13-does-not-require-pqc" if mode == "classical" else SCENARIO
        command = [
            go, "-C", str(ROOT / "clients/go"), "run", ".", "-url", f"{origin}/api/inspect?scenario={scenario}",
            "-mode", mode, "-scenario", scenario, "-declared-min-tls", minimum, "-marker", "pqc-demo",
            "-output", str(directory / f"{filename}.json"),
        ]
        if group:
            command += ["-group", group]
        codes[filename] = run_probe(directory, filename, command, timeout=90)
        evidence[filename] = read_record(directory / f"{filename}.json", limit=262144)
    probe_rc = run_probe(directory, "tls-probe", [
        "bash", str(ROOT / "scripts/verify-pqc.sh"), "--host", host, "--min-tls", minimum,
        "--compare-hybrid-groups", "--json",
    ], timeout=150, env={**os.environ, "OPENSSL": openssl}, extension="jsonl")
    checks = {item["check"]: item for item in read_record(directory / "tls-probe.jsonl").get("checks", [])}
    curl_result = run_curl(curl, directory, origin)

    observations = []
    for mode in MODES:
        value = evidence[mode]
        if not value:
            observations.append({"mode": mode, "outcome": "error", "reason": "No valid client evidence"})
        else:
            observations.append({"mode": mode, "outcome": "observed" if observed_http(value, codes[mode]) else "inconclusive",
                                 "group": value.get("tls", {}).get("group"), "failure": value.get("failure")})
    policy_check = "TLS 1.2 rejected" if minimum == "1.3" else "TLS 1.2 accepted"
    policy = (any(item["outcome"] == "observed" for item in observations)
              and checks.get(policy_check, {}).get("result") == "PASS")
    failed = {f'Go {row["mode"]}' for row in observations if row["outcome"] != "observed"}
    openssl_failed = {name for name, check in checks.items() if check.get("result") == "FAIL"}
    failed.update(f"OpenSSL {name}" for name in openssl_failed if name != policy_check)
    if probe_rc != 0 and not openssl_failed:
        failed.add("OpenSSL probe")
    if not policy:
        failed.add("minimum TLS policy")
    if curl_result["outcome"] != "observed":
        failed.add("curl HTTP")

    hybrid = []
    for group in GROUPS:
        filename = "only" if group == GROUPS[0] else f"only-{group}"
        client = go_group(evidence[filename], group)
        openssl_result = openssl_group(checks, group)
        hybrid.append({"requestedGroup": group, "openssl": openssl_result, "go": client})
        go_observed = client["outcome"] == "peer-protocol-version" or (
            client["outcome"] == "negotiated" and observed_http(evidence[filename], codes[filename]))
        if not go_observed:
            failed.add(f"Go {filename}")
        if openssl_result["outcome"] == "inconclusive":
            check = f"PQ hybrid ({group})"
            certificate_only = (group == GROUPS[0] and checks.get(check, {}).get("result") == "PASS"
                                and "server certificate" in openssl_failed)
            if not certificate_only:
                failed.add(f"OpenSSL {check}")
    classical = observations[2]
    refuted = classical["outcome"] == "observed" and classical["group"] in ("X25519", "CurveP256")
    missing = not all(evidence.values())
    complete = not failed
    summary = {
        "time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "startedAt": started,
        "opensslVersion": version,
        "targetOrigin": origin, "declaredMinTLS": minimum, "configurationSource": source,
        "status": "complete" if complete else "error" if missing else "inconclusive",
        "failedChecks": sorted(failed),
        "tlsPolicyVerified": policy, "classicalTLS13RefutesPQCRequirement": refuted,
        "observations": observations, "hybridGroups": hybrid, "opensslChecks": list(checks.values()),
        "curl": curl_result, "workerKeyExchange": "unobservable", "cleanup": "not-run",
    }
    if azure is not None:
        summary["azure"] = azure
    if output_format == "json":
        print(json.dumps(summary, indent=2))
    else:
        print_probe_results(summary, evidence, checks, policy_check)
        print()
        print("RESULT: PASS" if complete else f"RESULT: FAIL ({len(failed)})")
    return 2 if probe_rc == 2 else 0 if complete else 1


def main(args):
    azure_args = any(value is not None for value in (args.resource_group, args.subscription, args.app_name))
    if args.url is not None and azure_args:
        raise InputError("--url cannot be combined with Azure target arguments.")
    url = args.url if azure_args else setting(args.url, "PQC_URL")
    minimum = setting(args.min_tls, "PQC_MIN_TLS")
    if minimum is not None and minimum not in MINIMUMS:
        raise InputError("Minimum TLS must be 1.2 or 1.3.")
    output = setting(args.output_dir, "PQC_OUTPUT_DIR")
    if output is not None and (Path(output).exists() or Path(output).is_symlink()):
        raise InputError("Output directory must not already exist.")
    go = require_tool("GO", "go")
    openssl = require_tool("OPENSSL", "openssl")
    curl = require_tool("CURL", "curl")
    azure = None
    source = "user" if minimum is not None else "default"
    if url is None:
        url, azure = resolve_azure(args, minimum)
        if minimum is None:
            minimum, source = azure["minTlsVersion"], "azure"
    origin, host = origin_and_host(url)
    options = (origin, host, minimum or "1.3", source, azure, go, openssl, curl)
    if output is not None:
        return collect(create_directory(output), *options, output_format=args.output)
    try:
        scratch = tempfile.TemporaryDirectory(prefix="appservice-pqc-e2e-")
    except OSError as error:
        raise InputError("Unable to create a temporary probe directory.") from error
    with scratch as directory:
        return collect(Path(directory).resolve(), *options, output_format=args.output)


if __name__ == "__main__":
    args = argument_parser().parse_args()
    try:
        sys.exit(main(args))
    except InputError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        if args.output == "json":
            print(json.dumps({"status": "error", "error": str(error)}))
        else:
            print("RESULT: FAIL (1)")
        sys.exit(2)
