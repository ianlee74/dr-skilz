import { EditorView, minimalSetup } from "codemirror";
import { lineNumbers, highlightActiveLine, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { Compartment, StateEffect, StateField, Text, type EditorState } from "@codemirror/state";
import { SearchCursor } from "@codemirror/search";
import { markdownHighlight } from "./highlight";
import { typingElsewhere, type Anchor, type Controller, type Mark, type Options } from "./editor";
import { findSource } from "./review";
/** Review marks, kept apart from search results so neither clears the other. */
function reviewMarks(state: EditorState, list: Mark[]): DecorationSet {
  const doc = state.doc.toString();
  const bom = doc.startsWith("﻿") ? 1 : 0;
  const ranges = [];
  for (const m of list) {
    const at = findSource(doc, m.quote);
    if (typeof at === "string" || at.from === at.to) continue;
    ranges.push(
      Decoration.mark({
        class: "review-mark " + m.severity + (m.active ? " active" : ""),
        attributes: { "data-mark-id": m.id },
        id: m.id,
      }).range(at.from + bom, at.to + bom),
    );
  }
  return Decoration.set(ranges, true);
}
export function mount(parent: HTMLElement, o: Options): Controller {
  const set = StateEffect.define<string>();
  const marks = StateField.define({
    create: () => Decoration.none,
    update(v, tr) {
      for (const e of tr.effects)
        if (e.is(set))
          return e.value
            ? Decoration.set(
                [
                  ...new SearchCursor(
                    tr.state.doc,
                    e.value,
                    0,
                    undefined,
                    (x) => x.toLowerCase(),
                  ),
                ].map((m) =>
                  Decoration.mark({ class: "found" }).range(m.from, m.to),
                ),
              )
            : Decoration.none;
      return v.map(tr.changes);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  const setReview = StateEffect.define<Mark[]>();
  const review = StateField.define({
    create: () => Decoration.none,
    update(v, tr) {
      for (const e of tr.effects) if (e.is(setReview)) return reviewMarks(tr.state, e.value);
      return v.map(tr.changes);
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  let index = 0;
  const numbers = new Compartment(),
    wrapping = new Compartment();
  const newline = o.text.includes("\r\n") ? "\r\n" : "\n";
  const view = new EditorView({
    doc: Text.of(o.text.split(/\r?\n/)),
    parent,
    extensions: [
      minimalSetup,
      keymap.of([indentWithTab]),
      markdown(),
      markdownHighlight,
      marks,
      review,
      highlightActiveLine(),
      numbers.of(o.lines ? lineNumbers() : []),
      wrapping.of(o.wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged)
          o.change(u.state.doc.toString().replaceAll("\n", newline));
        if (u.docChanged || u.viewportChanged || u.geometryChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setReview))))
          o.moved?.();
      }),
      EditorView.domEventHandlers({
        click(e) {
          const id = (e.target as Element).closest?.("[data-mark-id]")?.getAttribute("data-mark-id");
          if (id) o.pick?.(id);
          return false;
        },
      }),
    ],
  });
  const onScroll = () => o.moved?.();
  view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
  if (!typingElsewhere()) view.focus();
  /** Each review mark's id and range. */
  function located() {
    const out: { id: string; from: number; to: number }[] = [];
    view.state.field(review).between(0, view.state.doc.length, (from, to, d) => {
      out.push({ id: d.spec.id, from, to });
    });
    return out;
  }
  return {
    focus: () => view.focus(),
    configure({ lines, wrap }) {
      view.dispatch({
        effects: [
          numbers.reconfigure(lines ? lineNumbers() : []),
          wrapping.reconfigure(wrap ? EditorView.lineWrapping : []),
        ],
      });
    },
    destroy() {
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.destroy();
    },
    ready: async () => {},
    marks(list) {
      view.dispatch({ effects: setReview.of(list) });
    },
    anchors() {
      const out: Anchor[] = [];
      for (const r of located()) {
        const { from, to } = view.viewport;
        const a = r.from >= from && r.from <= to ? view.coordsAtPos(r.from, 1) : null;
        const b = r.to >= from && r.to <= to ? view.coordsAtPos(r.to, -1) : null;
        const top = a ? a.top : view.lineBlockAt(r.from).top + view.documentTop;
        const bottom = b ? b.bottom : view.lineBlockAt(r.to).bottom + view.documentTop;
        out.push({ id: r.id, top, bottom: Math.max(top, bottom) });
      }
      return out;
    },
    reveal(id) {
      const r = located().find((x) => x.id === id);
      if (r) view.dispatch({ effects: EditorView.scrollIntoView(r.from, { y: "center" }) });
    },
    scroll(top) {
      if (top !== undefined) view.scrollDOM.scrollTop = top;
      return view.scrollDOM.scrollTop;
    },
    selection() {
      const sel = view.state.selection.main;
      return view.state.sliceDoc(sel.from, sel.to);
    },
    insert(s, literal) {
      const sel = view.state.selection.main;
      view.dispatch(
        view.state.replaceSelection(
          literal ? s : s.replace("…", () => view.state.sliceDoc(sel.from, sel.to) || "text"),
        ),
      );
      view.focus();
    },
    search(q, step) {
      view.dispatch({ effects: set.of(q) });
      if (!q) return "";
      const matches = [
        ...new SearchCursor(view.state.doc, q, 0, undefined, (x) =>
          x.toLowerCase(),
        ),
      ];
      if (!matches.length) return "0 matches";
      index = step ? (index + step + matches.length) % matches.length : 0;
      const m = matches[index];
      view.dispatch({
        selection: { anchor: m.from, head: m.to },
        scrollIntoView: true,
      });
      return index + 1 + " of " + matches.length;
    },
  };
}
