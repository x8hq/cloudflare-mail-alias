// Builds the panel into the Worker's assets (../worker/app). With --popup it
// also writes the popup bundle the extension build picks up.
//
//   node build.mjs           panel for the Worker
//   node build.mjs --watch   rebuild on change

import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = here("../worker/app");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(here("static"), out, {
    recursive: true,
    filter: (src) => !src.endsWith("popup.html") && !/icon-(16|32|48|128)\.png$/.test(src),
});

const options = {
    entryPoints: { app: here("src/main.ts") },
    outdir: out,
    bundle: true,
    format: "esm",
    target: "es2022",
    minify: true,
    sourcemap: false,
    charset: "ascii",
    legalComments: "none",
    logLevel: "info",
};

if (process.argv.includes("--watch")) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
} else {
    await esbuild.build(options);
}
