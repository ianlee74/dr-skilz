import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  extensions,
  row,
  reconcile,
  dirty,
  type Session,
  type Row,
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
export function snapshot(file: string, s: Session) {
  atomic(
    file,
    JSON.stringify({
      ...s,
      docs: s.docs.map((d) =>
        d.path && !dirty(d) && !d.conflict
          ? { ...d, base: null, text: null }
          : d,
      ),
    }),
  );
}
export function restore(file: string): Session {
  const s: Session = JSON.parse(fs.readFileSync(file, "utf8"));
  s.docs = s.docs.flatMap((d) => {
    if (!d.path) return [d];
    let disk = null;
    try {
      disk = read(d.path);
    } catch {}
    if (d.base === null)
      return disk === null ? [] : [{ ...d, text: disk, base: disk }];
    return [reconcile(d, disk)];
  });
  return s;
}
export async function scan(
  root: string,
  q: string,
  drafts: Map<string, string>,
  allowed: Set<string>,
  cancel: () => boolean,
) {
  const list: Row[] = [];
  async function walk(dir: string) {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (cancel()) return;
      const p = path.join(dir, e.name);
      if (e.name === ".git" || e.isSymbolicLink()) continue;
      try {
        if (e.isDirectory()) {
          await walk(p);
          continue;
        }
        if (
          !e.isFile() ||
          !extensions
            .slice(0, -1)
            .includes(path.extname(p).slice(1).toLowerCase())
        )
          continue;
        const stat = await fs.promises.stat(p);
        let content = drafts.get(p);
        if (content === undefined) {
          if (q) content = await fs.promises.readFile(p, "utf8");
          else {
            const h = await fs.promises.open(p, "r");
            try {
              const b = Buffer.alloc(2048);
              const { bytesRead } = await h.read(b);
              content = b.toString("utf8", 0, bytesRead);
            } finally {
              await h.close();
            }
          }
        }
        allowed.add(p);
        const r = row(
          p,
          path.relative(root, dir) || path.basename(root),
          stat.mtimeMs,
          content,
          q,
        );
        if (!q || r.hits) list.push(r);
      } catch {
        /* An inaccessible child should not hide its siblings. */
      }
    }
  }
  await walk(root);
  return list.sort((a, b) => b.time - a.time);
}
