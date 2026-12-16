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
  KeyRound,
} from "lucide-react";
import type { Session, ThemeChoice } from "./model";
import { priceCells, priceSourceLabel, type Profile } from "./profiles";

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

type ProviderStatus = {
  id: string;
  name: string;
  kind: "api" | "local" | "subscription";
  configured: boolean;
  keyHint?: string;
  url?: string;
  gated?: string;
  serves?: string;
  preferred?: boolean;
  note?: string;
};
function ProviderCard({ p, set }: { p: ProviderStatus; set: (list: ProviderStatus[]) => void }) {
  const [value, setValue] = useState(p.url ?? "");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setResult(null);
    try {
      await f();
    } catch (e) {
      setResult({ ok: false, text: String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, "") });
    } finally {
      setBusy(false);
    }
  };
  const test = () =>
    run(async () => {
      if (p.kind === "subscription") {
        const r = await window.drskilz.call("chat", {
          provider: p.id,
          model: p.id === "claude-code" ? "claude-haiku-5-5" : "",
          messages: [{ role: "user", content: "Reply with only the word OK." }],
        });
        setResult({ ok: true, text: `Signed in and working (${r.model}, ${(r.ms / 1000).toFixed(1)}s).` });
        return;
      }
      const models: string[] = await window.drskilz.call("models", p.id);
      setResult({ ok: true, text: `Connected. ${models.length} model${models.length === 1 ? "" : "s"} available.` });
    });
  return (
    <section className={"provider" + (p.gated ? " gated" : "")} aria-label={p.name}>
      <div className="provider-head">
        <strong>{p.name}</strong>
        <span className={"badge " + (p.gated ? "" : p.configured ? "good" : "")}>
          {p.gated ? "Not yet available" : p.kind === "local" ? "Local" : p.configured ? "Ready" : "Not set up"}
        </span>
      </div>
      {p.gated && <p className="muted">{p.gated}</p>}
      {p.note && <p className="muted">{p.note}</p>}
      {p.kind === "api" && (
        <div className="row">
          <input
            type="password"
            autoComplete="off"
            aria-label={p.name + " key"}
            placeholder={p.keyHint ? "Saved key " + p.keyHint : "Paste an API key"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            disabled={!value.trim() || busy}
            onClick={() =>
              run(async () => {
                set(await window.drskilz.call("setKey", p.id, value));
                setValue("");
                setResult({ ok: true, text: "Key saved in your system's secure storage." });
              })
            }
          >
            Save key
          </button>
          {p.keyHint && (
            <button disabled={busy} onClick={() => run(async () => set(await window.drskilz.call("setKey", p.id, null)))}>
              Remove
            </button>
          )}
        </div>
      )}
      {p.kind === "subscription" && p.configured && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!p.preferred}
            onChange={(e) => void run(async () => set(await window.drskilz.call("setPrefer", p.serves, e.target.checked)))}
          />
          <span>
            Use it for {p.serves === "anthropic" ? "Claude" : "OpenAI"} models even when an API key is saved. Without a key, it's
            used automatically. Costs shown are what the API would charge.
          </span>
        </label>
      )}
      {p.kind === "local" && (
        <div className="row">
          <input aria-label="Ollama address" value={value} onChange={(e) => setValue(e.target.value)} />
          <button
            disabled={busy || value === p.url}
            onClick={() => run(async () => set(await window.drskilz.call("setOllama", value)))}
          >
            Save
          </button>
        </div>
      )}
      {!p.gated && (
        <div className="row">
          <button disabled={busy || (!p.configured && p.kind === "api")} onClick={test}>
            {busy ? "Checking…" : "Test connection"}
          </button>
          {result && (
            <span role="status" className={result.ok ? "good" : "bad"}>
              {result.text}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
type CatalogData = { models: Profile[]; problems: string[]; stale: string | null };
/** Sent on `window` with the new catalog rows after Settings refreshes the catalog. */
export const CATALOG_EVENT = "drskilz-catalog";
const GROUPS = [
  { provider: "anthropic", label: "Claude" },
  { provider: "openai", label: "OpenAI" },
  { provider: "ollama", label: "Ollama" },
] as const;
const apiOf = (p: string) => (p === "claude-code" ? "anthropic" : p === "codex" ? "openai" : p);
/** A provider's rows: profiled models first (by name, as the profiles are ordered), then the others in catalog order. */
function grouped(rows: Profile[]) {
  return GROUPS.map((g) => {
    const mine = rows.filter((r) => apiOf(r.provider) === g.provider);
    const profiled = mine.filter((r) => r.profiled !== false).sort((a, b) => a.name.localeCompare(b.name));
    return { ...g, rows: [...profiled, ...mine.filter((r) => r.profiled === false)] };
  }).filter((g) => g.rows.length);
}
const errorText = (e: unknown) => String(e).replace(/^Error: (Error invoking remote method '[^']+': )?(Error: )?/, "");
const problemText = (c: CatalogData) =>
  c.problems?.length ? `Couldn't reach ${c.problems.join(", ")}.` + (c.stale ? ` Showing the last list from ${c.stale}.` : "") : "";
function ModelsSection({
  rows,
  checking,
  status,
  noProvider,
  refresh,
}: {
  rows: Profile[];
  checking: boolean;
  status: string;
  noProvider: boolean;
  refresh: (force: boolean) => Promise<CatalogData | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  return (
    <section className="provider" aria-label="Models">
      <div className="provider-head">
        <strong>Models</strong>
      </div>
      <p className="muted">
        Every model your providers offer. Models with a profile come with prices, limits and writing guidance that update
        from the Dr Skilz project. Other models are listed so you can use them; their price shows once a profile or the
        vendor's price page has it. Prices are in US dollars per million tokens of input (In) and output (Out).
      </p>
      {noProvider && <p className="muted">Set up a provider above to see all its models.</p>}
      {grouped(rows).map((g) => (
        <div key={g.provider} className="model-group-block">
          <h4 className="model-group">{g.label}</h4>
          <div className="model-row model-head" aria-hidden="true">
            <span>Model</span>
            <span>In</span>
            <span>Out</span>
            <span>Details</span>
          </div>
          <ul className="profile-list models" aria-label={g.label + " models"}>
            {g.rows.map((r) => {
              const unprofiled = r.profiled === false;
              const source = priceSourceLabel(r);
              const price = priceCells(r);
              return (
                <li key={r.provider + "/" + r.id} className={"model-row" + (unprofiled ? " unprofiled" : "")}>
                  <span className="model-name">
                    {unprofiled ? r.id : r.name}
                    {unprofiled && <span className="badge muted">no profile</span>}
                  </span>
                  {"note" in price ? (
                    <span className="model-price note">{price.note}</span>
                  ) : (
                    <>
                      <span className="model-price">
                        {price.input}
                        <span className="sr-only"> in</span>
                      </span>
                      <span className="model-price">
                        {price.output}
                        <span className="sr-only"> out</span>
                      </span>
                    </>
                  )}
                  <span className="model-details muted">
                    {source && <span>{source}</span>}
                    {"note" in price && price.note === "Free" && <span>Runs on this computer</span>}
                    {!unprofiled && r.updated && <span>Profile updated {r.updated}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {checking && !busy && (
        <p className="muted" role="status">
          Checking providers for new models…
        </p>
      )}
      {!checking && status && !result && (
        <p className="muted" role="status">
          {status}
        </p>
      )}
      <div className="row">
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setResult("");
            let text = "";
            try {
              const r = await window.drskilz.call("refreshProfiles", true);
              text = r?.updated?.length ? "Updated profiles: " + r.updated.join(", ") + "." : "All profiles are up to date.";
            } catch (e) {
              text = "Couldn't check for updates: " + errorText(e);
            }
            const c = await refresh(true);
            if (c && !text.startsWith("Couldn't")) text += ` ${c.models.length} models listed.`;
            if (c && problemText(c)) text += " " + problemText(c);
            setResult(text);
            setBusy(false);
          }}
        >
          {busy ? "Checking…" : "Check for new models and profiles"}
        </button>
        {result && <span role="status">{result}</span>}
      </div>
    </section>
  );
}
function ProvidersPanel({ session, update }: Props) {
  const [list, set] = useState<ProviderStatus[] | null>(null);
  const [models, setModels] = useState<Profile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  const alive = useRef(true);
  const refresh = async (force: boolean): Promise<CatalogData | null> => {
    setChecking(true);
    try {
      const c: CatalogData | undefined = await window.drskilz.call("refreshCatalog", force);
      if (!c?.models) return null;
      // The rest of the app looks models up in the same catalog.
      window.dispatchEvent(new CustomEvent(CATALOG_EVENT, { detail: c.models }));
      if (!alive.current) return null;
      setModels(c.models);
      setLoaded(true);
      setStatus(problemText(c));
      return c;
    } catch (e) {
      if (alive.current) setStatus("Couldn't check for new models: " + errorText(e));
      return null;
    } finally {
      if (alive.current) setChecking(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    window.drskilz.call("providers").then(set, () => set([]));
    (async () => {
      // The profiles for the first instant, the cached catalog next, then a background refresh.
      const p = await window.drskilz.call("profiles").catch(() => null);
      if (alive.current && p?.profiles) setModels(p.profiles);
      const c: CatalogData | undefined = await window.drskilz.call("catalog").catch(() => undefined);
      if (alive.current && c?.models) {
        setModels(c.models);
        setLoaded(true);
        setStatus(problemText(c));
      }
      await refresh(false);
    })();
    return () => {
      alive.current = false;
    };
  }, []);
  // A new key, preference or Ollama address can change what's listed.
  const setList = (l: ProviderStatus[]) => {
    set(l);
    void refresh(true);
  };
  if (!list) return <p className="muted">Loading…</p>;
  const ready = (m: Profile) => list.some((p) => (p.id === m.provider || p.serves === m.provider) && p.configured && !p.gated);
  const current = session.assistantModel;
  const missing = !!current && !models.some((m) => m.id === current);
  const noProvider = !list.some((p) => p.kind !== "local" && p.configured && !p.gated);
  return (
    <>
      <label className="field">
        <span>Assistant model</span>
        <select value={current} onChange={(e) => update({ assistantModel: e.target.value })}>
          {missing && <option value={current}>{loaded ? current + " (not available now)" : current}</option>}
          {grouped(models).map((g) => (
            <optgroup key={g.provider} label={g.label}>
              {g.rows.map((m) => (
                <option key={m.provider + "/" + m.id} value={m.id} disabled={!ready(m)}>
                  {m.profiled === false ? m.name + " (no profile)" : m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="muted">
        Dr Skilz uses these to run your skills, review them and power the assistant. Keys are kept in your system's secure
        storage and never written to your skill folders.
      </p>
      {list.map((p) => (
        <ProviderCard key={p.id + (p.keyHint ?? "") + (p.url ?? "")} p={p} set={setList} />
      ))}
      <ModelsSection rows={models} checking={checking} status={status} noProvider={noProvider} refresh={refresh} />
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
  { id: "providers", label: "AI providers", icon: KeyRound, panel: ProvidersPanel },
  { id: "feedback", label: "Feedback", icon: MessagesSquare, panel: Feedback },
  { id: "about", label: "About", icon: Info, panel: About },
];

export function SettingsPage(props: Props) {
  const [index, select] = useState(0);
  const { id, label, panel: Panel } = sections[index];
  return (
    <main className="settings" aria-labelledby="settings-heading" data-screen>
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
