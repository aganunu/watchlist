import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verify_update import apk_identity, validate_update, validate_public_signer


class UpdatePolicy(unittest.TestCase):
    def test_only_expected_package_and_verified_signer(self):
        prefix = "package: name='io.github.aganunu.watchlistnative.staging' versionCode='29001' versionName='29-test'"
        certificate = "Signer #1 certificate SHA-256 digest: " + "1" * 64
        self.assertEqual(apk_identity(prefix, certificate), (29001, "29-test", "1" * 64))
        for output, cert in [(prefix.replace(".staging", ""), certificate), (prefix, ""), (prefix, certificate + "\n" + certificate)]:
            with self.assertRaises(ValueError):
                apk_identity(output, cert)

    def test_reject_downgrade_same_version_and_signer_change(self):
        installed = (28003, "old", "1" * 64)
        for version, signer in [(27000, "1"), (28003, "1"), (29001, "2")]:
            with self.assertRaises(ValueError):
                validate_update(installed, (version, "candidate", signer * 64))
        validate_update(installed, (29001, "candidate", "1" * 64))


    def test_public_channel_requires_approved_non_debug_certificate(self):
        digest = "a" * 64
        identity = (32001, "Beta 32", digest)
        validate_public_signer(identity, "Signer #1 certificate DN: CN=Watchlist Release", digest)
        for report, approved in [
            ("Signer #1 certificate DN: C=US, O=Android, CN=Android Debug", digest),
            ("Signer #1 certificate DN: CN=Watchlist Release", "b" * 64),
            ("", digest),
        ]:
            with self.assertRaises(ValueError):
                validate_public_signer(identity, report, approved)
