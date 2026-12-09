"""Entry point: `python -m app [--no-browser]`."""
from __future__ import annotations

import sys
import threading
import webbrowser

import uvicorn

from .config import load_settings


def main() -> None:
    s = load_settings()
    url = f"http://{s.host}:{s.port}"
    print(f"SECOND SELF  →  {url}")
    print(f"Vault:          {s.vault_dir}")
    print(f"Stato locale:   {s.state_dir}")
    if "--no-browser" not in sys.argv:
        threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    # Host is fixed to loopback: the backend is never exposed to the network.
    uvicorn.run("app.main:app", host=s.host, port=s.port, log_level="warning")


if __name__ == "__main__":
    main()
