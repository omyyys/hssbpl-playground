#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if (( $# )); then
    echo "Usage: $0" >&2
    exit 1
fi

mkdir -p .build public
stage=$(mktemp -d .build/sbpl.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT

# Build from the pinned assembly seed without modifying the submodule.
cp -R sbplsbpl/{bootstrap,src,std,Makefile} "$stage/"
make -C "$stage" wasm
cp src/compiler.sbpl "$stage/src/"
(cd "$stage" && build/stage2 --target wasm -o build/compiler.wasm src/compiler.sbpl)

# Replace the whole library so removed or relocated modules cannot linger.
mkdir "$stage/runtime"
mv "$stage/build/"{sbpl,compiler}.wasm "$stage/std" "$stage/runtime/"
if [[ -d public/sbplsbpl ]]; then
    mv public/sbplsbpl "$stage/previous"
fi
mv "$stage/runtime" public/sbplsbpl
