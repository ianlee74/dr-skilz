export type Options = {
  text: string;
  base: string;
  spell: boolean;
  wrap: boolean;
  lines: boolean;
  change: (s: string) => void;
  raw: () => void;
  link: (s: string) => void;
  /** The user clicked a review mark. */
  pick?: (id: string) => void;
  /** Scroll, resize, document or layout change: review mark positions may have moved. */
  moved?: () => void;
  /** A code file's language id (codeLanguage in model.ts): colours for that language instead of Markdown. */
  language?: string;
  /** Show the code formatted for reading (the code file's formatted view). */
  formatted?: boolean;
};
/** A review comment to highlight: its quote is markdown source. */
export type Mark = { id: string; quote: string; severity: "high" | "medium" | "low"; active: boolean };
/** Where a located mark is on screen, in client (viewport) pixels. */
export type Anchor = { id: string; top: number; bottom: number };
/** A run of whole lines to mark, by 1-based line number (a test note's case or trigger). Ids start with "note:". */
export type Span = { id: string; line: number; endLine: number; active: boolean };
export type Controller = {
  /** Replaces every review mark; [] clears them. */
  marks: (list: Mark[]) => void;
  /** The marks that were located and are laid out; unlocated ones are left out. */
  anchors: () => Anchor[];
  /** Replaces every line span; [] clears them. */
  spans: (list: Span[]) => void;
  /** Where each span's first line starts and last line ends, in client pixels. */
  spanAnchors: () => Anchor[];
  /** Scrolls a mark to the middle without moving focus or the selection. */
  reveal: (id: string) => void;
  /** Reads, or sets, the scroll offset of the editor's own scroll container. */
  scroll: (top?: number) => number;
  focus: () => void;
  configure: (options: Pick<Options, "lines" | "wrap" | "spell">) => void;
  destroy: () => void;
  /** Inserts at the cursor. Unless literal, "…" stands for the selected text. */
  insert: (s: string, literal?: boolean) => void;
  /** The selected text, or "". */
  selection: () => string;
  search: (q: string, step: number) => string;
  ready: () => Promise<unknown>;
};
/** True while the user is typing in some other field, which an editor shouldn't take focus from. */
export function typingElsewhere() {
  const a = document.activeElement as HTMLElement | null;
  return !!a && (a.matches("input, textarea, select") || a.isContentEditable);
}
export const tasks: Record<string, string> = {
  Heading: "## …",
  Bold: "**…**",
  Italic: "*…*",
  Strikethrough: "~~…~~",
  "Bullet List": "- …",
  Quote: "> …",
  Link: "[…](https://example.com)",
  Image: "![…](assets/image.png)",
  Table: "| Column | Value |\n| --- | --- |\n| … | 1 |",
  "Code Block": "```js\n…\n```",
  "Mermaid Diagram": "```mermaid\nflowchart LR\n A --> B\n```",
  "Math Block": "$$\nx^2\n$$",
};
