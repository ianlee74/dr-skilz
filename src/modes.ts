import type { StreamParser, StringStream } from "@codemirror/language";

// Small stream tokenizers for the languages whose CodeMirror packages aren't
// installed (JSON, YAML, Python, shell). They only colour; token names are
// @lezer/highlight tag names, so codeHighlight styles them.

const NUMBER = /^-?(?:0[xob][\da-f_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?)j?/i;

export const json: StreamParser<{ comment: boolean }> = {
  name: "json",
  startState: () => ({ comment: false }),
  token(stream, state) {
    if (state.comment) {
      if (stream.skipTo("*/")) {
        stream.pos += 2;
        state.comment = false;
      } else stream.skipToEnd();
      return "comment";
    }
    if (stream.eatSpace()) return null;
    if (stream.match("//")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match("/*")) {
      state.comment = true;
      return "comment";
    }
    const q = stream.peek();
    if (q === '"' || q === "'") {
      stream.next();
      let c;
      while ((c = stream.next()) != null && c !== q) if (c === "\\") stream.next();
      return stream.match(/^\s*:/, false) ? "propertyName" : "string";
    }
    if (stream.match(NUMBER)) return "number";
    if (stream.match(/^(true|false)\b/)) return "bool";
    if (stream.match(/^null\b/)) return "null";
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "//", block: { open: "/*", close: "*/" } } },
};

const scalarEnd = /^\s*(?:#|$|,|\]|\})/;
export const yaml: StreamParser<{ value: boolean }> = {
  name: "yaml",
  startState: () => ({ value: false }),
  token(stream, state) {
    if (stream.sol()) {
      state.value = false;
      if (stream.match(/^(---|\.\.\.)(\s|$)/)) return "meta";
    }
    if (stream.eatSpace()) return null;
    if (stream.peek() === "#" && (stream.pos === 0 || /\s/.test(stream.string[stream.pos - 1]))) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^-(?=\s|$)/)) return null;
    if (stream.match(/^[&*][^\s,\]}]+/) || stream.match(/^![^\s]*/)) return "meta";
    const q = stream.peek();
    if (q === '"' || q === "'") {
      stream.next();
      let c;
      while ((c = stream.next()) != null && c !== q) if (c === "\\" && q === '"') stream.next();
      if (!state.value && stream.match(/^\s*:(?=\s|$)/, false)) return "propertyName";
      return "string";
    }
    if (!state.value && stream.match(/^[^\s#'"[\]{},][^#]*?(?=\s*:(\s|$))/)) return "propertyName";
    if (stream.match(/^:(?=\s|$)/)) {
      state.value = true;
      return null;
    }
    if (/[[\]{},|>]/.test(q ?? "")) {
      stream.next();
      return null;
    }
    if (stream.match(NUMBER) && stream.match(scalarEnd, false)) return "number";
    if (stream.match(/^(true|false|yes|no|on|off)\b/i) && stream.match(scalarEnd, false)) return "bool";
    if (stream.match(/^(null|~)/) && stream.match(scalarEnd, false)) return "null";
    // A plain scalar runs to a comment, the end of the line or flow punctuation.
    stream.eatWhile(/[^#,[\]{}]/);
    if (stream.peek() === "#" && !/\s/.test(stream.string[stream.pos - 1])) {
      stream.next();
      stream.eatWhile(/[^\s,[\]{}]/);
    }
    if (stream.current() === "") stream.next();
    return "string";
  },
  languageData: { commentTokens: { line: "#" } },
};

const pyKeywords = new Set(
  "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case".split(" "),
);
type PyState = { string: string | null; raw: boolean; next: "def" | "class" | null };
function pyString(stream: StringStream, state: PyState) {
  const end = state.string!;
  while (!stream.eol()) {
    if (stream.match(end)) {
      state.string = null;
      return "string";
    }
    const c = stream.next();
    if (c === "\\" && !state.raw) stream.next();
  }
  if (end.length === 1) state.string = null;
  return "string";
}
export const python: StreamParser<PyState> = {
  name: "python",
  startState: () => ({ string: null, raw: false, next: null }),
  token(stream, state) {
    if (state.string) return pyString(stream, state);
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*/)) return "comment";
    const str = stream.match(/^([rbuf]{0,2})('''|"""|'|")/i) as RegExpMatchArray | null;
    if (str) {
      state.string = str[2];
      state.raw = /r/i.test(str[1]);
      return pyString(stream, state);
    }
    if (stream.match(/^@[\w.]+/)) return "meta";
    if (stream.match(NUMBER)) return "number";
    const word = stream.match(/^[A-Za-z_]\w*/) as RegExpMatchArray | null;
    if (word) {
      const w = word[0];
      const next = state.next;
      state.next = null;
      if (next === "def") return "variableName.function.definition";
      if (next === "class") return "className";
      if (w === "def" || w === "class") {
        state.next = w;
        return "keyword";
      }
      if (pyKeywords.has(w)) return "keyword";
      if (w === "True" || w === "False") return "bool";
      if (w === "None") return "null";
      if (w === "self" || w === "cls") return "variableName.special";
      if (stream.match(/^\s*\(/, false)) return "variableName.function";
      return "variableName";
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "#" } },
};

const shKeywords = new Set(
  "if then else elif fi for while until do done case esac in function select return export local readonly declare unset break continue exit source time".split(" "),
);
type ShState = { quote: string | null };
function shQuoted(stream: StringStream, state: ShState) {
  const q = state.quote!;
  while (!stream.eol()) {
    const c = stream.next();
    if (c === q) {
      state.quote = null;
      return "string";
    }
    if (c === "\\" && q === '"') stream.next();
  }
  return "string";
}
export const shell: StreamParser<ShState> = {
  name: "shell",
  startState: () => ({ quote: null }),
  token(stream, state) {
    if (state.quote) return shQuoted(stream, state);
    if (stream.eatSpace()) return null;
    if (stream.peek() === "#" && (stream.pos === 0 || /\s/.test(stream.string[stream.pos - 1]))) {
      stream.skipToEnd();
      return "comment";
    }
    const q = stream.peek();
    if (q === "'" || q === '"') {
      stream.next();
      state.quote = q;
      return shQuoted(stream, state);
    }
    if (stream.match(/^\$(\{[^}]*\}|\w+|[@*#?$!0-9-])/)) return "atom";
    if (stream.match(/^\d+(?=[\s;|&)<>]|$)/)) return "number";
    const word = stream.match(/^[\w.-]+/) as RegExpMatchArray | null;
    if (word) {
      if (shKeywords.has(word[0])) return "keyword";
      if (stream.match(/^\s*\(\)/, false)) return "variableName.function.definition";
      return null;
    }
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "#" } },
};
