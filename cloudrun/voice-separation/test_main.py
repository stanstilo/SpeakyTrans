import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from main import verify_worker_token


class WorkerTokenTests(unittest.TestCase):
    def test_accepts_matching_worker_token(self) -> None:
        with patch.dict(os.environ, {"VOICE_SEPARATION_SERVICE_TOKEN": "secret-token"}):
            verify_worker_token("Bearer secret-token")

    def test_rejects_missing_worker_token(self) -> None:
        with patch.dict(os.environ, {"VOICE_SEPARATION_SERVICE_TOKEN": "secret-token"}):
            with self.assertRaises(HTTPException) as raised:
                verify_worker_token(None)
        self.assertEqual(raised.exception.status_code, 401)

    def test_requires_bearer_scheme(self) -> None:
        with patch.dict(os.environ, {"VOICE_SEPARATION_SERVICE_TOKEN": "secret-token"}):
            with self.assertRaises(HTTPException) as raised:
                verify_worker_token("secret-token")
        self.assertEqual(raised.exception.status_code, 401)

    def test_rejects_unconfigured_service_token(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(HTTPException) as raised:
                verify_worker_token("Bearer secret-token")
        self.assertEqual(raised.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main()
