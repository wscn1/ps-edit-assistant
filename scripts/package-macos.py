"""Bundle the current CCX and both macOS installers for the release page."""

from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
version = json.loads((ROOT / "plugin/manifest.json").read_text(encoding="utf-8"))["version"]
ccx_name = f"PS-Edit-Assistant-{version}.ccx"
ccx = ROOT / "dist" / ccx_name
digest = sha256(ccx.read_bytes()).hexdigest()
checksums = (ROOT / "dist/SHA256SUMS").read_text(encoding="utf-8")
if f"{digest}  {ccx_name}" not in checksums.splitlines():
    raise SystemExit("CCX does not match dist/SHA256SUMS")

bundle = ROOT / "dist" / f"PS-Edit-Assistant-macos-directory-install-{version}.zip"
with ZipFile(bundle, "w", ZIP_DEFLATED, compresslevel=9) as archive:
    for name in (
        "plugin/manifest.json",
        "scripts/install-macos.sh",
        "scripts/install-macos-manual.sh",
        "INSTALL.md",
    ):
        archive.write(ROOT / name, name)
    archive.write(ccx, f"dist/{ccx_name}")
    archive.writestr("dist/SHA256SUMS", f"{digest}  {ccx_name}\n")

with ZipFile(bundle) as archive:
    if archive.testzip() is not None:
        raise SystemExit("macOS bundle ZIP failed integrity check")
print(f"{bundle}\nSHA-256 {sha256(bundle.read_bytes()).hexdigest()}")
