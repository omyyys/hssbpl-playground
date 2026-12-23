#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

mkdir -p .build
stage=$(mktemp -d .build/sbpl.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT

publish() {
    local dir=public/$1
    mkdir -p "$dir/std"
    cp "$3"/std/*.sbpl "$dir/std/"
    cp "$2" "$dir/sbpl.wasm"
}

build_hssbpl() {
    local PATH="$PATH:$HOME/.ghc-wasm/wasm32-wasi-ghc/bin:$PWD/.build/ghc-wasm/wasm32-wasi-ghc/bin"
    if ! command -v wasm32-wasi-ghc >/dev/null; then
        echo "Missing wasm32-wasi-ghc. Install https://github.com/haskell-wasm/ghc-wasm-meta into ~/.ghc-wasm or add the compiler to PATH." >&2
        return 1
    fi
    cp -R hssbpl/src hssbpl/std "$stage/"
    # An enclosing repository can cause git apply to silently skip files.
    local -x GIT_CEILING_DIRECTORIES="$(dirname "$PWD")"
    local apply=(git apply --no-index --directory="$stage")
    if "${apply[@]}" --check wasm/portable.patch 2>/dev/null; then
        "${apply[@]}" wasm/portable.patch
    else
        "${apply[@]}" --check --reverse wasm/portable.patch
    fi
    wasm32-wasi-ghc --make -O1 -i"$stage/src" wasm/WebMain.hs \
        -outputdir "$stage/obj" -o "$stage/sbpl.wasm"
    publish hssbpl "$stage/sbpl.wasm" "$stage"
}

build_sbplsbpl() {
    ln -s "$PWD/hssbpl" "$stage/hssbpl"
    mkdir "$stage/sbplsbpl"
    cp -R sbplsbpl/{src,std,Makefile} "$stage/sbplsbpl/"
    make -C "$stage/sbplsbpl" wasm
    publish sbplsbpl "$stage/sbplsbpl/build/sbpl.wasm" "$stage/sbplsbpl"
}

case ${1:-all} in
    all) build_hssbpl; build_sbplsbpl ;;
    hssbpl) build_hssbpl ;;
    sbplsbpl) build_sbplsbpl ;;
    *) echo "Usage: $0 [hssbpl|sbplsbpl|all]" >&2; exit 1 ;;
esac
