import { EditorView, minimalSetup } from "codemirror";
import { lineNumbers, highlightActiveLine, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Decoration } from "@codemirror/view";
import { Compartment, StateEffect, StateField, Text } from "@codemirror/state";
import { SearchCursor } from "@codemirror/search";
import { markdownHighlight } from "./highlight";
import { typingElsewhere, type Controller, type Options } from "./editor";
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
      highlightActiveLine(),
      numbers.of(o.lines ? lineNumbers() : []),
      wrapping.of(o.wrap ? EditorView.lineWrapping : []),
      EditorView.updateListener.of((u) => {
        if (u.docChanged)
          o.change(u.state.doc.toString().replaceAll("\n", newline));
      }),
    ],
  });
  if (!typingElsewhere()) view.focus();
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
    destroy: () => view.destroy(),
    ready: async () => {},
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
