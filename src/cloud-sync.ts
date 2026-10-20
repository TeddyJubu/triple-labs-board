/**
 * Keeps this board and the team's copy in step.
 *
 * Every few seconds (and a moment after you change something) it compares the board on screen
 * with what it last knew of the server, sends what you changed, then fetches what others changed
 * and merges it in field by field. Offline, nothing is lost: the comparison simply happens again
 * when the connection is back. There is no queue to corrupt.
 */

import { emptyBoard, type BoardData } from "./pm-data"
import {
  applyOpsToBase,
  assignRanks,
  baseRank,
  boardFromRemote,
  boardToRecords,
  diffOps,
  mergeRemote,
  novel,
  updateBase,
  type Base,
  type Op,
  type Remote,
} from "./sync-core"

export interface Reply {
  ok: boolean
  status: number
  data: any // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The server couldn't be reached at all. */
  offline?: boolean
}

export interface SyncApi {
  request: (method: "GET" | "POST", path: string, body?: unknown) => Promise<Reply>
}

export interface SyncState {
  server: string
  member: string
  cursor: number
  base: Base
}

export interface SyncHost {
  /** The board on screen right now. */
  get: () => BoardData
  /** Shows a board that includes what others did. Must not count as an undo step. */
  set: (next: BoardData) => void
  /** Brings the undo and redo history up to date with what others did. */
  rebase: (fn: (board: BoardData) => BoardData) => void
  /** Replaces the board and forgets the history (joining a team that already has a board). */
  replace: (next: BoardData) => void
  loadState: () => Promise<SyncState | null>
  saveState: (state: SyncState) => Promise<void>
  /** Keeps a copy of this Mac's board before the team's replaces it. */
  backup: () => Promise<void>
  /** Tasks not to share yet (a brand-new ticket that still has no title). */
  hidden?: () => Set<string>
  /**
   * The team has no board yet: should it start from this Mac's board, or empty?
   * Without an answer, this Mac's board is shared.
   */
  seed?: (board: BoardData) => Promise<"local" | "empty">
}

export type SyncPhase = "idle" | "syncing" | "synced" | "offline" | "revoked" | "problem"

export interface SyncStatus {
  phase: SyncPhase
  /** When the last successful sync finished (ms). */
  at?: number
  message?: string
}

const KINDS = "project,person,task,note,credential"
const KIND_SET = new Set(KINDS.split(","))
const CHUNK = 300

export class BoardSync {
  private base: Base = {}
  private cursor = 0
  private running: Promise<void> | null = null
  private again = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private stopped = false
  private hiddenTicks = 0
  private rejected: string | null = null // a push the server refused; not retried until the board changes

  constructor(
    private api: SyncApi,
    private host: SyncHost,
    private who: { server: string; member: string },
    private onStatus: (status: SyncStatus) => void = () => {},
    private visible: () => boolean = () => true
  ) {}

  async start() {
    const saved = await this.host.loadState().catch(() => null)
    if (saved && saved.server === this.who.server && saved.member === this.who.member) {
      this.base = saved.base
      this.cursor = saved.cursor
    } else {
      const adopted = await this.adopt()
      if (!adopted) return
    }
    if (this.stopped) return
    await this.syncNow()
    if (this.stopped) return
    // every 5 seconds while you are using the window, once a minute while it is in the background
    this.poll = setInterval(() => {
      if (this.visible() || ++this.hiddenTicks % 12 === 0) void this.syncNow()
    }, 5000)
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    if (this.poll) clearInterval(this.poll)
  }

  /** The board changed: sync soon, once the changes stop coming. */
  poke() {
    if (this.stopped) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.syncNow(), 350)
  }

  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      try {
        do {
          this.again = false
          await this.cycle()
        } while (this.again && !this.stopped)
      } finally {
        this.running = null
      }
    })()
    return this.running
  }

  /** First time on this Mac: join the team's board if it has one, otherwise start it from this one. */
  private async adopt(): Promise<boolean> {
    this.onStatus({ phase: "syncing", message: "Joining the team" })
    const all: Remote[] = []
    let since = 0
    let cursor = 0
    for (;;) {
      const reply = await this.api.request("GET", `/api/sync/pull?since=${since}&kinds=${KINDS}`)
      if (!reply.ok) return this.fail(reply)
      all.push(...(reply.data.records as Remote[]))
      cursor = reply.data.cursor
      since = cursor
      if (!reply.data.more) break
    }
    this.cursor = cursor
    if (all.some((r) => !r.deleted)) {
      await this.host.backup().catch(() => {})
      this.host.replace(boardFromRemote(all, this.host.get()))
      this.base = updateBase({}, all)
    } else {
      // the first person to join starts the team's board, from this Mac's board or from nothing
      const choice = this.host.seed ? await this.host.seed(this.host.get()).catch(() => "local" as const) : "local"
      if (this.stopped) return false
      if (choice === "empty") {
        await this.host.backup().catch(() => {})
        this.host.replace(emptyBoard())
      }
      this.base = updateBase({}, all)
    }
    await this.save()
    return true
  }

  private fail(reply: Reply): false {
    if (reply.offline) this.onStatus({ phase: "offline", message: "Can't reach the team server. Changes are kept here and sent when it's back." })
    else if (reply.status === 401) {
      this.onStatus({ phase: "revoked", message: "This Mac's team access was removed. Ask an admin for a new code." })
      this.stop()
    } else this.onStatus({ phase: "problem", message: String(reply.data?.error ?? `The team server answered ${reply.status}.`) })
    return false
  }

  private save() {
    return this.host.saveState({ server: this.who.server, member: this.who.member, cursor: this.cursor, base: this.base }).catch(() => {})
  }

  /** What arrived: merged into the board and the history, remembered in the base. */
  private take(records: Remote[], before: Base) {
    const changes = novel(before, records)
    if (changes.length) {
      const board = this.host.get()
      const next = mergeRemote(board, changes, before)
      if (next !== board) this.host.set(next)
      this.host.rebase((snapshot) => mergeRemote(snapshot, changes, before))
    }
    this.base = updateBase(this.base, records)
  }

  private async cycle() {
    // 1. send what changed here
    const board = this.host.get()
    const ranks = assignRanks(board.tasks, baseRank(this.base))
    const ops = diffOps(this.base, boardToRecords(board, ranks, this.host.hidden?.()), KIND_SET)
    const signature = JSON.stringify(ops)
    if (ops.length && signature !== this.rejected) {
      this.onStatus({ phase: "syncing" })
      for (let at = 0; at < ops.length; at += CHUNK) {
        const chunk: Op[] = ops.slice(at, at + CHUNK)
        const reply = await this.api.request("POST", "/api/sync/push", { ops: chunk })
        if (!reply.ok) {
          if (reply.status === 400 || reply.status === 413) {
            this.rejected = signature
            this.onStatus({ phase: "problem", message: String(reply.data?.error ?? "The team server refused a change.") })
            break
          }
          return void this.fail(reply)
        }
        // what we sent is now the base, so anything typed meanwhile still counts as new
        const sent = applyOpsToBase(this.base, chunk)
        const answer = reply.data.records as Remote[]
        this.base = sent
        this.take(answer, sent)
      }
    }

    // 2. fetch what others changed
    for (;;) {
      const reply = await this.api.request("GET", `/api/sync/pull?since=${this.cursor}&kinds=${KINDS}`)
      if (!reply.ok) return void this.fail(reply)
      this.take(reply.data.records as Remote[], this.base)
      this.cursor = reply.data.cursor
      if (!reply.data.more) break
    }
    await this.save()
    if (!this.rejected || this.rejected !== signature) this.onStatus({ phase: "synced", at: Date.now() })
  }
}
