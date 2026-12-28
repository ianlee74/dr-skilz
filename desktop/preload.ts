import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("drskilz", {
  mac: process.platform === "darwin",
  call: (action: string, ...args: unknown[]) =>
    ipcRenderer.invoke("action", action, ...args),
  persist: (s: unknown) => ipcRenderer.sendSync("snapshot", s),
  listen: (fn: (cmd: string, arg?: string[]) => void) =>
    ipcRenderer.on("command", (_, cmd, arg) => fn(cmd, arg)),
  // Live log events for Run page runs, by run id.
  progress: (fn: (id: string, ev: unknown) => void) =>
    ipcRenderer.on("runProgress", (_, id, ev) => fn(id, ev)),
});
