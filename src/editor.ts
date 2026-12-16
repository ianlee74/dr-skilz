export type Options = {
  text: string;
  base: string;
  spell: boolean;
  wrap: boolean;
  lines: boolean;
  change: (s: string) => void;
  raw: () => void;
  link: (s: string) => void;
};
export type Controller = {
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
