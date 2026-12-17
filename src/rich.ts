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
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { splitFrontmatter } from "./model";
import "@milkdown/kit/prose/view/style/prosemirror.css";
import remarkMath from "remark-math";
import { typingElsewhere, type Anchor, type Controller, type Mark, type Options } from "./editor";
import { previews } from "./visuals";
import { findPlain } from "./review";
/** Nodes shown as a whole (rendered, not edited as text): a quote in them marks the whole node. */
const WHOLE = new Set(["frontmatter", "math", "inlineMath", "code_block", "image"]);
/**
 * The document as one string, blocks separated by "\n". pos[i] is the document position of
 * text[i] (-1 for separators); whole[i] is the position of the whole node it belongs to, or -1.
 */
function flatten(doc: ProseNode) {
  let text = "";
  const pos: number[] = [],
    whole: number[] = [];
  const add = (s: string, p: number, node: number) => {
    for (let i = 0; i < s.length; i++) {
      pos.push(node < 0 ? p + i : node);
      whole.push(node);
    }
    text += s;
  };
  const sep = () => {
    if (text && !text.endsWith("\n")) add("\n", -1, -1);
  };
  const value = (n: ProseNode) =>
    String(n.type.name === "code_block" ? n.textContent : n.type.name === "image" ? n.attrs.alt ?? "" : n.attrs.value ?? "");
  doc.descendants((node, p) => {
    if (WHOLE.has(node.type.name)) {
      if (node.isBlock) sep();
      add(value(node), p, p);
      return false;
    }
    if (!node.isTextblock) return true;
    sep();
    node.descendants((child, off) => {
      const at = p + 1 + off;
      if (child.isText) add(child.text!, at, -1);
      else if (WHOLE.has(child.type.name)) add(value(child), at, at);
      else if (child.type.name === "hardbreak") add("\n", -1, -1);
      return false;
    });
    return false;
  });
  return { text, pos, whole };
}
/** Decorations for the review marks that can be found in the rendered document. */
function reviewDecorations(doc: ProseNode, list: Mark[]) {
  const flat = flatten(doc);
  const out: Decoration[] = [];
  for (const m of list) {
    const at = findPlain(flat.text, m.quote);
    if (typeof at === "string") continue;
    const cls = m.severity + (m.active ? " active" : "");
    const attrs = { "data-mark-id": m.id };
    const nodes = new Set<number>();
    let run: [number, number] | null = null;
    const flush = () => {
      if (run) out.push(Decoration.inline(run[0], run[1], { class: "review-mark " + cls, ...attrs }, { id: m.id }));
      run = null;
    };
    for (let i = at.from; i < at.to; i++) {
      if (flat.whole[i] >= 0) {
        flush();
        nodes.add(flat.whole[i]);
      } else if (flat.pos[i] < 0) flush();
      else if (run && run[1] === flat.pos[i]) run[1]++;
      else {
        flush();
        run = [flat.pos[i], flat.pos[i] + 1];
      }
    }
    flush();
    for (const p of nodes) {
      const n = doc.nodeAt(p);
      if (n) out.push(Decoration.node(p, p + n.nodeSize, { class: "review-block " + cls, ...attrs }, { id: m.id, node: true }));
    }
  }
  return DecorationSet.create(doc, out);
}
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
  const reviewKey = new PluginKey<DecorationSet>("review");
  const review = $prose(
    () =>
      new Plugin<DecorationSet>({
        key: reviewKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, v) {
            const next = tr.getMeta(reviewKey) as DecorationSet | undefined;
            return next ?? v.map(tr.mapping, tr.doc);
          },
        },
        props: { decorations: (state) => reviewKey.getState(state) },
        view: () => ({ update: () => o.moved?.() }),
      }),
  );
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, parent);
      ctx.set(inlineCodeAttr.key, () => ({ spellcheck: "false" }));
      ctx.set(defaultValueCtx, o.text.replace(/^\uFEFF/, ""));
      ctx.set(editorViewOptionsCtx, {
        attributes: { spellcheck: String(o.spell) },
        handleClick: (view, pos, e) => {
          const target = e.target as Element;
          const id = target.closest("[data-mark-id]")?.getAttribute("data-mark-id");
          if (id) o.pick?.(id);
          const a = target.closest("a");
          if (a) {
            e.preventDefault();
            o.link(a.getAttribute("href") || "");
            return true;
          }
          const item = target.closest("li[data-item-type=task]");
          // The checkbox scales with the document's CSS zoom (inherited --zoom); clientX is in viewport px.
          const scale = item ? parseFloat(getComputedStyle(item).getPropertyValue("--zoom")) || 1 : 1;
          if (item && e.clientX < item.getBoundingClientRect().left + 20 * scale) {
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
    .use(review)
    .create();
  const view = editor.ctx.get(editorViewCtx);
  clean = last = editor.ctx.get(serializerCtx)(view.state.doc);
  // The editor loads asynchronously; by now the user may be typing elsewhere.
  if (!typingElsewhere()) view.focus();
  let index = 0;
  const scroller = () => parent.closest("article") ?? document.scrollingElement ?? document.documentElement;
  const onMove = () => o.moved?.();
  const box = scroller();
  box.addEventListener("scroll", onMove, { passive: true });
  // Images, diagrams and formulas render late and move the text.
  const resize = new ResizeObserver(onMove);
  resize.observe(parent);
  /** Each review mark's extent in the document, and whether it marks whole nodes only. */
  function located() {
    const out = new Map<string, { from: number; to: number; nodes: number[]; text: boolean }>();
    for (const d of reviewKey.getState(view.state)?.find() ?? []) {
      const id = d.spec.id as string;
      const r = out.get(id) ?? { from: d.from, to: d.to, nodes: [], text: false };
      r.from = Math.min(r.from, d.from);
      r.to = Math.max(r.to, d.to);
      if (d.spec.node) r.nodes.push(d.from);
      else r.text = true;
      out.set(id, r);
    }
    return out;
  }
  function rect(id: string): { top: number; bottom: number } | null {
    const r = located().get(id);
    if (!r) return null;
    let top = Infinity,
      bottom = -Infinity;
    for (const p of r.nodes) {
      const dom = view.nodeDOM(p);
      if (dom instanceof Element) {
        const b = dom.getBoundingClientRect();
        top = Math.min(top, b.top);
        bottom = Math.max(bottom, b.bottom);
      }
    }
    if (r.text)
      try {
        top = Math.min(top, view.coordsAtPos(r.from, 1).top);
        bottom = Math.max(bottom, view.coordsAtPos(r.to, -1).bottom);
      } catch {}
    return top <= bottom ? { top, bottom } : null;
  }
  return {
    focus: () => view.focus(),
    marks(list) {
      view.dispatch(view.state.tr.setMeta(reviewKey, reviewDecorations(view.state.doc, list)).setMeta("addToHistory", false));
    },
    anchors() {
      const out: Anchor[] = [];
      for (const id of located().keys()) {
        const r = rect(id);
        if (r) out.push({ id, ...r });
      }
      return out;
    },
    // Test notes are shown in Source mode only.
    spans() {},
    spanAnchors: () => [],
    reveal(id) {
      const r = rect(id);
      if (!r) return;
      const el = scroller(),
        b = el.getBoundingClientRect();
      el.scrollTop += (r.top + r.bottom) / 2 - (b.top + b.height / 2);
    },
    scroll(top) {
      const el = scroller();
      if (top !== undefined) el.scrollTop = top;
      return el.scrollTop;
    },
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
      box.removeEventListener("scroll", onMove);
      resize.disconnect();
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
      CSS.highlights.delete("results");
      CSS.highlights.delete("current");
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
