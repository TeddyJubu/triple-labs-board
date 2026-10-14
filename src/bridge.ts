import type { BoardData, CredentialsLink } from "./pm-data"

/** Commands sent from the Mac menus and shortcuts. */
export type Command =
  | { type: "new-task" }
  | { type: "find" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" }
  | { type: "toggle-sidebar" }
  | { type: "project"; id: string }
  | { type: "view"; view: View }
  | { type: "new-note" }
  | { type: "credentials" }
  | { type: "link-credentials" }

export type View = "board" | "list" | "notes"

/** What the Mac shell offers the page (see electron/preload.cjs). */
export interface Bridge {
  platform: string
  load: () => Promise<unknown>
  save: (data: BoardData) => Promise<void> | void
  /** Shows the project's credentials note in Apple Notes. */
  openCredentials: (credentials: CredentialsLink) => Promise<{ ok: boolean; error?: string }>
  setProjects: (projects: { id: string; name: string }[]) => void
  /** Tells the menus which project is showing, so the credentials items can be enabled. */
  setCurrentProject?: (projectId: string | null) => void
  setOverdue: (count: number) => void
  onCommand: (handler: (command: Command) => void) => () => void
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
