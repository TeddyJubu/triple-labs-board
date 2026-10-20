// Triple Labs Board: team sync.
//
// A small API on Cloudflare Workers that many teams share. Everything a team shares is a
// "record" in D1 (projects, people, tasks, notes, credential links, the project agent's briefs
// and sources), scoped to that team; dropped files live in R2 under the team's prefix; a team's
// Claude key, if shared, is kept encrypted in D1 and used by the /api/claude proxy, so it never
// reaches anyone's Mac.
//
// Passwords are never stored here. Credential records can hold only a note title and a link.

import { PRIVACY, SUPPORT } from "./pages"

export interface Env {
  DB: D1Database
  FILES: R2Bucket
  /** Lets the operator recover a team (create an invite in it). Set with `wrangler secret put`. */
  ADMIN_KEY: string
  /** Encrypts teams' Claude keys at rest. Set with `wrangler secret put`. */
  KEY_SECRET: string
  /** Where Claude requests are forwarded. Tests point this at a mock. */
  ANTHROPIC_BASE?: string
  /** New teams one network address may create per day (default 10). */
  SIGNUPS_PER_DAY?: string
  /** "1" lets a team share a model served over http on this machine (tests only). */
  ALLOW_LOCAL_LLM?: string
}

/** Which model service a team shares. The sealed key itself is kept in the `anthropic_key` setting. */
interface SharedLlm {
  type: "anthropic" | "openai"
  /** OpenAI-compatible only: e.g. https://api.openai.com/v1 */
  baseUrl?: string
  model?: string
}

interface Member {
  team: string
  id: string
  name: string
  admin: boolean
}

const KINDS = new Set(["project", "person", "task", "note", "credential", "agent_item", "agent_message", "agent_brief"])
const MAX_RECORD_BYTES = 900_000
const MAX_OPS = 400
const MAX_FILE_BYTES = 95 * 1024 * 1024
const MAX_TEAM_FILE_BYTES = 5 * 1024 * 1024 * 1024
const MAX_MEMBERS = 50
const PULL_LIMIT = 500
const LOCK_SECONDS = 6 * 60
const ID = /^[a-z0-9_-]{1,40}$/

/* ------------------------------------------------------------ small helpers */

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  })

const fail = (status: number, error: string) => json({ error }, status)

const page = (html: string) =>
  new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" } })

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value)

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))
const randomId = (prefix: string, bytes = 9) =>
  prefix + [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => (b % 36).toString(36)).join("")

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

const cleanName = (value: unknown, max = 60) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "")

/* ------------------------------------------------------------ a team's Claude key, encrypted at rest */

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

async function teamKey(env: Env, team: string) {
  const row = await env.DB.prepare("SELECT v FROM settings WHERE team_id = ?1 AND k = 'anthropic_key'").bind(team).first<{ v: string }>()
  if (!row) return null
  try {
    return await openKey(env, row.v)
  } catch {
    return null
  }
}

async function sharedLlm(env: Env, team: string): Promise<SharedLlm> {
  const row = await env.DB.prepare("SELECT v FROM settings WHERE team_id = ?1 AND k = 'llm'").bind(team).first<{ v: string }>()
  if (!row) return { type: "anthropic" }
  try {
    const value = JSON.parse(row.v) as SharedLlm
    return value.type === "openai" ? value : { type: "anthropic" }
  } catch {
    return { type: "anthropic" }
  }
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[.*\])$/i

/** A shared OpenAI-compatible service must be reachable from here: https on a public host. */
function checkBaseUrl(env: Env, raw: unknown) {
  if (typeof raw !== "string" || raw.length > 300) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  const local = env.ALLOW_LOCAL_LLM === "1"
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null
  if (!local && PRIVATE_HOST.test(url.hostname)) return null
  if (url.username || url.password || url.search || url.hash) return null
  return url.origin + url.pathname.replace(/\/+$/, "")
}

/* ------------------------------------------------------------ who is asking */

async function authenticate(request: Request, env: Env): Promise<Member | null> {
  const header = request.headers.get("authorization") ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
  if (!token || token.length > 200) return null
  const hash = await sha256Hex(token)
  const row = await env.DB.prepare("SELECT team_id, id, name, admin, last_seen FROM members WHERE token_hash = ?1 AND revoked_at IS NULL")
    .bind(hash)
    .first<{ team_id: string; id: string; name: string; admin: number; last_seen: string | null }>()
  if (!row) return null
  const now = new Date()
  if (!row.last_seen || now.getTime() - new Date(row.last_seen).getTime() > 60_000) {
    await env.DB.prepare("UPDATE members SET last_seen = ?1 WHERE team_id = ?2 AND id = ?3").bind(now.toISOString(), row.team_id, row.id).run()
  }
  return { team: row.team_id, id: row.id, name: row.name, admin: !!row.admin }
}

/** A new token for a person: only its hash is kept, and the code carries the server, the token and who it is for. */
async function issue(origin: string, id: string, name: string) {
  const token = `tlb_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`
  const code = `tlb1_${b64url(new TextEncoder().encode(JSON.stringify({ u: origin, t: token, i: id, n: name })))}`
  return { hash: await sha256Hex(token), code }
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

/** A person's id is the id their invite is made for, so it follows the same rule. */
function checkPerson(id: string, data: Record<string, unknown>, creating: boolean) {
  if (!ID.test(id)) return "A person's id is lowercase letters, digits, - or _."
  if (creating && (typeof data.name !== "string" || !data.name.trim())) return "A person needs a name."
  if ("name" in data && (typeof data.name !== "string" || data.name.length > 60)) return "A name is short text."
  if ("role" in data && data.role !== null && (typeof data.role !== "string" || data.role.length > 80)) return "A role is short text."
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
    const problem =
      kind === "credential"
        ? checkCredential(data)
        : kind === "project"
          ? checkProject(id, data, op === "create")
          : kind === "person"
            ? checkPerson(id, data, op === "create")
            : null
    if (problem) return problem
  }
  return { kind, id, op, data: isObject(data) ? data : undefined }
}

// one change counter for the whole server: a team's cursor simply skips other teams' numbers
const bump = (env: Env) => env.DB.prepare("UPDATE counter SET seq = seq + 1 WHERE id = 1")
const NEXT = "(SELECT seq FROM counter WHERE id = 1)"
const UPSERT = `ON CONFLICT (team_id, kind, id) DO UPDATE SET data = CASE WHEN records.deleted = 1 THEN excluded.data ELSE json_patch(records.data, excluded.data) END,
  deleted = 0, seq = excluded.seq, updated_at = excluded.updated_at, updated_by = excluded.updated_by`

function statementsFor(env: Env, team: string, op: Op, who: string, now: string) {
  const read = env.DB.prepare("SELECT kind, id, data, deleted, seq FROM records WHERE team_id = ?1 AND kind = ?2 AND id = ?3").bind(team, op.kind, op.id)
  if (op.op === "delete") {
    return [
      bump(env),
      env.DB.prepare(
        `UPDATE records SET deleted = 1, data = '{}', seq = ${NEXT}, updated_at = ?4, updated_by = ?5 WHERE team_id = ?1 AND kind = ?2 AND id = ?3 AND deleted = 0`
      ).bind(team, op.kind, op.id, now, who),
      read,
    ]
  }
  const data = JSON.stringify(op.data)
  if (op.op === "patch") {
    return [
      bump(env),
      // a patch is a JSON merge patch: new values replace old ones, null removes a field.
      // A deleted record stays deleted; only a create brings it back.
      env.DB.prepare(
        `UPDATE records SET data = json_patch(data, ?4), seq = ${NEXT}, updated_at = ?5, updated_by = ?6 WHERE team_id = ?1 AND kind = ?2 AND id = ?3 AND deleted = 0`
      ).bind(team, op.kind, op.id, data, now, who),
      read,
    ]
  }
  // create: a new record, or one that was deleted, or (when someone's copy was out of date) an update
  const insert =
    op.kind === "task"
      ? taskInsert(env, team, op, data, who, now)
      : env.DB.prepare(
          `INSERT INTO records (team_id, kind, id, data, deleted, seq, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, 0, ${NEXT}, ?5, ?6) ${UPSERT}`
        ).bind(team, op.kind, op.id, data, now, who)
  return [bump(env), insert, read]
}

/**
 * New tasks are numbered by whoever creates them (SUP-15), so two people can pick the same
 * number at once. The first to arrive keeps it; the later ticket gets the next free number.
 */
function taskInsert(env: Env, team: string, op: Op, data: string, who: string, now: string) {
  const key = typeof op.data?.key === "string" ? op.data.key : ""
  const prefix = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : key
  return env.DB.prepare(
    `INSERT INTO records (team_id, kind, id, data, deleted, seq, updated_at, updated_by)
     SELECT ?8, 'task', ?1,
       CASE WHEN ?6 <> '' AND EXISTS (
              SELECT 1 FROM records r WHERE r.team_id = ?8 AND r.kind = 'task' AND r.deleted = 0 AND r.id <> ?1 AND json_extract(r.data, '$.key') = ?6)
            THEN json_set(?2, '$.key', ?7 || '-' || CAST((
              SELECT COALESCE(MAX(CAST(substr(json_extract(r.data, '$.key'), length(?7) + 2) AS INTEGER)), 0) + 1
              FROM records r WHERE r.team_id = ?8 AND r.kind = 'task' AND r.deleted = 0 AND json_extract(r.data, '$.key') LIKE ?7 || '-%') AS TEXT))
            ELSE ?2 END,
       0, ${NEXT}, ?3, ?4
     ${UPSERT}`
  ).bind(op.id, data, now, who, who, key, prefix, team)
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
    const statements = chunk.flatMap((op) => statementsFor(env, me.team, op, me.id, now))
    const results = await env.DB.batch<RecordRow>(statements)
    // every third result is the record as it stands after its change
    chunk.forEach((_, i) => {
      const row = results[i * 3 + 2]?.results?.[0]
      if (row) records.push(present(row))
    })
  }
  return json({ records })
}

async function pull(url: URL, env: Env, me: Member) {
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0)
  const kinds = (url.searchParams.get("kinds") ?? "").split(",").filter((k) => KINDS.has(k))
  if (!kinds.length) return fail(400, "Say which kinds to pull, e.g. kinds=task,note.")
  const marks = kinds.map((_, i) => `?${i + 3}`).join(",")
  const { results } = await env.DB.prepare(
    `SELECT kind, id, data, deleted, seq FROM records WHERE team_id = ?1 AND seq > ?2 AND kind IN (${marks}) ORDER BY seq LIMIT ${PULL_LIMIT + 1}`
  )
    .bind(me.team, since, ...kinds)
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
    await env.DB.prepare("DELETE FROM locks WHERE team_id = ?1 AND project = ?2 AND member = ?3").bind(me.team, project, me.id).run()
    return json({ ok: true })
  }
  const nowSeconds = Math.floor(Date.now() / 1000)
  await env.DB.prepare(
    `INSERT INTO locks (team_id, project, member, until) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (team_id, project) DO UPDATE SET member = excluded.member, until = excluded.until WHERE locks.until < ?5 OR locks.member = excluded.member`
  )
    .bind(me.team, project, me.id, nowSeconds + LOCK_SECONDS, nowSeconds)
    .run()
  const row = await env.DB.prepare(
    "SELECT l.member, m.name FROM locks l LEFT JOIN members m ON m.team_id = l.team_id AND m.id = l.member WHERE l.team_id = ?1 AND l.project = ?2"
  )
    .bind(me.team, project)
    .first<{ member: string; name: string | null }>()
  if (row && row.member !== me.id) return json({ ok: false, by: row.name ?? row.member, error: `${row.name ?? row.member} is adding to this project right now. Try again in a minute.` }, 409)
  return json({ ok: true })
}

/* ------------------------------------------------------------ files in R2 */

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/

function fileKey(team: string, parts: string[]) {
  if (parts.length !== 3) return null
  const [project, item, rawName] = parts
  let name = ""
  try {
    name = decodeURIComponent(rawName)
  } catch {
    return null
  }
  if (!SEGMENT.test(project) || !SEGMENT.test(item) || !name || name.length > 200 || /[/\\]/.test(name) || name.includes("..")) return null
  return { key: `files/${team}/${project}/${item}/${name}`, name }
}

/** Removes everything under a prefix, a thousand objects at a time; returns the bytes freed. */
async function removePrefix(env: Env, prefix: string) {
  let freed = 0
  let cursor: string | undefined
  do {
    const listing = await env.FILES.list({ prefix, cursor })
    if (listing.objects.length) {
      await env.FILES.delete(listing.objects.map((o) => o.key))
      for (const o of listing.objects) freed += o.size
    }
    cursor = listing.truncated ? listing.cursor : undefined
  } while (cursor)
  return freed
}

async function files(request: Request, env: Env, me: Member, parts: string[]) {
  if (request.method === "DELETE" && parts.length === 2) {
    const [project, item] = parts
    if (!SEGMENT.test(project) || !SEGMENT.test(item)) return fail(400, "Bad path.")
    const freed = await removePrefix(env, `files/${me.team}/${project}/${item}/`)
    if (freed) await env.DB.prepare("UPDATE teams SET files_bytes = MAX(0, files_bytes - ?2) WHERE id = ?1").bind(me.team, freed).run()
    return json({ ok: true })
  }
  const target = fileKey(me.team, parts)
  if (!target) return fail(400, "Bad path.")
  if (request.method === "PUT") {
    const length = Number(request.headers.get("content-length"))
    if (!length) return fail(411, "Send the file with a Content-Length.")
    if (length > MAX_FILE_BYTES) return fail(413, "Files over 95 MB stay on the Mac they were added on.")
    const existing = await env.FILES.head(target.key)
    const growth = length - (existing?.size ?? 0)
    const team = await env.DB.prepare("SELECT files_bytes FROM teams WHERE id = ?1").bind(me.team).first<{ files_bytes: number }>()
    if ((team?.files_bytes ?? 0) + growth > MAX_TEAM_FILE_BYTES) return fail(413, "The team's file storage (5 GB) is full. Remove sources you no longer need.")
    await env.FILES.put(target.key, request.body, {
      httpMetadata: { contentType: request.headers.get("content-type") ?? "application/octet-stream" },
      customMetadata: { by: me.id },
    })
    await env.DB.prepare("UPDATE teams SET files_bytes = MAX(0, files_bytes + ?2) WHERE id = ?1").bind(me.team, growth).run()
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

async function claude(request: Request, env: Env, me: Member) {
  const key = await teamKey(env, me.team)
  if (!key) return json({ type: "error", error: { type: "invalid_request_error", message: "The team hasn't shared a Claude key yet." } }, 409)
  if ((await sharedLlm(env, me.team)).type !== "anthropic") {
    return json({ type: "error", error: { type: "invalid_request_error", message: "The team shares a different model service now. Open Settings to refresh." } }, 409)
  }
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

/** An OpenAI-compatible chat completion through the team's shared service and key. */
async function llm(request: Request, env: Env, me: Member) {
  const shared = await sharedLlm(env, me.team)
  const key = await teamKey(env, me.team)
  if (shared.type !== "openai" || !shared.baseUrl || key === null) {
    return json({ error: { message: "The team hasn't shared an OpenAI-compatible model.", type: "not_shared" } }, 409)
  }
  const length = Number(request.headers.get("content-length") ?? 0)
  if (length > 100 * 1024 * 1024) return json({ error: { message: "That request is too large.", type: "request_too_large" } }, 413)
  const upstream = await fetch(`${shared.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: request.body,
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
  })
}

/* ------------------------------------------------------------ teams */

/** Anyone can start a team: they become its first admin. */
async function createTeam(request: Request, env: Env) {
  const body = (await request.json().catch(() => null)) as { team?: unknown; name?: unknown; id?: unknown } | null
  const teamName = cleanName(body?.team, 80)
  const name = cleanName(body?.name)
  const id = typeof body?.id === "string" ? body.id.trim().toLowerCase() : ""
  if (!teamName || !name || !ID.test(id)) return fail(400, "Send { team, name, id }: the team's name, your name, and your id (lowercase letters, digits, - or _).")
  const ip = request.headers.get("cf-connecting-ip") ?? "local"
  const day = new Date().toISOString().slice(0, 10)
  const limit = Number(env.SIGNUPS_PER_DAY ?? 10) || 10
  const counted = await env.DB.prepare(
    "INSERT INTO signups (ip, day, n) VALUES (?1, ?2, 1) ON CONFLICT (ip, day) DO UPDATE SET n = n + 1 RETURNING n"
  )
    .bind(ip, day)
    .first<{ n: number }>()
  if ((counted?.n ?? 0) > limit) return fail(429, "Too many new teams from this network today. Try again tomorrow.")
  const team = randomId("t", 12)
  const now = new Date().toISOString()
  const { hash, code } = await issue(new URL(request.url).origin, id, name)
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teams (id, name, created_at) VALUES (?1, ?2, ?3)").bind(team, teamName, now),
    env.DB.prepare("INSERT INTO members (team_id, id, name, admin, token_hash, created_at) VALUES (?1, ?2, ?3, 1, ?4, ?5)").bind(team, id, name, hash, now),
    env.DB.prepare("DELETE FROM signups WHERE day < ?1").bind(day),
  ])
  return json({ code, team: { id: team, name: teamName }, member: { id, name, admin: true } })
}

/** Everything the team stored: records, people, locks, settings, files. Nothing is kept. */
async function deleteTeam(env: Env, team: string) {
  await removePrefix(env, `files/${team}/`)
  await env.DB.batch([
    env.DB.prepare("DELETE FROM records WHERE team_id = ?1").bind(team),
    env.DB.prepare("DELETE FROM locks WHERE team_id = ?1").bind(team),
    env.DB.prepare("DELETE FROM settings WHERE team_id = ?1").bind(team),
    env.DB.prepare("DELETE FROM members WHERE team_id = ?1").bind(team),
    env.DB.prepare("DELETE FROM teams WHERE id = ?1").bind(team),
  ])
}

/** Deleting your own account. The last admin of a team with other people must hand over first. */
async function deleteMe(env: Env, me: Member) {
  const others = await env.DB.prepare("SELECT id, admin FROM members WHERE team_id = ?1 AND id <> ?2 AND revoked_at IS NULL")
    .bind(me.team, me.id)
    .all<{ id: string; admin: number }>()
  if (!others.results.length) {
    // the only person left: the team goes with them
    await deleteTeam(env, me.team)
    return json({ ok: true, team: "deleted" })
  }
  if (me.admin && !others.results.some((o) => o.admin)) {
    return fail(409, "You're the team's only admin. Make someone else an admin first, or delete the whole team.")
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM locks WHERE team_id = ?1 AND member = ?2").bind(me.team, me.id),
    env.DB.prepare("DELETE FROM members WHERE team_id = ?1 AND id = ?2").bind(me.team, me.id),
  ])
  return json({ ok: true })
}

async function invite(request: Request, env: Env, me: Member | null) {
  const body = (await request.json().catch(() => null)) as { id?: unknown; name?: unknown; admin?: unknown; team?: unknown } | null
  // the operator's key can recover a team by inviting into it; otherwise only the team's admins invite
  const owner = request.headers.get("x-admin-key")
  const byKey = !!owner && !!env.ADMIN_KEY && sameSecret(owner, env.ADMIN_KEY)
  const team = byKey ? (typeof body?.team === "string" ? body.team : "triplelabs") : me?.admin ? me.team : null
  if (!team) return fail(403, "Only an admin can invite people.")
  const id = typeof body?.id === "string" ? body.id.trim().toLowerCase() : ""
  const name = cleanName(body?.name)
  if (!ID.test(id) || !name) return fail(400, "Send { id, name }; the id is lowercase letters, digits, - or _.")
  const now = new Date().toISOString()
  if (byKey) await env.DB.prepare("INSERT INTO teams (id, name, created_at) VALUES (?1, ?1, ?2) ON CONFLICT (id) DO NOTHING").bind(team, now).run()
  const existing = await env.DB.prepare("SELECT admin FROM members WHERE team_id = ?1 AND id = ?2").bind(team, id).first<{ admin: number }>()
  if (!existing) {
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE team_id = ?1").bind(team).first<{ n: number }>()
    if ((count?.n ?? 0) >= MAX_MEMBERS) return fail(409, `A team can have up to ${MAX_MEMBERS} people.`)
  }
  const admin = typeof body?.admin === "boolean" ? body.admin : !!existing?.admin
  const { hash, code } = await issue(new URL(request.url).origin, id, name)
  if (existing) {
    // inviting someone again replaces their code: the old one stops working
    await env.DB.prepare("UPDATE members SET name = ?3, admin = ?4, token_hash = ?5, revoked_at = NULL WHERE team_id = ?1 AND id = ?2")
      .bind(team, id, name, admin ? 1 : 0, hash)
      .run()
  } else {
    await env.DB.prepare("INSERT INTO members (team_id, id, name, admin, token_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(team, id, name, admin ? 1 : 0, hash, now)
      .run()
  }
  return json({ code, member: { id, name, admin } })
}

async function listMembers(env: Env, team: string) {
  const { results } = await env.DB.prepare("SELECT id, name, admin, last_seen, revoked_at FROM members WHERE team_id = ?1 ORDER BY created_at")
    .bind(team)
    .all<{ id: string; name: string; admin: number; last_seen: string | null; revoked_at: string | null }>()
  return results.map((m) => ({ id: m.id, name: m.name, admin: !!m.admin, lastSeen: m.last_seen, revoked: !!m.revoked_at }))
}

async function teamName(env: Env, team: string) {
  const row = await env.DB.prepare("SELECT name FROM teams WHERE id = ?1").bind(team).first<{ name: string }>()
  return row?.name ?? ""
}

/* ------------------------------------------------------------ routing */

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, "") || "/"

    if (path === "/") return json({ ok: true, name: "Triple Labs Board sync", version: 2 })
    if (path === "/privacy" && request.method === "GET") return page(PRIVACY)
    if (path === "/support" && request.method === "GET") return page(SUPPORT)

    try {
      if (path === "/api/teams" && request.method === "POST") return createTeam(request, env)
      // invites come from a team's admins, or from the operator's key when recovering a team
      if (path === "/api/admin/invites" && request.method === "POST") {
        return invite(request, env, await authenticate(request, env))
      }

      const me = await authenticate(request, env)
      if (!me) return fail(401, "This code isn't valid any more. Ask an admin for a new one.")

      if (path === "/api/me" && request.method === "GET") {
        const row = await env.DB.prepare("SELECT v FROM settings WHERE team_id = ?1 AND k = 'anthropic_key_hint'").bind(me.team).first<{ v: string }>()
        const shared = row ? await sharedLlm(env, me.team) : null
        return json({
          member: { id: me.id, name: me.name, admin: me.admin },
          team: { id: me.team, name: await teamName(env, me.team) },
          teamKey: !!row,
          teamKeyHint: me.admin ? row?.v ?? "" : undefined,
          // which service the shared key is for (never the key): Claude, or an OpenAI-compatible model
          teamProvider: shared ? { type: shared.type, model: shared.model ?? "", host: shared.baseUrl ? new URL(shared.baseUrl).host : "" } : null,
          serverTime: new Date().toISOString(),
        })
      }
      if (path === "/api/me" && request.method === "DELETE") return deleteMe(env, me)
      if (path === "/api/team" && request.method === "GET") return json({ team: { id: me.team, name: await teamName(env, me.team) }, members: await listMembers(env, me.team) })

      if (path === "/api/sync/push" && request.method === "POST") return push(request, env, me)
      if (path === "/api/sync/pull" && request.method === "GET") return pull(url, env, me)

      if (path === "/api/agent/lock" && request.method === "POST") return lock(request, env, me, false)
      if (path === "/api/agent/unlock" && request.method === "POST") return lock(request, env, me, true)

      if (path.startsWith("/api/files/")) return files(request, env, me, path.slice("/api/files/".length).split("/"))

      if (path === "/api/claude/messages" && request.method === "POST") return claude(request, env, me)
      if (path === "/api/llm/chat/completions" && request.method === "POST") return llm(request, env, me)

      if (path.startsWith("/api/admin/")) {
        if (!me.admin) return fail(403, "Only an admin can do that.")
        if (path === "/api/admin/members" && request.method === "GET") return json({ members: await listMembers(env, me.team) })
        if (path.startsWith("/api/admin/members/")) {
          const id = decodeURIComponent(path.slice("/api/admin/members/".length))
          if (request.method === "DELETE") {
            if (id === me.id) return fail(400, "You can't remove yourself. Delete your account in Settings instead.")
            await env.DB.prepare("UPDATE members SET revoked_at = ?3 WHERE team_id = ?1 AND id = ?2 AND revoked_at IS NULL").bind(me.team, id, new Date().toISOString()).run()
            return json({ ok: true })
          }
          if (request.method === "PATCH") {
            const body = (await request.json().catch(() => null)) as { admin?: unknown } | null
            if (typeof body?.admin !== "boolean") return fail(400, "Send { admin: true } or { admin: false }.")
            if (id === me.id && !body.admin) {
              const admins = await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE team_id = ?1 AND admin = 1 AND revoked_at IS NULL").bind(me.team).first<{ n: number }>()
              if ((admins?.n ?? 0) <= 1) return fail(409, "A team needs at least one admin.")
            }
            await env.DB.prepare("UPDATE members SET admin = ?3 WHERE team_id = ?1 AND id = ?2").bind(me.team, id, body.admin ? 1 : 0).run()
            return json({ ok: true })
          }
        }
        if (path === "/api/admin/team" && request.method === "PATCH") {
          const body = (await request.json().catch(() => null)) as { name?: unknown } | null
          const name = cleanName(body?.name, 80)
          if (!name) return fail(400, "Send { name }.")
          await env.DB.prepare("UPDATE teams SET name = ?2 WHERE id = ?1").bind(me.team, name).run()
          return json({ ok: true })
        }
        if (path === "/api/admin/team" && request.method === "DELETE") {
          await deleteTeam(env, me.team)
          return json({ ok: true })
        }
        if (path === "/api/admin/anthropic-key" && request.method === "PUT") {
          const body = (await request.json().catch(() => null)) as { key?: unknown } | null
          const key = typeof body?.key === "string" ? body.key.trim() : ""
          if (!/^sk-ant-[\w-]{20,}$/.test(key)) return fail(400, "That doesn't look like an Anthropic API key.")
          await env.DB.batch([
            env.DB.prepare("INSERT INTO settings (team_id, k, v) VALUES (?1, 'anthropic_key', ?2) ON CONFLICT (team_id, k) DO UPDATE SET v = excluded.v").bind(
              me.team,
              await sealKey(env, key)
            ),
            env.DB.prepare("INSERT INTO settings (team_id, k, v) VALUES (?1, 'anthropic_key_hint', ?2) ON CONFLICT (team_id, k) DO UPDATE SET v = excluded.v").bind(
              me.team,
              key.slice(-4)
            ),
            env.DB.prepare("DELETE FROM settings WHERE team_id = ?1 AND k = 'llm'").bind(me.team),
          ])
          return json({ ok: true })
        }
        // an OpenAI-compatible service (OpenAI, OpenRouter, Groq, Mistral…) shared with the team
        if (path === "/api/admin/llm" && request.method === "PUT") {
          const body = (await request.json().catch(() => null)) as { baseUrl?: unknown; model?: unknown; key?: unknown } | null
          const baseUrl = checkBaseUrl(env, body?.baseUrl)
          if (!baseUrl) return fail(400, "A shared service needs an https address on the internet (a model running on one Mac can't be shared).")
          const model = typeof body?.model === "string" ? body.model.trim().slice(0, 200) : ""
          if (!model) return fail(400, "Say which model to use.")
          const key = typeof body?.key === "string" ? body.key.trim() : ""
          if (key.length > 1000) return fail(400, "That key is too long.")
          const llmSetting: SharedLlm = { type: "openai", baseUrl, model }
          await env.DB.batch([
            env.DB.prepare("INSERT INTO settings (team_id, k, v) VALUES (?1, 'anthropic_key', ?2) ON CONFLICT (team_id, k) DO UPDATE SET v = excluded.v").bind(
              me.team,
              await sealKey(env, key)
            ),
            env.DB.prepare("INSERT INTO settings (team_id, k, v) VALUES (?1, 'anthropic_key_hint', ?2) ON CONFLICT (team_id, k) DO UPDATE SET v = excluded.v").bind(
              me.team,
              key ? key.slice(-4) : "none"
            ),
            env.DB.prepare("INSERT INTO settings (team_id, k, v) VALUES (?1, 'llm', ?2) ON CONFLICT (team_id, k) DO UPDATE SET v = excluded.v").bind(me.team, JSON.stringify(llmSetting)),
          ])
          return json({ ok: true })
        }
        if (path === "/api/admin/anthropic-key" && request.method === "DELETE") {
          await env.DB.prepare("DELETE FROM settings WHERE team_id = ?1 AND k IN ('anthropic_key', 'anthropic_key_hint', 'llm')").bind(me.team).run()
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
