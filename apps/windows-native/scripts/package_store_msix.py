"""Build a Microsoft Store MSIX from the audited Windows runtime."""

import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import quote
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from package_policy import sha256

FOUNDATION = "http://schemas.microsoft.com/appx/manifest/foundation/windows10"
UAP = "http://schemas.microsoft.com/appx/manifest/uap/windows10"
RESCAP = "http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
for prefix, uri in (("", FOUNDATION), ("uap", UAP), ("rescap", RESCAP)):
    ET.register_namespace(prefix, uri)

QA_IDENTITY = ("Flixify.Windows.PackageQA", "CN=Flixify Windows Package QA", "Flixify Package QA")
APP = "Flixify Pro.exe"


def make_manifest(name, publisher, publisher_display_name, version):
    if not re.fullmatch(r"[A-Za-z0-9.-]{3,50}", name):
        raise ValueError("Use the Package/Identity/Name from Partner Center.")
    if not publisher.startswith("CN=") or not 4 <= len(publisher) <= 8192:
        raise ValueError("Use the complete Package/Identity/Publisher from Partner Center.")
    if not publisher_display_name.strip() or len(publisher_display_name) > 256:
        raise ValueError("Use the PublisherDisplayName from Partner Center.")
    if not re.fullmatch(r"\d{1,5}\.\d{1,5}\.\d{1,5}", version):
        raise ValueError("Expected a three-part Windows app version.")
    if any(int(part) > 65535 for part in version.split(".")) or int(version.split(".")[0]) == 0:
        raise ValueError("Package version fields are outside the Windows range.")

    package = ET.Element(ET.QName(FOUNDATION, "Package"), IgnorableNamespaces="uap rescap")
    ET.SubElement(package, ET.QName(FOUNDATION, "Identity"), Name=name,
                  Publisher=publisher, Version=f"{version}.0", ProcessorArchitecture="x64")
    properties = ET.SubElement(package, ET.QName(FOUNDATION, "Properties"))
    ET.SubElement(properties, ET.QName(FOUNDATION, "DisplayName")).text = "Flixify Pro"
    ET.SubElement(properties, ET.QName(FOUNDATION, "PublisherDisplayName")).text = publisher_display_name
    ET.SubElement(properties, ET.QName(FOUNDATION, "Logo")).text = r"StoreAssets\StoreLogo.png"
    dependencies = ET.SubElement(package, ET.QName(FOUNDATION, "Dependencies"))
    ET.SubElement(dependencies, ET.QName(FOUNDATION, "TargetDeviceFamily"),
                  Name="Windows.Desktop", MinVersion="10.0.17763.0", MaxVersionTested="10.0.26100.0")
    resources = ET.SubElement(package, ET.QName(FOUNDATION, "Resources"))
    ET.SubElement(resources, ET.QName(FOUNDATION, "Resource"), Language="tr-tr")
    applications = ET.SubElement(package, ET.QName(FOUNDATION, "Applications"))
    application = ET.SubElement(applications, ET.QName(FOUNDATION, "Application"),
                                Id="Flixify", Executable=APP, EntryPoint="Windows.FullTrustApplication")
    ET.SubElement(application, ET.QName(UAP, "VisualElements"), DisplayName="Flixify Pro",
                  Description="Film, dizi ve canlı yayın oynatıcısı.",
                  BackgroundColor="transparent", Square150x150Logo=r"StoreAssets\Square150x150Logo.png",
                  Square44x44Logo=r"StoreAssets\Square44x44Logo.png")
    capabilities = ET.SubElement(package, ET.QName(FOUNDATION, "Capabilities"))
    ET.SubElement(capabilities, ET.QName(FOUNDATION, "Capability"), Name="internetClient")
    ET.SubElement(capabilities, ET.QName(RESCAP, "Capability"), Name="runFullTrust")
    ET.indent(package, space="  ")
    return ET.ElementTree(package)


def package_msix(packaged, assets, makeappx, output, identity):
    runtime = packaged / "portable"
    report = json.loads((packaged / "proof" / "privacy-report.json").read_text(encoding="utf-8"))
    version = json.loads((packaged / "proof" / "artifact-report.json").read_text(encoding="utf-8"))["version"]
    if report.get("passed") is not True or sha256(runtime / APP) != report.get("ownedSha256"):
        raise ValueError("The Windows package requires the audited runtime from package_windows.py.")
    manifest = make_manifest(*identity, version)
    if output.exists():
        raise ValueError("Store packaging requires a new output file.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="msix-", dir=output.parent) as scratch:
        stage = Path(scratch) / "package"
        shutil.copytree(runtime, stage)
        (stage / "licenses" / "TEST-DISTRIBUTION.txt").unlink(missing_ok=True)
        shutil.copytree(assets, stage / "StoreAssets")
        manifest.write(stage / "AppxManifest.xml", encoding="utf-8", xml_declaration=True)
        candidate = Path(scratch) / "validated.msix"
        subprocess.run([str(makeappx), "pack", "/d", str(stage), "/p", str(candidate)], check=True)
        with ZipFile(candidate) as package:
            saved = ET.fromstring(package.read("AppxManifest.xml")).find(f"{{{FOUNDATION}}}Identity")
            if saved.attrib != manifest.getroot().find(f"{{{FOUNDATION}}}Identity").attrib:
                raise ValueError("MSIX contents do not match the expected publisher, identity and version.")
            # MakeAppx stores MSIX payload names as escaped package-part URIs.
            if package.read(quote(APP)) != (runtime / APP).read_bytes() or "AppxSignature.p7x" in package.namelist():
                raise ValueError("MSIX must contain the audited executable and be ready for Store signing.")
        candidate.replace(output)
    print(f"{sha256(output)}  {output.name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packaged", type=Path, required=True)
    parser.add_argument("--assets", type=Path, required=True)
    parser.add_argument("--makeappx", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--qa", action="store_true")
    parser.add_argument("--name")
    parser.add_argument("--publisher")
    parser.add_argument("--publisher-display-name")
    args = parser.parse_args()
    values = (args.name, args.publisher, args.publisher_display_name)
    if args.qa:
        if any(values):
            parser.error("QA uses a separate, fixed package identity.")
        identity = QA_IDENTITY
    else:
        if not all(values) or values[0] == QA_IDENTITY[0] or values[1] == QA_IDENTITY[1]:
            parser.error("All three Partner Center identity values are required for a Store submission.")
        identity = values
    package_msix(args.packaged, args.assets, args.makeappx, args.output, identity)


if __name__ == "__main__":
    main()
