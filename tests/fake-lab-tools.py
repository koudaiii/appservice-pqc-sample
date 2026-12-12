#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
import zipfile

args = sys.argv[1:]
if Path(sys.argv[0]).name == "az":
    source = args[args.index("--src-path") + 1]
    with zipfile.ZipFile(source) as archive:
        record = {"files": sorted(archive.namelist()), "archive": source}
    record["group"] = args[args.index("--resource-group") + 1]
    record["app"] = args[args.index("--name") + 1]
    Path(os.environ["FAKE_AZ_RECORD"]).write_text(json.dumps(record))
    sys.exit(0)

if "-C" in args:
    os.chdir(args[args.index("-C") + 1])
options = dict(zip(args[args.index("-url")::2], args[args.index("-url") + 1::2]))
mode = options["-mode"]
variant = os.environ.get("FAKE_PROBE", "")
if variant == "tool-error":
    sys.exit(2)
fixture = "failure" if variant == "only-unavailable" and mode == "only" else "classical" if mode == "classical" else "hybrid"
value = json.loads((Path(os.environ["FIXTURE_DIR"]) / f"synthetic-{fixture}.json").read_text())
value.update(url=options["-url"], mode=mode, scenarioId=options["-scenario"])
value["declaredConfig"]["minTlsVersion"] = options["-declared-min-tls"]
if fixture != "failure":
    value["http"]["inspection"]["query"] = {"scenario": [options["-scenario"]]}
if variant == "bad-body":
    value["http"]["responseValidation"] = "invalid"
    value["http"].pop("inspection", None)
text = json.dumps(value) + "\n"
Path(options["-output"]).write_text(text)
sys.stdout.write(text)
sys.exit(0 if value["ok"] else 1)
