import { createHash } from "node:crypto";
import {
  app,
  BrowserWindow,
  clipboard,
  Menu,
  dialog,
  ipcMain,
  shell,
  protocol,
  net,
  session,
  type MenuItemConstructorOptions as Item,
  safeStorage,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { atomic, restore, snapshot, read, tree } from "./files";
import { Providers, type ProviderId } from "./providers.ts";
import { loadProfiles, refreshProfiles } from "./profiles.ts";
import { loadCatalog, refreshCatalog, type Catalog } from "./catalog.ts";
import { runCase } from "./runner.ts";
import { scheduleChecks } from "./schedule";
import { decide, pick, compose, RELEASES_URL, type Release } from "./notes";
import { installTheme, listThemes, themeResponse } from "./themes";
import { empty, inside, type Kind, type Session } from "../src/model";
const mac = process.platform === "darwin";
if (!app.isPackaged && process.env.DRSKILZ_TEST_HOME)
  app.setPath("userData", process.env.DRSKILZ_TEST_HOME);
const recovery = path.join(app.getPath("userData"), "recovery.json");
const versionFile = path.join(app.getPath("userData"), "version.json");
const providers = new Providers(path.join(app.getPath("userData"), "providers.json"), {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (t) => safeStorage.encryptString(t),
  decrypt: (b) => safeStorage.decryptString(b),
});
const profileDirs = () => [
  app.isPackaged ? path.join(process.resourcesPath, "profiles") : path.join(app.getAppPath(), "profiles"),
  path.join(app.getPath("userData"), "profiles"),
];
const modelsCache = path.join(app.getPath("userData"), "models-cache.json");
/** Tells the router which models only a subscription offers. */
function useCatalog(c: Catalog) {
  providers.setSubscriptionOnly({ codex: c.codexOnly, "claude-code": c.claudeCodeOnly });
  return c;
}
// One catalog refresh at a time: a second caller gets the one in flight. A forced refresh asked for
// while an unforced one runs follows it, so a new key's models aren't missed.
let catalogRefresh: { run: Promise<Catalog>; force: boolean } | null = null;
function refreshModels(force: boolean): Promise<Catalog> {
  if (catalogRefresh && (catalogRefresh.force || !force)) return catalogRefresh.run;
  const before = catalogRefresh?.run.catch(() => null) ?? Promise.resolve(null);
  const job = {
    force,
    run: before
      .then(() =>
        refreshCatalog({ profiles: loadProfiles(profileDirs()).profiles, providers, cacheFile: modelsCache, fetcher: (u, i) => net.fetch(String(u), i), force }),
      )
      .then(useCatalog)
      .finally(() => {
        if (catalogRefresh === job) catalogRefresh = null;
      }),
  };
  catalogRefresh = job;
  return job.run;
}
// The folder last chosen for a new skill or prompt; creation is allowed only there.
let location = "";
const historyDir = path.join(app.getPath("userData"), "history");
const historyFile = (root: string) =>
  path.join(historyDir, createHash("sha256").update(root).digest("hex").slice(0, 32) + ".json");
// The assistant's chats: one file per workspace root, plus app.json for when nothing is open.
const chatsDir = path.join(app.getPath("userData"), "chats");
const chatsFile = (root: string) =>
  path.join(chatsDir, root === "" ? "app.json" : createHash("sha256").update(root).digest("hex").slice(0, 32) + ".json");
const hadSession = fs.existsSync(recovery);
let notesAsked = false;
const themes = path.join(app.getPath("userData"), "themes");
/** Run page runs in flight, by run id, so Stop can abort them (#56). */
const runs = new Map<string, AbortController>();
function stopAllRuns() {
  for (const c of runs.values()) c.abort();
  runs.clear();
}
/** Workspace roots this window may read and write inside. */
const roots = new Map<string, Kind>();
const promptFilters = [
  { name: "Prompts and text", extensions: ["md", "markdown", "txt", "prompt", "mdx", "yaml", "yml", "json", "xml"] },
  { name: "All files", extensions: ["*"] },
];
let win: BrowserWindow,
  menu: Menu,
  started = false,
  updateReady = false,
  serial = 0;
let pending: string[] = [];
const send = (cmd: string, args?: string[]) =>
  win.webContents.send("command", cmd, args);
function kindOf(p: string): Kind {
  if (!fs.statSync(p).isDirectory()) return "prompt";
  return fs.existsSync(path.join(p, "SKILL.md")) ? "skill" : "folder";
}
function register(p: string) {
  const kind = kindOf(p);
  roots.set(p, kind);
  return { root: p, kind };
}
function receive(paths: string[]) {
  for (const p of paths) {
    if (!path.isAbsolute(p) || !fs.existsSync(p) || p === app.getAppPath())
      continue;
    register(p);
    if (started) send("workspace", [p]);
    else pending.push(p);
  }
}
function check(p: string) {
  if (typeof p !== "string" || !path.isAbsolute(p))
    throw Error("Open this file first.");
  for (const [root, kind] of roots)
    if (kind === "prompt" ? root === p || root + ".evals.yaml" === p : inside(root, path.resolve(p))) return;
  throw Error("Open this file first.");
}
function checkRoot(p: string) {
  if (!roots.has(p)) throw Error("Open this skill first.");
}
const assetRoots = new Map<string, string>();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "marktheme",
    privileges: {
      standard: true,
      secure: true,
      corsEnabled: true,
      supportFetchAPI: true,
    },
  },
  {
    scheme: "markasset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
function assetBase(p: string) {
  const dir = path.dirname(p);
  for (const [id, folder] of assetRoots)
    if (folder === dir) return "markasset://" + id + "/";
  const id = randomUUID();
  assetRoots.set(id, dir);
  return "markasset://" + id + "/";
}
/** Reads a CSS theme and inlines its local fonts and images as data URLs. */
function inlineCss(p: string) {
  const dir = fs.realpathSync(path.dirname(p));
  const mime: Record<string, string> = {
    woff: "font/woff",
    woff2: "font/woff2",
    otf: "font/otf",
    ttf: "font/ttf",
    png: "image/png",
    jpg: "image/jpeg",
    svg: "image/svg+xml",
  };
  return read(p).replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g, (original, u) => {
    if (/^(?:[a-z]+:|\/|#)/i.test(u)) return original;
    const file = path.resolve(dir, u);
    if (!fs.existsSync(file)) return original;
    const rel = path.relative(dir, fs.realpathSync(file));
    if (path.isAbsolute(rel) || rel.startsWith("..")) return original;
    const type = mime[path.extname(file).slice(1).toLowerCase()];
    return type
      ? 'url("data:' + type + ";base64," + fs.readFileSync(file).toString("base64") + '")'
      : original;
  });
}
function menus() {
  function group(label: string, items: string[]): Item {
    return {
      label,
      submenu: items.map((line) => {
        const [label, accelerator] = line.split("|");
        return label === "-"
          ? { type: "separator" }
          : { label, accelerator, click: () => send(label) };
      }),
    };
  }
  const items: Item[] = [
    group("File", [
      "New Skill…",
      "Open Skill Folder…|CmdOrCtrl+Shift+O",
      "Open Prompt File…|CmdOrCtrl+O",
      "Switch Skill…|CmdOrCtrl+P",
      "Previous Skill",
      "Close Skill",
      "-",
      "New File…|CmdOrCtrl+N",
      "Commit…|CmdOrCtrl+S",
      "Discard Changes",
      "-",
      "Export HTML",
      "Export PDF",
      "Print",
      "Quit|CmdOrCtrl+Q",
    ]),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        {
          label: "Find",
          accelerator: "CmdOrCtrl+F",
          click: () => send("Find"),
        },
      ],
    },
    group("View", [
      "Toggle Markdown|CmdOrCtrl+/",
      "Sidebar|CmdOrCtrl+Shift+B",
      "Assistant|CmdOrCtrl+Shift+A",
      "History Mode|CmdOrCtrl+Shift+H",
      "Full Screen|F11",
      "Word Wrap",
      "Line Numbers",
      "Zoom In|CmdOrCtrl+=",
      "Zoom Out|CmdOrCtrl+-",
      "Reset Zoom|CmdOrCtrl+0",
    ]),
    group("Format", [
      "Heading",
      "Bold",
      "Italic",
      "Strikethrough",
      "Bullet List",
      "Quote",
    ]),
    group("Insert", [
      "Link",
      "Image",
      "Table",
      "Code Block",
      "Mermaid Diagram",
      "Math Block",
    ]),
    {
      label: "Settings…",
      accelerator: "CmdOrCtrl+,",
      click: () => send("Settings…"),
    },
    group("Help", [
      "Report a Bug",
      "Request a Feature",
    ]),
  ];
  menu = Menu.buildFromTemplate(items);
  if (mac)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: "appMenu" },
        ...items.filter((i) => !i.click),
        group("Preferences", ["Settings…|CmdOrCtrl+,"]),
      ]),
    );
  else win.setMenu(null);
}
function updater() {
  const { autoUpdater } =
    require("electron-updater") as typeof import("electron-updater");
  autoUpdater.autoInstallOnAppQuit = true;
  if (!autoUpdater.listenerCount("update-downloaded")) {
    autoUpdater.on("update-downloaded", () => {
      updateReady = true;
      if (started) send("update-ready");
    });
  }
  return autoUpdater;
}
async function updates(
  _manual = false,
): Promise<"dev" | "ready" | "downloading" | "current"> {
  if (!app.isPackaged) return "dev";
  const autoUpdater = updater();
  if (updateReady) return "ready";
  const r = await autoUpdater.checkForUpdates();
  return r?.isUpdateAvailable ? "downloading" : "current";
}
ipcMain.on("snapshot", (ev, s: Session) => {
  try {
    if (ev.sender !== win.webContents) throw Error("Invalid window");
    for (const w of s.workspaces) {
      checkRoot(w.root);
      for (const d of w.docs) if (d.path) check(d.path);
    }
    snapshot(recovery, s);
    ev.returnValue = "";
  } catch (e) {
    ev.returnValue = String(e);
  }
});
ipcMain.handle("action", async (ev, action: string, a, b, c) => {
  if (ev.sender !== win.webContents) throw Error("Invalid window");
  switch (action) {
    case "copy":
      // Main's clipboard needs no permission and no focus (#26).
      if (typeof a !== "string") throw Error("Nothing to copy");
      clipboard.writeText(a);
      return true;
    case "start": {
      let s = empty;
      if (fs.existsSync(recovery)) s = restore(recovery);
      // Forget workspaces whose folder or file is gone, unless they hold unsaved work.
      s.workspaces = (s.workspaces ?? []).filter(
        (w) => fs.existsSync(w.root) || w.docs.some((d) => d.text !== d.base),
      );
      for (const w of s.workspaces)
        if (fs.existsSync(w.root)) w.kind = register(w.root).kind;
        else roots.set(w.root, w.kind);
      started = true;
      return {
        s,
        themes: await listThemes(themes),
        open: pending.map((p) => ({ root: p, kind: roots.get(p) })),
        update: updateReady,
      };
    }
    case "notes": {
      if (notesAsked) return null;
      notesAsked = true;
      const fixture = process.env.DRSKILZ_TEST_NOTES;
      if (!app.isPackaged && !fixture) return null;
      const current = app.getVersion();
      const record = () => {
        try {
          atomic(versionFile, JSON.stringify({ version: current }));
        } catch (e) {
          console.error(e);
        }
      };
      let last: string | null = null;
      try {
        const v = JSON.parse(fs.readFileSync(versionFile, "utf8")).version;
        if (typeof v === "string") last = v;
      } catch {}
      const d = decide(last, current, hadSession);
      if (!d.show) {
        record();
        return null;
      }
      let releases: Release[];
      try {
        if (app.isPackaged) {
          const r = await net.fetch(RELEASES_URL, {
            headers: {
              Accept: "application/vnd.github+json",
              "User-Agent": "DrSkilz",
            },
            signal: AbortSignal.timeout(10000),
          });
          if (!r.ok) throw Error("HTTP " + r.status);
          releases = await r.json();
        } else releases = JSON.parse(fs.readFileSync(fixture!, "utf8"));
      } catch (e) {
        console.error(e);
        return null;
      }
      const { list, more } = pick(releases, d.after, current);
      record();
      if (!list.length) return null;
      return { version: current, text: compose(current, list, more) };
    }
    case "importTheme": {
      const result = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: [{ name: "Theme package", extensions: ["zip"] }],
      });
      if (!result.filePaths.length) return;
      const packageId = await installTheme(themes, result.filePaths[0]);
      return { packageId, themes: await listThemes(themes) };
    }
    case "createPrompt": {
      // Creates a prompt file (and its tests) in the folder the user just picked.
      if (a !== location || /[\\/]|^\.\.?$/.test(b) || !b) throw Error("Choose a folder and a simple name.");
      const file = path.join(a, b);
      if (fs.existsSync(file)) throw Error("That file already exists.");
      atomic(file, c.text);
      if (c.evals) atomic(file + ".evals.yaml", c.evals);
      return register(file);
    }
    case "pick": {
      if (a === "css") {
        const r = await dialog.showOpenDialog(win, {
          properties: ["openFile"],
          filters: [{ name: "CSS theme", extensions: ["css"] }],
        });
        const p = r.filePaths[0];
        if (!p) return "";
        return inlineCss(p);
      }
      const folder = a === "skill" || a === "location";
      const r = await dialog.showOpenDialog(win, {
        title: a === "location" ? "Choose where to create the skill" : undefined,
        properties: folder ? ["openDirectory", "createDirectory"] : ["openFile"],
        filters: folder ? undefined : promptFilters,
      });
      const p = r.filePaths[0];
      if (!p) return null;
      if (a === "location") return (location = p);
      return register(p);
    }
    case "profiles":
      return loadProfiles(profileDirs());
    case "refreshProfiles": {
      // Checks for newer profiles at most once a day unless asked.
      const stamp = path.join(app.getPath("userData"), "profiles-checked");
      const last = fs.existsSync(stamp) ? fs.statSync(stamp).mtimeMs : 0;
      if (!a && Date.now() - last < 24 * 3600_000) return null;
      if (process.env.DRSKILZ_TEST_HOME && !a) return null;
      const r = await refreshProfiles(loadProfiles(profileDirs()).profiles, profileDirs()[1]);
      atomic(stamp, new Date().toISOString());
      return r;
    }
    case "catalog":
      return useCatalog(loadCatalog(loadProfiles(profileDirs()).profiles, modelsCache));
    case "refreshCatalog":
      return refreshModels(!!a);
    case "providers":
      return providers.status();
    case "setKey":
      providers.setKey(a as ProviderId, b);
      return providers.status();
    case "setPrefer":
      providers.setPrefer(a, !!b);
      return providers.status();
    case "setEnabled":
      providers.setEnabled(a as ProviderId, !!b);
      return providers.status();
    case "setOllama":
      providers.setOllama(a);
      return providers.status();
    case "models":
      return providers.models(a as ProviderId);
    case "chat":
      return providers.chat(a);
    case "runCase": {
      checkRoot(a.root);
      // The Run page sends a run id: it can be stopped, and its log events stream back (#56).
      if (typeof a.runId !== "string") return runCase(providers, a, { fetch: globalThis.fetch });
      const id: string = a.runId;
      const ctl = new AbortController();
      runs.set(id, ctl);
      const sender = ev.sender;
      try {
        return await runCase(providers, a, {
          fetch: globalThis.fetch,
          signal: ctl.signal,
          onEvent: (e) => {
            if (!sender.isDestroyed()) sender.send("runProgress", id, e);
          },
        });
      } finally {
        if (runs.get(id) === ctl) runs.delete(id);
      }
    }
    case "cancelRun":
      runs.get(a)?.abort();
      return null;
    case "route":
      // Which provider would run this model, so the Run page can say what tools it has.
      return providers.route(a as ProviderId, b);
    case "countTokens":
      return providers.countTokens(a, b);
    case "history": {
      checkRoot(a);
      const f = historyFile(a);
      if (b === undefined) {
        if (!fs.existsSync(f)) return null;
        const data = JSON.parse(fs.readFileSync(f, "utf8"));
        return data.root === a ? data.history : null;
      }
      if (b === null) {
        fs.rmSync(f, { force: true });
        return null;
      }
      fs.mkdirSync(historyDir, { recursive: true });
      atomic(f, JSON.stringify({ root: a, history: b }));
      return null;
    }
    case "chats": {
      // a is a workspace root, or "" for the app-wide chats; the renderer never sends a path.
      if (typeof a !== "string") throw Error("Open this skill first.");
      if (a !== "") checkRoot(a);
      const f = chatsFile(a);
      if (b === undefined) {
        if (!fs.existsSync(f)) return null;
        // Read errors (permissions, IO) are thrown; only a corrupt file counts as no chats.
        const text = fs.readFileSync(f, "utf8");
        let data: any;
        try {
          data = JSON.parse(text);
        } catch {
          return null;
        }
        return data?.root === a ? data.chats ?? null : null;
      }
      if (b === null) {
        fs.rmSync(f, { force: true });
        return null;
      }
      if (typeof b !== "object" || !Array.isArray(b.chats)) throw Error("Bad chats data");
      fs.mkdirSync(chatsDir, { recursive: true });
      atomic(f, JSON.stringify({ root: a, chats: b }));
      return null;
    }
    case "tree":
      checkRoot(a);
      if (roots.get(a) === "prompt") return [];
      return tree(a);
    case "kind":
      checkRoot(a);
      if (fs.existsSync(a)) roots.set(a, kindOf(a));
      return roots.get(a);
    case "read":
      check(a);
      return { text: read(a), time: fs.statSync(a).mtimeMs };
    case "base":
      check(a);
      return assetBase(a);
    case "save": {
      const p: string = a.path;
      check(p);
      const exists = fs.existsSync(p);
      if (!b && (exists ? read(p) !== a.base : !a.created)) {
        const r = await dialog.showMessageBox(win, {
          type: "warning",
          message: exists
            ? "The file changed on disk. Replace it with your version?"
            : "The file was removed from disk. Write your version back?",
          buttons: ["Cancel", "Replace"],
          cancelId: 0,
          defaultId: 0,
        });
        if (!r.response) return;
      }
      fs.mkdirSync(path.dirname(p), { recursive: true });
      atomic(p, a.text);
      return { path: p, time: fs.statSync(p).mtimeMs };
    }
    case "remove": {
      check(a);
      if (fs.existsSync(a)) await shell.trashItem(a);
      return;
    }
    case "create": {
      // Creates a new skill folder with its first files, in the folder the user just picked.
      const dir = path.join(a, b);
      if (a !== location || /[\\/]|^\.\.?$/.test(b) || !b)
        throw Error("Choose a folder and a simple name.");
      if (fs.existsSync(dir)) throw Error("That folder already exists.");
      for (const [rel, text] of Object.entries(c as Record<string, string>)) {
        const file = path.resolve(dir, rel);
        if (!inside(dir, file)) throw Error("Unexpected file path.");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        atomic(file, text);
      }
      return register(dir);
    }
    case "image": {
      check(a);
      const dir = path.join(path.dirname(a), "assets");
      fs.mkdirSync(dir, { recursive: true });
      const file = randomUUID() + ".png";
      fs.writeFileSync(path.join(dir, file), Buffer.from(b), { flag: "wx" });
      return "assets/" + file;
    }
    case "export": {
      if (a === "Print") {
        win.webContents.print({ printBackground: true });
        return;
      }
      const pdf = a === "Export PDF",
        ext = pdf ? "pdf" : "html";
      const r = await dialog.showSaveDialog(win, {
        defaultPath: b.replace(/\.[a-z0-9]+$/i, "") + "." + ext,
        filters: [{ name: ext, extensions: [ext] }],
      });
      if (r.filePath) {
        if (path.extname(r.filePath).toLowerCase() !== "." + ext)
          throw Error("Choose a new ." + ext + " file.");
        fs.writeFileSync(
          r.filePath,
          pdf
            ? await win.webContents.printToPDF({
                printBackground: true,
                preferCSSPageSize: true,
              })
            : c,
        );
      }
      return;
    }
    case "full":
      win.setFullScreen(!!a);
      return;
    case "menu":
      menu.popup({ window: win, x: 8, y: 44 });
      return;
    case "min":
      win.minimize();
      return;
    case "max":
      win.isMaximized() ? win.unmaximize() : win.maximize();
      return;
    case "quit":
      win.close();
      return;
    case "feedback":
      return shell.openExternal(
        "https://github.com/ianlee74/dr-skilz/issues/new?title=" +
          encodeURIComponent(
            a === "Report a Bug" ? "Bug: " : "Feature request: ",
          ),
      );
    case "defaults":
      if (!mac) return shell.openExternal("ms-settings:defaultapps");
      return;
    case "update":
      return updates(true);
    case "install":
      if (!app.isPackaged || !updateReady) throw Error("No update is ready.");
      updater().quitAndInstall(true, true);
      return;
    case "about":
      return {
        name: app.getName(),
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
      };
    case "link":
      if (/^https?:\/\//i.test(a)) await shell.openExternal(a);
      return;
  }
});
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("open-file", (e, p) => {
    e.preventDefault();
    receive([p]);
  });
  app.on("second-instance", (_, args) => {
    receive(args.slice(app.isPackaged ? 1 : 2));
    win.restore();
    win.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopAllRuns);
  app.whenReady().then(() => {
    protocol.handle("marktheme", (request) =>
      themeResponse(themes, request.url),
    );
    receive(process.argv.slice(app.isPackaged ? 1 : 2));
    try {
      useCatalog(loadCatalog(loadProfiles(profileDirs()).profiles, modelsCache));
    } catch (e) {
      console.error(e);
    }
    protocol.handle("markasset", async (req) => {
      const u = new URL(req.url),
        dir = assetRoots.get(u.hostname);
      if (
        dir &&
        /\.(png|gif|jpe?g|webp|svg|avif|woff2?|ttf|otf)$/i.test(u.pathname)
      ) {
        const file = path.resolve(dir, decodeURIComponent(u.pathname.slice(1)));
        if (
          fs.existsSync(file) &&
          !path
            .relative(fs.realpathSync(dir), fs.realpathSync(file))
            .startsWith("..") &&
          !path.isAbsolute(path.relative(dir, file))
        ) {
          const response = await net.fetch(pathToFileURL(file).href);
          return new Response(response.body, {
            headers: {
              "Content-Type":
                response.headers.get("Content-Type") ||
                "application/octet-stream",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
      return new Response(null, { status: 404 });
    });
    session.defaultSession.setPermissionRequestHandler((_, __, cb) =>
      cb(false),
    );
    win = new BrowserWindow({
      width: 1260,
      height: 850,
      minWidth: 680,
      minHeight: 440,
      frame: false,
      backgroundColor: "#101624",
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.on("closed", stopAllRuns);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    // Zoom scales only the document, through CSS. Clear any page zoom an
    // older build left in Chromium's per-origin store so the two never stack.
    win.webContents.on("did-finish-load", () => win.webContents.setZoomLevel(0));
    win.webContents.on("context-menu", (_, p) => {
      const items: Item[] = p.dictionarySuggestions.map((label) => ({
        label,
        click: () => win.webContents.replaceMisspelling(label),
      }));
      Menu.buildFromTemplate([
        ...items,
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ]).popup({ window: win });
    });
    menus();
    win.loadFile(path.join(__dirname, "../dist/index.html"));
    if (app.isPackaged) scheduleChecks(() => updates(false));
  });
}
