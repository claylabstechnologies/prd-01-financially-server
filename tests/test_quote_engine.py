import json
import subprocess
import sys
import unittest
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve().parent.parent / "python" / "quote_engine.py"


class TestQuoteEngineContract(unittest.TestCase):
    def test_valid_requirement_returns_json(self):
        self.assertTrue(SCRIPT_PATH.exists(), f"Missing script: {SCRIPT_PATH}")
        payload = {
            "clientName": "Test Agency",
            "requirement": "Need an e-commerce website with admin panel and Razorpay checkout",
            "minAmount": 25000,
            "rateCard": {},
            "techStackPreferences": {},
        }
        proc = subprocess.run(
            [sys.executable, str(SCRIPT_PATH)],
            input=json.dumps(payload),
            text=True,
            capture_output=True,
            timeout=15,
        )
        self.assertEqual(proc.returncode, 0, f"stderr: {proc.stderr}")
        parsed = json.loads(proc.stdout)
        self.assertIsInstance(parsed, dict)
        self.assertTrue(len(parsed) > 0, "Expected non-empty JSON output")


if __name__ == "__main__":
    unittest.main()