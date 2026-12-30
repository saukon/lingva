#!/usr/bin/env python3
"""Fail closed on known OSV vulnerabilities in resolved public SDK dependencies."""
import argparse
import importlib.metadata
import json
from pathlib import Path
import re
import sys
import tomllib
import urllib.request

API = "https://api.osv.dev/v1/querybatch"
# These two RustSec entries explicitly report unmaintained packages, not an
# identified security defect. Any other advisory, including on these crates, fails.
MAINTENANCE = {
    ("crates.io", "chrono", "RUSTSEC-2026-0543"),
    ("crates.io", "unsafe-libyaml", "RUSTSEC-2024-0449"),
}
OWN_PYTHON = {"lingva-sdk", "lingva-cli"}
MAVEN_LINE = re.compile(
    r"^[| +\\]*---\s+([\w.-]+:[\w.-]+)(?::([\w.+-]+))?"
    r"(?:\s+->\s+([\w.+-]+))?(?:\s+\([^)]*\))*\s*$"
)


def cargo_packages(path):
    packages = set()
    for package in tomllib.loads(Path(path).read_text())["package"]:
        if "source" not in package:  # workspace package
            continue
        if package["source"] != "registry+https://github.com/rust-lang/crates.io-index":
            raise ValueError("Unsupported Cargo source; refusing to transmit its metadata")
        packages.add(("crates.io", package["name"], package["version"]))
    return packages


def python_packages():
    packages = set()
    for dist in importlib.metadata.distributions():
        name = dist.metadata["Name"].lower().replace("_", "-")
        if name in OWN_PYTHON:
            continue
        if dist.read_text("direct_url.json"):
            raise ValueError("Non-registry Python dependency; refusing to transmit its metadata")
        packages.add(("PyPI", name, dist.version))
    return packages


def maven_packages(paths):
    packages = set()
    for path in paths:
        text = Path(path).read_text()
        if "FAILED" in text or "(n)" in text:
            raise ValueError("Gradle dependency graph contains unresolved dependencies")
        for line in text.splitlines():
            if not re.match(r"^[| +\\]*---\s+", line):
                continue
            match = MAVEN_LINE.fullmatch(line)
            if not match or not (match[2] or match[3]):
                raise ValueError("Unrecognized Maven dependency graph entry")
            name, version = match[1], match[3] or match[2]
            if name.startswith("dev.lingva:"):
                raise ValueError("Private Maven dependency; refusing to transmit its metadata")
            packages.add(("Maven", name, version))
    return packages


def pub_packages(graph_path, lock_path):
    # PyYAML is installed only in the isolated Flutter CI audit environment.
    import yaml
    graph = json.loads(Path(graph_path).read_text())
    lock = yaml.safe_load(Path(lock_path).read_text())["packages"]
    nodes = graph["packages"]
    by_name = {node["name"]: node for node in nodes}
    root = graph["root"]
    if (root != "lingva_flutter" or len(by_name) != len(nodes)
            or by_name[root]["source"] != "root" or by_name[root]["kind"] != "root"
            or set(by_name) - {root} != set(lock)):
        raise ValueError("Incomplete or inconsistent Pub graph/lock inventory")
    packages = set()
    sdk_packages = 0
    for name, node in by_name.items():
        if not set(node["dependencies"]) <= set(by_name):
            raise ValueError("Pub graph references an unresolved dependency")
        if name == root:
            continue
        entry = lock[name]
        if node["source"] != entry["source"] or node["version"] != entry["version"]:
            raise ValueError("Pub graph and lock disagree on dependency source/version")
        if entry["source"] == "sdk" and entry["description"] in {"flutter", "dart"}:
            sdk_packages += 1
            continue
        if (entry["source"] != "hosted" or entry["description"]["url"] != "https://pub.dev"
                or entry["description"]["name"] != name):
            raise ValueError("Non-public Pub source; refusing to transmit its metadata")
        packages.add(("Pub", name, node["version"]))
    print(f"Pub graph: {len(packages)} hosted versions; {sdk_packages} SDK packages excluded from Pub advisories")
    return packages


def fetch(queries):
    # Send only ecosystem, public package name and resolved version.
    request = urllib.request.Request(
        API,
        data=json.dumps({"queries": queries}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def audit(packages, request=fetch):
    if not packages:
        raise ValueError("Refusing to report an empty dependency inventory")
    findings, warnings = [], []
    keys = sorted(packages)
    for start in range(0, len(keys), 100):
        batch = keys[start:start + 100]
        queries = [{"package": {"ecosystem": e, "name": n}, "version": v}
                   for e, n, v in batch]
        results = request(queries)["results"]
        if len(results) != len(batch):
            raise ValueError("Incomplete OSV response")
        for (ecosystem, name, version), result in zip(batch, results):
            if not isinstance(result, dict) or set(result) - {"vulns", "next_page_token", "nextPageToken"}:
                raise ValueError("Unexpected OSV result; scan is incomplete")
            if result.get("next_page_token") or result.get("nextPageToken"):
                raise ValueError("Paginated OSV response; scan is incomplete")
            for vuln in result.get("vulns", []):
                advisory = vuln["id"]
                item = f"{ecosystem} {name}@{version}: {advisory}"
                (warnings if (ecosystem, name, advisory) in MAINTENANCE else findings).append(item)
    return findings, warnings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ecosystem", choices=["cargo", "python", "maven", "pub"])
    parser.add_argument("paths", nargs="*")
    args = parser.parse_args()
    try:
        if args.ecosystem == "cargo" and len(args.paths) == 1:
            packages = cargo_packages(args.paths[0])
        elif args.ecosystem == "python" and not args.paths:
            packages = python_packages()
        elif args.ecosystem == "maven" and args.paths:
            packages = maven_packages(args.paths)
        elif args.ecosystem == "pub" and len(args.paths) == 2:
            packages = pub_packages(*args.paths)
        else:
            raise ValueError("Expected Cargo lock, no Python paths, Maven graphs, or Pub graph and lock")
        findings, warnings = audit(packages)
    except Exception as exc:
        print(f"SDK dependency audit unavailable: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    for item in warnings:
        print(f"UNMAINTAINED (not a vulnerability): {item}")
    for item in findings:
        print(f"VULNERABLE: {item}")
    print(f"Audited {len(packages)} resolved versions: {len(findings)} vulnerabilities, "
          f"{len(warnings)} maintenance notices")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
