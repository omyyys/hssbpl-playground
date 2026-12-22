#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p public .build
stage=$(mktemp -d .build/sbpl.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
cp -R hssbpl/src hssbpl/std "$stage/"
apply=(git apply --no-index --directory="$stage")
if "${apply[@]}" --check wasm/portable.patch 2>/dev/null; then
    "${apply[@]}" wasm/portable.patch
else
    "${apply[@]}" --check --reverse wasm/portable.patch
fi
wasm32-wasi-ghc --make -O1 -i"$stage/src" wasm/WebMain.hs \
    -outputdir "$stage/obj" -o "$stage/sbpl.wasm"
mkdir -p public/std
cp "$stage"/std/*.sbpl public/std/
mv "$stage/sbpl.wasm" public/
