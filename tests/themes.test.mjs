import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { installTheme, listThemes, themeResponse } from "../desktop/themes.ts";

async function fixture(t, files) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "drskilz-themes-"));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, "themes");
  const zip = path.join(tmp, "package.zip");
  await fs.writeFile(zip, zipSync(files));
  return { root, zip };
}
test("ZIP themes share local assets and can be loaded after the original is removed", async (t) => {
  const css = strToU8(
    '@font-face{font-family:Book;src:url("shared/font%20one.woff2")}',
  );
  const { root, zip } = await fixture(t, {
    "project-main/book-light.css": css,
    "project-main/book-dark.css": css,
    "project-main/shared/font one.woff2": strToU8("test font"),
    "project-main/shared/LICENSE.txt": strToU8("license"),
    "project-main/shared/base.css": css,
    "project-main/preview.html": strToU8("preview"),
  });
  const id = await installTheme(root, zip);
  assert.equal(await installTheme(root, zip), id);
  await fs.unlink(zip);
  const choices = await listThemes(root);
  assert.deepEqual(
    choices.map((t) => t.name),
    ["Book Dark", "Book Light"],
  );
  assert.notEqual(choices[0].id, choices[1].id);
  for (const choice of choices) {
    const response = await themeResponse(root, choice.url);
    assert.match(await response.text(), /shared\/font/);
    const font = await themeResponse(
      root,
      new URL("shared/font%20one.woff2", choice.url).href,
    );
    assert.equal(font.headers.get("Content-Type"), "font/woff2");
    assert.equal(await font.text(), "test font");
  }
  assert.deepEqual(
    (await fs.readdir(path.join(root, id, "project-main", "shared"))).sort(),
    ["LICENSE.txt", "base.css", "font one.woff2"],
  );
  assert.equal(
    (await themeResponse(root, new URL("preview.html", choices[0].url).href))
      .status,
    404,
  );
});
for (const name of ["no-style.md", "../outside.css", "bad:name.css"]) {
  test("Invalid ZIP leaves no partial theme: " + name, async (t) => {
    const { root, zip } = await fixture(t, { [name]: strToU8("body{}") });
    await assert.rejects(installTheme(root, zip));
    assert.deepEqual(await fs.readdir(root), []);
  });
}
