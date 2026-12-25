// Deploys the Worker and applies the schema in the order that works both
// ways: an existing install gets new schema files first (they only add), a
// first install only has its database after `wrangler deploy` made it.
// Any step that fails stops the deploy.

import { spawnSync } from "node:child_process";

const DATABASE = "mail-alias";

function _40001_wrangler(...args) {
    if (spawnSync("npx", ["wrangler", ...args], { stdio: "inherit" }).status !== 0) process.exit(1);
}

const _40002_migrate = () => _40001_wrangler("d1", "migrations", "apply", "DB", "--remote");

/** Whether the account has the database; stops when Cloudflare doesn't say. */
function _40003_database_exists() {
    const { status, stdout } = spawnSync("npx", ["wrangler", "d1", "list", "--json"], {
        stdio: ["inherit", "pipe", "inherit"],
        encoding: "utf8",
    });
    try {
        if (status === 0) return JSON.parse(stdout.slice(stdout.search(/^\[/m))).some((d) => d.name === DATABASE);
    } catch {
        // Not the list: handled below.
    }
    console.error(`${stdout ?? ""}\nCould not list the databases, so nothing was deployed.`);
    process.exit(1);
}

const exists = _40003_database_exists();
if (exists) _40002_migrate();
_40001_wrangler("deploy");
if (!exists) _40002_migrate();
