import { useState } from "react";
import {
  Palette,
  SlidersHorizontal,
  AppWindow,
  MessagesSquare,
  FileArchive,
  FileCode2,
  ExternalLink,
} from "lucide-react";
import type { Session, ThemeChoice } from "./model";

type Props = {
  session: Session;
  update: (values: Partial<Session>) => void;
  themes: ThemeChoice[];
  importing: boolean;
  importMessage: string;
  importPackage: () => Promise<void>;
};

function Appearance({
  session,
  update,
  themes,
  importing,
  importMessage,
  importPackage,
}: Props) {
  async function importCSS() {
    const css = await window.markus.call("pick", "css");
    if (css) update({ custom: css, theme: "Imported" });
  }
  return (
    <>
      <label>
        Theme
        <select
          value={session.theme}
          onChange={(e) => update({ theme: e.target.value })}
        >
          {[
            "Sage",
            "Paper",
            "Graphite",
            "Midnight",
            "Espresso",
            ...(session.custom ? ["Imported"] : []),
          ].map((t) => (
            <option key={t}>{t}</option>
          ))}
          {themes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <h3>Import a theme</h3>
      <p>
        Choose a ZIP package with its fonts and images, or a single CSS file.
      </p>
      <div className="preference-actions">
        <button disabled={importing} onClick={importPackage}>
          <FileArchive />
          {importing ? "Importing…" : "Import theme ZIP…"}
        </button>
        <button disabled={importing} onClick={importCSS}>
          <FileCode2 />
          Import CSS theme…
        </button>
      </div>
      {importMessage && <p role="status">{importMessage}</p>}
    </>
  );
}

const editorOptions = [
  ["autosave", "Save recovery copies while typing"],
  ["spell", "Spell check prose"],
  ["wrap", "Wrap source lines"],
  ["lines", "Show line numbers"],
] as const;

function EditorPreferences({ session, update }: Props) {
  return editorOptions.map(([key, label]) => (
    <label key={key}>
      {label}
      <input
        type="checkbox"
        checked={session[key]}
        onChange={(e) => update({ [key]: e.target.checked })}
      />
    </label>
  ));
}

function DefaultEditor() {
  return window.markus.mac ? (
    <p>
      In Finder, choose Get Info on a Markdown or text file. Select Markus under
      Open with, then Change All.
    </p>
  ) : (
    <>
      <p>
        Choose Markus as the default app for Markdown and text files in Windows
        Settings.
      </p>
      <div className="preference-actions">
        <button onClick={() => window.markus.call("defaults")}>
          Open default apps settings <ExternalLink />
        </button>
      </div>
    </>
  );
}

function Feedback() {
  return (
    <>
      <p>
        Open a new issue on GitHub to report a problem or suggest an
        improvement.
      </p>
      <div className="preference-actions">
        <button onClick={() => window.markus.call("feedback", "Report a Bug")}>
          Report a bug <ExternalLink />
        </button>
        <button
          onClick={() => window.markus.call("feedback", "Request a Feature")}
        >
          Request a feature <ExternalLink />
        </button>
      </div>
    </>
  );
}

const sections = [
  { id: "appearance", label: "Appearance", icon: Palette, panel: Appearance },
  {
    id: "editor",
    label: "Editor",
    icon: SlidersHorizontal,
    panel: EditorPreferences,
  },
  {
    id: "default-editor",
    label: "Default editor",
    icon: AppWindow,
    panel: DefaultEditor,
  },
  { id: "feedback", label: "Feedback", icon: MessagesSquare, panel: Feedback },
];

export function SettingsPage(props: Props) {
  const [index, select] = useState(0);
  const { id, label, panel: Panel } = sections[index];
  return (
    <main className="settings" aria-labelledby="settings-heading">
      <div className="settings-sidebar">
        <h1 id="settings-heading">Settings</h1>
        <div
          role="tablist"
          aria-label="Settings sections"
          aria-orientation="vertical"
          onKeyDown={(e) => {
            const count = sections.length;
            const next: Record<string, number> = {
              ArrowDown: (index + 1) % count,
              ArrowUp: (index + count - 1) % count,
              Home: 0,
              End: count - 1,
            };
            if (!Object.hasOwn(next, e.key)) return;
            e.preventDefault();
            select(next[e.key]);
            e.currentTarget.querySelectorAll("button")[next[e.key]].focus();
          }}
        >
          {sections.map(({ id, label, icon: Icon }, i) => (
            <button
              key={id}
              id={"tab-" + id}
              role="tab"
              aria-selected={index === i}
              aria-controls="settings-panel"
              tabIndex={index === i ? 0 : -1}
              onClick={() => select(i)}
            >
              <Icon aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="settings-content"
        key={id}
        id="settings-panel"
        role="tabpanel"
        aria-labelledby={"tab-" + id}
      >
        <div className="preferences">
          <h2>{label}</h2>
          <Panel {...props} />
        </div>
      </div>
    </main>
  );
}
