// Types for the Emscripten build of the ITU-R HF engine (tools/hf/build.sh web).
export interface EmscriptenFS {
  mkdir(path: string): void;
  writeFile(path: string, data: string | Uint8Array): void;
  readFile(path: string, opts: { encoding: "utf8" }): string;
  unlink(path: string): void;
  analyzePath(path: string): { exists: boolean };
}

export interface HfEngineModule {
  FS: EmscriptenFS;
  callMain(args: string[]): number;
}

export default function createModule(options?: {
  locateFile?: (path: string, dir: string) => string;
  instantiateWasm?: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => object;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
}): Promise<HfEngineModule>;
