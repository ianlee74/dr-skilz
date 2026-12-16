import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  reconcile,
  dirty,
  type Doc,
  type Entry,
  type Session,
} from "../src/model.ts";
export function atomic(file: string, data: string) {
  const temp = path.join(
    path.dirname(file),
    ".drskilz-" + randomUUID() + ".tmp",
  );
  try {
    fs.writeFileSync(temp, data, {
      flag: "wx",
      mode: fs.existsSync(file) ? fs.statSync(file).mode : 0o600,
      flush: true,
    });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
export function read(file: string) {
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) throw Error("Please open a UTF-8 text file.");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf);
}
const strip = (d: Doc) =>
  d.path && !dirty(d) && !d.conflict ? { ...d, base: null, text: null } : d;
export function snapshot(file: string, s: Session) {
  atomic(
    file,
    JSON.stringify({
      ...s,
      workspaces: s.workspaces.map((w) => ({ ...w, docs: w.docs.map(strip) })),
    }),
  );
}
function reload(d: Doc): Doc[] {
  if (!d.path) return [d];
  let disk: string | null = null;
  try {
    disk = read(d.path);
  } catch {}
  if (d.base === null)
    return disk === null ? [] : [{ ...d, text: disk, base: disk }];
  // A file created in Dr Skilz and not written yet has an empty base.
  if (disk === null && d.base === "" && d.created) return [d];
  return [reconcile(d, disk)];
}
export function restore(file: string): Session {
  const s: Session = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(s.workspaces)) s.workspaces = [];
  for (const w of s.workspaces) w.docs = (w.docs ?? []).flatMap(reload);
  return s;
}
const SKIP = new Set([".git", "node_modules", "__pycache__", ".venv", ".DS_Store"]);
/** Lists every file and folder in a workspace, up to a limit. */
export async function tree(root: string, limit = 2000): Promise<Entry[]> {
  const list: Entry[] = [];
  async function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (list.length >= limit) return;
      if (SKIP.has(e.name) || e.name.startsWith(".drskilz-") || e.isSymbolicLink())
        continue;
      const p = path.join(dir, e.name);
      const rel = path.relative(root, p).split(path.sep).join("/");
      if (e.isDirectory()) {
        list.push({ rel, dir: true, size: 0 });
        await walk(p);
      } else if (e.isFile()) {
        let size = 0;
        try {
          size = (await fs.promises.stat(p)).size;
        } catch {}
        list.push({ rel, dir: false, size });
      }
    }
  }
  await walk(root);
  return list;
}
