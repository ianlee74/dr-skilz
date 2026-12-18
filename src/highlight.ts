import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

// A non-fallback highlighter replaces minimalSetup's defaultHighlightStyle,
// whose colors are hard-coded for light themes. Colors here come from theme
// CSS variables (--syntax-*), so theme switches need no reconfiguration.
export const markdownHighlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.processingInstruction, color: "var(--syntax-mark)" },
    { tag: tags.contentSeparator, color: "var(--syntax-rule)" },
    { tag: [tags.url, tags.labelName], color: "var(--syntax-link)" },
    { tag: tags.url, textDecoration: "underline" },
    {
      tag: [tags.comment, tags.string, tags.escape, tags.character],
      color: "var(--syntax-comment)",
    },
    { tag: tags.heading, fontWeight: "bold", textDecoration: "underline" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: tags.link, textDecoration: "underline" },
  ]),
);

// Code files: keywords, strings, numbers, comments, properties, types and
// functions, each in its own theme colour.
export const codeHighlight = syntaxHighlighting(
  HighlightStyle.define([
    {
      tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.modifier, tags.definitionKeyword, tags.moduleKeyword],
      color: "var(--syntax-keyword)",
    },
    { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character], color: "var(--syntax-string)" },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--syntax-number)" },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--syntax-comment)", fontStyle: "italic" },
    { tag: [tags.propertyName, tags.attributeName], color: "var(--syntax-property)" },
    { tag: [tags.typeName, tags.className, tags.namespace, tags.tagName], color: "var(--syntax-type)" },
    { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--syntax-function)" },
    { tag: [tags.meta, tags.processingInstruction, tags.escape], color: "var(--syntax-mark)" },
    { tag: tags.invalid, color: "var(--bad)" },
  ]),
);
