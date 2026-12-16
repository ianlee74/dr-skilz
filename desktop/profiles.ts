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
      if (!f.endsWith(".json") || f === "index.json") continue;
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
export const PROFILES_URL = "https://raw.githubusercontent.com/ianlee74/dr-skilz/main/profiles/";
/**
 * Downloads profiles that are newer than the ones loaded into `out`, the
 * app-data folder that overrides the shipped profiles.
 */
export async function refreshProfiles(current: Profile[], out: string, base = PROFILES_URL, fetcher: typeof fetch = fetch) {
  const get = async (url: string) => {
    const r = await fetcher(url, { signal: AbortSignal.timeout(20_000), headers: { "User-Agent": "DrSkilz" } });
    if (!r.ok) throw Error(`${r.status} for ${url}`);
    return r.text();
  };
  const index = JSON.parse(await get(base + "index.json"));
  if (!Array.isArray(index)) throw Error("The profile index isn't a list.");
  const updated: string[] = [],
    problems: string[] = [];
  for (const entry of index) {
    const id = String(entry?.id ?? "");
    if (!/^[\w.:-]+$/.test(id)) continue;
    const have = current.find((p) => p.id === id);
    if (have && String(entry.updated ?? "") <= have.updated) continue;
    try {
      const json = await get(base + id + ".json");
      const md = await get(base + id + ".md").catch(() => "");
      const p = validProfile(JSON.parse(json), md);
      if (p.id !== id) throw Error("id doesn't match its file name");
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, id + ".json"), json);
      fs.writeFileSync(path.join(out, id + ".md"), md);
      updated.push(id);
    } catch (e) {
      problems.push(id + ": " + (e as Error).message);
    }
  }
  return { updated, problems };
}
