// The only doorway between the board page and the Mac: a few named calls, nothing more.

const { contextBridge, ipcRenderer, webUtils } = require("electron")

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
  agent: {
    status: () => ipcRenderer.invoke("agent:status"),
    setKey: (key) => ipcRenderer.invoke("agent:set-key", key),
    setModel: (id) => ipcRenderer.invoke("agent:set-model", id),
    load: (projectId) => ipcRenderer.invoke("agent:load", projectId),
    send: (request) => ipcRenderer.invoke("agent:send", request),
    pickFiles: () => ipcRenderer.invoke("agent:pick-files"),
    openSource: (projectId, itemId) => ipcRenderer.invoke("agent:open-source", projectId, itemId),
    deleteSource: (projectId, itemId) => ipcRenderer.invoke("agent:delete-source", projectId, itemId),
    clearChat: (projectId) => ipcRenderer.invoke("agent:clear-chat", projectId),
    onProgress: (handler) => {
      const listener = (_event, update) => handler(update)
      ipcRenderer.on("agent:progress", listener)
      return () => ipcRenderer.removeListener("agent:progress", listener)
    },
    // a file dropped on the page: where it is on disk
    pathForFile: (file) => webUtils.getPathForFile(file),
  },
  onCommand: (handler) => {
    const listener = (_event, command) => handler(command)
    ipcRenderer.on("command", listener)
    return () => ipcRenderer.removeListener("command", listener)
  },
})
