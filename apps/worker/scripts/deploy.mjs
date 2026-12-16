// Deploys the Worker and applies the schema in the order that works both
// ways: an existing install gets new schema files first (they only add), a
// first install only has its database after `wrangler deploy` made it.

import { spawnSync } from "node:child_process";

function _40001_wrangler(...args) {
    return spawnSync("npx", ["wrangler", ...args], { stdio: "inherit" }).status === 0;
}

const _40002_migrate = () => _40001_wrangler("d1", "migrations", "apply", "DB", "--remote");

const migrated_first = _40002_migrate();
if (!migrated_first) console.log("Schema not applied before the deploy (first deploy?); trying again after it.");
if (!_40001_wrangler("deploy")) process.exit(1);
if (!migrated_first && !_40002_migrate()) process.exit(1);
