// Two simulated teammates edit one board at the same time against the local Worker.
// Run: npx esbuild ../src/cloud-sync.ts --bundle --format=esm --platform=node --outfile=test/.engine.mjs && node test/sync.test.mjs
import assert from "node:assert/strict"
import { BoardSync } from "./.engine.mjs"

const BASE = process.env.BASE ?? "http://127.0.0.1:8787"
const ADMIN = process.env.ADMIN_KEY ?? "test-admin-key"
const stamp = Date.now().toString(36)

async function invite(id, admin = false) {
  const res = await fetch(`${BASE}/api/admin/invites`, { method: "POST", headers: { "content-type": "application/json", "x-admin-key": ADMIN }, body: JSON.stringify({ id: `${id}${stamp}`, name: id, admin }) })
  return JSON.parse(Buffer.from((await res.json()).code.slice(5), "base64url").toString()).t
}

const task = (id, key, extra = {}) => ({ id, key, title: id, description: "", projectId: "sup", type: "feature", priority: "normal", status: "todo", ...extra })

function client(token, name, board) {
  const c = {
    name,
    board,
    history: [board],
    state: null,
    status: null,
    backups: 0,
    offline: false,
  }
  const api = {
    request: async (method, path, body) => {
      if (c.offline) return { ok: false, status: 0, data: null, offline: true }
      const res = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined })
      const text = await res.text()
      return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : null }
    },
  }
  const host = {
    get: () => c.board,
    set: (next) => (c.board = next),
    rebase: (fn) => (c.history = c.history.map(fn)),
    replace: (next) => ((c.board = next), (c.history = [])),
    loadState: async () => c.state,
    saveState: async (s) => (c.state = JSON.parse(JSON.stringify(s))),
    backup: async () => void c.backups++,
  }
  c.engine = new BoardSync(api, host, { server: BASE, member: name }, (s) => (c.status = s))
  c.edit = (fn) => {
    c.history.push(c.board)
    c.board = fn(c.board)
  }
  c.sync = () => c.engine.syncNow()
  return c
}

const T = await invite("teddy")
const J = await invite("juthi")
const H = await invite("hossain")
const empty = () => ({ version: 2, tasks: [], notes: [], credentials: {} })
let passed = 0
const ok = (n) => console.log(`  ✓ ${n}`) || passed++
const ids = (c) => c.board.tasks.map((t) => t.id).join(",")

// 1. Teddy starts the team board from his own
const teddy = client(T, "teddy", { ...empty(), tasks: [task("t1", "SUP-1"), task("t2", "SUP-2"), task("t3", "SUP-3"), task("t4", "SUP-4", { status: "doing" })], notes: [{ id: "n1", projectId: "sup", authorId: "teddy", body: "hello", createdAt: "2026-10-01T10:00:00.000Z" }], credentials: { sup: { noteTitle: "SUP logins" } } })
await teddy.engine.start()
assert.equal(teddy.backups, 0)
ok("the first person seeds the team board from their own")

// 2. Juthi joins: she has stale sample data, the team's board replaces it (with a backup)
const juthi = client(J, "juthi", { ...empty(), tasks: [task("t1", "SUP-1", { title: "stale sample" }), task("zz", "SUP-9")] })
await juthi.engine.start()
assert.equal(juthi.backups, 1)
assert.equal(ids(juthi), "t1,t2,t3,t4")
assert.equal(juthi.board.tasks[0].title, "t1")
assert.equal(juthi.board.notes.length, 1); assert.deepEqual(juthi.board.credentials, { sup: { noteTitle: "SUP logins" } })
ok("joining replaces a stale local board with the team's, after a backup")

const hossain = client(H, "hossain", empty())
await hossain.engine.start()
assert.equal(ids(hossain), "t1,t2,t3,t4")

// 3. different fields of one task, at the same time, both survive
juthi.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t2" ? { ...t, status: "review", assigneeId: "juthi" } : t)) }))
teddy.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t2" ? { ...t, title: "Refund approvals", due: "2026-12-01" } : t)) }))
await Promise.all([juthi.sync(), teddy.sync()])
await Promise.all([juthi.sync(), teddy.sync(), hossain.sync()])
for (const c of [teddy, juthi, hossain]) {
  const t = c.board.tasks.find((x) => x.id === "t2")
  assert.deepEqual([t.title, t.status, t.assigneeId, t.due], ["Refund approvals", "review", "juthi", "2026-12-01"], c.name)
}
ok("two people editing different fields of one task both keep their changes")

// 4. same field: the later push wins, everyone converges
teddy.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t1" ? { ...t, title: "From Teddy" } : t)) }))
await teddy.sync()
juthi.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t1" ? { ...t, title: "From Juthi" } : t)) }))
await juthi.sync(); await teddy.sync(); await hossain.sync()
assert.deepEqual([teddy, juthi, hossain].map((c) => c.board.tasks[0].title), ["From Juthi", "From Juthi", "From Juthi"])
ok("when two people change the same field, everyone ends up with the later change")

// 5. optional fields can be cleared
teddy.edit((b) => ({ ...b, tasks: b.tasks.map((t) => { if (t.id !== "t2") return t; const { due, ...rest } = t; return rest }) }))
await teddy.sync(); await juthi.sync()
assert.equal("due" in juthi.board.tasks.find((t) => t.id === "t2"), false)
ok("clearing a field reaches the others")

// 6. dragging: one ticket moves, only it changes, order is the same everywhere
const order = () => [teddy, juthi, hossain].map(ids)
juthi.edit((b) => { const t = b.tasks.find((x) => x.id === "t4"); const rest = b.tasks.filter((x) => x.id !== "t4"); return { ...b, tasks: [rest[0], { ...t, status: "todo" }, ...rest.slice(1)] } })
const pushed = []
const realRequest = juthi.engine.api.request
juthi.engine.api.request = async (m, p, b) => { if (p.includes("/push")) pushed.push(...b.ops); return realRequest(m, p, b) }
await juthi.sync(); await teddy.sync(); await hossain.sync()
juthi.engine.api.request = realRequest
assert.equal(pushed.length, 1, JSON.stringify(pushed))
assert.equal(pushed[0].id, "t4"); assert.deepEqual(Object.keys(pushed[0].data).sort(), ["rank", "status"])
const orders = order()
assert.equal(new Set(orders).size, 1, orders.join(" | "))
assert.equal(orders[0].split(",")[1], "t4")
assert.equal(teddy.board.tasks[1].status, "todo")
ok("a dragged ticket lands in the same place for everyone")

// 7. concurrent reorders and creations
teddy.edit((b) => ({ ...b, tasks: [task("n-teddy", "SUP-5"), ...b.tasks] }))
juthi.edit((b) => ({ ...b, tasks: [...b.tasks, task("n-juthi", "SUP-5")] }))
hossain.edit((b) => ({ ...b, notes: [...b.notes, { id: "n2", projectId: "sup", authorId: "hossain", body: "note from H", createdAt: "2026-10-02T10:00:00.000Z" }] }))
await Promise.all([teddy.sync(), juthi.sync(), hossain.sync()])
await Promise.all([teddy.sync(), juthi.sync(), hossain.sync()])
await Promise.all([teddy.sync(), juthi.sync(), hossain.sync()])
const finals = order()
assert.equal(new Set(finals).size, 1, finals.join(" | "))
assert.equal(teddy.board.tasks.length, 6)
assert.equal(teddy.board.notes.length, 2); assert.equal(juthi.board.notes.length, 2)
const keys = teddy.board.tasks.map((t) => t.key)
assert.equal(new Set(keys).size, keys.length, `duplicate keys: ${keys}`)
ok("simultaneous creations, notes and moves converge; ticket numbers stay unique")

// 8. delete propagates and beats a pending edit
juthi.edit((b) => ({ ...b, tasks: b.tasks.filter((t) => t.id !== "t3") }))
teddy.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t3" ? { ...t, title: "edited after delete" } : t)) }))
await juthi.sync(); await teddy.sync(); await juthi.sync(); await hossain.sync()
for (const c of [teddy, juthi, hossain]) assert.equal(c.board.tasks.some((t) => t.id === "t3"), false, c.name)
ok("a deleted task disappears everywhere, even with an edit in flight")

// 9. undo/redo history follows other people's work instead of undoing it
const snap = juthi.history.length
juthi.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t1" ? { ...t, priority: "urgent" } : t)) }))
teddy.edit((b) => ({ ...b, tasks: [...b.tasks, task("late", "SUP-7")] }))
await teddy.sync(); await juthi.sync()
const undone = juthi.history[snap]  // the board before Juthi's edit, rebased
assert.equal(undone.tasks.some((t) => t.id === "late"), true)
assert.equal(undone.tasks.find((t) => t.id === "t1").priority, "normal")
ok("undo snapshots pick up what teammates added, so undo can't delete their work")

// 10. offline: edits are kept and sent when the connection returns
juthi.offline = true
juthi.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t1" ? { ...t, estimate: 8 } : t)), notes: [...b.notes, { id: "n-off", projectId: "sup", authorId: "juthi", body: "written offline", createdAt: "2026-10-03T10:00:00.000Z" }] }))
await juthi.sync()
assert.equal(juthi.status.phase, "offline")
teddy.edit((b) => ({ ...b, tasks: b.tasks.map((t) => (t.id === "t1" ? { ...t, assigneeId: "teddy" } : t)) }))
await teddy.sync()
juthi.offline = false
await juthi.sync(); await teddy.sync()
const t1 = teddy.board.tasks.find((t) => t.id === "t1")
assert.equal(t1.estimate, 8); assert.equal(t1.assigneeId, "teddy")
assert.equal(teddy.board.notes.some((n) => n.id === "n-off"), true)
assert.equal(juthi.board.tasks.find((t) => t.id === "t1").assigneeId, "teddy")
ok("offline edits are kept and merged when the connection returns")

// 11. restart: saved state means nothing is re-sent or lost
const state = JSON.parse(JSON.stringify(teddy.state))
const again = client(T, "teddy", teddy.board)
again.state = state
await again.engine.start()
assert.equal(again.backups, 0); assert.equal(ids(again), ids(teddy))
const ops = []
const spy = again.engine.api.request
again.engine.api.request = async (m, p, b) => { if (p.includes("push")) ops.push(b); return spy(m, p, b) }
await again.sync()
assert.equal(ops.length, 0)
ok("after a restart nothing is re-sent")

// 12. revoked
await fetch(`${BASE}/api/admin/invites`, { method: "POST", headers: { "content-type": "application/json", "x-admin-key": ADMIN }, body: JSON.stringify({ id: `hossain${stamp}`, name: "hossain" }) })
await hossain.sync()
assert.equal(hossain.status.phase, "revoked")
ok("a replaced or removed code stops syncing and says why")

for (const c of [teddy, juthi, hossain, again]) c.engine.stop()
console.log(`\n${passed} groups passed`)
