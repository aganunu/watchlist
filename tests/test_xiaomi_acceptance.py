import argparse
from pathlib import Path
import unittest
from unittest.mock import patch

from tools import check_xiaomi_embedded as acceptance


class UpgradePreflightTest(unittest.TestCase):
    def setUp(self):
        self.tool = argparse.Namespace(aapt="aapt", apksigner="apksigner", apk=Path("candidate.apk"))
        self.marker = f"package: name='{acceptance.APP}' versionCode='121001'"

    def simulate(self, signer_matches=True, current=112002):
        def adb(*args, **kwargs):
            if args[0] == "pull":
                Path(args[2]).write_bytes(b"fixture")
                return ""
            return f"    versionCode={current} minSdk=24"

        def output(tool, action, *args, **kwargs):
            if tool == "aapt":
                return self.marker
            digest = "a" if Path(args[-1]).name == "candidate.apk" or signer_matches else "b"
            return "Signer #1 certificate SHA-256 digest: " + digest * 64
        return adb, output

    def test_accepts_matching_newer_apk(self):
        adb, output = self.simulate()
        with patch.object(acceptance, "output", side_effect=output):
            self.assertEqual(acceptance.check_update(self.tool, adb, "package:/data/app/test/base.apk"),
                             (112002, 121001))

    def test_rejects_mismatched_certs_and_equal_version(self):
        for matches, version, reason in [(False,112002,"certificates"), (True,121001,"newer")]:
            adb, output = self.simulate(matches, version)
            with self.subTest(matches=matches, version=version), patch.object(acceptance, "output", side_effect=output):
                with self.assertRaisesRegex(ValueError, reason):
                    acceptance.check_update(self.tool, adb, "package:/data/app/test/base.apk")

    def test_instrumentation_matches_package_target_and_signer(self):
        self.tool.test_apk = Path("test.apk")

        def fake_sdk(tool, *args, **kwargs):
            if args[1] == "badging":
                return f"package: name='{acceptance.APP}.test' versionCode='1'"
            if args[1] == "xmltree":
                return f' A: android:targetPackage(0x01010021)="{acceptance.APP}"'
            self.fail("Unexpected SDK invocation")

        with patch.object(acceptance, "output", side_effect=fake_sdk):
            with patch.object(acceptance, "sha_signers", side_effect=[["a"], ["a"]]):
                acceptance.preflight_instrumentation(self.tool, lambda *args: "")
            with patch.object(acceptance, "sha_signers", side_effect=[["a"], ["b"]]):
                with self.assertRaisesRegex(ValueError, "certificate differs"):
                    acceptance.preflight_instrumentation(self.tool, lambda *args: "")
