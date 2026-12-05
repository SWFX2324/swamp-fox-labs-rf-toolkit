# HF engine (ITU-R P.533 / P.372)

The app's HF predictions come from the ITU's own reference implementation,
ITURHFProp (P.533 for HF circuits, P.372 for radio noise), compiled from C to
WebAssembly. The ITU sources are compiled unchanged; `dlshim.c` stands in for
the shared-library loader they use on Linux.

Source: https://github.com/ITU-R-Study-Group-3/ITU-R-HF

## What's committed

- `src/lib/hf/engine/iturhfprop.mjs` and `.wasm`: the compiled engine.
- `public/hf/*.hfz`: the data it reads, packed (`node tools/hf/pack.mjs`).
  Ionosphere maps are packed losslessly (`src/lib/hf/ionosPack.ts`), about
  6.4 MB a month; the app fetches a month when first used and the service
  worker keeps it for offline use.

The ITU sources, the original data files and the Emscripten SDK are not
committed: they live in `vendor-hf/`, which `.git/info/exclude` keeps out.

## Rebuilding

```sh
# Once: the ITU sources (no history, source and data only) and Emscripten.
mkdir vendor-hf && cd vendor-hf
git clone --filter=blob:none --sparse --depth 1 https://github.com/ITU-R-Study-Group-3/ITU-R-HF.git itu-r-hf
cd itu-r-hf
MSYS_NO_PATHCONV=1 git sparse-checkout set --no-cone /P533/Src/ /P372/Src/ /ITURHFProp/Src/ \
  '/P533/Data/ionos*.bin' '/P533/Data/COEFF*W.txt' '/P533/Data/P1239-3 Decile Factors.txt' \
  '/ITURHFProp/Bin/*.in' '/ITURHFProp/Bin/*.out' '/ITURHFProp/Data/Antenna/'
cd .. && git clone --depth 1 https://github.com/emscripten-core/emsdk.git emsdk
cd emsdk && python emsdk.py install latest && python emsdk.py activate latest && cd ../..

tools/hf/build.sh node          # Node build for checking
node tools/hf/check.mjs         # the ITU's reference cases, data as shipped
node tools/hf/pack.mjs          # pack the data into public/hf/
node tools/hf/check.mjs --packed  # the same cases, with the packed data
tools/hf/build.sh web           # the app's build
```

Both checks must report every case as a match, number for number, before a
new build or new data is committed.

## Ground wave (NTIA LFMF)

Ground wave comes from NTIA's LFMF model (https://github.com/NTIA/LFMF, US
government work, public domain in the US), compiled with `lfmf_api.cpp` as a
plain C entry point.

```sh
cd vendor-hf && git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/NTIA/LFMF.git lfmf && cd ..
tools/hf/build-lfmf.sh node && node tools/hf/check-lfmf.mjs   # NTIA's 94 test cases
tools/hf/build-lfmf.sh web
```

