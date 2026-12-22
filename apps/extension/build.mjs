// Builds the extension for Chromium browsers and Firefox into dist/, and
// zips each for loading or uploading.
//
//   node build.mjs

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { version } = JSON.parse(readFileSync(here("package.json"), "utf8"));
const panel_static = here("../panel/static");

function manifest(browser) {
    return {
        manifest_version: 3,
        name: "mail alias",
        short_name: "mail alias",
        version,
        description: "Email aliases on Cloudflare: your mail-alias Worker or Email Routing rules.",
        icons: { 16: "icon-16.png", 32: "icon-32.png", 48: "icon-48.png", 128: "icon-128.png" },
        action: { default_popup: "popup.html", default_icon: { 16: "icon-16.png", 32: "icon-32.png" } },
        permissions: ["contextMenus", "storage", "clipboardWrite", "activeTab", "identity", "scripting"],
        host_permissions: ["https://api.cloudflare.com/*"],
        background: browser === "firefox" ? { scripts: ["background.js"] } : { service_worker: "background.js" },
        content_scripts: [{ matches: ["https://*/*"], js: ["content.js"], run_at: "document_idle" }],
        ...(browser === "firefox" && {
            browser_specific_settings: { gecko: { id: "mail-alias@x8hq", strict_min_version: "128.0" } },
        }),
    };
}

rmSync(here("dist"), { recursive: true, force: true });
for (const browser of ["chrome", "firefox"]) {
    const out = here(`dist/${browser}`);
    mkdirSync(out, { recursive: true });
    for (const file of ["style.css", "popup.html", "icon-16.png", "icon-32.png", "icon-48.png", "icon-128.png"]) {
        cpSync(`${panel_static}/${file}`, `${out}/${file}`);
    }
    cpSync(`${panel_static}/fonts`, `${out}/fonts`, { recursive: true });
    writeFileSync(`${out}/manifest.json`, `${JSON.stringify(manifest(browser), null, 4)}\n`);
    const common = { bundle: true, target: "es2022", minify: true, charset: "ascii", legalComments: "none", logLevel: "warning" };
    await esbuild.build({ ...common, entryPoints: [here("../panel/src/popup.ts")], outfile: `${out}/popup.js`, format: "esm" });
    await esbuild.build({ ...common, entryPoints: [here("src/background.ts")], outfile: `${out}/background.js`, format: "iife" });
    await esbuild.build({ ...common, entryPoints: [here("src/content.ts")], outfile: `${out}/content.js`, format: "iife" });
    execFileSync("zip", ["-qr", `../mail-alias-${browser}-${version}.zip`, "."], { cwd: out });
    console.log(`dist/mail-alias-${browser}-${version}.zip`);
}
