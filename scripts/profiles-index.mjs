// Writes profiles/index.json, which installed copies of Dr Skilz read to find updated profiles.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.resolve(process.argv[2] ?? "profiles");
export function buildIndex(folder) {
  return fs
    .readdirSync(folder)
    .filter((f) => f.endsWith(".json") && f !== "index.json")
    .map((f) => {
      const j = JSON.parse(fs.readFileSync(path.join(folder, f), "utf8"));
      return { id: j.id, updated: j.updated };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(buildIndex(dir), null, 2) + "\n");
  console.log("Wrote", path.join(dir, "index.json"));
}
