import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from package_store_msix import FOUNDATION, QA_IDENTITY, RESCAP, UAP, make_manifest, package_msix


class StoreManifestTests(unittest.TestCase):
    def test_serialized_manifest_keeps_partner_identity_and_desktop_entry(self):
        manifest = make_manifest("00000Celebix.FlixifyPro", "CN=1273384A-6B17-4AD1-92B2-4C93E54EA044",
                                 "Celebix & Yazılım", "1.0.4")
        package = ET.fromstring(ET.tostring(manifest.getroot(), encoding="utf-8"))
        ns = {"appx": FOUNDATION, "uap": UAP, "rescap": RESCAP}
        identity = package.find("appx:Identity", ns)
        self.assertEqual(identity.attrib, {
            "Name": "00000Celebix.FlixifyPro", "Publisher": "CN=1273384A-6B17-4AD1-92B2-4C93E54EA044",
            "Version": "1.0.4.0", "ProcessorArchitecture": "x64",
        })
        self.assertEqual(package.findtext("appx:Properties/appx:PublisherDisplayName", namespaces=ns),
                         "Celebix & Yazılım")
        app = package.find("appx:Applications/appx:Application", ns)
        self.assertEqual(app.get("Executable"), "Flixify Pro.exe")
        self.assertEqual(app.get("EntryPoint"), "Windows.FullTrustApplication")
        self.assertEqual(package.find("appx:Capabilities/rescap:Capability", ns).get("Name"), "runFullTrust")

    def test_rejects_wrong_identity_and_store_version(self):
        for name, publisher, version in [("Bad name", "CN=Publisher", "1.0.4"),
                                         ("Flixify.Windows", "", "1.0.4"),
                                         ("Flixify.Windows", "CN=Publisher", "1.0.4.9"),
                                         ("Flixify.Windows", "CN=Publisher", "1.0.65536")]:
            with self.subTest(name=name, publisher=publisher, version=version):
                with self.assertRaises(ValueError):
                    make_manifest(name, publisher, "Flixify", version)

    def test_validates_windows_sdk_payload_part_uri(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            runtime, proof, assets = root / "portable", root / "proof", root / "assets"
            for path in (runtime, proof, assets):
                path.mkdir()
            executable = b"audited Windows executable"
            (runtime / "Flixify Pro.exe").write_bytes(executable)
            (proof / "privacy-report.json").write_text(json.dumps({
                "passed": True, "ownedSha256": hashlib.sha256(executable).hexdigest(),
            }), encoding="utf-8")
            (proof / "artifact-report.json").write_text('{"version": "1.0.4"}', encoding="utf-8")

            def make_package(command, *, check):
                stage = Path(command[3])
                with ZipFile(command[5], "w") as msix:
                    msix.write(stage / "AppxManifest.xml", "AppxManifest.xml")
                    msix.write(stage / "Flixify Pro.exe", "Flixify%20Pro.exe")

            result = root / "Flixify.msix"
            with patch("package_store_msix.subprocess.run", side_effect=make_package):
                package_msix(root, assets, Path("MakeAppx.exe"), result, QA_IDENTITY)
            self.assertTrue(result.is_file())
