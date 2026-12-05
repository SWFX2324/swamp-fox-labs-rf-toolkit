// Types for the Emscripten build of NTIA's LFMF (tools/hf/build-lfmf.sh web).
export interface LfmfModule {
  cwrap(name: string, ret: "number", args: "number"[]): (...args: number[]) => number;
}

export default function createLfmf(options?: { locateFile?: (path: string, dir: string) => string }): Promise<LfmfModule>;
