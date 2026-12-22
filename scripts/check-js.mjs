/** Syntax-check every browser module. */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

let failed = false;
for (const file of readdirSync("web/js")) {
  const { status } = spawnSync(process.execPath, ["--check", `web/js/${file}`], {
    stdio: "inherit",
  });
  if (status) failed = true;
}
process.exit(failed ? 1 : 0);
