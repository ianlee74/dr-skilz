import { test } from "node:test";
import assert from "node:assert/strict";
import { attachmentProblem, attachmentMime, safeNames, checkAttachments, toBase64, base64Size, fmtSize, middle, MAX_IMAGE, MAX_TEXT } from "../src/attachments.ts";

const bytes = (s) => new TextEncoder().encode(s);
test("images by type and size, anything else must be UTF-8 text", () => {
  assert.equal(attachmentProblem("a.png", "image/png", new Uint8Array(10)), "");
  assert.equal(attachmentProblem("big.png", "image/png", new Uint8Array(MAX_IMAGE + 1)), "big.png is larger than 5 MB.");
  assert.equal(attachmentProblem("notes.txt", "text/plain", bytes("héllo")), "");
  assert.equal(attachmentProblem("data.csv", "", bytes("a,b\n1,2")), "");
  assert.equal(attachmentProblem("big.txt", "text/plain", new Uint8Array(MAX_TEXT + 1).fill(97)), "big.txt is larger than 1 MB.");
  assert.equal(attachmentProblem("report.pdf", "application/pdf", new Uint8Array([37, 80, 68, 70, 0, 1])), "report.pdf isn't a text file or a PNG, JPEG, GIF or WebP image.");
  assert.equal(attachmentProblem("bad.txt", "text/plain", new Uint8Array([0xff, 0xfe, 0x41])), "bad.txt isn't a text file or a PNG, JPEG, GIF or WebP image.");
  assert.equal(attachmentProblem("pic.svg", "image/svg+xml", bytes("<svg/>")), "", "SVG is text");
  assert.equal(attachmentMime("image/webp"), "image/webp");
  assert.equal(attachmentMime(""), "text/plain");
  assert.equal(attachmentMime("image/svg+xml"), "text/plain");
  assert.equal(attachmentMime("text/csv"), "text/csv");
});
test("attachment file names are safe and distinct", () => {
  assert.deepEqual(safeNames(["a.png", "A.png", "a.png", "../x.png", "..\\..\\y.jpg", "CON.txt", "my photo (1).jpg", "..", "", "nul"]), [
    "a.png",
    "A-2.png",
    "a-3.png",
    "x.png",
    "y.jpg",
    "_CON.txt",
    "my_photo__1_.jpg",
    "attachment",
    "attachment-2",
    "_nul",
  ]);
});
test("main re-checks what the page sends", () => {
  assert.deepEqual(checkAttachments(undefined), []);
  const ok = { name: "a.txt", mime: "text/plain", data: toBase64(bytes("hi")) };
  assert.deepEqual(checkAttachments([ok]), [ok]);
  assert.throws(() => checkAttachments(Array(11).fill(ok)), /up to 10 files/);
  assert.throws(() => checkAttachments([{ name: "a" }]), /missing/);
  assert.throws(() => checkAttachments([{ ...ok, data: "A".repeat(Math.ceil(((MAX_TEXT + 10) * 4) / 3)) }]), /larger than 1 MB/);
});
test("base64, sizes and short names", () => {
  const b = new Uint8Array(70_000).map((_, i) => i % 256);
  const s = toBase64(b);
  assert.deepEqual(new Uint8Array(Buffer.from(s, "base64")), b);
  assert.equal(base64Size(s), b.length);
  assert.equal(base64Size(toBase64(bytes("ab"))), 2);
  assert.equal(fmtSize(500), "500 B");
  assert.equal(fmtSize(240 * 1024), "240 KB");
  assert.equal(fmtSize(3.5 * 1024 * 1024), "3.5 MB");
  assert.equal(middle("short.png"), "short.png");
  const m = middle("a-very-long-file-name-for-a-diagram.png");
  assert.equal(m.length, 28);
  assert.ok(m.endsWith("diagram.png") && m.includes("…"));
});
