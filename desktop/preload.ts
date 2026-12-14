import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("markus", {
  mac: process.platform === "darwin",
  call: (action: string, ...args: unknown[]) =>
    ipcRenderer.invoke("action", action, ...args),
  persist: (s: unknown) => ipcRenderer.sendSync("snapshot", s),
  listen: (fn: (cmd: string, arg?: string[]) => void) =>
    ipcRenderer.on("command", (_, cmd, arg) => fn(cmd, arg)),
});
