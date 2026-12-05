#!/usr/bin/env bash
# Builds NTIA's LFMF ground-wave model (C++, vendor-hf/lfmf) as WebAssembly.
#   tools/hf/build-lfmf.sh node   for checking against NTIA's test data
#   tools/hf/build-lfmf.sh web    for the app (src/lib/hf/engine/)
set -euo pipefail
cd "$(dirname "$0")/../.."
TARGET=${1:-web}
V=vendor-hf
export EM_CONFIG="$PWD/$V/emsdk/.emscripten"
emxx() { "$PWD/$V/emsdk/upstream/emscripten/em++.exe" "$@"; }
SRC="$V/lfmf/src/*.cpp tools/hf/lfmf_api.cpp"
FLAGS="-O2 -std=c++17 -DLIBRARY_NAME=\"LFMF\" -DLIBRARY_VERSION=\"1.1\" -I$V/lfmf/include -sEXPORTED_FUNCTIONS=_lfmf_loss -sEXPORTED_RUNTIME_METHODS=ccall,cwrap"
if [ "$TARGET" = node ]; then
  mkdir -p $V/out
  emxx $FLAGS $SRC -o $V/out/lfmf.cjs -sENVIRONMENT=node
else
  emxx $FLAGS $SRC -o src/lib/hf/engine/lfmf.mjs -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker
  ls -la src/lib/hf/engine/lfmf.*
fi
