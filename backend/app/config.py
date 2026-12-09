"""Configuration and path resolution.

Two locations are kept strictly apart:

* VAULT  — the canonical knowledge base (Markdown + YAML). This folder is the
           one synchronized between devices (e.g. with Syncthing).
* STATE  — per-device, never synchronized: SQLite index, local settings,
           (later) API keys, caches and local backups.

Resolution order for every setting: environment variable > local
settings.json (in STATE) > default.
"""
from __future__ import annotations

import json
import os
import platform
import socket
from dataclasses import dataclass, field
from pathlib import Path

APP_NAME = "SecondSelf"
SCHEMA_VERSION = 1


def default_state_dir() -> Path:
    if platform.system() == "Windows":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / APP_NAME
    if platform.system() == "Darwin":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
    return Path(base) / "second-self"


def default_vault_dir() -> Path:
    return Path.home() / "SECOND-SELF"


@dataclass
class Settings:
    state_dir: Path
    vault_dir: Path
    device_name: str
    host: str = "127.0.0.1"
    port: int = 8765
    scan_interval: float = 3.0
    language: str = "it"
    extra: dict = field(default_factory=dict)

    @property
    def index_db(self) -> Path:
        return self.state_dir / "index.db"

    @property
    def settings_file(self) -> Path:
        return self.state_dir / "settings.json"

    def save(self) -> None:
        self.state_dir.mkdir(parents=True, exist_ok=True)
        data = {
            "vault_dir": str(self.vault_dir),
            "device_name": self.device_name,
            "port": self.port,
            "scan_interval": self.scan_interval,
            "language": self.language,
            **self.extra,
        }
        tmp = self.settings_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self.settings_file)


def load_dotenv(path: Path) -> None:
    """Minimal .env reader (KEY=VALUE lines). Never overrides real environment variables."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if value:
            os.environ.setdefault(key.strip(), value)


def load_settings() -> Settings:
    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
    state_dir = Path(os.environ.get("SECOND_SELF_STATE") or default_state_dir()).expanduser()
    stored: dict = {}
    sf = state_dir / "settings.json"
    if sf.exists():
        try:
            stored = json.loads(sf.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            stored = {}

    vault = os.environ.get("SECOND_SELF_VAULT") or stored.pop("vault_dir", None) or default_vault_dir()
    device = os.environ.get("SECOND_SELF_DEVICE") or stored.pop("device_name", None) or socket.gethostname()
    port = int(os.environ.get("SECOND_SELF_PORT") or stored.pop("port", 8765))
    interval = float(os.environ.get("SECOND_SELF_SCAN_INTERVAL") or stored.pop("scan_interval", 3.0))
    language = stored.pop("language", "it")

    vault_path = Path(vault).expanduser().resolve()
    state_path = state_dir.resolve()
    if state_path == vault_path or vault_path in state_path.parents:
        raise RuntimeError(
            "La cartella di stato locale (indice SQLite) non può trovarsi dentro la vault "
            "sincronizzata. Imposta SECOND_SELF_STATE su un percorso esterno."
        )
    return Settings(
        state_dir=state_path,
        vault_dir=vault_path,
        device_name=device,
        port=port,
        scan_interval=interval,
        language=language,
        extra=stored,
    )
