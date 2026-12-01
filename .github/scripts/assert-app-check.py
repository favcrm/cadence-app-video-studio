#!/usr/bin/env python3
r"""Accept a native app-inspect report only for the expected hosted-only gaps.

In native Cadence v0.6.0, `video-studio` triggers only:
1. `native_compatibility` refusing hosted-only `app-storage: [1]`, and
2. `screens/video-studio` refusing `unknown variant \`brands.list\`` (the
   shared host brand-kit read verb served by agenticos-v2).

Every other content, skill, workflow, or manifest refusal fails the check.

Usage: assert-app-check.py [report.json]
"""
import json
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "/tmp/app-check.json"
try:
    report = json.load(open(path, encoding="utf-8"))
except (OSError, ValueError) as error:
    print(f"app inspect report is unreadable: {error}", file=sys.stderr)
    sys.exit(1)
if not isinstance(report, dict):
    print("app inspect report is not an object", file=sys.stderr)
    sys.exit(1)
if report.get("ok") is True:
    print("app inspect passed")
    sys.exit(0)

compat = report.get("native_compatibility") or {}
checks = compat.get("checks") or []
bad = {check.get("contract") for check in checks if not check.get("ok")}
refusal = ((report.get("refusal") or {}).get("message")) or ""
digest = report.get("digest")
files = report.get("files")
if (
    bad == {"app-storage"}
    and "unknown variant `brands.list`" in refusal
    and ";" not in refusal
    and isinstance(digest, str)
    and digest.startswith("sha256:")
    and isinstance(files, list)
    and files
):
    print("only hosted-only app-storage and brands.list refusals present; metadata digest/inventory verified")
    sys.exit(0)
print("app inspect refused for an unaccepted reason: " + (refusal or repr(report)), file=sys.stderr)
sys.exit(1)
