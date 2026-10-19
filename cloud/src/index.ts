// Triple Labs Board: team sync.
//
// A small API on Cloudflare Workers. Everything the team shares is a "record" in D1
// (tasks, notes, credential links, the project agent's briefs and sources); dropped
// files live in R2; the team's Claude key, if shared, is kept encrypted in D1 and used
// by the /api/claude proxy, so it never reaches anyone's Mac.
//
// Passwords are never stored here. Credential records can hold only a note title and a link.

export interface Env {
  DB: D1Database
  FILES: R2Bucket
  /** Lets the owner create the first invite, before anyone has a token. Set with `wrangler secret put`. */
  ADMIN_KEY: string
  /** Encrypts the team's Claude key at rest. Set with `wrangler secret put`. */
  KEY_SECRET: string
  /** Where Claude requests are forwarded. Tests point this at a mock. */
  ANTHROPIC_BASE?: string
}

interface Member {
  id: string
  name: string
  admin: boolean
}

const KINDS = new Set(["project", "task", "note", "credential", "agent_item", "agent_message", "agent_brief"])
const MAX_RECORD_BYTES = 900_000
const MAX_OPS = 400
const MAX_FILE_BYTES = 95 * 1024 * 1024
const PULL_LIMIT = 500
const LOCK_SECONDS = 6 * 60

/* ------------------------------------------------------------ small helpers */

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  })

const fail = (status: number, error: string) => json({ error }, status)

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value)

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))

async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

function sameSecret(a: string, b: string) {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  let diff = left.length ^ right.length
  for (let i = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0)
  return diff === 0
}

/* ------------------------------------------------------------ the team's Claude key, encrypted at rest */

async function aesKey(env: Env) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`triple-labs-board:${env.KEY_SECRET}`))
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}

async function sealKey(env: Env, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(plain)))
  return `${b64url(iv)}.${b64url(cipher)}`
}

async function openKey(env: Env, sealed: string) {
  const [iv, cipher] = sealed.split(".")
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await aesKey(env), fromB64url(cipher))
  return new TextDecoder().decode(plain)
}

async function teamKey(env: Env) {
  const row = await env.DB.prepare("SELECT v FROM settings WHERE k = 'anthropic_key'").first<{ v: string }>()
  if (!row) return null
  try {
    return await openKey(env, row.v)
  } catch {
    return null
  }
}

/* ------------------------------------------------------------ who is asking */

async function authenticate(request: Request, env: Env): Promise<Member | null> {
  const header = request.headers.get("authorization") ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
  if (!token || token.length > 200) return null
  const hash = await sha256Hex(token)
  const row = await env.DB.prepare("SELECT id, name, admin, last_seen FROM members WHERE token_hash = ?1 AND revoked_at IS NULL")
    .bind(hash)
    .first<{ id: string; name: string; admin: number; last_seen: string | null }>()
  if (!row) return null
  const now = new Date()
  if (!row.last_seen || now.getTime() - new Date(row.last_seen).getTime() > 60_000) {
    await env.DB.prepare("UPDATE members SET last_seen = ?1 WHERE id = ?2").bind(now.toISOString(), row.id).run()
  }
  return { id: row.id, name: row.name, admin: !!row.admin }
}

/* ------------------------------------------------------------ records: push and pull */

interface Op {
  kind: string
  id: string
  op: "create" | "patch" | "delete"
  data?: Record<string, unknown>
}

interface RecordRow {
  kind: string
  id: string
  data: string
  deleted: number
  seq: number
}

const present = (row: RecordRow) => ({
  kind: row.kind,
  id: row.id,
  seq: row.seq,
  deleted: !!row.deleted,
  data: row.deleted ? {} : (JSON.parse(row.data) as Record<string, unknown>),
})

/** Credential records may only say where the credentials note is; this is the guard that keeps passwords out. */
function checkCredential(data: Record<string, unknown>) {
  for (const [key, value] of Object.entries(data)) {
    if (key !== "noteTitle" && key !== "link") return "A credentials record can only hold noteTitle and link."
    if (value !== null && (typeof value !== "string" || value.length > 600)) return "noteTitle and link must be short text."
  }
  return null
}

/** A project's id is also a folder name for the agent's files, so it stays short and plain. */
function checkProject(id: string, data: Record<string, unknown>, creating: boolean) {
  if (!/^[a-z0-9_-]{1,64}$/i.test(id)) return "A project id is letters, digits, - or _."
  if (creating && (typeof data.name !== "string" || !data.name.trim())) return "A project needs a name."
  if ("name" in data && (typeof data.name !== "string" || data.name.length > 120)) return "A project name is short text."
  if ("key" in data && (typeof data.key !== "string" || !/^[A-Z0-9]{1,8}$/.test(data.key))) return "A project code is up to 8 capital letters or digits."
  return null
}

function validate(raw: unknown): Op | string {
  if (!isObject(raw)) return "Each change must be an object."
  const { kind, id, op, data } = raw
  if (typeof kind !== "string" || !KINDS.has(kind)) return `Unknown kind “${String(kind)}”.`
  if (typeof id !== "string" || !id || id.length > 200) return "Each change needs an id."
  if (op !== "create" && op !== "patch" && op !== "delete") return "op must be create, patch or delete."
  if (op !== "delete") {
    if (!isObject(data)) return "create and patch need data."
    if (JSON.stringify(data).length > MAX_RECORD_BYTES) return "That record is too large."
    if (kind === "credential") {
      const problem = checkCredential(data)
      if (problem) return problem
    }
    if (kind === "project") {
      const problem = checkProject(id, data, op === "create")
      if (problem) return problem
    }
  }
  return { kind, id, op, data: isObject(data) ? data : undefined }
}

const bump = (env: Env) => env.DB.prepare("UPDATE counter SET seq = seq + 1 WHERE id = 1")
const NEXT = "(SELECT seq FROM counter WHERE id = 1)"

function statementsFor(env: Env, op: Op, who: string, now: string) {
  const read = env.DB.prepare("SELECT kind, id, data, deleted, seq FROM records WHERE kind = ?1 AND id = ?2").bind(op.kind, op.id)
  if (op.op === "delete") {
    return [
      bump(env),
      env.DB.prepare(`UPDATE records SET deleted = 1, data = '{}', seq = ${NEXT}, updated_at = ?3, updated_by = ?4 WHERE kind = ?1 AND id = ?2 AND deleted = 0`).bind(op.kind, op.id, now, who),
      read,
    ]
  }
  const data = JSON.stringify(op.data)
  if (op.op === "patch") {
    return [
      bump(env),
      // a patch is a JSON merge patch: new values replace old ones, null removes a field.
      // A deleted record stays deleted; only a create brings it back.
      env.DB.prepare(`UPDATE records SET data = json_patch(data, ?3), seq = ${NEXT}, updated_at = ?4, updated_by = ?5 WHERE kind = ?1 AND id = ?2 AND deleted = 0`).bind(op.kind, op.id, data, now, who),
      read,
    ]
  }
  // create: a new record, or one that was deleted, or (when someone's copy was out of date) an update
  const insert =
    op.kind === "task"
      ? taskInsert(env, op, data, who, now)
      : env.DB.prepare(
          `INSERT INTO records (kind, id, data, deleted, seq, updated_at, updated_by) VALUES (?1, ?2, ?3, 0, ${NEXT}, ?4, ?5)
           ON CONFLICT (kind, id) DO UPDATE SET data = CASE WHEN records.deleted = 1 THEN excluded.data ELSE json_patch(records.data, excluded.data) END,
             deleted = 0, seq = excluded.seq, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
        ).bind(op.kind, op.id, data, now, who)
  return [bump(env), insert, read]
}

/**
 * New tasks are numbered by whoever creates them (SUP-15), so two people can pick the same
 * number at once. The first to arrive keeps it; the later ticket gets the next free number.
 */
function taskInsert(env: Env, op: Op, data: string, who: string, now: string) {
  const key = typeof op.data?.key === "string" ? op.data.key : ""
  const prefix = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : key
  return env.DB.prepare(
    `INSERT INTO records (kind, id, data, deleted, seq, updated_at, updated_by)
     SELECT 'task', ?1,
       CASE WHEN ?6 <> '' AND EXISTS (
              SELECT 1 FROM records r WHERE r.kind = 'task' AND r.deleted = 0 AND r.id <> ?1 AND json_extract(r.data, '$.key') = ?6)
            THEN json_set(?2, '$.key', ?7 || '-' || CAST((
              SELECT COALESCE(MAX(CAST(substr(json_extract(r.data, '$.key'), length(?7) + 2) AS INTEGER)), 0) + 1
              FROM records r WHERE r.kind = 'task' AND r.deleted = 0 AND json_extract(r.data, '$.key') LIKE ?7 || '-%') AS TEXT))
            ELSE ?2 END,
       0, ${NEXT}, ?3, ?4
     ON CONFLICT (kind, id) DO UPDATE SET data = CASE WHEN records.deleted = 1 THEN excluded.data ELSE json_patch(records.data, excluded.data) END,
       deleted = 0, seq = excluded.seq, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(op.id, data, now, who, who, key, prefix)
}

async function push(request: Request, env: Env, me: Member) {
  const body = (await request.json().catch(() => null)) as { ops?: unknown } | null
  if (!body || !Array.isArray(body.ops)) return fail(400, "Send { ops: [...] }.")
  if (body.ops.length > MAX_OPS) return fail(413, `At most ${MAX_OPS} changes at a time.`)
  const ops: Op[] = []
  for (const raw of body.ops) {
    const checked = validate(raw)
    if (typeof checked === "string") return fail(400, checked)
    ops.push(checked)
  }
  const now = new Date().toISOString()
  const records: ReturnType<typeof present>[] = []
  for (let start = 0; start < ops.length; start += 40) {
    const chunk = ops.slice(start, start + 40)
    const statements = chunk.flatMap((op) => statementsFor(env, op, me.id, now))
    const results = await env.DB.batch<RecordRow>(statements)
    // every third result is the record as it stands after its change
    chunk.forEach((_, i) => {
      const row = results[i * 3 + 2]?.results?.[0]
      if (row) records.push(present(row))
    })
  }
  return json({ records })
}

async function pull(url: URL, env: Env) {
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0)
  const kinds = (url.searchParams.get("kinds") ?? "").split(",").filter((k) => KINDS.has(k))
  if (!kinds.length) return fail(400, "Say which kinds to pull, e.g. kinds=task,note.")
  const marks = kinds.map((_, i) => `?${i + 2}`).join(",")
  const { results } = await env.DB.prepare(
    `SELECT kind, id, data, deleted, seq FROM records WHERE seq > ?1 AND kind IN (${marks}) ORDER BY seq LIMIT ${PULL_LIMIT + 1}`
  )
    .bind(since, ...kinds)
    .all<RecordRow>()
  const more = results.length > PULL_LIMIT
  const rows = more ? results.slice(0, PULL_LIMIT) : results
  const head = await env.DB.prepare("SELECT seq FROM counter WHERE id = 1").first<{ seq: number }>()
  // when nothing is left, the cursor can jump to the head: nothing of these kinds sits between
  const cursor = more ? rows[rows.length - 1].seq : head?.seq ?? since
  return json({ records: rows.map(present), cursor, more })
}

/* ------------------------------------------------------------ agent locks */

async function lock(request: Request, env: Env, me: Member, release: boolean) {
  const body = (await request.json().catch(() => null)) as { project?: unknown } | null
  const project = typeof body?.project === "string" && /^[a-z0-9_-]{1,64}$/i.test(body.project) ? body.project : null
  if (!project) return fail(400, "Send { project }.")
  if (release) {
    await env.DB.prepare("DELETE FROM locks WHERE project = ?1 AND member = ?2").bind(project, me.id).run()
    return json({ ok: true })
  }
  const nowSeconds = Math.floor(Date.now() / 1000)
  await env.DB.prepare(
    `INSERT INTO locks (project, member, until) VALUES (?1, ?2, ?3)
     ON CONFLICT (project) DO UPDATE SET member = excluded.member, until = excluded.until WHERE locks.until < ?4 OR locks.member = excluded.member`
  )
    .bind(project, me.id, nowSeconds + LOCK_SECONDS, nowSeconds)
    .run()
  const row = await env.DB.prepare("SELECT l.member, m.name FROM locks l LEFT JOIN members m ON m.id = l.member WHERE l.project = ?1").bind(project).first<{ member: string; name: string | null }>()
  if (row && row.member !== me.id) return json({ ok: false, by: row.name ?? row.member, error: `${row.name ?? row.member} is adding to this project right now. Try again in a minute.` }, 409)
  return json({ ok: true })
}

/* ------------------------------------------------------------ files in R2 */

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/

function fileKey(parts: string[]) {
  if (parts.length !== 3) return null
  const [project, item, rawName] = parts
  let name = ""
  try {
    name = decodeURIComponent(rawName)
  } catch {
    return null
  }
  if (!SEGMENT.test(project) || !SEGMENT.test(item) || !name || name.length > 200 || /[/\\]/.test(name) || name.includes("..")) return null
  return { key: `files/${project}/${item}/${name}`, name }
}

async function files(request: Request, env: Env, me: Member, parts: string[]) {
  if (request.method === "DELETE" && parts.length === 2) {
    const [project, item] = parts
    if (!SEGMENT.test(project) || !SEGMENT.test(item)) return fail(400, "Bad path.")
    const listing = await env.FILES.list({ prefix: `files/${project}/${item}/` })
    if (listing.objects.length) await env.FILES.delete(listing.objects.map((o) => o.key))
    return json({ ok: true })
  }
  const target = fileKey(parts)
  if (!target) return fail(400, "Bad path.")
  if (request.method === "PUT") {
    const length = Number(request.headers.get("content-length"))
    if (!length) return fail(411, "Send the file with a Content-Length.")
    if (length > MAX_FILE_BYTES) return fail(413, "Files over 95 MB stay on the Mac they were added on.")
    await env.FILES.put(target.key, request.body, {
      httpMetadata: { contentType: request.headers.get("content-type") ?? "application/octet-stream" },
      customMetadata: { by: me.id },
    })
    return json({ ok: true, size: length })
  }
  if (request.method === "GET") {
    const object = await env.FILES.get(target.key)
    if (!object) return fail(404, "That file isn't here.")
    return new Response(object.body, {
      headers: {
        "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
        "content-length": String(object.size),
        "cache-control": "private, no-store",
      },
    })
  }
  return fail(405, "Use GET, PUT or DELETE.")
}

/* ------------------------------------------------------------ Claude, through the team's key */

async function claude(request: Request, env: Env) {
  const key = await teamKey(env)
  if (!key) return json({ type: "error", error: { type: "invalid_request_error", message: "The team hasn't shared a Claude key yet." } }, 409)
  const length = Number(request.headers.get("content-length") ?? 0)
  if (length > 100 * 1024 * 1024) return json({ type: "error", error: { type: "request_too_large", message: "That request is too large." } }, 413)
  const upstream = await fetch(`${env.ANTHROPIC_BASE ?? "https://api.anthropic.com"}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: request.body,
  })
  // the answer streams straight back; the key never leaves this Worker
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
  })
}

/* ------------------------------------------------------------ people and the shared key */

async function invite(request: Request, env: Env, me: Member | null) {
  const owner = request.headers.get("x-admin-key")
  const byKey = !!owner && !!env.ADMIN_KEY && sameSecret(owner, env.ADMIN_KEY)
  if (!byKey && !me?.admin) return fail(403, "Only an admin can invite people.")
  const body = (await request.json().catch(() => null)) as { id?: unknown; name?: unknown; admin?: unknown } | null
  const id = typeof body?.id === "string" ? body.id.trim().toLowerCase() : ""
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : ""
  if (!/^[a-z0-9_-]{1,40}$/.test(id) || !name) return fail(400, "Send { id, name }; the id is lowercase letters, digits, - or _.")
  const token = `tlb_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`
  const hash = await sha256Hex(token)
  const now = new Date().toISOString()
  const existing = await env.DB.prepare("SELECT admin FROM members WHERE id = ?1").bind(id).first<{ admin: number }>()
  const admin = typeof body?.admin === "boolean" ? body.admin : !!existing?.admin
  if (existing) {
    // inviting someone again replaces their code: the old one stops working
    await env.DB.prepare("UPDATE members SET name = ?2, admin = ?3, token_hash = ?4, revoked_at = NULL WHERE id = ?1").bind(id, name, admin ? 1 : 0, hash).run()
  } else {
    await env.DB.prepare("INSERT INTO members (id, name, admin, token_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, name, admin ? 1 : 0, hash, now).run()
  }
  const origin = new URL(request.url).origin
  const code = `tlb1_${b64url(new TextEncoder().encode(JSON.stringify({ u: origin, t: token, i: id, n: name })))}`
  return json({ code, member: { id, name, admin } })
}

async function listMembers(env: Env) {
  const { results } = await env.DB.prepare("SELECT id, name, admin, last_seen, revoked_at FROM members ORDER BY created_at").all<{
    id: string
    name: string
    admin: number
    last_seen: string | null
    revoked_at: string | null
  }>()
  return results.map((m) => ({ id: m.id, name: m.name, admin: !!m.admin, lastSeen: m.last_seen, revoked: !!m.revoked_at }))
}

/* ------------------------------------------------------------ routing */

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, "") || "/"

    if (path === "/") return json({ ok: true, name: "Triple Labs Board sync", version: 1 })

    try {
      // the very first invite is made with the owner's key; after that admins invite people
      if (path === "/api/admin/invites" && request.method === "POST") {
        return invite(request, env, await authenticate(request, env))
      }

      const me = await authenticate(request, env)
      if (!me) return fail(401, "This code isn't valid any more. Ask an admin for a new one.")

      if (path === "/api/me" && request.method === "GET") {
        const row = await env.DB.prepare("SELECT v FROM settings WHERE k = 'anthropic_key_hint'").first<{ v: string }>()
        return json({ member: me, teamKey: !!row, teamKeyHint: me.admin ? row?.v ?? "" : undefined, serverTime: new Date().toISOString() })
      }
      if (path === "/api/team" && request.method === "GET") return json({ members: await listMembers(env) })

      if (path === "/api/sync/push" && request.method === "POST") return push(request, env, me)
      if (path === "/api/sync/pull" && request.method === "GET") return pull(url, env)

      if (path === "/api/agent/lock" && request.method === "POST") return lock(request, env, me, false)
      if (path === "/api/agent/unlock" && request.method === "POST") return lock(request, env, me, true)

      if (path.startsWith("/api/files/")) return files(request, env, me, path.slice("/api/files/".length).split("/"))

      if (path === "/api/claude/messages" && request.method === "POST") return claude(request, env)

      if (path.startsWith("/api/admin/")) {
        if (!me.admin) return fail(403, "Only an admin can do that.")
        if (path === "/api/admin/members" && request.method === "GET") return json({ members: await listMembers(env) })
        if (path.startsWith("/api/admin/members/") && request.method === "DELETE") {
          const id = decodeURIComponent(path.slice("/api/admin/members/".length))
          if (id === me.id) return fail(400, "You can't remove yourself.")
          await env.DB.prepare("UPDATE members SET revoked_at = ?2 WHERE id = ?1 AND revoked_at IS NULL").bind(id, new Date().toISOString()).run()
          return json({ ok: true })
        }
        if (path === "/api/admin/anthropic-key" && request.method === "PUT") {
          const body = (await request.json().catch(() => null)) as { key?: unknown } | null
          const key = typeof body?.key === "string" ? body.key.trim() : ""
          if (!/^sk-ant-[\w-]{20,}$/.test(key)) return fail(400, "That doesn't look like an Anthropic API key.")
          await env.DB.batch([
            env.DB.prepare("INSERT INTO settings (k, v) VALUES ('anthropic_key', ?1) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(await sealKey(env, key)),
            env.DB.prepare("INSERT INTO settings (k, v) VALUES ('anthropic_key_hint', ?1) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(key.slice(-4)),
          ])
          return json({ ok: true })
        }
        if (path === "/api/admin/anthropic-key" && request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM settings WHERE k IN ('anthropic_key', 'anthropic_key_hint')").run()
          return json({ ok: true })
        }
      }

      return fail(404, "Not found.")
    } catch (error) {
      console.error(error)
      return fail(500, "Something went wrong on the server.")
    }
  },
} satisfies ExportedHandler<Env>
