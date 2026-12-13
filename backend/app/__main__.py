"""Entry point of SELF CASTLE.

    python -m app                 server + browser tab (as before)
    python -m app --no-browser    server only
    python -m app --desktop       standalone window (see below)
    python -m app --desktop --no-ollama   do not start Ollama even if it is installed

Desktop mode opens the interface in its own window, offline, and shuts everything
down cleanly when the window is closed:

1. a native window with `pywebview`, when that optional package is installed;
2. otherwise Microsoft Edge or Google Chrome in "app" mode (no tabs, no address bar)
   with a dedicated profile in the STATE folder, so the window is a separate process;
3. otherwise the default browser, and the server keeps running until Ctrl+C.

If a local Ollama provider is configured but not running, and the `ollama` program is
installed, it is started in the background and stopped again on exit. Only Ollama
itself is started: no model is downloaded or loaded in advance.

The data folders, the database and the environment variables are unchanged
(`SECOND_SELF_*`, the STATE folder and the vault path keep their names).
"""
from __future__ import annotations

import json
import os
import platform
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Optional

import uvicorn

from .config import load_settings

APP_TITLE = "SELF CASTLE"


def _port_open(host: str, port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.3)
        return s.connect_ex((host, port)) == 0


def _is_ours(url: str) -> bool:
    try:
        with urllib.request.urlopen(f"{url}/api/status", timeout=1.5) as r:
            return "vault_dir" in json.loads(r.read().decode("utf-8"))
    except Exception:  # noqa: BLE001 - anything else on the port is not us
        return False


def _wait_ready(url: str, timeout: float = 30) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        if _is_ours(url):
            return True
        time.sleep(0.25)
    return False


# -- Ollama ----------------------------------------------------------------------------
def _ollama_endpoint(state_dir: Path) -> Optional[str]:
    """The base URL of a configured local Ollama provider, if any."""
    cfg = state_dir / "ai.json"                  # same file the AI settings page writes
    try:
        data = json.loads(cfg.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    for p in data.get("providers", []):
        if p.get("kind") == "ollama":
            url = (p.get("base_url") or "http://127.0.0.1:11434").rstrip("/")
            if any(h in url for h in ("127.0.0.1", "localhost", "[::1]")):
                return url
    return None


def _start_ollama(state_dir: Path) -> Optional[subprocess.Popen]:
    url = _ollama_endpoint(state_dir)
    if not url:
        return None
    try:
        urllib.request.urlopen(f"{url}/api/tags", timeout=1.5).close()
        print("Ollama:         già in esecuzione")
        return None
    except Exception:  # noqa: BLE001
        pass
    exe = shutil.which("ollama")
    if not exe:
        print("Ollama:         non installato (le funzioni AI locali restano spente, il resto funziona)")
        return None
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen([exe, "serve"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            creationflags=flags)
    print("Ollama:         avviato in background")
    return proc


# -- window ----------------------------------------------------------------------------
def _app_browser() -> Optional[str]:
    names = ["msedge", "microsoft-edge", "microsoft-edge-stable", "google-chrome", "chrome", "chromium",
             "chromium-browser"]
    if platform.system() == "Windows":
        roots = [os.environ.get(k) for k in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA")]
        for root in filter(None, roots):
            for rel in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
                p = Path(root) / rel
                if p.exists():
                    return str(p)
    if platform.system() == "Darwin":
        for p in ("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"):
            if Path(p).exists():
                return p
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def _open_window(url: str, state_dir: Path) -> bool:
    """Open the desktop window and block until it is closed. False if no window could be opened."""
    try:
        import webview  # type: ignore  # optional: pip install pywebview
    except ImportError:
        webview = None
    if webview is not None:
        webview.create_window(APP_TITLE, url, width=1440, height=900, min_size=(960, 640))
        webview.start()
        return True
    exe = _app_browser()
    if exe:
        profile = state_dir / "desktop-window"
        profile.mkdir(parents=True, exist_ok=True)
        proc = subprocess.Popen([exe, f"--app={url}", f"--user-data-dir={profile}", "--window-size=1440,900",
                                 "--no-first-run", "--no-default-browser-check", "--disable-sync"])
        proc.wait()
        return True
    return False


def main() -> None:
    s = load_settings()
    url = f"http://{s.host}:{s.port}"
    desktop = "--desktop" in sys.argv
    print(f"{APP_TITLE}  —  The Knowledge Castle  →  {url}")
    print(f"Archivio:       {s.vault_dir}")
    print(f"Stato locale:   {s.state_dir}")

    if _port_open(s.host, s.port):
        if _is_ours(url):                      # already running: just show it
            print("Già in esecuzione: apro la finestra.")
            if not (desktop and _open_window(url, s.state_dir)):
                webbrowser.open(url)
            return
        print(f"[!] La porta {s.port} è occupata da un altro programma. Imposta SECOND_SELF_PORT.")
        sys.exit(1)

    ollama = None if "--no-ollama" in sys.argv or not desktop else _start_ollama(s.state_dir)
    # Host is fixed to loopback: the backend is never exposed to the network.
    server = uvicorn.Server(uvicorn.Config("app.main:app", host=s.host, port=s.port, log_level="warning"))

    def shutdown(*_):
        server.should_exit = True

    try:
        if not desktop:
            if "--no-browser" not in sys.argv:
                threading.Timer(1.5, lambda: webbrowser.open(url)).start()
            server.run()
            return
        t = threading.Thread(target=server.run, name="server", daemon=True)
        t.start()
        if not _wait_ready(url):
            print("[!] Il server non si è avviato in tempo.")
            shutdown()
            t.join(10)
            sys.exit(1)
        if not _open_window(url, s.state_dir):
            print("Nessuna finestra applicazione disponibile: apro il browser. Premi Ctrl+C per chiudere.")
            webbrowser.open(url)
            signal.signal(signal.SIGINT, shutdown)
            while t.is_alive() and not server.should_exit:
                time.sleep(0.5)
        print("Chiusura in corso: salvo lo stato e fermo il server…")
        shutdown()
        t.join(15)
    finally:
        if ollama is not None and ollama.poll() is None:
            ollama.terminate()
            try:
                ollama.wait(10)
            except subprocess.TimeoutExpired:
                ollama.kill()
        print("SELF CASTLE chiuso.")


if __name__ == "__main__":
    main()
