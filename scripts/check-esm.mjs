// Imports every built workspace package with plain Node, the way the server
// will at runtime. Typecheck and Vitest resolve paths their own way, so only
// this catches missing .js extensions, bad "exports" paths or a missing dist.
// Run it after `npm run build`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

let failed = false;

// Entry files that start an app when imported are skipped by the package loop below (their
// package has no "main"), so import the module they build the app from.
const extraModules = ["apps/server/dist/app.js"];
for (const file of extraModules) {
  try {
    await import(pathToFileURL(join(root, file)).href);
    console.log(`ok   ${file}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${file}: ${error.code ?? ""} ${error.message}`);
  }
}

for (const dir of rootPkg.workspaces ?? []) {
  const pkg = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
  if (!pkg.exports && !pkg.main) continue;
  try {
    await import(pkg.name);
    console.log(`ok   ${pkg.name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${pkg.name}: ${error.code ?? ""} ${error.message}`);
  }
}

process.exit(failed ? 1 : 0);
