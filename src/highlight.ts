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
