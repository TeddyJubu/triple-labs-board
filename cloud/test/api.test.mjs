// Exercises the Worker over HTTP: invites, records, task numbering, locks, files, the Claude proxy.
// Needs `wrangler dev --local` on :8787 (with ANTHROPIC_BASE pointing at :8799) and a fresh local database.
import assert from "node:assert/strict"
import http from "node:http"

const BASE = process.env.BASE ?? "http://127.0.0.1:8787"
let seen = null

// a stand-in for api.anthropic.com
const mock = http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    seen = { url: req.url, key: req.headers["x-api-key"], version: req.headers["anthropic-version"], body: JSON.parse(body) }
    res.writeHead(200, { "content-type": "text/event-stream" })
    res.write('event: message_start\ndata: {"type":"message_start"}\n\n')
    setTimeout(() => {
      res.write('event: ping\ndata: {"type":"ping"}\n\n')
      res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n')
    }, 50)
  })
})
await new Promise((r) => mock.listen(8799, "127.0.0.1", r))

const call = async (token, method, path, body, extra = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && !(body instanceof Uint8Array) ? { "content-type": "application/json" } : {}), ...extra },
    body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = JSON.parse(text) } catch { data = text }
  return { status: res.status, data }
}
const decode = (code) => JSON.parse(Buffer.from(code.slice(5), "base64url").toString())
let passed = 0
const ok = (name) => console.log(`  ✓ ${name}`) || passed++

// ---- invites
assert.equal((await call(null, "POST", "/api/admin/invites", { id: "teddy", name: "Teddy" })).status, 403)
const first = await call(null, "POST", "/api/admin/invites", { id: "teddy", name: "Teddy", admin: true }, { "x-admin-key": "test-admin-key" })
assert.equal(first.status, 200)
const teddyInfo = decode(first.data.code)
assert.equal(teddyInfo.u, BASE); assert.equal(teddyInfo.i, "teddy")
const T = teddyInfo.t
ok("the owner's key creates the first admin")

assert.equal((await call(null, "POST", "/api/admin/invites", { id: "x", name: "X" }, { "x-admin-key": "wrong" })).status, 403)
ok("a wrong owner's key is refused")

const jInvite = await call(T, "POST", "/api/admin/invites", { id: "juthi", name: "Juthi" })
const J = decode(jInvite.data.code).t
const hInvite = await call(T, "POST", "/api/admin/invites", { id: "hossain", name: "Hossain" })
const H = decode(hInvite.data.code).t
assert.equal((await call(J, "POST", "/api/admin/invites", { id: "z", name: "Z" })).status, 403)
ok("admins invite people; members can't")

const me = await call(J, "GET", "/api/me")
assert.equal(me.data.member.id, "juthi"); assert.equal(me.data.member.admin, false); assert.equal(me.data.teamKey, false)
assert.equal((await call("nope", "GET", "/api/me")).status, 401)
assert.equal((await call(null, "GET", "/api/sync/pull?since=0&kinds=task")).status, 401)
ok("tokens identify people; bad tokens get 401")

// ---- records
const task = (id, key, extra = {}) => ({ kind: "task", id, op: "create", data: { id, key, title: id, projectId: "sup", status: "todo", rank: 1000, ...extra } })
let r = await call(T, "POST", "/api/sync/push", { ops: [task("a", "SUP-1")] })
assert.equal(r.status, 200); assert.equal(r.data.records[0].data.key, "SUP-1"); assert(r.data.records[0].seq > 0)
let p = await call(J, "GET", "/api/sync/pull?since=0&kinds=task,note")
assert.equal(p.data.records.length, 1); assert.equal(p.data.records[0].data.title, "a"); assert.equal(p.data.more, false)
const cursor1 = p.data.cursor
ok("create then pull")

r = await call(J, "POST", "/api/sync/push", { ops: [{ kind: "task", id: "a", op: "patch", data: { status: "doing", due: "2026-12-01" } }] })
assert.equal(r.data.records[0].data.status, "doing"); assert.equal(r.data.records[0].data.title, "a")
r = await call(T, "POST", "/api/sync/push", { ops: [{ kind: "task", id: "a", op: "patch", data: { title: "A!", due: null } }] })
const merged = r.data.records[0].data
assert.equal(merged.status, "doing"); assert.equal(merged.title, "A!"); assert.equal("due" in merged, false)
ok("patches merge field by field; null removes a field")

p = await call(H, "GET", `/api/sync/pull?since=${cursor1}&kinds=task`)
assert.equal(p.data.records.length, 1); assert.equal(p.data.records[0].data.title, "A!")
p = await call(H, "GET", `/api/sync/pull?since=${p.data.cursor}&kinds=task`)
assert.equal(p.data.records.length, 0)
ok("pull returns only what changed after the cursor")

// two people number a task the same
await call(T, "POST", "/api/sync/push", { ops: [task("b", "SUP-2")] })
r = await call(J, "POST", "/api/sync/push", { ops: [task("c", "SUP-2")] })
assert.equal(r.data.records[0].data.key, "SUP-3")
r = await call(J, "POST", "/api/sync/push", { ops: [task("d", "WEB-1", { projectId: "web" })] })
assert.equal(r.data.records[0].data.key, "WEB-1")
ok("a duplicate ticket number is renumbered; other projects are untouched")

// delete, patch-after-delete, resurrect
await call(T, "POST", "/api/sync/push", { ops: [{ kind: "task", id: "b", op: "delete" }] })
r = await call(J, "POST", "/api/sync/push", { ops: [{ kind: "task", id: "b", op: "patch", data: { title: "ghost" } }] })
assert.equal(r.data.records[0].deleted, true); assert.deepEqual(r.data.records[0].data, {})
r = await call(J, "POST", "/api/sync/push", { ops: [task("b", "SUP-2", { title: "back" })] })
assert.equal(r.data.records[0].deleted, false); assert.equal(r.data.records[0].data.title, "back")
ok("deleted stays deleted until a create brings it back")

// credentials can't carry passwords
r = await call(T, "POST", "/api/sync/push", { ops: [{ kind: "credential", id: "sup", op: "create", data: { noteTitle: "SUP logins", password: "hunter2" } }] })
assert.equal(r.status, 400)
r = await call(T, "POST", "/api/sync/push", { ops: [{ kind: "credential", id: "sup", op: "create", data: { noteTitle: "SUP logins", link: "https://www.icloud.com/notes/abc" } }] })
assert.equal(r.status, 200)
ok("credential records accept a note title and link, nothing else")

r = await call(T, "POST", "/api/sync/push", { ops: [{ kind: "nope", id: "x", op: "create", data: {} }] })
assert.equal(r.status, 400)
r = await call(T, "POST", "/api/sync/push", { ops: [{ kind: "note", id: "n1", op: "create", data: { body: "x".repeat(1_000_000) } }] })
assert.equal(r.status, 400)
ok("unknown kinds and oversize records are refused")

// pagination
const many = Array.from({ length: 120 }, (_, i) => ({ kind: "note", id: `m${i}`, op: "create", data: { body: `note ${i}`, projectId: "sup" } }))
r = await call(T, "POST", "/api/sync/push", { ops: many })
assert.equal(r.status, 200); assert.equal(r.data.records.length, 120)
p = await call(H, "GET", "/api/sync/pull?since=0&kinds=note")
assert.equal(p.data.records.length, 120)
ok("a big push goes through and pulls back whole")

// ---- agent locks
assert.equal((await call(T, "POST", "/api/agent/lock", { project: "sup" })).status, 200)
r = await call(J, "POST", "/api/agent/lock", { project: "sup" })
assert.equal(r.status, 409); assert.match(r.data.error, /Teddy/)
assert.equal((await call(T, "POST", "/api/agent/lock", { project: "sup" })).status, 200)
await call(J, "POST", "/api/agent/unlock", { project: "sup" })
assert.equal((await call(J, "POST", "/api/agent/lock", { project: "sup" })).status, 409)
await call(T, "POST", "/api/agent/unlock", { project: "sup" })
assert.equal((await call(J, "POST", "/api/agent/lock", { project: "sup" })).status, 200)
await call(J, "POST", "/api/agent/unlock", { project: "sup" })
ok("one person at a time can have a project's agent working")

// ---- files
const bytes = new Uint8Array(70_000).map((_, i) => i % 251)
r = await call(J, "PUT", "/api/files/sup/s1/spec%20v2.pdf", bytes, { "content-type": "application/pdf" })
assert.equal(r.status, 200)
let res = await fetch(`${BASE}/api/files/sup/s1/spec%20v2.pdf`, { headers: { authorization: `Bearer ${H}` } })
assert.equal(res.status, 200); assert.equal(res.headers.get("content-type"), "application/pdf")
assert.deepEqual(new Uint8Array(await res.arrayBuffer()), bytes)
assert.equal((await call(H, "PUT", "/api/files/sup/s1/..%2Fx", bytes)).status, 400)
assert.equal((await call(H, "GET", "/api/files/sup/s1/nothing.pdf")).status, 404)
assert.equal((await call(null, "GET", "/api/files/sup/s1/spec%20v2.pdf")).status, 401)
await call(T, "DELETE", "/api/files/sup/s1")
assert.equal((await call(H, "GET", "/api/files/sup/s1/spec%20v2.pdf")).status, 404)
ok("files upload, download byte for byte, reject bad paths, and delete")

// ---- Claude through the team key
r = await call(J, "POST", "/api/claude/messages", { model: "x" })
assert.equal(r.status, 409)
assert.equal((await call(J, "PUT", "/api/admin/anthropic-key", { key: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" })).status, 403)
assert.equal((await call(T, "PUT", "/api/admin/anthropic-key", { key: "not a key" })).status, 400)
assert.equal((await call(T, "PUT", "/api/admin/anthropic-key", { key: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz" })).status, 200)
assert.equal((await call(J, "GET", "/api/me")).data.teamKey, true)
assert.equal((await call(J, "GET", "/api/me")).data.teamKeyHint, undefined)
assert.equal((await call(T, "GET", "/api/me")).data.teamKeyHint, "wxyz")
res = await fetch(`${BASE}/api/claude/messages`, { method: "POST", headers: { authorization: `Bearer ${J}`, "content-type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-5-5", stream: true, messages: [] }) })
const streamed = await res.text()
assert.equal(res.status, 200); assert.match(streamed, /message_stop/)
assert.equal(seen.url, "/v1/messages"); assert.equal(seen.key, "sk-ant-api03-abcdefghijklmnopqrstuvwxyz"); assert.equal(seen.version, "2023-06-01")
assert.equal(seen.body.model, "claude-sonnet-5-5")
ok("Claude requests go through the team key, which no member can read")

await call(T, "DELETE", "/api/admin/anthropic-key")
assert.equal((await call(J, "POST", "/api/claude/messages", {})).status, 409)

// ---- people
assert.equal((await call(H, "GET", "/api/admin/members")).status, 403)
const team = await call(T, "GET", "/api/admin/members")
assert.deepEqual(team.data.members.map((m) => m.id), ["teddy", "juthi", "hossain"])
assert.equal((await call(T, "DELETE", "/api/admin/members/teddy")).status, 400)
await call(T, "DELETE", "/api/admin/members/hossain")
assert.equal((await call(H, "GET", "/api/me")).status, 401)
const again = await call(T, "POST", "/api/admin/invites", { id: "hossain", name: "Hossain" })
assert.equal((await call(H, "GET", "/api/me")).status, 401)
assert.equal((await call(decode(again.data.code).t, "GET", "/api/me")).status, 200)
ok("removing someone ends their access; a new code brings them back")

// ---- many teams
let made = await call(null, "POST", "/api/teams", { team: "Acme Studio", name: "Ana", id: "ana" })
assert.equal(made.status, 200); assert.equal(made.data.member.admin, true)
const A1 = decode(made.data.code).t
assert.equal(decode(made.data.code).i, "ana")
const meA = await call(A1, "GET", "/api/me")
assert.equal(meA.data.team.name, "Acme Studio"); assert.notEqual(meA.data.team.id, "triplelabs")
assert.equal((await call(null, "POST", "/api/teams", { team: "", name: "x", id: "x" })).status, 400)
ok("anyone can start a team and is its admin")

// a team sees only its own records, people, locks and files
r = await call(A1, "POST", "/api/sync/push", { ops: [task("a", "SUP-1", { title: "acme's a" }), { kind: "person", id: "ana", op: "create", data: { name: "Ana" } }] })
assert.equal(r.status, 200); assert.equal(r.data.records[0].data.key, "SUP-1")
p = await call(A1, "GET", "/api/sync/pull?since=0&kinds=task,person")
assert(p.data.records.every((x) => x.id === "a" ? x.data.title === "acme's a" : true))
assert(!p.data.records.some((x) => x.data.title === "a" && x.kind === "task" && x.data.title !== "acme's a"))
const tPull = await call(T, "GET", "/api/sync/pull?since=0&kinds=task")
assert(!tPull.data.records.some((x) => x.data.title === "acme's a"))
assert.deepEqual((await call(A1, "GET", "/api/team")).data.members.map((m) => m.id), ["ana"])
assert.equal((await call(A1, "POST", "/api/agent/lock", { project: "sup" })).status, 200)
assert.equal((await call(T, "POST", "/api/agent/lock", { project: "sup" })).status, 200)
await call(A1, "POST", "/api/agent/unlock", { project: "sup" }); await call(T, "POST", "/api/agent/unlock", { project: "sup" })
assert.equal((await call(A1, "PUT", "/api/files/sup/s9/x.bin", new Uint8Array([7, 7, 7]), { "content-type": "application/octet-stream" })).status, 200)
assert.equal((await call(T, "GET", "/api/files/sup/s9/x.bin")).status, 404)
assert.equal((await call(A1, "GET", "/api/files/sup/s9/x.bin")).status, 200)
assert.equal((await call(A1, "POST", "/api/claude/messages", {})).status, 409)
assert.equal((await call(A1, "POST", "/api/sync/push", { ops: [{ kind: "person", id: "Bad Id", op: "create", data: { name: "x" } }] })).status, 400)
ok("teams are walled off from each other: records, people, locks, files, keys")

// admins, account deletion, team deletion
const bInv = await call(A1, "POST", "/api/admin/invites", { id: "ben", name: "Ben" })
const B1 = decode(bInv.data.code).t
assert.equal((await call(A1, "DELETE", "/api/me")).status, 409)
assert.equal((await call(A1, "PATCH", "/api/admin/members/ana", { admin: false })).status, 409)
assert.equal((await call(A1, "PATCH", "/api/admin/members/ben", { admin: true })).status, 200)
assert.equal((await call(B1, "GET", "/api/me")).data.member.admin, true)
assert.equal((await call(A1, "DELETE", "/api/me")).status, 200)
assert.equal((await call(A1, "GET", "/api/me")).status, 401)
assert.deepEqual((await call(B1, "GET", "/api/team")).data.members.map((m) => m.id), ["ben"])
ok("people can delete their own account; the last admin hands over first")

assert.equal((await call(B1, "PATCH", "/api/admin/team", { name: "Acme Two" })).status, 200)
assert.equal((await call(B1, "GET", "/api/me")).data.team.name, "Acme Two")
assert.equal((await call(B1, "DELETE", "/api/admin/team")).status, 200)
assert.equal((await call(B1, "GET", "/api/me")).status, 401)
made = await call(null, "POST", "/api/teams", { team: "Solo", name: "Sol", id: "sol" })
const S1 = decode(made.data.code).t
assert.equal((await call(S1, "DELETE", "/api/me")).status, 200)
assert.equal((await call(S1, "GET", "/api/me")).status, 401)
assert.equal((await call(T, "GET", "/api/me")).status, 200)
ok("deleting a team removes it and everyone's access; other teams are untouched")

res = await fetch(`${BASE}/privacy`); assert.equal(res.status, 200); assert.match(await res.text(), /Privacy Policy/)
res = await fetch(`${BASE}/support`); assert.equal(res.status, 200)
ok("the privacy policy and support pages are public")

mock.close()
console.log(`\n${passed} groups passed`)
