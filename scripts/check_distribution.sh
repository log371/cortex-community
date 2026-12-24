#!/bin/sh
set -eu
app="${1:?Chemin du bundle .app requis}"
codesign --verify --deep --strict "$app"
info="$(codesign -dv --verbose=4 "$app" 2>&1)"
printf '%s\n' "$info" | grep -q '^Authority=Developer ID Application:' || { echo 'Diffusion bloquée — signature Developer ID Application absente' >&2; exit 1; }
printf '%s\n' "$info" | grep -q 'flags=.*runtime' || { echo 'Hardened Runtime absent' >&2; exit 1; }
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=2 "$app"
