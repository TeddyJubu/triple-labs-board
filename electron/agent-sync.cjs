// Team sync for the project agents: briefs, filed sources and the conversation, plus the
// files people dropped (kept in R2 and fetched when someone opens them).
//
// The agent changes its store in this process only, so unlike the board there is no editing
// to merge: sources and messages are added or removed, and the brief takes the newer version.

const fs = require("node:fs")
const path = require("node:path")
const { diffOps, applyOpsToBase, updateBase, novel, keyOf, deepEqual } = require("./sync-core.gen.cjs")

const KINDS = ["agent_brief", "agent_item", "agent_message"]
const KIND_SET = new Set(KINDS)
const MAX_UPLOAD = 95 * 1024 * 1024

function createAgentSync({ cloud, readJSON, writeJSON, stateFile }) {
  let stores = null // set by attach(): how to read and write the agent's stores
  let base = {}
  let cursor = 0
  let uploaded = {} // "project/item/file" -> true | "too-large"
  let running = null
  let again = false
  let debounce = null
  let poll = null
  let identity = ""

  const who = () => `${cloud.server()}|${cloud.me()?.id ?? ""}`

  function loadState() {
    const saved = readJSON(stateFile())
    if (saved && saved.who === who()) {
      base = saved.base ?? {}
      cursor = saved.cursor ?? 0
      uploaded = saved.uploaded ?? {}
    } else {
      base = {}
      cursor = 0
      uploaded = {}
    }
    identity = who()
  }
  const saveState = () => writeJSON(stateFile(), { who: identity, cursor, base, uploaded })

  /* ------------------------------------------------------------ the stores as records */

  function localRecords() {
    const out = new Map()
    for (const projectId of stores.projects()) {
      const store = stores.load(projectId)
      if (store.brief?.updatedAt) out.set(keyOf("agent_brief", projectId), clean({ projectId, sections: store.brief.sections, updatedAt: store.brief.updatedAt }))
      for (const item of store.items) out.set(keyOf("agent_item", item.id), clean({ ...item, projectId }))
      for (const message of store.messages) out.set(keyOf("agent_message", message.id), clean({ ...message, projectId }))
    }
    return out
  }
  const clean = (value) => JSON.parse(JSON.stringify(value))

  /** What arrived, written into the stores. Only stores that really change are written. */
  function take(changes) {
    const loaded = new Map() // projectId -> store
    const dirty = new Set()
    const storeOf = (projectId) => {
      if (!loaded.has(projectId)) loaded.set(projectId, stores.load(projectId))
      return loaded.get(projectId)
    }
    for (const change of changes) {
      const known = base[keyOf(change.kind, change.id)]
      const projectId = change.data.projectId ?? known?.data?.projectId
      if (!projectId || !/^[a-z0-9_-]{1,64}$/i.test(projectId)) continue
      if (change.kind === "agent_item") {
        const store = storeOf(projectId)
        const at = store.items.findIndex((i) => i.id === change.id)
        if (change.deleted) {
          if (at >= 0) {
            store.items.splice(at, 1)
            stores.removeFiles(projectId, change.id)
            dirty.add(projectId)
          }
        } else {
          const { projectId: _p, ...item } = change.data
          if (at < 0) {
            store.items.push(item)
            dirty.add(projectId)
          } else if (!deepEqual(store.items[at], item)) {
            store.items[at] = item
            dirty.add(projectId)
          }
        }
      } else if (change.kind === "agent_message") {
        const store = storeOf(projectId)
        const at = store.messages.findIndex((m) => m.id === change.id)
        if (change.deleted) {
          if (at >= 0) {
            store.messages.splice(at, 1)
            dirty.add(projectId)
          }
        } else {
          const { projectId: _p, ...message } = change.data
          if (at < 0 || !deepEqual(store.messages[at], message)) {
            if (at < 0) store.messages.push(message)
            else store.messages[at] = message
            store.messages.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
            dirty.add(projectId)
          }
        }
      } else if (change.kind === "agent_brief" && !change.deleted) {
        const store = storeOf(projectId)
        // the newer brief wins; if ours is newer it is already on its way to the server
        if (!store.brief?.updatedAt || change.data.updatedAt > store.brief.updatedAt) {
          store.brief = { sections: change.data.sections ?? [], updatedAt: change.data.updatedAt }
          dirty.add(projectId)
        }
      }
    }
    for (const projectId of dirty) {
      stores.save(projectId, loaded.get(projectId))
      stores.changed(projectId)
    }
    base = updateBase(base, changes)
  }

  /* ------------------------------------------------------------ files */

  async function uploadFiles() {
    for (const projectId of stores.projects()) {
      for (const item of stores.load(projectId).items) {
        if (!item.file) continue
        const mark = `${projectId}/${item.id}/${item.file}`
        if (uploaded[mark]) continue
        const local = path.join(stores.fileDir(projectId, item.id), item.file)
        if (!fs.existsSync(local)) continue // it was added on another Mac
        if (fs.statSync(local).size > MAX_UPLOAD) {
          uploaded[mark] = "too-large"
          continue
        }
        const reply = await cloud.request(
          "PUT",
          `/api/files/${projectId}/${item.id}/${encodeURIComponent(item.file)}`,
          fs.readFileSync(local),
          { timeout: 10 * 60_000, headers: { "content-type": "application/octet-stream" } }
        )
        if (reply.ok) uploaded[mark] = true
        else if (reply.offline || reply.status === 401) return false
      }
    }
    return true
  }

  /** The file for a source added on another Mac: fetched from the team on first use. */
  async function ensureFile(projectId, item) {
    const folder = stores.fileDir(projectId, item.id)
    const local = path.join(folder, item.file)
    if (fs.existsSync(local)) return local
    if (!cloud.connected()) return null
    const response = await cloud
      .open("GET", `/api/files/${projectId}/${item.id}/${encodeURIComponent(item.file)}`)
      .catch(() => null)
    if (!response || !response.ok) return null
    fs.mkdirSync(folder, { recursive: true })
    const temporary = `${local}.${process.pid}.part`
    fs.writeFileSync(temporary, Buffer.from(await response.arrayBuffer()))
    fs.renameSync(temporary, local)
    return local
  }

  /* ------------------------------------------------------------ the cycle */

  async function cycle() {
    if (!cloud.connected() || !stores) return
    if (identity !== who()) loadState()
    let changed = false

    // send what changed here
    const ops = diffOps(base, localRecords(), KIND_SET)
    const removedFiles = ops
      .filter((o) => o.op === "delete" && o.kind === "agent_item")
      .map((o) => ({ id: o.id, projectId: base[keyOf(o.kind, o.id)]?.data?.projectId }))
    for (let at = 0, size = 0, chunk = []; at <= ops.length; at++) {
      const op = ops[at]
      const length = op ? JSON.stringify(op).length : 0
      if (op && chunk.length < 40 && size + length < 4_000_000) {
        chunk.push(op)
        size += length
        continue
      }
      if (chunk.length) {
        const reply = await cloud.request("POST", "/api/sync/push", { ops: chunk }, { timeout: 60_000 })
        if (!reply.ok) return
        const sent = applyOpsToBase(base, chunk)
        base = sent
        const answer = reply.data.records
        take(novel(sent, answer))
        base = updateBase(base, answer)
        changed = true
      }
      chunk = op ? [op] : []
      size = length
    }
    for (const { id, projectId } of removedFiles) if (projectId) await cloud.request("DELETE", `/api/files/${projectId}/${id}`)
    if (!(await uploadFiles())) return

    // fetch what others changed
    for (;;) {
      const reply = await cloud.request("GET", `/api/sync/pull?since=${cursor}&kinds=${KINDS.join(",")}`, undefined, { timeout: 60_000 })
      if (!reply.ok) return
      const fresh = novel(base, reply.data.records)
      if (fresh.length) take(fresh)
      base = updateBase(base, reply.data.records)
      cursor = reply.data.cursor
      changed = true
      if (!reply.data.more) break
    }
    if (changed) saveState()
  }

  function run() {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      try {
        do {
          again = false
          await cycle()
        } while (again)
      } catch (error) {
        console.error("agent sync:", error.message)
      } finally {
        running = null
      }
    })()
    return running
  }

  /* ------------------------------------------------------------ for the agent and the app */

  return {
    /** Hands over how to read and write the agent's stores, and starts syncing. */
    attach(api) {
      stores = api
      loadState()
      if (poll) clearInterval(poll)
      // every 6 seconds while the app is in front, once a minute behind other windows (and at once when it comes forward)
      let ticks = 0
      poll = setInterval(() => {
        if (stores.active() || ++ticks % 10 === 0) void run()
      }, 6000)
      cloud.onStatus(() => void run())
      void run()
    },
    /** The agent changed something: send it soon. */
    schedule(delay = 250) {
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => void run(), delay)
    },
    /** Catches up with the team now, but never waits long. */
    async pullNow(ms = 8000) {
      if (!cloud.connected()) return
      await Promise.race([run(), new Promise((resolve) => setTimeout(resolve, ms))])
    },
    /** One person at a time per project. Offline, or with no team, there is nothing to lock. */
    async lock(projectId) {
      if (!cloud.connected()) return { ok: true }
      const reply = await cloud.request("POST", "/api/agent/lock", { project: projectId })
      if (reply.status === 409) return { ok: false, error: reply.data?.error ?? "Someone else is adding to this project right now." }
      return { ok: true }
    },
    async unlock(projectId) {
      if (cloud.connected()) await cloud.request("POST", "/api/agent/unlock", { project: projectId })
    },
    ensureFile,
    deepEqual,
  }
}

module.exports = { createAgentSync }
