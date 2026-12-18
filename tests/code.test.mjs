import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { codeLanguage, markdownFile } from "../src/model.ts";
import { formatCode } from "../src/format.ts";
import * as modes from "../src/modes.ts";
import { StringStream } from "@codemirror/language";

const table = [
  [["json"], "json", "JSON", "json"],
  [["jsonc"], "jsonc", "JSON", "jsonc"],
  [["ts", "mts", "cts"], "typescript", "TypeScript", "typescript"],
  [["tsx"], "tsx", "TypeScript", "typescript"],
  [["js", "mjs", "cjs"], "javascript", "JavaScript", "babel"],
  [["jsx"], "jsx", "JavaScript", "babel"],
  [["py"], "python", "Python", undefined],
  [["yaml", "yml"], "yaml", "YAML", "yaml"],
  [["sh", "bash", "zsh"], "shell", "Shell", undefined],
  [["html", "htm"], "html", "HTML", "html"],
  [["css"], "css", "CSS", "css"],
];

test("codeLanguage knows every extension in the table, in any case", () => {
  for (const [exts, id, label, parser] of table)
    for (const ext of exts)
      for (const path of ["/a/file." + ext, "C:\\a\\FILE." + ext.toUpperCase(), "x.min." + ext]) {
        const lang = codeLanguage(path);
        assert.ok(lang, path);
        assert.equal(lang.id, id, path);
        assert.equal(lang.label, label, path);
        assert.equal(lang.parser, parser, path);
      }
  assert.equal(codeLanguage("/skills/x/CONFIG.JSON")?.id, "json");
});

test("codeLanguage leaves Markdown, text and unknown files alone", () => {
  for (const path of ["/a/SKILL.md", "notes.txt", "/a/README", "data.json.bak", "tsconfig.tsbuildinfo", "/a.json/README", ".bashrc", ""])
    assert.equal(codeLanguage(path), undefined, path);
});

test("markdownFile is unchanged", () => {
  for (const p of ["a.md", "A.MD", "x.markdown", "x.mdown", "x.mkd", "x.mdx"]) assert.equal(markdownFile(p), true, p);
  for (const p of ["a.txt", "a.json", "a.ts", "README", "a.md.bak"]) assert.equal(markdownFile(p), false, p);
});

const json = (text) => formatCode(text, codeLanguage("x.json"));

test("formatCode pretty-prints JSON and keeps literals as written", async () => {
  const r = await json('{"name":"x","count":1.0, "tags":["a"]}');
  assert.equal(r.note, "formatted");
  assert.equal(r.text, '{\n  "name": "x",\n  "count": 1.0,\n  "tags": ["a"]\n}\n');
  const nested = await json('{"a":{"b":[1,{"c":"{x"}]},"d":{}} // {');
  assert.equal(nested.text, '{\n  "a": {\n    "b": [\n      1,\n      {\n        "c": "{x"\n      }\n    ]\n  },\n  "d": {}\n} // {\n');
});

test("formatCode formats .jsonc", async () => {
  const r = await formatCode('{"a":1, /* c */ "b":2}', codeLanguage("x.jsonc"));
  assert.equal(r.note, "formatted");
  assert.match(r.text, /\/\* c \*\//);
});

test("formatCode keeps comments in JSON and reports unchanged text as same", async () => {
  const src = '{\n  // comment\n  "a": 1\n}\n';
  const r = await json(src);
  assert.equal(r.text, src);
  assert.equal(r.note, "same");
  // Only one-line (minified) JSON has its objects opened up.
  const inline = '{\n  "paths": { "@/*": ["src/*"] }\n}\n';
  assert.deepEqual(await json(inline), { text: inline, note: "same" });
});

test("formatCode formats TypeScript", async () => {
  const r = await formatCode("const  total:number=1 // sum\n", codeLanguage("total.ts"));
  assert.equal(r.text, "const total: number = 1; // sum\n");
  assert.equal(r.note, "formatted");
});

test("formatCode formats JavaScript, YAML, CSS and HTML", async () => {
  assert.equal((await formatCode("let a=[1,2]", codeLanguage("a.js"))).text, "let a = [1, 2];\n");
  assert.equal((await formatCode("a:   1\nb:  [x,y]\n", codeLanguage("a.yaml"))).text, "a: 1\nb: [x, y]\n");
  assert.equal((await formatCode("a{color:red}", codeLanguage("a.css"))).text, "a {\n  color: red;\n}\n");
  const html = await formatCode("<div><p>hi</p></div>", codeLanguage("a.html"));
  assert.equal(html.note, "formatted");
  assert.match(html.text, /<div>/);
});

test("formatCode keeps CRLF line endings", async () => {
  const r = await formatCode("let a=1\r\nlet b=2\r\n", codeLanguage("a.js"));
  assert.equal(r.text, "let a = 1;\r\nlet b = 2;\r\n");
});

test("formatCode strips the BOM before formatting and leaves it to the caller", async () => {
  const r = await json('\uFEFF{"a":1}');
  assert.equal(r.text, '{\n  "a": 1\n}\n');
});

test("formatCode shows Python and shell as saved", async () => {
  const src = "print( 'hi' )\n";
  assert.deepEqual(await formatCode(src, codeLanguage("a.py")), { text: src, note: "unsupported" });
  assert.deepEqual(await formatCode("echo  hi", codeLanguage("a.sh")), { text: "echo  hi", note: "unsupported" });
});

test("formatCode doesn't format very large files", async () => {
  const big = "[" + "1,".repeat(500_001) + "1]";
  assert.deepEqual(await json(big), { text: big, note: "large" });
});

test("formatCode turns a parse error into a failed note with a short reason", async () => {
  const r = await json("{ oops");
  assert.equal(r.text, "{ oops");
  assert.equal(r.note, "failed");
  assert.ok(r.reason && r.reason.length <= 120 && !r.reason.includes("\n"), r.reason);
});

test("code colours have 4.5:1 contrast with the paper in every built-in theme", async () => {
  const css = await readFile(new URL("../src/style.css", import.meta.url), "utf8");
  // The theme's own block: the one with this selector that sets --paper.
  const block = (sel) => css.split(sel + " {").slice(1).map((b) => b.split("}")[0]).find((b) => b.includes("--paper:"));
  const vars = (text) => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  const base = vars(block(":root"));
  const light = vars(css.slice(css.indexOf("/* Code files (light palette). */")).split("}")[0]);
  const names = ["--syntax-keyword", "--syntax-string", "--syntax-number", "--syntax-property", "--syntax-type", "--syntax-function"];
  const themes = {
    Midnight: base,
    Sage: { ...base, ...vars(block(':root[data-theme="Sage"]')), ...light },
    Paper: { ...base, ...vars(block(':root[data-theme="Paper"]')), ...light },
    Graphite: { ...base, ...vars(block(':root[data-theme="Graphite"]')) },
    Espresso: { ...base, ...vars(block(':root[data-theme="Espresso"]')) },
  };
  for (const [theme, v] of Object.entries(themes))
    for (const n of names) {
      assert.ok(v[n], theme + " " + n);
      assert.ok(ratio(v[n], v["--paper"]) >= 4.5, theme + " " + n + " " + ratio(v[n], v["--paper"]).toFixed(2));
    }
  assert.equal(new Set(names.map((n) => base[n])).size, names.length);
  assert.equal(new Set(names.map((n) => light[n])).size, names.length);
});

/** [text, token] pairs for each line, from a stream mode. */
function tokens(mode, text) {
  const state = mode.startState(2);
  const out = [];
  for (const line of text.split("\n")) {
    const s = new StringStream(line, 2, 2);
    while (!s.eol()) {
      s.start = s.pos;
      const t = mode.token(s, state);
      if (t) out.push([s.current(), t]);
    }
  }
  return out;
}

test("the JSON, YAML, Python and shell modes name keys, strings, numbers, keywords and comments", () => {
  assert.deepEqual(tokens(modes.json, '{"name": "x", "n": -1.5e3, "ok": true, "z": null} // c'), [
    ['"name"', "propertyName"],
    ['"x"', "string"],
    ['"n"', "propertyName"],
    ["-1.5e3", "number"],
    ['"ok"', "propertyName"],
    ["true", "bool"],
    ['"z"', "propertyName"],
    ["null", "null"],
    ["// c", "comment"],
  ]);
  assert.deepEqual(tokens(modes.yaml, "# top\nname: x # note\ncount: 2\nlist:\n  - 'a'\n  - true\n"), [
    ["# top", "comment"],
    ["name", "propertyName"],
    ["x ", "string"],
    ["# note", "comment"],
    ["count", "propertyName"],
    ["2", "number"],
    ["list", "propertyName"],
    ["'a'", "string"],
    ["true", "bool"],
  ]);
  assert.deepEqual(tokens(modes.python, 'def add(a):\n    """doc\n    more"""\n    return print(a, None)  # x'), [
    ["def", "keyword"],
    ["add", "variableName.function.definition"],
    ["a", "variableName"],
    ['"""doc', "string"],
    ['    more"""', "string"],
    ["return", "keyword"],
    ["print", "variableName.function"],
    ["a", "variableName"],
    ["None", "null"],
    ["# x", "comment"],
  ]);
  assert.deepEqual(tokens(modes.shell, 'if [ -n "$X" ]; then echo $HOME 2; fi # done'), [
    ["if", "keyword"],
    ['"$X"', "string"],
    ["then", "keyword"],
    ["$HOME", "atom"],
    ["2", "number"],
    ["fi", "keyword"],
    ["# done", "comment"],
  ]);
});

test("formatCode formats an empty file to itself", async () => {
  assert.deepEqual(await json(""), { text: "", note: "same" });
});
