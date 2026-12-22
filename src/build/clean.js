import fs from "node:fs";

/** Remove everything the engine generated: .htmlmize/ and dist/. */
export function clean(site) {
  for (const dir of [site.dirs.engine, site.dirs.dist]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
