#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="CORTEX Community.app"
if [ ! -d "$app" ]; then app="/Applications/CORTEX Community.app"; fi
codesign --verify --deep --strict "$app"
echo "Signature locale vérifiée"
res="$app/Contents/Resources"
"$res/runtime/bin/python3.12" -IBS "$res/app/worker.py" --check
echo "Diagnostic terminé. Aucun coffre personnel ouvert."
