import json
import runpy
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

audit_module = runpy.run_path(str(Path(__file__).with_name("ci-nonjs-audit.py")))
audit = audit_module["audit"]


class AuditTests(unittest.TestCase):
    def test_known_unmaintained_is_not_a_clean_scan_or_blanket_ignore(self):
        package = {("crates.io", "chrono", "0.4.45")}
        response = {"results": [{"vulns": [{"id": "RUSTSEC-2026-0543"}, {"id": "CVE-TEST"}]}]}
        findings, warnings = audit(package, lambda _: response)
        self.assertEqual(len(findings), 1)
        self.assertIn("CVE-TEST", findings[0])
        self.assertEqual(len(warnings), 1)

    def test_incomplete_or_unavailable_scan_fails(self):
        package = {("Maven", "example:public", "1.0.0")}
        with self.assertRaises(ValueError):
            audit(package, lambda _: {"results": []})
        with self.assertRaises(ValueError):
            audit(package, lambda _: {"results": [{"next_page_token": "more"}]})
        with self.assertRaises(ValueError):
            audit(package, lambda _: {"results": [{"error": "unavailable"}]})
        def unavailable(_):
            raise ConnectionError()
        with self.assertRaises(ConnectionError):
            audit(package, unavailable)
        with self.assertRaises(ValueError):
            audit(set(), lambda _: {})

    def test_cli_fails_on_vulnerability_and_unavailable_scan(self):
        main = audit_module["main"]
        with patch("sys.argv", ["audit", "python"]):
            with patch.dict(main.__globals__, {"python_packages": lambda: {("PyPI", "example", "1")},
                                              "audit": lambda _: (["vulnerable"], [])}):
                self.assertEqual(main(), 1)
            def unavailable(_):
                raise ConnectionError()
            with patch.dict(main.__globals__, {"python_packages": lambda: {("PyPI", "example", "1")},
                                              "audit": unavailable}):
                self.assertEqual(main(), 2)

    def test_query_only_contains_public_coordinates(self):
        captured = []
        def query(rows):
            captured.extend(rows)
            return {"results": [{}]}
        self.assertEqual(audit({("PyPI", "example", "1.2.3")}, query), ([], []))
        self.assertEqual(captured, [{"package": {"ecosystem": "PyPI", "name": "example"}, "version": "1.2.3"}])

    def test_pub_graph_and_lock_are_complete_and_public(self):
        with tempfile.TemporaryDirectory() as directory:
            graph_path = Path(directory) / "deps.json"
            lock_path = Path(directory) / "pubspec.lock"
            graph = {"root": "lingva_flutter", "packages": [
                {"name": "lingva_flutter", "version": "1.0.0", "source": "root", "kind": "root", "dependencies": ["async", "flutter"]},
                {"name": "async", "version": "2.13.1", "source": "hosted", "kind": "transitive", "dependencies": []},
                {"name": "flutter", "version": "0.0.0", "source": "sdk", "kind": "direct", "dependencies": []},
            ]}
            locked = {"packages": {
                "async": {"version": "2.13.1", "source": "hosted", "description": {"name": "async", "url": "https://pub.dev"}},
                "flutter": {"version": "0.0.0", "source": "sdk", "description": "flutter"},
            }}
            graph_path.write_text(json.dumps(graph))
            # JSON is a YAML subset; test actual safe_load call on this fixture.
            lock_path.write_text(json.dumps(locked))
            scan = audit_module["pub_packages"]
            self.assertEqual(scan(graph_path, lock_path), {("Pub", "async", "2.13.1")})
            locked["packages"]["async"]["description"]["url"] = "https://private.example"
            lock_path.write_text(json.dumps(locked))
            with self.assertRaises(ValueError):
                scan(graph_path, lock_path)
            del locked["packages"]["async"]
            lock_path.write_text(json.dumps(locked))
            with self.assertRaises(ValueError):
                scan(graph_path, lock_path)

    def test_gradle_substitution_and_resolution_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "graph.txt"
            path.write_text("+--- a:b:1.0 -> 2.0 (*)\n\\--- c:d -> 3.0\n")
            self.assertEqual(audit_module["maven_packages"]([path]), {("Maven", "a:b", "2.0"), ("Maven", "c:d", "3.0")})
            path.write_text("+--- a:b:1.0 FAILED\n")
            with self.assertRaises(ValueError):
                audit_module["maven_packages"]([path])


if __name__ == "__main__":
    unittest.main()
