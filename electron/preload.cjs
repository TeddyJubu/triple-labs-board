// The only doorway between the board page and the Mac: a few named calls, nothing more.

const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("studio", {
  platform: process.platform,
  load: () => ipcRenderer.invoke("board:load"),
  save: (tasks) => ipcRenderer.invoke("board:save", tasks),
  setProjects: (projects) => ipcRenderer.send("board:projects", projects),
  setOverdue: (count) => ipcRenderer.send("board:overdue", count),
  setCurrentProject: (projectId) => ipcRenderer.send("board:current-project", projectId),
  openCredentials: (credentials) => ipcRenderer.invoke("credentials:open", credentials),
  popupMenu: (items, at) => ipcRenderer.invoke("menu:popup", items, at),
  alert: (alert) => ipcRenderer.invoke("alert", alert),
  onCommand: (handler) => {
    const listener = (_event, command) => handler(command)
    ipcRenderer.on("command", listener)
    return () => ipcRenderer.removeListener("command", listener)
  },
})
