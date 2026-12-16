import { useEffect, useRef, useState } from "react";
import {
  Palette,
  SlidersHorizontal,
  AppWindow,
  MessagesSquare,
  FileArchive,
  FileCode2,
  ExternalLink,
  Info,
  RefreshCw,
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
    const css = await window.drskilz.call("pick", "css");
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
  return window.drskilz.mac ? (
    <p>
      In Finder, choose Get Info on a Markdown or text file. Select Dr Skilz under
      Open with, then Change All.
    </p>
  ) : (
    <>
      <p>
        Choose Dr Skilz as the default app for Markdown and text files in Windows
        Settings.
      </p>
      <div className="preference-actions">
        <button onClick={() => window.drskilz.call("defaults")}>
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
        <button onClick={() => window.drskilz.call("feedback", "Report a Bug")}>
          Report a bug <ExternalLink />
        </button>
        <button
          onClick={() => window.drskilz.call("feedback", "Request a Feature")}
        >
          Request a feature <ExternalLink />
        </button>
      </div>
    </>
  );
}

type AboutInfo = {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
};

const updateMessages: Record<string, string> = {
  dev: "Updates are available in installed builds.",
  ready: "An update is ready. Click Update in the title bar to restart and install it.",
  downloading:
    "Downloading an update… An Update button will appear in the title bar when it's ready.",
  current: "Dr Skilz is up to date.",
};

function About(_props: Props) {
  const [info, setInfo] = useState<AboutInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const i = await window.drskilz.call("about");
        if (alive.current && i) setInfo(i as AboutInfo);
      } catch {
        /* show just the name */
      }
    })();
    return () => {
      alive.current = false;
    };
  }, []);
  async function check() {
    setChecking(true);
    setStatus("");
    let text: string;
    try {
      const r = (await window.drskilz.call("update")) as string;
      text = updateMessages[r] ?? updateMessages.current;
    } catch (e) {
      text =
        "Could not check for updates: " +
        (e instanceof Error ? e.message : String(e));
    }
    if (!alive.current) return;
    setStatus(text);
    setChecking(false);
  }
  return (
    <>
      <div className="about-header">
        <img src="./mark.svg" alt="" />
        <div>
          <strong>Dr Skilz</strong>
          {info?.version && <div>Version {info.version}</div>}
        </div>
      </div>
      <p>A focused Markdown editor.</p>
      {info && (
        <p className="about-runtime">
          Electron {info.electron} · Chromium {info.chrome} · Node {info.node}
        </p>
      )}
      <div className="preference-actions">
        <button disabled={checking} onClick={check}>
          <RefreshCw />
          {checking ? "Checking…" : "Check for updates"}
        </button>
        <button
          onClick={() =>
            window.drskilz.call(
              "link",
              "https://github.com/ianlee74/dr-skilz/releases",
            )
          }
        >
          Release notes on GitHub <ExternalLink />
        </button>
      </div>
      {status && <p role="status">{status}</p>}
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
  { id: "about", label: "About", icon: Info, panel: About },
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
