import { EditorView, minimalSetup } from "codemirror";
import { lineNumbers, highlightActiveLine, keymap, showPanel } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Decoration, type DecorationSet } from "@codemirror/view";
import { Compartment, StateEffect, StateField, Text, type EditorState, type Transaction } from "@codemirror/state";
import { SearchCursor } from "@codemirror/search";
import { codeHighlight, markdownHighlight } from "./highlight";
import { languageById } from "./model";
import type { Formatted } from "./format";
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
/** A change the user made (typing, deleting, moving text, undo, redo, paste or drop), as opposed to a change made by code. */
const byUser = (t: Transaction) => ["input", "delete", "move", "undo", "redo"].some((e) => t.isUserEvent(e));
/** The note above the formatted view, for each state. */
export function codeNote(label: string, f: Formatted | "edited"): string {
  if (f === "edited") return label + " · Edited. Saving writes the formatted version with your changes.";
  switch (f.note) {
    case "formatted":
      return label + " · Formatted for reading. The file changes only if you edit here.";
    case "same":
      return label + " · Already formatted.";
    case "unsupported":
      return label + " · Dr Skilz can't format " + label + " yet, so it's shown as saved.";
    case "large":
      return label + " · This file is too large to format, so it's shown as saved.";
    case "failed":
      return label + " · Couldn't format this file, so it's shown as saved: " + f.reason;
  }
}
export async function mount(parent: HTMLElement, o: Options): Promise<Controller> {
  const lang = o.language ? languageById(o.language) : undefined;
  // The formatted view: what Prettier made of the file, shown until the user edits it.
  const fmt = lang && o.formatted ? await (await import("./format")).formatCode(o.text, lang) : undefined;
  /** The formatted text as the editor holds it (LF); only set when it differs from the file. */
  const formattedDoc = fmt?.note === "formatted" ? fmt.text.replaceAll("\r\n", "\n") : undefined;
  let edited = false;
  const bom = fmt && o.text.startsWith("﻿") ? "﻿" : "";
  /** Line spans count the file's lines, so they're placed only while the editor shows the file's own text. */
  const placeable = () => formattedDoc === undefined || edited;
  let spanList: Span[] = [];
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
    wrapping = new Compartment(),
    language = new Compartment();
  const newline = o.text.includes("\r\n") ? "\r\n" : "\n";
  const note = document.createElement("div");
  note.className = "code-note";
  note.setAttribute("aria-live", "polite");
  if (fmt && lang) note.textContent = codeNote(lang.label, fmt);
  /** Re-places or hides the line spans once the update that changed placeable() is over. */
  const respan = () => queueMicrotask(() => alive && view.dispatch({ effects: setSpans.of(placeable() ? spanList : []) }));
  let alive = true;
  const view = new EditorView({
    doc: Text.of((fmt ? fmt.text : o.text).split(/\r?\n/)),
    parent,
    extensions: [
      minimalSetup,
      keymap.of([indentWithTab]),
      lang ? [language.of([]), codeHighlight] : [markdown(), markdownHighlight],
      fmt ? showPanel.of(() => ({ dom: note, top: true })) : [],
      marks,
      review,
      spanField,
      highlightActiveLine(),
      numbers.of(o.lines ? lineNumbers() : []),
      wrapping.of(o.wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged && !fmt) o.change(u.state.doc.toString().replaceAll("\n", newline));
        // The formatted view changes the file only for the user's own edits.
        else if (u.docChanged && u.transactions.some(byUser)) {
          const text = u.state.doc.toString();
          const was = edited;
          if (formattedDoc !== undefined && text === formattedDoc) {
            // Undone back to the formatted text: the file is as it was when the view opened.
            edited = false;
            o.change(o.text);
          } else {
            edited = true;
            o.change(bom + text.replaceAll("\n", newline));
          }
          if (formattedDoc !== undefined && was !== edited) {
            note.textContent = codeNote(lang!.label, edited ? "edited" : fmt!);
            respan();
          }
        }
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
  // The language loads in its own chunk; until then (or if it fails) the code is plain text.
  const languageReady = lang
    ? import("./languages")
        .then((m) => m.loadLanguage(lang.id))
        .then((ext) => alive && view.dispatch({ effects: language.reconfigure(ext) }))
        .catch(() => {})
    : Promise.resolve();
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
      spanList = list;
      view.dispatch({ effects: setSpans.of(placeable() ? list : []) });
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
      alive = false;
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.destroy();
    },
    ready: () => languageReady,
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
      view.dispatch({
        ...view.state.replaceSelection(
          literal ? s : s.replace("…", () => view.state.sliceDoc(sel.from, sel.to) || "text"),
        ),
        userEvent: "input",
      });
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
