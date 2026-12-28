// Files and images attached to a Run page request (#56). Shared by the renderer (checks and
// chips) and main (delivery). No runtime imports.

export type Attachment = { name: string; mime: string; /** base64 */ data: string };
export const MAX_ATTACHMENTS = 10;
export const MAX_IMAGE = 5 * 1024 * 1024;
export const MAX_TEXT = 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
export const isImage = (mime: string) => IMAGE_TYPES.includes(mime);

/**
 * Checks one file. Images by MIME type (PNG, JPEG, GIF, WebP, up to 5 MB); anything else must be
 * text: no NUL bytes, valid UTF-8, up to 1 MB. Returns the problem, or "" when it's fine.
 */
export function attachmentProblem(name: string, mime: string, bytes: Uint8Array): string {
  if (isImage(mime)) return bytes.length > MAX_IMAGE ? `${name} is larger than 5 MB.` : "";
  if (bytes.length > MAX_TEXT) return `${name} is larger than 1 MB.`;
  const notText = `${name} isn't a text file or a PNG, JPEG, GIF or WebP image.`;
  if (bytes.includes(0)) return notText;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return notText;
  }
  return "";
}
/** The MIME type an accepted file is sent with: its own for images, text otherwise. */
export function attachmentMime(mime: string) {
  return isImage(mime) ? mime : mime && mime.startsWith("text/") ? mime : "text/plain";
}
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** The decoded size of base64 data. */
export function base64Size(data: string) {
  const pad = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((data.length * 3) / 4) - pad);
}
export function fmtSize(n: number) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}
/** A long name cut in the middle, keeping its start and its extension: "a-very-lo…name.png". */
export function middle(name: string, max = 28) {
  if (name.length <= max) return name;
  const keep = max - 1;
  const tail = Math.ceil(keep / 2);
  return name.slice(0, keep - tail) + "…" + name.slice(-tail);
}
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
/**
 * Safe, distinct file names for attachments written into a folder: only letters, digits, ".",
 * "-" and "_" (others become "_"), no path parts, Windows device names prefixed with "_", and
 * repeats numbered "-2", "-3"…
 */
export function safeNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    let n = (raw.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
    if (!n || /^\.+$/.test(n)) n = "attachment";
    if (DEVICE.test(n)) n = "_" + n;
    const dot = n.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ""];
    let out = n;
    for (let i = 2; used.has(out.toLowerCase()); i++) out = `${stem}-${i}${ext}`;
    used.add(out.toLowerCase());
    return out;
  });
}
/** Checks attachments sent to main against the same limits the page applies. */
export function checkAttachments(list: unknown): Attachment[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw Error("Attachments must be a list.");
  if (list.length > MAX_ATTACHMENTS) throw Error(`You can attach up to ${MAX_ATTACHMENTS} files.`);
  return list.map((a) => {
    if (!a || typeof a.name !== "string" || typeof a.mime !== "string" || typeof a.data !== "string") throw Error("An attachment is missing its name, type or data.");
    const size = base64Size(a.data);
    if (isImage(a.mime) ? size > MAX_IMAGE : size > MAX_TEXT) throw Error(`${a.name} is larger than ${isImage(a.mime) ? 5 : 1} MB.`);
    return { name: a.name, mime: a.mime, data: a.data };
  });
}
