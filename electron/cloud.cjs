// Team sync, Mac side: the connection to the team's Cloudflare Worker.
//
// This process holds the team token (encrypted by the login Keychain) and makes every request;
// the board page only ever says "GET /api/sync/pull", never sees the token or picks a server.
// The board's own sync runs in the page (src/cloud-sync.ts); the project agent's runs in
// electron/agent-sync.cjs. Both talk through `request` here.

const { app, BrowserWindow, clipboard, dialog, ipcMain, net, safeStorage } = require("electron")
const fs = require("node:fs")
const path = require("node:path")

const PROTOCOL = "triplelabs-board"

function createCloud({ readJSON, writeJSON }) {
  const dataDir = () => app.getPath("userData")
  const configFile = () => path.join(dataDir(), "team.json")
  const syncFiles = () => ["sync.json", "agent-sync.json"].map((f) => path.join(dataDir(), f))

  /** The app is in front (tests can say it always is). Syncing runs faster then. */
  const active = () => BrowserWindow.getAllWindows().some((w) => w.isFocused()) || (!app.isPackaged && !!process.env.TLB_ALWAYS_ACTIVE)

  /* ------------------------------------------------------------ who we are connected as */

  let config = null // { server, token, member: {id, name, admin} }
  let info = { teamKey: false, teamKeyHint: "" } // from /api/me
  let problem = "" // e.g. "revoked"
  let timer = null
  const listeners = new Set()

  function loadConfig() {
    const saved = readJSON(configFile())
    if (!saved || typeof saved.server !== "string" || typeof saved.token !== "string") return null
    try {
      const raw = Buffer.from(saved.token, "base64")
      const token = saved.encrypted && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString("utf8")
      return { server: saved.server, token, member: saved.member }
    } catch {
      return null
    }
  }

  function saveConfig(next) {
    const encrypted = safeStorage.isEncryptionAvailable()
    const token = (encrypted ? safeStorage.encryptString(next.token) : Buffer.from(next.token, "utf8")).toString("base64")
    fs.mkdirSync(dataDir(), { recursive: true })
    writeJSON(configFile(), { server: next.server, member: next.member, token, encrypted })
    fs.chmodSync(configFile(), 0o600)
  }

  const status = () => ({
    connected: !!config,
    server: config?.server ?? "",
    host: config ? new URL(config.server).host : "",
    member: config?.member ?? null,
    teamKey: !!config && info.teamKey,
    teamKeyHint: info.teamKeyHint ?? "",
    problem,
  })

  function emit() {
    const now = status()
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send("cloud:status", now)
    for (const fn of listeners) fn(now)
  }

  /* ------------------------------------------------------------ talking to the Worker */

  /** JSON in, JSON out. Never throws: the answer says whether the server could be reached. */
  async function request(method, urlPath, body, options = {}) {
    if (!config) return { ok: false, status: 0, notConnected: true, data: null }
    if (typeof urlPath !== "string" || !urlPath.startsWith("/api/")) return { ok: false, status: 0, data: { error: "Bad path." } }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeout ?? 30_000)
    try {
      const isBinary = Buffer.isBuffer(body)
      const response = await net.fetch(config.server + urlPath, {
        method,
        headers: {
          authorization: `Bearer ${config.token}`,
          ...(body !== undefined && !isBinary ? { "content-type": "application/json" } : {}),
          ...(options.headers ?? {}),
        },
        body: body === undefined ? undefined : isBinary ? body : JSON.stringify(body),
        signal: controller.signal,
      })
      const text = await response.text()
      let data = null
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        data = text
      }
      if (response.status === 401 && urlPath !== "/api/me" && problem !== "revoked") {
        problem = "revoked"
        emit()
      }
      return { ok: response.ok, status: response.status, data }
    } catch (error) {
      return { ok: false, status: 0, offline: true, data: { error: error.message } }
    } finally {
      clearTimeout(timer)
    }
  }

  /** The raw response, for streaming Claude's answer or a file. The caller reads it. */
  async function open(method, urlPath, body, headers = {}, signal) {
    if (!config) throw new Error("Not connected to the team.")
    return net.fetch(config.server + urlPath, {
      method,
      headers: { authorization: `Bearer ${config.token}`, ...headers },
      body,
      signal,
    })
  }

  let lastRefresh = 0
  /** Asks the server who we are and whether the team has a Claude key (at most every few seconds). */
  function refreshSoon() {
    if (Date.now() - lastRefresh > 4000) void refresh()
  }

  async function refresh() {
    if (!config) return
    lastRefresh = Date.now()
    const reply = await request("GET", "/api/me")
    if (reply.ok) {
      const next = { teamKey: !!reply.data.teamKey, teamKeyHint: reply.data.teamKeyHint ?? "" }
      const member = { id: reply.data.member.id, name: reply.data.member.name, admin: !!reply.data.member.admin }
      const changed =
        next.teamKey !== info.teamKey ||
        next.teamKeyHint !== info.teamKeyHint ||
        problem ||
        JSON.stringify(member) !== JSON.stringify(config.member)
      info = next
      problem = ""
      if (JSON.stringify(member) !== JSON.stringify(config.member)) {
        config = { ...config, member }
        saveConfig(config)
      }
      if (changed) emit()
    } else if (reply.status === 401) {
      problem = "revoked"
      emit()
    }
  }

  function startPolling() {
    if (timer) clearInterval(timer)
    timer = null
    if (!config) return
    // every 30 seconds while the app is in front, every 5 minutes behind other windows
    let ticks = 0
    timer = setInterval(() => {
      if (active() || ++ticks % 10 === 0) void refresh()
    }, 30_000)
    void refresh()
  }

  /* ------------------------------------------------------------ joining and leaving */

  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

  function parseCode(code) {
    const text = String(code ?? "").trim().replace(/^triplelabs-board:\/\/join[/?]?(code=)?/i, "")
    if (!text.startsWith("tlb1_")) throw new Error("That isn't a team code. It starts with tlb1_.")
    let parsed
    try {
      parsed = JSON.parse(Buffer.from(text.slice(5), "base64url").toString("utf8"))
    } catch {
      throw new Error("That team code is damaged. Copy it again from the message you were sent.")
    }
    const { u: server, t: token, i: id, n: name } = parsed ?? {}
    if (typeof server !== "string" || typeof token !== "string" || typeof id !== "string") throw new Error("That team code is incomplete.")
    let url
    try {
      url = new URL(server)
    } catch {
      throw new Error("That team code has no valid server.")
    }
    const okScheme = url.protocol === "https:" || (url.protocol === "http:" && LOCAL.test(url.hostname) && !app.isPackaged)
    if (!okScheme) throw new Error("Team servers must use https.")
    return { server: url.origin, token, id, name: typeof name === "string" ? name : id }
  }

  async function join(code) {
    const next = parseCode(code)
    // check it works before anything changes
    let reply
    try {
      const response = await net.fetch(`${next.server}/api/me`, { headers: { authorization: `Bearer ${next.token}` } })
      reply = { ok: response.ok, status: response.status, data: await response.json().catch(() => null) }
    } catch (error) {
      throw new Error(`Couldn't reach ${new URL(next.server).host} (${error.message}).`)
    }
    if (!reply.ok) throw new Error(reply.status === 401 ? "This code isn't valid any more. Ask for a new one." : `The team server answered ${reply.status}.`)
    const member = { id: reply.data.member.id, name: reply.data.member.name, admin: !!reply.data.member.admin }
    // a new identity starts its sync from scratch
    for (const file of syncFiles()) fs.rmSync(file, { force: true })
    config = { server: next.server, token: next.token, member }
    info = { teamKey: !!reply.data.teamKey, teamKeyHint: reply.data.teamKeyHint ?? "" }
    problem = ""
    saveConfig(config)
    startPolling()
    emit()
    return status()
  }

  function leave() {
    config = null
    info = { teamKey: false, teamKeyHint: "" }
    problem = ""
    fs.rmSync(configFile(), { force: true })
    for (const file of syncFiles()) fs.rmSync(file, { force: true })
    startPolling()
    emit()
    return status()
  }

  /** triplelabs-board://join?code=tlb1_… : ask first, since joining replaces this Mac's board with the team's. */
  async function handleLink(link) {
    let code = ""
    try {
      const url = new URL(link)
      if (url.protocol !== `${PROTOCOL}:` || url.hostname !== "join") return
      code = url.searchParams.get("code") ?? url.pathname.replace(/^\//, "")
    } catch {
      return
    }
    const owner = BrowserWindow.getAllWindows()[0]
    try {
      const next = parseCode(code)
      const host = new URL(next.server).host
      const { response } = await dialog.showMessageBox(owner ?? undefined, {
        type: "question",
        message: `Join the Triple Labs team as ${next.name}?`,
        detail: `This Mac will sync its board, notes and project agents with ${host}.${config ? " It replaces the team connection you have now." : ""} If the team already has a board, it replaces the one on this Mac (a backup is kept).`,
        buttons: ["Join", "Cancel"],
        defaultId: 0,
        cancelId: 1,
      })
      if (response !== 0) return
      await join(code)
    } catch (error) {
      await dialog.showMessageBox(owner ?? undefined, { type: "warning", message: "Couldn't join the team.", detail: error.message, buttons: ["OK"] })
    }
  }

  /* ------------------------------------------------------------ requests from the page */

  ipcMain.handle("cloud:status", () => status())
  ipcMain.handle("cloud:join", async (_event, code) => {
    try {
      return { ok: true, status: await join(code) }
    } catch (error) {
      return { ok: false, error: error.message }
    }
  })
  ipcMain.handle("cloud:leave", () => leave())

  const METHODS = new Set(["GET", "POST"])
  ipcMain.handle("cloud:request", (_event, method, urlPath, body) => {
    if (!METHODS.has(method)) return { ok: false, status: 0, data: { error: "Bad method." } }
    // the board page may only use the sync routes
    if (typeof urlPath !== "string" || !/^\/api\/sync\/(push|pull)(\?|$)/.test(urlPath)) return { ok: false, status: 0, data: { error: "Not allowed." } }
    return request(method, urlPath, body, { timeout: 60_000 })
  })

  const stateFile = () => path.join(dataDir(), "sync.json")
  ipcMain.handle("cloud:state-load", () => readJSON(stateFile()))
  ipcMain.handle("cloud:state-save", (_event, state) => {
    if (state && typeof state === "object" && typeof state.cursor === "number") writeJSON(stateFile(), state)
  })

  // before the team's board replaces this Mac's, keep a copy next to it
  ipcMain.handle("cloud:backup", () => {
    const source = path.join(dataDir(), "board.json")
    if (!fs.existsSync(source)) return
    fs.copyFileSync(source, path.join(dataDir(), `board.before-team-${new Date().toISOString().replace(/[:.]/g, "-")}.json`))
  })

  ipcMain.handle("cloud:members", async () => {
    const reply = await request("GET", "/api/admin/members")
    return reply.ok ? { ok: true, members: reply.data.members } : { ok: false, error: reply.data?.error ?? "Couldn't load the team." }
  })

  ipcMain.handle("cloud:team", async () => {
    const reply = await request("GET", "/api/team")
    return reply.ok ? { ok: true, members: reply.data.members } : { ok: false, error: reply.data?.error ?? "Couldn't load the team." }
  })

  // an admin invites someone: the new code goes to the clipboard, ready to send
  ipcMain.handle("cloud:invite", async (_event, request_) => {
    const id = typeof request_?.id === "string" ? request_.id.trim().toLowerCase() : ""
    const name = typeof request_?.name === "string" ? request_.name.trim() : ""
    if (!id || !name) return { ok: false, error: "Choose who to invite." }
    const reply = await request("POST", "/api/admin/invites", { id, name })
    if (!reply.ok) return { ok: false, error: reply.data?.error ?? "Couldn't create the code." }
    clipboard.writeText(reply.data.code)
    return { ok: true, copied: true, link: `${PROTOCOL}://join?code=${encodeURIComponent(reply.data.code)}` }
  })

  ipcMain.handle("cloud:remove-member", async (_event, id) => {
    const reply = await request("DELETE", `/api/admin/members/${encodeURIComponent(String(id))}`)
    return reply.ok ? { ok: true } : { ok: false, error: reply.data?.error ?? "Couldn't remove them." }
  })

  ipcMain.handle("cloud:copy-link", (_event, text) => {
    if (typeof text === "string" && text.length < 4000) clipboard.writeText(text)
  })

  /* ------------------------------------------------------------ links and test hooks */

  app.setAsDefaultProtocolClient(PROTOCOL)
  let queued = null
  let ready = false
  app.on("open-url", (event, link) => {
    event.preventDefault()
    if (ready) void handleLink(link)
    else queued = link
  })

  function start() {
    ready = true
    // read the saved team code now: the Keychain is only available once the app is ready
    config = loadConfig()
    startPolling()
    const argLink = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`))
    const link = queued ?? argLink
    if (link) void handleLink(link)
    // tests (and only unpackaged runs) can join without the dialog
    if (!app.isPackaged && process.env.TLB_JOIN_CODE && !config) void join(process.env.TLB_JOIN_CODE).catch((e) => console.error("join failed:", e.message))
  }

  return {
    start,
    status,
    request,
    open,
    refresh,
    refreshSoon,
    active,
    connected: () => !!config && !problem,
    server: () => config?.server ?? "",
    me: () => config?.member ?? null,
    teamKeyAvailable: () => !!config && info.teamKey && !problem,
    onStatus: (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    handleLink,
    stateDir: dataDir,
  }
}

module.exports = { createCloud, PROTOCOL }
