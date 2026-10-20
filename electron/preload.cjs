// The only doorway between the board page and the Mac: a few named calls, nothing more.

const { contextBridge, ipcRenderer, webUtils } = require("electron")

contextBridge.exposeInMainWorld("studio", {
  platform: process.platform,
  // { mas, version }: asked once, as the page loads
  info: ipcRenderer.sendSync("app:info"),
  load: () => ipcRenderer.invoke("board:load"),
  save: (tasks) => ipcRenderer.invoke("board:save", tasks),
  setProjects: (projects) => ipcRenderer.send("board:projects", projects),
  setOverdue: (count) => ipcRenderer.send("board:overdue", count),
  setCurrentProject: (projectId) => ipcRenderer.send("board:current-project", projectId),
  openCredentials: (credentials) => ipcRenderer.invoke("credentials:open", credentials),
  popupMenu: (items, at) => ipcRenderer.invoke("menu:popup", items, at),
  alert: (alert) => ipcRenderer.invoke("alert", alert),
  confirm: (confirm) => ipcRenderer.invoke("confirm", confirm),
  agent: {
    status: () => ipcRenderer.invoke("agent:status"),
    setKey: (key) => ipcRenderer.invoke("agent:set-key", key),
    setModel: (id) => ipcRenderer.invoke("agent:set-model", id),
    setProvider: (provider) => ipcRenderer.invoke("agent:set-provider", provider),
    saveOpenAI: (request) => ipcRenderer.invoke("agent:save-openai", request),
    listModels: (request) => ipcRenderer.invoke("agent:list-models", request),
    shareKey: () => ipcRenderer.invoke("agent:share-key"),
    unshareKey: () => ipcRenderer.invoke("agent:unshare-key"),
    onChanged: (handler) => {
      const listener = (_event, update) => handler(update)
      ipcRenderer.on("agent:changed", listener)
      return () => ipcRenderer.removeListener("agent:changed", listener)
    },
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
  cloud: {
    status: () => ipcRenderer.invoke("cloud:status"),
    join: (code) => ipcRenderer.invoke("cloud:join", code),
    leave: () => ipcRenderer.invoke("cloud:leave"),
    create: (request) => ipcRenderer.invoke("cloud:create", request),
    deleteMe: () => ipcRenderer.invoke("cloud:delete-me"),
    deleteTeam: () => ipcRenderer.invoke("cloud:delete-team"),
    renameTeam: (name) => ipcRenderer.invoke("cloud:rename-team", name),
    setAdmin: (id, admin) => ipcRenderer.invoke("cloud:set-admin", id, admin),
    request: (method, path, body) => ipcRenderer.invoke("cloud:request", method, path, body),
    loadState: () => ipcRenderer.invoke("cloud:state-load"),
    saveState: (state) => ipcRenderer.invoke("cloud:state-save", state),
    backup: () => ipcRenderer.invoke("cloud:backup"),
    members: () => ipcRenderer.invoke("cloud:members"),
    team: () => ipcRenderer.invoke("cloud:team"),
    invite: (who) => ipcRenderer.invoke("cloud:invite", who),
    removeMember: (id) => ipcRenderer.invoke("cloud:remove-member", id),
    copy: (text) => ipcRenderer.invoke("cloud:copy-link", text),
    onStatus: (handler) => {
      const listener = (_event, status) => handler(status)
      ipcRenderer.on("cloud:status", listener)
      return () => ipcRenderer.removeListener("cloud:status", listener)
    },
  },
  onCommand: (handler) => {
    const listener = (_event, command) => handler(command)
    ipcRenderer.on("command", listener)
    return () => ipcRenderer.removeListener("command", listener)
  },
})
