import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { fromBufferPromise } from "yauzl";
import type { ThemeChoice } from "../src/model.ts";

const types: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
};
const limit = 128 * 1024 * 1024;
const mime = (name: string) => types[path.extname(name).toLowerCase()];
const packageId = /^[a-f0-9]{64}$/;
function validate(name: string) {
  if (
    name
      .split("/")
      .some(
        (part) =>
          !part ||
          part === "." ||
          /[<>:"\\|?*\x00-\x1f]|[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part),
      )
  )
    throw Error("Unsafe path in theme archive.");
}

// Stage the entire package before making any variants visible. Retain the
// directory layout so the browser resolves relative URLs and CSS imports.
export async function installTheme(root: string, file: string) {
  if ((await fs.stat(file)).size > limit)
    throw Error("Theme ZIP exceeds 128 MiB.");
  const bytes = await fs.readFile(file);
  const id = createHash("sha256").update(bytes).digest("hex");
  const dest = path.join(root, id);
  await fs.mkdir(root, { recursive: true });
  if (await fs.stat(dest).catch(() => null)) return id;
  const stage = await fs.mkdtemp(path.join(root, ".import-"));
  try {
    const zip = await fromBufferPromise(bytes, { strictFileNames: true });
    try {
      let total = 0,
        styles = 0;
      if (zip.entryCount > 2000) throw Error("Too many files in theme ZIP.");
      for await (const entry of zip.eachEntry()) {
        const name = entry.fileName;
        if (
          name.endsWith("/") ||
          name.split("/").some((p) => p.startsWith(".") || p === "__MACOSX")
        )
          continue;
        validate(name);
        if (
          !mime(name) &&
          !/(^|\/)(notice|license|ofl|copying)(\.txt|\.md)?$/i.test(name)
        )
          continue;
        if (
          entry.isEncrypted() ||
          ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000
        )
          throw Error("Theme files cannot be encrypted or symbolic links.");
        total += entry.uncompressedSize;
        if (total > limit) throw Error("Expanded theme exceeds 128 MiB.");
        const target = path.join(stage, name);
        await fs.mkdir(path.dirname(target), { recursive: true });
        const stream = await zip.openReadStreamPromise(entry);
        const out = await fs.open(target, "wx");
        try {
          let checksum = 0;
          for await (const chunk of stream) {
            checksum = crc32(chunk, checksum);
            await out.writeFile(chunk);
          }
          if (checksum !== entry.crc32)
            throw Error("Corrupt theme file: " + name);
        } finally {
          await out.close();
        }
        if (/\.css$/i.test(name) && entry.uncompressedSize) styles++;
      }
      if (!styles) throw Error("No CSS stylesheets found in this theme ZIP.");
    } finally {
      zip.close();
    }
    await fs.rename(stage, dest);
    return id;
  } catch (e) {
    await fs.rm(stage, { force: true, recursive: true });
    throw e;
  }
}

export async function listThemes(root: string): Promise<ThemeChoice[]> {
  const choices: ThemeChoice[] = [];
  await fs.mkdir(root, { recursive: true });
  for (const pkg of await fs.readdir(root, { withFileTypes: true })) {
    if (!pkg.isDirectory() || !packageId.test(pkg.name)) continue;
    const dir = path.join(root, pkg.name);
    const files = (
      await fs.readdir(dir, { recursive: true, withFileTypes: true })
    )
      .filter((f) => f.isFile() && /\.css$/i.test(f.name))
      .map((f) =>
        path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep),
      );
    // Offer entry points in the shallowest folder, leaving supporting styles private.
    const depth = Math.min(...files.map((f) => f.length));
    for (const parts of files.filter((f) => f.length === depth)) {
      const name = parts
        .at(-1)!
        .slice(0, -4)
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const url =
        "marktheme://" +
        pkg.name +
        "/" +
        parts.map(encodeURIComponent).join("/");
      choices.push({
        id: "zip-" + createHash("sha256").update(url).digest("hex"),
        name,
        url,
        packageId: pkg.name,
      });
    }
  }
  return choices.sort((a, b) => a.name.localeCompare(b.name));
}

export async function themeResponse(root: string, url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "marktheme:" || !packageId.test(u.host)) throw Error();
    const name = decodeURIComponent(u.pathname.slice(1));
    validate(name);
    const type = mime(name);
    if (!type) throw Error();
    const dir = path.join(root, u.host);
    const file = await fs.realpath(path.join(dir, name));
    const relative = path.relative(
      path.join(await fs.realpath(root), u.host),
      file,
    );
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw Error();
    const data = await fs.readFile(file);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
