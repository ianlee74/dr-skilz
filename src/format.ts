import type { Plugin } from "prettier";
import type { CodeLang } from "./model";

export type Formatted = {
  /** The text to show: formatted, or the file as saved (without a BOM). */
  text: string;
  note: "formatted" | "same" | "unsupported" | "large" | "failed";
  /** For "failed": the first line of the error, at most 120 characters. */
  reason?: string;
};
const LIMIT = 1_000_000;
/** Imports only the Prettier plugins a parser needs; each is its own lazy chunk. */
function plugins(parser: string): Promise<unknown>[] {
  const estree = () => import("prettier/plugins/estree");
  const babel = () => import("prettier/plugins/babel");
  const postcss = () => import("prettier/plugins/postcss");
  switch (parser) {
    case "typescript":
      return [import("prettier/plugins/typescript"), estree()];
    case "yaml":
      return [import("prettier/plugins/yaml")];
    case "css":
      return [postcss()];
    case "html":
      return [import("prettier/plugins/html"), postcss(), babel(), estree()];
    default:
      return [babel(), estree()];
  }
}
/**
 * Puts a line break after every "{" outside strings and comments, so Prettier
 * lays every JSON object out one key per line (it keeps an object on one line
 * when its first key is on the same line as "{"). Only whitespace is added.
 */
export function expandObjects(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && text[i + 1] === "/") {
      const j = text.indexOf("\n", i);
      const end = j < 0 ? text.length : j;
      out += text.slice(i, end);
      i = end;
    } else if (c === "/" && text[i + 1] === "*") {
      const j = text.indexOf("*/", i + 2);
      const end = j < 0 ? text.length : j + 2;
      out += text.slice(i, end);
      i = end;
    } else {
      out += c;
      i++;
      if (c === "{" && !/^[ \t]*\r?\n/.test(text.slice(i, i + 80))) out += "\n";
    }
  }
  return out;
}
/** Formats code for reading with Prettier's defaults. Never throws: problems come back as a note with the text as saved. */
export async function formatCode(source: string, lang: CodeLang | undefined): Promise<Formatted> {
  const text = source.startsWith("﻿") ? source.slice(1) : source;
  if (!lang?.parser) return { text, note: "unsupported" };
  if (text.length > LIMIT) return { text, note: "large" };
  const parser = lang.parser;
  let format: (s: string, o: object) => Promise<string>, loaded: Plugin[];
  try {
    const [standalone, ...mods] = await Promise.all([import("prettier/standalone"), ...plugins(parser)]);
    format = standalone.format;
    loaded = mods.map((m) => ((m as { default?: Plugin }).default ?? m) as Plugin);
  } catch {
    return { text, note: "failed", reason: "Formatter unavailable" };
  }
  try {
    // Minified JSON (all on one line) is opened up; a file that already has lines keeps Prettier's own layout.
    const minified = (parser === "json" || parser === "jsonc") && !text.trimEnd().includes("\n");
    const formatted = await format(minified ? expandObjects(text) : text, {
      parser,
      plugins: loaded,
      endOfLine: text.includes("\r\n") ? "crlf" : "lf",
    });
    return { text: formatted, note: formatted === text ? "same" : "formatted" };
  } catch (e) {
    const reason = String((e as Error)?.message ?? e).split(/\r?\n/)[0].trim().slice(0, 120);
    return { text, note: "failed", reason };
  }
}
