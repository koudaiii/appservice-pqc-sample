#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
import zipfile

args = sys.argv[1:]
record = {"args": args}
if args[:2] == ["webapp", "deploy"]:
    with zipfile.ZipFile(args[args.index("--src-path") + 1]) as archive:
        record["files"] = sorted(archive.namelist())
with open(os.environ["SCRIPT_AZ_LOG"], "a") as log:
    log.write(json.dumps(record) + "\n")
operation = " ".join(args[:2])
if operation == os.environ.get("SCRIPT_AZ_FAIL"):
    sys.exit(7)
subscription = "11111111-1111-4111-8111-111111111111"
group = "rg-script-test"
deleted = Path(os.environ["SCRIPT_AZ_LOG"]).with_suffix(".deleted")
if operation == "account show":
    print(subscription)
elif operation == "group list":
    assert args[args.index("--tag") + 1] == "managed-by=appservice-pqc-sample"
    groups = {"none": [], "multiple": [group, "rg-other-lab"]}
    print(json.dumps(groups.get(os.environ.get("SCRIPT_AZ_E2E_GROUPS"), [group])))
elif operation == "webapp list":
    host = os.environ.get("SCRIPT_AZ_E2E_HOST", "pq.azurewebsites.net")
    apps = [{"name": "demo-app", "kind": "app,linux", "host": host, "state": "Running"},
            {"name": "functions", "kind": "functionapp,linux", "host": "functions.azurewebsites.net", "state": "Running"}]
    if os.environ.get("SCRIPT_AZ_E2E_APPS") == "multiple":
        apps.append({"name": "other-app", "kind": "app", "host": "legacy.azurewebsites.net", "state": "Running"})
    print(json.dumps(apps))
elif args[:3] == ["webapp", "config", "show"]:
    assert args[args.index("--query") + 1] == "minTlsVersion"
    print(os.environ.get("SCRIPT_AZ_E2E_MIN", "1.3"))
elif operation == "group exists":
    if deleted.exists():
        print(os.environ.get("SCRIPT_AZ_AFTER_DELETE", "false"))
    else:
        print("false" if os.environ.get("SCRIPT_AZ_GROUP") == "new" else "true")
elif operation == "group create":
    Path(os.environ["SCRIPT_AZ_CREATED"]).touch()
elif operation == "group show":
    owned = os.environ.get("SCRIPT_AZ_GROUP", "owned") == "owned"
    owned = owned or Path(os.environ["SCRIPT_AZ_CREATED"]).exists()
    value = {
        "id": f"/subscriptions/{subscription}/resourceGroups/{group}",
        "name": group,
        "location": "japanwest",
        "tags": {"managed-by": "appservice-pqc-sample"} if owned else {},
        "properties": {"provisioningState": "Succeeded"},
    }
    if os.environ.get("SCRIPT_AZ_WRONG_TARGET"):
        value["id"] = "/subscriptions/22222222-2222-4222-8222-222222222222/resourceGroups/other"
    print(json.dumps(value))
elif args[:3] == ["deployment", "group", "create"]:
    if os.environ.get("SCRIPT_AZ_BAD_OUTPUT"):
        print("{}")
    else:
        print(json.dumps({
            "appName": {"type": "String", "value": "demo-app"},
            "appHostName": {"type": "String", "value": "demo-app.azurewebsites.net"},
            "scmHostName": {"type": "String", "value": "demo-app.scm.azurewebsites.net"},
            "verifyCommand": {"type": "String", "value": "unused"},
        }))
elif operation == "resource list":
    print("Name: demo-app; Type: Microsoft.Web/sites")
elif operation == "group delete":
    deleted.touch()
elif operation != "webapp deploy":
    sys.exit(f"Unexpected fake Azure command: {args}")
