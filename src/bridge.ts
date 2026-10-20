import type { BoardData, CredentialsLink } from "./pm-data"

/** Commands sent from the Mac menus and shortcuts. */
export type Command =
  | { type: "new-task" }
  | { type: "find" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" }
  | { type: "toggle-sidebar" }
  | { type: "toggle-inspector" }
  | { type: "project"; id: string }
  | { type: "view"; view: View }
  | { type: "new-note" }
  | { type: "credentials" }
  | { type: "link-credentials" }
  | { type: "settings" }
  | { type: "sync" }
  | { type: "new-project" }
  | { type: "edit-project" }

export type View = "board" | "list" | "notes" | "agent"

/* ---------------------------------------------------------------- the project agent */

export type SourceKind = "note" | "link" | "video" | "audio" | "pdf" | "image" | "document" | "file"

/** Something the agent filed: a note, link, video, PDF… */
export interface AgentSource {
  id: string
  kind: SourceKind
  title: string
  summary: string
  tags: string[]
  url?: string
  /** A copy of the dropped file is kept, so it can be opened again. */
  file?: string
  sourceName?: string
  createdAt: string
  authorId?: string
}

export interface SuggestedTask {
  title: string
  description: string
  type: "feature" | "bug" | "design" | "research" | "chore"
  priority: "urgent" | "high" | "normal" | "low"
}

export interface AgentMessage {
  id: string
  role: "user" | "agent"
  text: string
  createdAt: string
  authorId?: string
  authorName?: string
  attachments?: { name: string }[]
  /** Sources the agent filed in answer to the message before. */
  sources?: string[]
  tasks?: SuggestedTask[]
  error?: boolean
}

export interface AgentStore {
  brief: { sections: { title: string; body: string }[]; updatedAt: string | null }
  items: AgentSource[]
  messages: AgentMessage[]
}

export interface AgentStatus {
  /** This Mac has its own Anthropic key. */
  hasKey: boolean
  keyHint: string
  /** The team has shared a Claude key (it is used first). */
  teamKey: boolean
  teamKeyHint: string
  /** Which service the team's shared key is for, when one is shared. */
  teamProvider?: { type: "anthropic" | "openai"; model: string; host: string } | null
  /** A model is set up (the team's or this Mac's own), so the agent can work. */
  ready: boolean
  /** This Mac's own choice: Claude, or any OpenAI-compatible service. */
  provider?: "anthropic" | "openai"
  openai?: { preset: string; baseUrl: string; model: string; hasKey: boolean; keyHint: string; local: boolean }
  presets?: OpenAIPreset[]
  model: string
  models: { id: string; name: string; note: string }[]
  transcription: boolean
  youtube: boolean
  /** The Mac App Store build (sandboxed: no Homebrew tools, Notes opened by link). */
  mas?: boolean
  encrypted: boolean
}

export interface OpenAIPreset {
  id: string
  name: string
  baseUrl: string
  keyHint: string
  model: string
  local?: boolean
}

export interface AgentBridge {
  status: () => Promise<AgentStatus>
  setKey: (key: string) => Promise<{ ok: boolean; error?: string }>
  setModel: (id: string) => Promise<void>
  setProvider: (provider: "anthropic" | "openai") => Promise<{ ok: boolean }>
  /** Checks the service (its model list, with the key) and saves it; key undefined keeps the saved one. */
  saveOpenAI: (request: { preset: string; baseUrl: string; model: string; key?: string }) => Promise<{ ok: boolean; error?: string; models?: string[]; needsModel?: boolean }>
  listModels: (request?: { baseUrl?: string; key?: string }) => Promise<{ ok: boolean; models: string[] }>
  /** Admins: share this Mac's key with the team (kept encrypted on the server). */
  shareKey: () => Promise<{ ok: boolean; error?: string }>
  unshareKey: () => Promise<{ ok: boolean; error?: string }>
  /** The team changed a project's agent (new source, a message, a new brief). */
  onChanged: (handler: (update: { projectId: string }) => void) => () => void
  load: (projectId: string) => Promise<AgentStore | null>
  send: (request: {
    project: { id: string; name: string; client: string }
    text: string
    files: string[]
    authorId: string
    authorName: string
  }) => Promise<{ ok: boolean; error?: string; store?: AgentStore }>
  pickFiles: () => Promise<string[]>
  openSource: (projectId: string, itemId: string) => Promise<{ ok: boolean; error?: string }>
  deleteSource: (projectId: string, itemId: string) => Promise<AgentStore | null>
  clearChat: (projectId: string) => Promise<AgentStore | null>
  onProgress: (handler: (update: { projectId: string; status: string }) => void) => () => void
  pathForFile: (file: File) => string
}

/* ---------------------------------------------------------------- the team */

export interface CloudMember {
  id: string
  name: string
  admin: boolean
}

export interface CloudStatus {
  connected: boolean
  server: string
  host: string
  member: CloudMember | null
  team: { id: string; name: string } | null
  /** An admin has shared a Claude key with the team. */
  teamKey: boolean
  teamKeyHint: string
  /** "revoked" when the server no longer accepts this Mac's code. */
  problem: string
}

export interface TeamRow {
  id: string
  name: string
  admin: boolean
  lastSeen: string | null
  revoked: boolean
}

export interface CloudBridge {
  status: () => Promise<CloudStatus>
  join: (code: string) => Promise<{ ok: boolean; error?: string; status?: CloudStatus }>
  leave: () => Promise<CloudStatus>
  /** Starts a new team (this person is its admin) and joins it. */
  create: (request: { team: string; name: string; id: string }) => Promise<{ ok: boolean; error?: string; status?: CloudStatus }>
  /** Deletes this person's account on the server, then disconnects. */
  deleteMe: () => Promise<{ ok: boolean; error?: string; teamDeleted?: boolean }>
  /** Admins: deletes the team and everything it stored, then disconnects. */
  deleteTeam: () => Promise<{ ok: boolean; error?: string }>
  renameTeam: (name: string) => Promise<{ ok: boolean; error?: string }>
  setAdmin: (id: string, admin: boolean) => Promise<{ ok: boolean; error?: string }>
  /** Only the sync routes are allowed; the token never leaves the Mac app. */
  request: (method: "GET" | "POST", path: string, body?: unknown) => Promise<{ ok: boolean; status: number; data: any; offline?: boolean }> // eslint-disable-line @typescript-eslint/no-explicit-any
  loadState: () => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
  saveState: (state: unknown) => Promise<void>
  backup: () => Promise<void>
  members: () => Promise<{ ok: boolean; members?: TeamRow[]; error?: string }>
  team: () => Promise<{ ok: boolean; members?: TeamRow[]; error?: string }>
  /** Admins: makes a code for one person and copies it. */
  invite: (who: { id: string; name: string }) => Promise<{ ok: boolean; error?: string; copied?: boolean; link?: string }>
  removeMember: (id: string) => Promise<{ ok: boolean; error?: string }>
  copy: (text: string) => Promise<void>
  onStatus: (handler: (status: CloudStatus) => void) => () => void
}

/** One item of a native menu (a context menu, or a toolbar pop-up). */
export type MenuItem =
  | { type: "separator" }
  | { id?: string; label: string; checked?: boolean; enabled?: boolean; accelerator?: string; submenu?: MenuItem[] }

/** A Mac alert: a short message and the detail under it. */
export interface Alert {
  message: string
  detail?: string
}

/** A Mac alert with a choice. The first button is the default; resolves with the index chosen. */
export interface Confirm extends Alert {
  buttons: string[]
  /** The button Escape stands for; the last one unless said otherwise. */
  cancel?: number
}

/** What the Mac shell offers the page (see electron/preload.cjs). */
export interface Bridge {
  platform: string
  /** About this build: the App Store one is sandboxed. */
  info?: { mas: boolean; version: string }
  load: () => Promise<unknown>
  save: (data: BoardData) => Promise<void> | void
  /** Shows the project's credentials note in Apple Notes. */
  openCredentials: (credentials: CredentialsLink) => Promise<{ ok: boolean; error?: string }>
  setProjects: (projects: { id: string; name: string }[]) => void
  /** Tells the menus which project is showing, so the credentials items can be enabled. */
  setCurrentProject?: (projectId: string | null) => void
  setOverdue: (count: number) => void
  onCommand: (handler: (command: Command) => void) => () => void
  /** Shows a native menu at the pointer and resolves with the chosen item's id, or null. */
  popupMenu?: (items: MenuItem[], at?: { x: number; y: number }) => Promise<string | null>
  /** A native alert sheet on the window. */
  alert?: (alert: Alert) => Promise<void>
  /** A native alert sheet with buttons; resolves with the index of the one chosen. */
  confirm?: (confirm: Confirm) => Promise<number>
  /** The project agent; only in the Mac app. */
  agent?: AgentBridge
  /** Team sync; only in the Mac app. */
  cloud?: CloudBridge
}

declare global {
  interface Window {
    studio?: Bridge
  }
}

const KEY = "triplelabs-studio-board"

/** In a plain browser (during development) the board keeps its tasks in localStorage instead. */
const browserBridge: Bridge = {
  platform: "web",
  load: async () => {
    try {
      const saved = window.localStorage.getItem(KEY)
      return saved ? (JSON.parse(saved) as unknown) : null
    } catch {
      return null
    }
  },
  save: (data) => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(data))
    } catch {
      // storage unavailable: the board still works for this session
    }
  },
  openCredentials: async ({ link }) => {
    if (link) window.open(link, "_blank")
    return link ? { ok: true } : { ok: false, error: "Apple Notes can only be opened from the Mac app." }
  },
  setProjects: () => {},
  setOverdue: () => {},
  onCommand: () => () => {},
}

export const bridge: Bridge = (typeof window !== "undefined" && window.studio) || browserBridge
export const isMac = bridge.platform === "darwin"
