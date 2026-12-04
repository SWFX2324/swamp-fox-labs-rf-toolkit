#!/usr/bin/env bash
# Builds the ITU-R HF prediction engine (ITURHFProp: P.533 and P.372, in C) as
# WebAssembly. The ITU sources and the Emscripten SDK live in vendor-hf/,
# which git ignores; see tools/hf/README.md for getting them.
#
#   tools/hf/build.sh node   a Node script, for checking against the ITU's reference cases
#   tools/hf/build.sh web    an ES module and .wasm for the app (src/lib/hf/engine/)
set -euo pipefail
cd "$(dirname "$0")/../.."
TARGET=${1:-web}
V=vendor-hf
export EM_CONFIG="$PWD/$V/emsdk/.emscripten"
emcc() { "$PWD/$V/emsdk/upstream/emscripten/emcc.exe" "$@"; }
SRC=$V/itu-r-hf
OBJ=$V/obj
mkdir -p "$OBJ"
OPT=${OPT:--O2}
# __linux__ picks the ITU code's shared-library branch; dlopen and dlsym go to
# tools/hf/dlshim.c, which hands back the functions linked into the same module.
FLAGS="$OPT -w -D__linux__ -Ddlopen=shim_dlopen -Ddlsym=shim_dlsym"
for f in $SRC/P533/Src/P533/*.c; do emcc $FLAGS -std=c99 -I$SRC/P533/Src/P533 -c "$f" -o $OBJ/p533_$(basename "$f" .c).o; done
for f in InitializeNoise Noise NoiseMemory; do emcc $FLAGS -I$SRC/P372/Src/P372 -c $SRC/P372/Src/P372/$f.c -o $OBJ/p372_$f.o; done
for f in DumpPathData ITURHFProp ReadInputConfiguration Report ValidateITURHFP; do emcc $FLAGS -I$SRC/ITURHFProp/Src/ITURHFProp -c $SRC/ITURHFProp/Src/ITURHFProp/$f.c -o $OBJ/app_$f.o; done
emcc $FLAGS -c tools/hf/dlshim.c -o $OBJ/dlshim.o
# The ITU code expects a native-size stack; P372 and P533 share helper names, as on Linux (-z muldefs).
COMMON="-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=8388608 -Wl,--allow-multiple-definition"
if [ "$TARGET" = node ]; then
  mkdir -p $V/out
  emcc $OPT $OBJ/*.o -o $V/out/iturhfprop.cjs -sENVIRONMENT=node -sNODERAWFS=1 -sEXIT_RUNTIME=1 $COMMON
  ls -la $V/out
else
  mkdir -p src/lib/hf/engine
  emcc $OPT $OBJ/*.o -o src/lib/hf/engine/iturhfprop.mjs \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 \
    -sEXPORTED_RUNTIME_METHODS=callMain,FS -sFORCE_FILESYSTEM=1 $COMMON
  ls -la src/lib/hf/engine
fi
