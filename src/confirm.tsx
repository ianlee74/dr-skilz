import { useLayoutEffect, useRef, useState } from "react";

export type ConfirmButton = {
  label: string;
  kind?: "default" | "primary" | "danger";
  /** Value resolved when clicked; defaults to the button's position. */
  value?: number;
};
export type ConfirmOptions = {
  title: string;
  detail?: string;
  /** Rows shown under the detail, such as the files a commit writes. */
  list?: { label: string; note?: string; kind?: "add" | "del" | "warn" }[];
  /** Index of the button focused first; defaults to Cancel. */
  focus?: number;
  /** Index 0 is always Cancel. */
  buttons: ConfirmButton[];
};

let current: { opts: ConfirmOptions; done: (n: number) => void } | null = null;
let listener: (() => void) | null = null;

export function isAsking() {
  return current !== null;
}

export function confirm(opts: ConfirmOptions): Promise<number> {
  if (current) return Promise.resolve(0);
  return new Promise((resolve) => {
    current = { opts, done: resolve };
    listener?.();
  });
}

function finish(n: number) {
  const c = current;
  if (!c) return;
  current = null;
  c.done(n);
  listener?.();
}

export function ConfirmDialog({ restore }: { restore: () => void }) {
  const [, tick] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const before = useRef<Element | null>(null);
  listener = () => tick((n) => n + 1);
  const c = current;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      before.current = document.activeElement;
      el.showModal();
      el.querySelector<HTMLButtonElement>("[data-focus]")?.focus();
    }
  });
  useLayoutEffect(() => {
    if (c) return;
    const b = before.current as HTMLElement | null;
    before.current = null;
    if (b) {
      if (b.isConnected) b.focus();
      else restore();
    }
  }, [c]);
  if (!c) return null;
  const { title, detail, buttons, list, focus = 0 } = c.opts;
  return (
    <dialog
      ref={ref}
      className="confirm"
      aria-labelledby="confirm-title"
      aria-describedby={detail ? "confirm-detail" : undefined}
      onCancel={(e) => {
        e.preventDefault();
        finish(0);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) finish(0);
      }}
    >
      <h2 id="confirm-title">{title}</h2>
      {detail && <p id="confirm-detail">{detail}</p>}
      {list && list.length > 0 && (
        <ul className="confirm-list">
          {list.map((r, i) => (
            <li key={i} className={r.kind}>
              <span>{r.label}</span>
              {r.note && <small>{r.note}</small>}
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        {buttons.map((b, i) => (
          <button
            key={b.label}
            className={b.kind && b.kind !== "default" ? b.kind : undefined}
            autoFocus={i === focus}
            data-focus={i === focus ? "" : undefined}
            onClick={() => finish(b.value ?? i)}
          >
            {b.label}
          </button>
        ))}
      </div>
    </dialog>
  );
}
