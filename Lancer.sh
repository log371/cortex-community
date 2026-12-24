#!/bin/sh
set -eu
cd "$(dirname "$0")"
python3 -c 'import sys;sys.exit(sys.version_info < (3,11))' || { echo 'Python 3.11 ou supérieur requis'; exit 1; }
exec python3 -B app/server.py
