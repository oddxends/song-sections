// Builds the spike: the dialog page (from ../../src/dialog, as the extension's build.ts does) and the Electron
// main and preload scripts. The repo root's node_modules is not needed (it needs Ableton's SDK tarballs).
import * as esbuild from "esbuild";
import sveltePlugin from "esbuild-svelte";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const nodePaths = [path.join(here, "node_modules")];
fs.mkdirSync(path.join(here, "out"), { recursive: true });

const dialog = await esbuild.build({
  entryPoints: [path.join(root, "src/dialog/main.ts")],
  outdir: path.join(here, "out"),
  write: false,
  bundle: true,
  format: "iife",
  platform: "browser",
  plugins: [sveltePlugin()],
  conditions: ["svelte", "browser"],
  nodePaths,
  define: { __DEV__: "false" },
  logLevel: "warning",
});
const js = dialog.outputFiles.find((f) => f.path.endsWith(".js"))?.text ?? "";
const css = dialog.outputFiles.find((f) => f.path.endsWith(".css"))?.text ?? "";
const html = fs
  .readFileSync(path.join(root, "src/dialog/index.html"), "utf8")
  .replace("<!--STYLE-->", () => css)
  .replace("<!--BUNDLE-->", () => js.replace(/<\/script/gi, "<\\/script"));
fs.writeFileSync(path.join(here, "out/dialog.html"), html);

for (const [entry, out] of [["main.ts", "main.cjs"], ["preload.ts", "preload.cjs"]]) {
  await esbuild.build({
    entryPoints: [path.join(here, entry)],
    outfile: path.join(here, "out", out),
    bundle: true,
    format: "cjs",
    platform: "node",
    external: ["electron"],
    nodePaths,
    define: { __DEV__: "false" },
    logLevel: "warning",
  });
}
console.log("spike built in", path.join(here, "out"));
