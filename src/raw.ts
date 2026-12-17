import { EditorView, minimalSetup } from "codemirror";
import { lineNumbers, highlightActiveLine, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { Compartment, StateEffect, StateField, Text, type EditorState } from "@codemirror/state";
import { SearchCursor } from "@codemirror/search";
import { markdownHighlight } from "./highlight";
import { typingElsewhere, type Anchor, type Controller, type Mark, type Options, type Span } from "./editor";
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
type Placed = { id: string; from: number; to: number; active: boolean };
/** Line spans from 1-based line numbers, clamped to the document; positions are each line's start. */
function placeSpans(doc: Text, list: Span[]): Placed[] {
  const at = (n: number) => doc.line(Math.max(1, Math.min(doc.lines, Math.round(n) || 1))).from;
  return list.map((s) => {
    const from = at(s.line);
    return { id: s.id, from, to: Math.max(from, at(s.endLine)), active: s.active };
  });
}
function spanDecorations(state: EditorState, list: Placed[]): DecorationSet {
  const ranges = [];
  for (const s of list) {
    const cls = "eval-span" + (s.active ? " active" : "");
    for (let n = state.doc.lineAt(s.from).number, last = state.doc.lineAt(s.to).number; n <= last; n++)
      ranges.push(Decoration.line({ class: cls }).range(state.doc.line(n).from));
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
  // Test-note spans, kept apart from review marks and search results.
  const setSpans = StateEffect.define<Span[]>();
  const spanField = StateField.define<{ list: Placed[]; deco: DecorationSet }>({
    create: () => ({ list: [], deco: Decoration.none }),
    update(v, tr) {
      for (const e of tr.effects)
        if (e.is(setSpans)) {
          const list = placeSpans(tr.state.doc, e.value);
          return { list, deco: spanDecorations(tr.state, list) };
        }
      if (!tr.docChanged || !v.list.length) return v;
      const list = v.list.map((s) => {
        const from = tr.state.doc.lineAt(tr.changes.mapPos(s.from, -1)).from;
        return { ...s, from, to: Math.max(from, tr.state.doc.lineAt(tr.changes.mapPos(s.to, -1)).from) };
      });
      return { list, deco: spanDecorations(tr.state, list) };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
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
      spanField,
      highlightActiveLine(),
      numbers.of(o.lines ? lineNumbers() : []),
      wrapping.of(o.wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged)
          o.change(u.state.doc.toString().replaceAll("\n", newline));
        if (u.docChanged || u.viewportChanged || u.geometryChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setReview) || e.is(setSpans))))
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
  /** Client pixels for a range, falling back to the line block when it is outside the viewport. */
  function place(id: string, start: number, end: number): Anchor {
    const { from, to } = view.viewport;
    const a = start >= from && start <= to ? view.coordsAtPos(start, 1) : null;
    const b = end >= from && end <= to ? view.coordsAtPos(end, -1) : null;
    const top = a ? a.top : view.lineBlockAt(start).top + view.documentTop;
    const bottom = b ? b.bottom : view.lineBlockAt(end).bottom + view.documentTop;
    return { id, top, bottom: Math.max(top, bottom) };
  }
  return {
    focus: () => view.focus(),
    spans(list) {
      view.dispatch({ effects: setSpans.of(list) });
    },
    spanAnchors() {
      return view.state.field(spanField).list.map((s) => place(s.id, s.from, view.state.doc.lineAt(s.to).to));
    },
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
      for (const r of located()) out.push(place(r.id, r.from, r.to));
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
