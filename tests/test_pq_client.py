"""pq_client.py の判定ロジックのテスト (ネットワーク不要)。"""
import sys, pathlib, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "clients" / "python"))
import pq_client as c


class EvaluateTest(unittest.TestCase):
    def test_hybrid_ok(self):
        self.assertIsNone(c.evaluate("only", "TLSv1.3", "X25519MLKEM768"))

    def test_group_name_case_insensitive(self):
        self.assertIsNone(c.evaluate("only", "TLSv1.3", "x25519mlkem768"))

    def test_classical_rejected_in_only_mode(self):
        self.assertIn("X25519MLKEM768", c.evaluate("only", "TLSv1.3", "x25519"))

    def test_classical_allowed_in_preferred_mode(self):
        self.assertIsNone(c.evaluate("preferred", "TLSv1.3", "x25519"))

    def test_tls12_rejected(self):
        self.assertIsNotNone(c.evaluate("preferred", "TLSv1.2", "secp256r1"))

    def test_none_group_rejected(self):
        self.assertIsNotNone(c.evaluate("only", "TLSv1.3", None))


class RuntimeTest(unittest.TestCase):
    def test_runtime_check_matches_capabilities(self):
        problem = c.check_runtime()
        capable = hasattr(c.ssl.SSLContext, "set_groups") and c.ssl.OPENSSL_VERSION_INFO >= (3, 5)
        self.assertEqual(problem is None, capable)

    def test_old_runtime_exits_2(self):
        if c.check_runtime() is None:
            self.skipTest("this runtime supports hybrid groups")
        self.assertEqual(c.main(["https://example.invalid/"]), 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
