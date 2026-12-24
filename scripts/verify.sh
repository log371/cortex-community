#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
command -v node >/dev/null || { echo 'Node.js requis pour les contrôles frontend'; exit 1; }
python3 -m unittest discover -s tests -v
