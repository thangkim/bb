import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));

const result = await build({
  entryPoints: [`${root}runtime-entry.ts`],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  globalName: "bbAgentationRuntime",
  platform: "browser",
  target: "es2022",
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
});

const source = result.outputFiles[0].text;
await writeFile(
  `${root}react-runtime.generated.ts`,
  `export const REACT_RUNTIME_SOURCE: string = ${JSON.stringify(source)};\n`,
);
console.log(`react-runtime.generated.ts: ${source.length} bytes`);
