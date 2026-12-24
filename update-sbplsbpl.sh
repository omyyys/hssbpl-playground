#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if (( $# )); then
    echo "Usage: $0" >&2
    exit 1
fi

if ! git diff --quiet --ignore-submodules=none -- sbplsbpl; then
    echo "sbplsbpl has local changes. Save them before updating." >&2
    exit 1
fi

previous=$(git rev-parse :sbplsbpl)
git submodule update --init --remote --checkout -- sbplsbpl
current=$(git -C sbplsbpl rev-parse HEAD)

# Keep the existing pin and runtime together if the new compiler fails to build.
if ! ./build-wasm.sh; then
    git submodule update --checkout -- sbplsbpl
    exit 1
fi

if [[ "$current" == "$previous" ]]; then
    echo "sbplsbpl is up to date at ${current:0:12}. Rebuilt WebAssembly."
else
    git add -- sbplsbpl
    echo "Updated sbplsbpl from ${previous:0:12} to ${current:0:12}. Staged the new pin."
fi
