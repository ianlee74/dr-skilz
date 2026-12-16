import {
  Editor,
  rootCtx,
  defaultValueCtx,
  editorViewOptionsCtx,
  editorViewCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { commonmark, inlineCodeAttr } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { history } from "@milkdown/kit/plugin/history";
import { clipboard } from "@milkdown/kit/plugin/clipboard";
import { $remark, $nodeSchema, $prose, insert } from "@milkdown/kit/utils";
import { Plugin } from "@milkdown/kit/prose/state";
import { splitFrontmatter } from "./model";
import "@milkdown/kit/prose/view/style/prosemirror.css";
import remarkMath from "remark-math";
import { typingElsewhere, type Controller, type Options } from "./editor";
import { previews } from "./visuals";
const math = $remark("mathPlugin", () => remarkMath);
// Splits a leading YAML block off before parsing and emits a `yaml` mdast node.
const frontmatterRemark = $remark(
  "frontmatterPlugin",
  () =>
    function (this: any) {
      const data = this.data();
      (data.toMarkdownExtensions ||= []).push({
        handlers: {
          yaml: (n: { value: string }) =>
            n.value ? `---\n${n.value}\n---` : "---\n---",
        },
      });
      const parse = this.parser;
      this.parser = (doc: string, file: unknown) => {
        const { yaml, body } = splitFrontmatter(doc);
        if (yaml === null) return parse(doc, file);
        const tree = parse(body, file);
        tree.children.unshift({ type: "yaml", value: yaml });
        return tree;
      };
    },
);
const frontmatter = $nodeSchema("frontmatter", () => ({
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  defining: true,
  isolating: true,
  attrs: { value: { default: "" } },
  parseDOM: [
    {
      tag: "div[data-frontmatter]",
      preserveWhitespace: "full" as const,
      getAttrs: (d: HTMLElement | string) => ({
        value: (d as HTMLElement).textContent ?? "",
      }),
    },
  ],
  toDOM: (n) => ["div", { "data-frontmatter": "" }, n.attrs.value],
  parseMarkdown: {
    match: (n) => n.type === "yaml",
    runner: (s, n, t) => {
      s.addNode(t, { value: n.value as string });
    },
  },
  toMarkdown: {
    match: (n) => n.type.name === "frontmatter",
    runner: (s, n) => {
      s.addNode("yaml", undefined, n.attrs.value);
    },
  },
}));
const guard = $prose(
  () =>
    new Plugin({
      appendTransaction(trs, _old, state) {
        if (!trs.some((t) => t.docChanged)) return null;
        const { schema, doc } = state;
        const tr = state.tr;
        let changed = false;
        doc.forEach((node, offset, i) => {
          if (node.type.name !== "frontmatter" || i === 0) return;
          const v = node.attrs.value as string;
          tr.replaceWith(
            tr.mapping.map(offset),
            tr.mapping.map(offset + node.nodeSize),
            schema.nodes.code_block.create(
              { language: "yaml" },
              v ? schema.text(v) : null,
            ),
          );
          changed = true;
        });
        if (
          doc.childCount === 1 &&
          doc.firstChild!.type.name === "frontmatter"
        ) {
          tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
          changed = true;
        }
        return changed ? tr : null;
      },
    }),
);
function formula(type: string, inline: boolean) {
  return $nodeSchema(type, () => ({
    inline,
    group: inline ? "inline" : "block",
    atom: true,
    attrs: { value: { default: "" } },
    toDOM: (n) => [
      inline ? "span" : "div",
      { "data-math": type },
      n.attrs.value,
    ],
    parseMarkdown: {
      match: (n) => n.type === type,
      runner: (s, n, t) => {
        s.addNode(t, { value: n.value });
      },
    },
    toMarkdown: {
      match: (n) => n.type.name === type,
      runner: (s, n) => {
        s.addNode(type, undefined, n.attrs.value);
      },
    },
  }));
}
const block = formula("math", false),
  inline = formula("inlineMath", true);
export async function mount(
  parent: HTMLElement,
  o: Options,
): Promise<Controller> {
  let visual = previews(o);
  let scheme = getComputedStyle(document.documentElement).colorScheme;
  let clean: string | undefined;
  let last: string | undefined;
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, parent);
      ctx.set(inlineCodeAttr.key, () => ({ spellcheck: "false" }));
      ctx.set(defaultValueCtx, o.text.replace(/^\uFEFF/, ""));
      ctx.set(editorViewOptionsCtx, {
        attributes: { spellcheck: String(o.spell) },
        handleClick: (view, pos, e) => {
          const target = e.target as Element;
          const a = target.closest("a");
          if (a) {
            e.preventDefault();
            o.link(a.getAttribute("href") || "");
            return true;
          }
          const item = target.closest("li[data-item-type=task]");
          if (item && e.clientX < item.getBoundingClientRect().left + 20) {
            const point = view.state.doc.resolve(pos);
            for (let depth = point.depth; depth > 0; depth--) {
              const node = point.node(depth);
              if (typeof node.attrs.checked === "boolean") {
                view.dispatch(
                  view.state.tr.setNodeMarkup(point.before(depth), undefined, {
                    ...node.attrs,
                    checked: !node.attrs.checked,
                  }),
                );
                return true;
              }
            }
          }
          return false;
        },
        nodeViews: visual.views,
        dispatchTransaction(
          this: import("@milkdown/kit/prose/view").EditorView,
          tr,
        ) {
          this.updateState(this.state.apply(tr));
          if (!tr.docChanged || clean === undefined) return;
          const raw = ctx.get(serializerCtx)(this.state.doc);
          if (raw === last) return;
          last = raw;
          if (raw === clean) {
            o.change(o.text);
            return;
          }
          let s = raw;
          if (o.text.startsWith("\uFEFF")) s = "\uFEFF" + s;
          if (o.text.includes("\r\n")) s = s.replace(/\r?\n/g, "\r\n");
          o.change(s);
        },
      });
    })
    .use(commonmark)
    .use(gfm)
    .use(history)
    .use(clipboard)
    .use(math)
    .use(frontmatterRemark)
    .use(frontmatter)
    .use(guard)
    .use(block)
    .use(inline)
    .create();
  const view = editor.ctx.get(editorViewCtx);
  clean = last = editor.ctx.get(serializerCtx)(view.state.doc);
  // The editor loads asynchronously; by now the user may be typing elsewhere.
  if (!typingElsewhere()) view.focus();
  let index = 0;
  return {
    focus: () => view.focus(),
    configure({ spell }) {
      const next = getComputedStyle(document.documentElement).colorScheme;
      if (scheme !== next) {
        scheme = next;
        visual = previews(o);
      }
      view.setProps({
        attributes: { spellcheck: String(spell) },
        nodeViews: visual.views,
      });
    },
    destroy() {
      CSS.highlights.clear();
      void editor.destroy();
    },
    ready: () => visual.ready(),
    insert(s, literal) {
      const { from, to } = view.state.selection;
      editor.action(
        insert(
          literal ? s : s.replace("…", () => view.state.doc.textBetween(from, to) || "text"),
          !s.includes("\n"),
        ),
      );
      view.focus();
    },
    selection() {
      const { from, to } = view.state.selection;
      return view.state.doc.textBetween(from, to, "\n");
    },
    search(q, step) {
      CSS.highlights.clear();
      if (!q) return "";
      const ranges: Range[] = [];
      const walker = document.createTreeWalker(parent, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        if (
          n.parentElement?.closest(
            "style,script,button,annotation,.katex-mathml,[hidden]",
          )
        )
          continue;
        const str = n.textContent!.toLowerCase();
        for (
          let i = str.indexOf(q.toLowerCase());
          i >= 0;
          i = str.indexOf(q.toLowerCase(), i + q.length)
        ) {
          const r = new Range();
          r.setStart(n, i);
          r.setEnd(n, i + q.length);
          ranges.push(r);
        }
      }
      if (!ranges.length) return "0 matches";
      index = step ? (index + step + ranges.length) % ranges.length : 0;
      CSS.highlights.set("results", new Highlight(...ranges));
      CSS.highlights.set("current", new Highlight(ranges[index]));
      if (step || !o.base)
        ranges[index].startContainer.parentElement?.scrollIntoView({
          block: "center",
        });
      return index + 1 + " of " + ranges.length;
    },
  };
}
