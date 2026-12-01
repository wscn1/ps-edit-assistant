"""Build a local CCX test package from plugin/ and record its SHA-256."""

from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent
PLUGIN = ROOT / "plugin"
manifest = json.loads((PLUGIN / "manifest.json").read_text(encoding="utf-8"))
version = manifest["version"]
package = ROOT / "dist" / f"PS-Edit-Assistant-{version}.ccx"
package.parent.mkdir(exist_ok=True)

with ZipFile(package, "w", ZIP_DEFLATED, compresslevel=9) as archive:
    for path in sorted(PLUGIN.rglob("*")):
        if path.is_file() and not any(part.startswith(".") for part in path.relative_to(PLUGIN).parts):
            archive.write(path, path.relative_to(PLUGIN).as_posix())

digest = sha256(package.read_bytes()).hexdigest()
checksums = ROOT / "dist" / "SHA256SUMS"
lines = checksums.read_text(encoding="utf-8").splitlines() if checksums.exists() else []
lines = [line for line in lines if not line.endswith("  " + package.name)]
lines.append(f"{digest}  {package.name}")
checksums.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"{package}\nSHA-256 {digest}")
