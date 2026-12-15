import {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  shell,
  protocol,
  net,
  session,
  type MenuItemConstructorOptions as Item,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { atomic, restore, snapshot, read, scan } from "./files";
import { scheduleChecks } from "./schedule";
import { decide, pick, compose, RELEASES_URL, type Release } from "./notes";
import { installTheme, listThemes, themeResponse } from "./themes";
import { empty, extensions, type Session } from "../src/model";
const mac = process.platform === "darwin";
if (!app.isPackaged && process.env.MARKUS_TEST_HOME)
  app.setPath("userData", process.env.MARKUS_TEST_HOME);
const recovery = path.join(app.getPath("userData"), "recovery.json");
const versionFile = path.join(app.getPath("userData"), "version.json");
const hadSession = fs.existsSync(recovery);
let notesAsked = false;
const themes = path.join(app.getPath("userData"), "themes");
const allowed = new Set<string>(),
  roots = new Set<string>();
const filters = [{ name: "Markdown and text", extensions }];
let win: BrowserWindow,
  menu: Menu,
  started = false,
  updateReady = false,
  serial = 0;
let pending: string[] = [];
const send = (cmd: string, args?: string[]) =>
  win.webContents.send("command", cmd, args);
function receive(paths: string[]) {
  for (const p of paths) {
    if (!path.isAbsolute(p) || !fs.existsSync(p)) continue;
    if (fs.statSync(p).isDirectory()) {
      if (p === app.getAppPath()) continue;
      roots.add(p);
    } else if (extensions.includes(path.extname(p).slice(1).toLowerCase()))
      allowed.add(p);
    else continue;
    if (started) send(roots.has(p) ? "folder" : "files", [p]);
    else pending.push(p);
  }
}
function check(p: string) {
  if (!allowed.has(p)) throw Error("Open this file first.");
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
      "New|CmdOrCtrl+N",
      "Open File…|CmdOrCtrl+O",
      "Open Folder…|CmdOrCtrl+Shift+O",
      "Close Folder",
      "Show Hidden Files",
      "-",
      "Save|CmdOrCtrl+S",
      "Save As…|CmdOrCtrl+Shift+S",
      "Discard Changes",
      "Close Document|CmdOrCtrl+W",
      "-",
      "Export HTML",
      "Export PDF",
      "Print|CmdOrCtrl+P",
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
      "Check for Updates",
      "About Markus",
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
async function updates(manual: boolean) {
  if (!app.isPackaged) {
    if (manual)
      dialog.showMessageBox(win, {
        message: "Updates are available in installed builds.",
      });
    return;
  }
  const autoUpdater = updater();
  if (updateReady) {
    if (manual)
      dialog.showMessageBox(win, {
        message:
          "An update is ready. Click Update in the title bar to restart and install it.",
      });
    return;
  }
  const r = await autoUpdater.checkForUpdates();
  if (manual)
    dialog.showMessageBox(win, {
      message: r?.isUpdateAvailable
        ? "Downloading an update… An Update button will appear in the title bar when it's ready."
        : "Markus is up to date.",
    });
}
ipcMain.on("snapshot", (ev, s: Session) => {
  try {
    if (ev.sender !== win.webContents) throw Error("Invalid window");
    for (const d of s.docs) if (d.path) check(d.path);
    if (s.root && !roots.has(s.root)) throw Error("Unknown folder");
    snapshot(recovery, s);
    ev.returnValue = "";
  } catch (e) {
    ev.returnValue = String(e);
  }
});
ipcMain.handle("action", async (ev, action: string, a, b, c) => {
  if (ev.sender !== win.webContents) throw Error("Invalid window");
  switch (action) {
    case "start": {
      let s = empty;
      if (fs.existsSync(recovery)) s = restore(recovery);
      for (const d of s.docs) if (d.path) allowed.add(d.path);
      if (s.root) roots.add(s.root);
      started = true;
      return {
        s,
        themes: await listThemes(themes),
        files: pending.filter((p) => allowed.has(p)),
        folder: pending.find((p) => roots.has(p)),
        update: updateReady,
      };
    }
    case "notes": {
      if (notesAsked) return null;
      notesAsked = true;
      const fixture = process.env.MARKUS_TEST_NOTES;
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
              "User-Agent": "Markus",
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
    case "pick": {
      const folder = a === "folder",
        css = a === "css";
      const r = await dialog.showOpenDialog(win, {
        properties: folder
          ? ["openDirectory"]
          : css
            ? ["openFile"]
            : ["openFile", "multiSelections"],
        filters: css ? [{ name: "CSS theme", extensions: ["css"] }] : filters,
      });
      if (css) {
        const p = r.filePaths[0];
        if (!p) return "";
        return read(p).replace(
          /url\(\s*['"]?([^'")]+)['"]?\s*\)/g,
          (original, u) => {
            if (/^(?:[a-z]+:|\/|#)/i.test(u)) return original;
            const dir = fs.realpathSync(path.dirname(p));
            const file = path.resolve(dir, u);
            if (!fs.existsSync(file)) return original;
            const rel = path.relative(dir, fs.realpathSync(file));
            if (path.isAbsolute(rel) || rel.startsWith("..")) return original;
            const mime: Record<string, string> = {
              woff: "font/woff",
              woff2: "font/woff2",
              otf: "font/otf",
              ttf: "font/ttf",
              png: "image/png",
              jpg: "image/jpeg",
              svg: "image/svg+xml",
            };
            const type = mime[path.extname(file).slice(1).toLowerCase()];
            return type
              ? 'url("data:' +
                  type +
                  ";base64," +
                  fs.readFileSync(file).toString("base64") +
                  '")'
              : original;
          },
        );
      }
      r.filePaths.forEach((p) => (folder ? roots : allowed).add(p));
      return r.filePaths;
    }
    case "scan": {
      if (!roots.has(a)) throw Error("Unknown folder");
      const id = ++serial;
      return scan(a, b, new Map(c), allowed, () => id !== serial);
    }
    case "read":
      check(a);
      return { text: read(a), time: fs.statSync(a).mtimeMs };
    case "base":
      check(a);
      return assetBase(a);
    case "save": {
      let p = a.path;
      if (p) check(p);
      if (!p || b) {
        const r = await dialog.showSaveDialog(win, {
          defaultPath:
            p ||
            (a.notes
              ? "Markus " + a.notes + " release notes.md"
              : "Untitled.md"),
          filters,
        });
        if (!r.filePath) return;
        p = r.filePath;
        if (c.includes(p)) throw Error("That file is already open.");
      } else if (!fs.existsSync(p) || read(p) !== a.base) {
        const r = await dialog.showMessageBox(win, {
          type: "warning",
          message: "The original changed on disk. Replace it with your edits?",
          buttons: ["Cancel", "Replace"],
          cancelId: 0,
          defaultId: 0,
        });
        if (!r.response) return;
      }
      atomic(p, a.text);
      allowed.add(p);
      return { path: p, time: fs.statSync(p).mtimeMs };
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
        defaultPath: b.replace(/\.(md|markdown|mdown|mkd|mdx|txt)$/i, "") + "." + ext,
        filters: [{ name: ext, extensions: [ext] }],
      });
      if (r.filePath) {
        if (
          allowed.has(r.filePath) ||
          path.extname(r.filePath).toLowerCase() !== "." + ext
        )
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
    case "zoom":
      win.webContents.setZoomLevel(
        a ? Math.min(4, Math.max(-3, win.webContents.getZoomLevel() + a)) : 0,
      );
      return;
    case "feedback":
      return shell.openExternal(
        "https://github.com/ianlee74/markus/issues/new?title=" +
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
      app.showAboutPanel();
      return;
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
  app.whenReady().then(() => {
    protocol.handle("marktheme", (request) =>
      themeResponse(themes, request.url),
    );
    receive(process.argv.slice(app.isPackaged ? 1 : 2));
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
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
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
