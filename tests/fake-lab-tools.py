#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
import zipfile

args = sys.argv[1:]
tool = Path(sys.argv[0]).name
if tool == "az":
    source = args[args.index("--src-path") + 1]
    with zipfile.ZipFile(source) as archive:
        record = {"files": sorted(archive.namelist()), "archive": source}
    record["group"] = args[args.index("--resource-group") + 1]
    record["app"] = args[args.index("--name") + 1]
    Path(os.environ["FAKE_AZ_RECORD"]).write_text(json.dumps(record))
    sys.exit(0)

if tool == "curl":
    fixture = json.loads((Path(os.environ["FIXTURE_DIR"]) / "synthetic-hybrid.json").read_text())
    body = fixture["http"]["inspection"]
    if os.environ.get("FAKE_CURL_RESPONSE") == "wrong-body":
        body = {"ok": True}
    assert args[-1].endswith("/api/inspect?scenario=compatible-client")
    Path(args[args.index("--output") + 1]).write_text(json.dumps(body))
    print("200\napplication/json; charset=utf-8")
    sys.exit(0)

if "-C" in args:
    os.chdir(args[args.index("-C") + 1])
options = dict(zip(args[args.index("-url")::2], args[args.index("-url") + 1::2]))
mode = options["-mode"]
group = options.get("-group")
alternative = group in ("SecP256r1MLKEM768", "SecP384r1MLKEM1024")
accept_alternatives = os.environ.get("FAKE_ALTERNATIVES") == "accepted"
variant = os.environ.get("FAKE_PROBE", "")
if variant == "tool-error":
    sys.exit(2)
if (alternative and not accept_alternatives) or (variant == "only-unavailable" and mode == "only"):
    fixture = "failure"
else:
    fixture = "classical" if mode == "classical" else "hybrid"
value = json.loads((Path(os.environ["FIXTURE_DIR"]) / f"synthetic-{fixture}.json").read_text())
value.update(url=options["-url"], mode=mode, scenarioId=options["-scenario"])
value["declaredConfig"]["minTlsVersion"] = options["-declared-min-tls"]
if alternative:
    value["requestedGroup"] = group
    if accept_alternatives and fixture != "failure":
        value["group"] = value["tls"]["group"] = group
    elif variant != "alternative-timeout" or group != "SecP256r1MLKEM768":
        message = "remote error: tls: protocol version not supported"
        value.update(error=message, failure={"stage": "tls", "message": message})
        value["tls"]["handshake"] = "failed"
if fixture != "failure":
    value["http"]["inspection"]["query"] = {"scenario": [options["-scenario"]]}
if variant == "bad-body":
    value["http"]["responseValidation"] = "invalid"
    value["http"].pop("inspection", None)
text = json.dumps(value) + "\n"
Path(options["-output"]).write_text(text)
sys.stdout.write(text)
sys.exit(0 if value["ok"] else 1)
