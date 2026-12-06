// Imports every built workspace package with plain Node, the way the server
// will at runtime. Typecheck and Vitest resolve paths their own way, so only
// this catches missing .js extensions, bad "exports" paths or a missing dist.
// Run it after `npm run build`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

let failed = false;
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
