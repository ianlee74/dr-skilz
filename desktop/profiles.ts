import fs from "node:fs";
import path from "node:path";
import { validProfile, type Profile } from "../src/profiles.ts";
/**
 * Loads model profiles from each folder in order; a later folder's profile
 * replaces an earlier one with the same id when its `updated` date is newer.
 */
export function loadProfiles(dirs: string[]): { profiles: Profile[]; problems: string[] } {
  const byId = new Map<string, Profile>();
  const problems: string[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith(".json")) continue;
      try {
        const json = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        const md = path.join(dir, f.replace(/\.json$/, ".md"));
        const p = validProfile(json, fs.existsSync(md) ? fs.readFileSync(md, "utf8") : "");
        const old = byId.get(p.id);
        if (!old || p.updated >= old.updated) byId.set(p.id, p);
      } catch (e) {
        problems.push(f + ": " + (e as Error).message);
      }
    }
  }
  return { profiles: [...byId.values()].sort((a, b) => a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name)), problems };
}
