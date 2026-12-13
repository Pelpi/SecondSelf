#!/usr/bin/env bash
# SELF CASTLE (già SECOND SELF) - avvio con un comando (Linux/macOS).
# "./start.sh update" reinstalla e ricompila; "./start.sh --desktop" apre una finestra dedicata.
set -euo pipefail
cd "$(dirname "$0")"
PY=$(command -v python3 || command -v python) || { echo "Python 3.11+ non trovato"; exit 1; }
if [ "${1:-}" = "update" ]; then rm -rf backend/.venv frontend/dist; shift; fi
if [ ! -x backend/.venv/bin/python ]; then
  echo "Prima installazione: preparo l'ambiente Python..."
  "$PY" -m venv backend/.venv
  backend/.venv/bin/pip install --disable-pip-version-check -q -r backend/requirements.txt
fi
if [ ! -f frontend/dist/index.html ]; then
  command -v npm >/dev/null || { echo "Node.js non trovato (serve per compilare l'interfaccia la prima volta)"; exit 1; }
  (cd frontend && npm install --no-audit --no-fund && npm run build)
fi
cd backend && exec .venv/bin/python -m app "$@"
