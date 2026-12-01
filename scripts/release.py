"""Publica el APK en GitHub Releases.

Uso:  python scripts/release.py 1.0 "Notas de la versión"

Usa la credencial de GitHub que git ya tiene guardada en este equipo (no la imprime).
El APK se sube como MisTurnos.apk, así el enlace fijo
https://github.com/sebs101395/Turnos/releases/latest/download/MisTurnos.apk
siempre descarga la versión más reciente.
"""
import json
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

OWNER, REPO = "sebs101395", "Turnos"
ROOT = Path(__file__).resolve().parent.parent
APK = ROOT / "android/app/build/outputs/apk/release/app-release.apk"


def token():
    out = subprocess.run(
        ["git", "credential", "fill"],
        input="protocol=https\nhost=github.com\n\n",
        capture_output=True, text=True, check=True,
    ).stdout
    fields = dict(line.split("=", 1) for line in out.splitlines() if "=" in line)
    return fields["password"]


def api(method, url, tok, body=None, data=None, ctype="application/json"):
    req = urllib.request.Request(url, method=method, data=data if data is not None else (json.dumps(body).encode() if body else None))
    req.add_header("Authorization", f"Bearer {tok}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "mis-turnos-release")
    req.add_header("Content-Type", ctype)
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"Error {e.code} de GitHub: {e.read().decode()[:400]}")


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    version = sys.argv[1]
    notes = sys.argv[2] if len(sys.argv) > 2 else ""
    if not APK.exists():
        sys.exit(f"No existe {APK}. Compila primero con: bash scripts/apk.sh")
    tok = token()
    rel = api("POST", f"https://api.github.com/repos/{OWNER}/{REPO}/releases", tok, {
        "tag_name": f"v{version}",
        "target_commitish": "main",
        "name": f"Mis Turnos {version}",
        "body": notes,
    })
    upload = rel["upload_url"].split("{")[0] + "?name=MisTurnos.apk"
    api("POST", upload, tok, data=APK.read_bytes(), ctype="application/vnd.android.package-archive")
    print("Publicado:", rel["html_url"])
    print("Descarga fija:", f"https://github.com/{OWNER}/{REPO}/releases/latest/download/MisTurnos.apk")


if __name__ == "__main__":
    main()
