// Triple Labs Board: the macOS app shell.
//
// The board itself is a web page (../dist/index.html). This file gives it a proper
// Mac window: inset traffic lights over a translucent sidebar, native menus and
// shortcuts, a Dock badge for overdue work, and tasks saved to a file on disk.

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell } = require("electron")
const { execFile } = require("node:child_process")
const { setupAgent } = require("./agent.cjs")
const { createCloud, DEFAULT_SERVER } = require("./cloud.cjs")
const fs = require("node:fs")
const path = require("node:path")

const APP_NAME = "Triple Labs Board"
// The Mac App Store build runs in the App Sandbox: it can't script other apps or run tools from Homebrew
const MAS = process.mas === true
const SITE = "https://www.triplelabs.dev/"

app.setName(APP_NAME)

// one copy of the app at a time; a second launch just brings the window forward
if (!app.requestSingleInstanceLock()) app.quit()

/* ------------------------------------------------------------ files on disk */

const dataDir = () => app.getPath("userData")
const boardFile = () => path.join(dataDir(), "board.json")
const windowFile = () => path.join(dataDir(), "window.json")
const settingsFile = () => path.join(dataDir(), "settings.json")

function readJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

// write to a temporary file first, so a crash mid-save never leaves half a file
function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2))
  fs.renameSync(temporary, file)
}

// the team connection (sync with the Cloudflare Worker); see cloud.cjs
const cloud = createCloud({ readJSON, writeJSON })

/* ------------------------------------------------------------ the window */

let win = null
let projects = [] // for the View menu, sent by the page once it has loaded
let currentProject = null // the project on screen, for the credentials menu items

/* ------------------------------------------------------------ appearance: Light unless chosen otherwise */

const APPEARANCES = ["light", "dark", "system"]
let appearance = "light"

const windowColor = () => (nativeTheme.shouldUseDarkColors ? "#1c1d1a" : "#f2f0e8")

function setAppearance(next, remember = true) {
  appearance = APPEARANCES.includes(next) ? next : "light"
  nativeTheme.themeSource = appearance
  if (remember) writeJSON(settingsFile(), { ...(readJSON(settingsFile()) ?? {}), appearance })
  if (win) win.setBackgroundColor(windowColor())
  buildMenu()
}

function createWindow() {
  const saved = readJSON(windowFile()) ?? {}
  win = new BrowserWindow({
    title: APP_NAME,
    width: saved.width ?? 1440,
    height: saved.height ?? 900,
    x: saved.x,
    y: saved.y,
    minWidth: 960,
    minHeight: 600,
    show: false,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 22, y: 21 },
    backgroundColor: windowColor(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  })
  if (saved.maximized) win.maximize()

  win.loadFile(path.join(__dirname, "..", "dist", "index.html"))
  win.once("ready-to-show", () => win.show())

  // links open in the browser; the window itself never navigates away
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: "deny" }
  })
  win.webContents.on("will-navigate", (event) => event.preventDefault())

  win.on("close", () => {
    const bounds = win.getNormalBounds()
    writeJSON(windowFile(), { ...bounds, maximized: win.isMaximized() })
  })
  win.on("closed", () => (win = null))
}

const send = (command) => {
  if (!win) createWindow()
  win.webContents.send("command", command)
}

/* ------------------------------------------------------------ menus */

function buildMenu() {
  const projectItems = [
    { label: "All Projects", accelerator: "CmdOrCtrl+0", click: () => send({ type: "project", id: "all" }) },
    ...projects.slice(0, 9).map((p, i) => ({
      label: p.name,
      accelerator: `CmdOrCtrl+${i + 1}`,
      click: () => send({ type: "project", id: p.id }),
    })),
  ]

  const template = [
    {
      label: APP_NAME,
      submenu: [
        { role: "about", label: `About ${APP_NAME}` },
        { type: "separator" },
        { label: "Settings…", accelerator: "CmdOrCtrl+,", click: () => send({ type: "settings" }) },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide", label: `Hide ${APP_NAME}` },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", label: `Quit ${APP_NAME}` },
      ],
    },
    {
      label: "File",
      submenu: [
        { label: "New Task", accelerator: "CmdOrCtrl+N", click: () => send({ type: "new-task" }) },
        { label: "New Note", accelerator: "Shift+CmdOrCtrl+N", click: () => send({ type: "new-note" }) },
        { label: "New Project…", accelerator: "Alt+CmdOrCtrl+N", click: () => send({ type: "new-project" }) },
        { type: "separator" },
        { label: "Show Board File in Finder", click: () => shell.showItemInFolder(boardFile()) },
        { type: "separator" },
        { role: "close" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        // the page decides: undo typing inside a field, or undo the last board change
        { label: "Undo", accelerator: "CmdOrCtrl+Z", click: () => send({ type: "undo" }) },
        { label: "Redo", accelerator: "Shift+CmdOrCtrl+Z", click: () => send({ type: "redo" }) },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        { type: "separator" },
        { label: "Find…", accelerator: "CmdOrCtrl+F", click: () => send({ type: "find" }) },
      ],
    },
    {
      label: "View",
      submenu: [
        { label: "as Board", accelerator: "Alt+CmdOrCtrl+1", click: () => send({ type: "view", view: "board" }) },
        { label: "as List", accelerator: "Alt+CmdOrCtrl+2", click: () => send({ type: "view", view: "list" }) },
        { label: "Notes", accelerator: "Alt+CmdOrCtrl+3", click: () => send({ type: "view", view: "notes" }) },
        { label: "Agent", accelerator: "Alt+CmdOrCtrl+4", click: () => send({ type: "view", view: "agent" }) },
        { type: "separator" },
        ...projectItems,
        { type: "separator" },
        { label: "Toggle Sidebar", accelerator: "Ctrl+CmdOrCtrl+S", click: () => send({ type: "toggle-sidebar" }) },
        { label: "Toggle Inspector", accelerator: "Alt+CmdOrCtrl+I", click: () => send({ type: "toggle-inspector" }) },
        { type: "separator" },
        {
          label: "Appearance",
          submenu: [
            { label: "Light", type: "radio", checked: appearance === "light", click: () => setAppearance("light") },
            { label: "Dark", type: "radio", checked: appearance === "dark", click: () => setAppearance("dark") },
            { label: "Match System", type: "radio", checked: appearance === "system", click: () => setAppearance("system") },
          ],
        },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ type: "separator" }, { role: "toggleDevTools" }]),
      ],
    },
    {
      label: "Board",
      submenu: [
        {
          label: "Open Credentials",
          accelerator: "Shift+CmdOrCtrl+K",
          enabled: !!currentProject,
          click: () => send({ type: "credentials" }),
        },
        { label: "Link Credentials Note…", enabled: !!currentProject, click: () => send({ type: "link-credentials" }) },
        { label: "Edit Project…", enabled: !!currentProject, click: () => send({ type: "edit-project" }) },
        { type: "separator" },
        { label: "Sync Now", accelerator: "Alt+CmdOrCtrl+S", enabled: cloud.status().connected, click: () => send({ type: "sync" }) },
        { type: "separator" },
        {
          label: "Reset to Sample Data…",
          // with team sync on, this would empty the board for everyone
          enabled: !cloud.status().connected,
          click: async () => {
            const { response } = await dialog.showMessageBox(win, {
              type: "warning",
              message: "Replace the board with the sample tasks?",
              detail: "Every task on the board will be replaced. You can undo this with ⌘Z.",
              buttons: ["Replace", "Cancel"],
              defaultId: 1,
              cancelId: 1,
            })
            if (response === 0) send({ type: "reset" })
          },
        },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Triple Labs Board Support", click: () => shell.openExternal(`${DEFAULT_SERVER}/support`) },
        { label: "Privacy Policy", click: () => shell.openExternal(`${DEFAULT_SERVER}/privacy`) },
        { type: "separator" },
        { label: "Triple Labs Website", click: () => shell.openExternal(SITE) },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/* ------------------------------------------------------------ the page's requests */

ipcMain.handle("board:load", () => readJSON(boardFile()))
ipcMain.handle("board:save", (_event, data) => {
  // tasks, notes and credential links; never the credentials themselves
  if (data && typeof data === "object" && Array.isArray(data.tasks)) writeJSON(boardFile(), data)
})
ipcMain.on("board:projects", (_event, list) => {
  if (Array.isArray(list)) {
    projects = list.filter((p) => p && typeof p.id === "string" && typeof p.name === "string")
    buildMenu()
  }
})
ipcMain.on("board:current-project", (_event, id) => {
  const next = typeof id === "string" ? id : null
  if (next !== currentProject) {
    currentProject = next
    buildMenu()
  }
})

/* ------------------------------------------------------------ credentials in Apple Notes */

// AppleScript string literal
const quote = (text) => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
const NOTE_LINK = /^(https:\/\/www\.icloud\.com\/notes\/|applenotes:)/i

function showNoteByTitle(title) {
  const script = [
    'tell application "Notes"',
    `  set found to notes whose name is ${quote(title)}`,
    `  if (count of found) is 0 then error "No note called " & ${quote(title)} & " in Apple Notes."`,
    "  show item 1 of found",
    "  activate",
    "end tell",
  ].join("\n")
  return new Promise((resolve) => {
    execFile("osascript", ["-e", script], { timeout: 15000 }, (error, _stdout, stderr) => {
      if (!error) return resolve({ ok: true })
      const text = String(stderr || error.message)
      if (/-1743|not authori[sz]ed|not allowed/i.test(text)) {
        return resolve({
          ok: false,
          error: "The board isn't allowed to use Notes yet. Allow it in System Settings › Privacy & Security › Automation.",
        })
      }
      const said = text.match(/execution error: (.*?)(?: \(-?\d+\))?\s*$/m)
      resolve({ ok: false, error: said ? said[1] : "Couldn't open the note in Apple Notes." })
    })
  })
}

// find the note by its title; if that fails and there is a share link, open the link instead.
// The App Store build opens the share link only: the sandbox doesn't let it ask Notes for a note by title.
ipcMain.handle("credentials:open", async (_event, credentials) => {
  const title = typeof credentials?.noteTitle === "string" ? credentials.noteTitle.trim() : ""
  const link = typeof credentials?.link === "string" ? credentials.link.trim() : ""
  let result = { ok: false, error: "This project has no credentials note linked." }
  if (MAS && !(link && NOTE_LINK.test(link))) {
    return { ok: false, error: "Add the note's share link: in Notes, open the note and choose Share › Copy Link." }
  }
  if (title && !MAS) result = await showNoteByTitle(title)
  if (!result.ok && link && NOTE_LINK.test(link)) {
    await shell.openExternal(link)
    result = { ok: true }
  }
  return result
})

/* ------------------------------------------------------------ native menus and alerts */

// the page describes a menu as plain data; the chosen item's id comes back
function toTemplate(items, choose) {
  if (!Array.isArray(items)) return []
  return items.slice(0, 60).map((item) => {
    if (!item || item.type === "separator") return { type: "separator" }
    const entry = { label: String(item.label ?? ""), enabled: item.enabled !== false }
    if (typeof item.accelerator === "string") {
      entry.accelerator = item.accelerator
      entry.registerAccelerator = false // shown only; the app's own shortcuts do the work
    }
    if (Array.isArray(item.submenu)) entry.submenu = toTemplate(item.submenu, choose)
    else {
      if (typeof item.checked === "boolean") {
        entry.type = "checkbox"
        entry.checked = item.checked
      }
      entry.click = () => choose(typeof item.id === "string" ? item.id : null)
    }
    return entry
  })
}

ipcMain.handle("menu:popup", (event, items, at) =>
  new Promise((resolve) => {
    let settled = false
    const choose = (id) => {
      if (!settled) resolve(id)
      settled = true
    }
    const menu = Menu.buildFromTemplate(toTemplate(items, choose))
    const owner = BrowserWindow.fromWebContents(event.sender)
    const options = { window: owner, callback: () => setTimeout(() => choose(null), 60) }
    if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) Object.assign(options, { x: Math.round(at.x), y: Math.round(at.y) })
    menu.popup(options)
  })
)

ipcMain.handle("alert", async (event, alert) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  await dialog.showMessageBox(owner, {
    type: "warning",
    message: String(alert?.message ?? ""),
    detail: alert?.detail ? String(alert.detail) : undefined,
    buttons: ["OK"],
  })
})

// what the page needs to know about this build, once, as it loads
ipcMain.on("app:info", (event) => {
  event.returnValue = { mas: MAS, version: app.getVersion() }
})

ipcMain.handle("confirm", async (event, confirm) => {
  // tests can't press buttons in a native alert; a development build can be told the answers, in order
  if (!app.isPackaged && process.env.TLB_CONFIRM_ANSWER) {
    const answers = process.env.TLB_CONFIRM_ANSWER.split(",")
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    process.env.TLB_CONFIRM_ANSWER = answers.join(",")
    return Number(answer)
  }
  const owner = BrowserWindow.fromWebContents(event.sender)
  const buttons = Array.isArray(confirm?.buttons) ? confirm.buttons.slice(0, 4).map((b) => String(b)) : ["OK"]
  const { response } = await dialog.showMessageBox(owner, {
    type: "question",
    message: String(confirm?.message ?? ""),
    detail: confirm?.detail ? String(confirm.detail) : undefined,
    buttons,
    defaultId: 0,
    cancelId: Number.isInteger(confirm?.cancel) && confirm.cancel >= 0 && confirm.cancel < buttons.length ? confirm.cancel : buttons.length - 1,
  })
  return response
})

ipcMain.on("board:overdue", (_event, count) => {
  if (app.dock) app.dock.setBadge(Number(count) > 0 ? String(count) : "")
})

const agent = setupAgent({ readJSON, writeJSON, settingsFile, cloud })

/* ------------------------------------------------------------ app lifecycle */

app.on("second-instance", () => {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  // Light by default; View › Appearance switches to Dark or to the Mac's own setting
  setAppearance(readJSON(settingsFile())?.appearance ?? "light", false)
  nativeTheme.on("updated", () => win && win.setBackgroundColor(windowColor()))
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    copyright: "© 2026 Triple Labs",
    credits: "Lettering: Crimson Pro. Interface: Manrope and IBM Plex Mono. All under the SIL Open Font License.",
    website: SITE,
  })
  buildMenu()
  createWindow()
  cloud.start()
  agent.start()
  cloud.onStatus(() => buildMenu())
  app.on("browser-window-focus", () => agent.wake())
  buildMenu()
  // clicking the Dock icon with no window open brings one back, as Mac apps do
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})
