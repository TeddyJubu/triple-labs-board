/**
 * The rules of team sync, as plain functions (no network, no React), so they can be tested
 * on their own. The same file is built for the board page and for the Mac app's main process.
 *
 * Everything shared is a record: { kind, id, data }. The server keeps the latest version of each
 * record and a counter (`seq`) that goes up on every change. A client remembers what it last
 * knew of every record (the "base"). Comparing the base with what is on screen now gives the
 * changes to send; comparing the base, the screen and a record that arrived gives a three-way,
 * field-by-field merge. Two people editing different fields of one task never lose each other's work.
 */

import { sortProjects, type BoardData, type CredentialsLink, type Member, type Note, type Project, type Task } from "./pm-data"

export type Data = Record<string, unknown>

/** What the server holds for one record. */
export interface Rec {
  seq: number
  deleted: boolean
  data: Data
}

/** A record as the server sends it. */
export interface Remote extends Rec {
  kind: string
  id: string
}

/** What a client last knew of each record, keyed "kind:id". */
export type Base = Record<string, Rec>

export interface Op {
  kind: string
  id: string
  op: "create" | "patch" | "delete"
  data?: Data
}

export const keyOf = (kind: string, id: string) => `${kind}:${id}`
export const splitKey = (key: string) => {
  const at = key.indexOf(":")
  return { kind: key.slice(0, at), id: key.slice(at + 1) }
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a == null || b == null) return a == null && b == null // undefined and absent are the same
  if (typeof a !== typeof b || typeof a !== "object") return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  const x = a as Data
  const y = b as Data
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  for (const k of keys) if (!deepEqual(x[k], y[k])) return false
  return true
}

/** JSON-clean copy: drops undefined fields, as the server will. */
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/* ------------------------------------------------------------ order: a rank on every task */

/** Indexes of one longest strictly increasing run of `values` (undefined entries are skipped). */
function longestIncreasing(values: (number | undefined)[]): Set<number> {
  const tails: number[] = [] // index of the smallest tail for each length
  const previous: number[] = new Array(values.length).fill(-1)
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (v === undefined) continue
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((values[tails[mid]] as number) < v) lo = mid + 1
      else hi = mid
    }
    if (lo > 0) previous[i] = tails[lo - 1]
    tails[lo] = i
  }
  const keep = new Set<number>()
  for (let at = tails.length ? tails[tails.length - 1] : -1; at >= 0; at = previous[at]) keep.add(at)
  return keep
}

/**
 * A rank for every task, so everyone sorts the board the same way. Tasks that are already in
 * order keep the rank the server has; moved or new tasks get a rank between their neighbours.
 * Moving one ticket therefore changes one record, not the whole column.
 */
export function assignRanks(tasks: { id: string }[], known: (id: string) => number | undefined): Map<string, number> {
  const existing = tasks.map((t) => known(t.id))
  const keep = longestIncreasing(existing)
  const ranks = new Map<string, number>()
  let renumber = false
  let i = 0
  while (i < tasks.length) {
    if (keep.has(i)) {
      ranks.set(tasks[i].id, existing[i] as number)
      i++
      continue
    }
    let end = i
    while (end < tasks.length && !keep.has(end)) end++
    const low = i > 0 ? (ranks.get(tasks[i - 1].id) as number) : undefined
    const high = end < tasks.length ? (existing[end] as number) : undefined
    const count = end - i
    for (let j = 0; j < count; j++) {
      let rank: number
      if (low === undefined && high === undefined) rank = 1000 * (j + 1)
      else if (low === undefined) rank = (high as number) - 1000 * (count - j)
      else if (high === undefined) rank = low + 1000 * (j + 1)
      else rank = low + ((high - low) * (j + 1)) / (count + 1)
      ranks.set(tasks[i + j].id, rank)
    }
    if (low !== undefined && high !== undefined && (high - low) / (count + 1) < 1e-6) renumber = true
    i = end
  }
  if (renumber) tasks.forEach((t, n) => ranks.set(t.id, 1000 * (n + 1)))
  return ranks
}

export const baseRank = (base: Base) => (id: string) => {
  const rec = base[keyOf("task", id)]
  const rank = rec && !rec.deleted ? rec.data.rank : undefined
  return typeof rank === "number" ? rank : undefined
}

/* ------------------------------------------------------------ the board as records */

export function boardToRecords(board: BoardData, ranks: Map<string, number>, hidden?: Set<string>): Map<string, Data> {
  const out = new Map<string, Data>()
  for (const project of board.projects ?? []) out.set(keyOf("project", project.id), clean({ ...project }))
  for (const person of board.people ?? []) out.set(keyOf("person", person.id), clean({ ...person }))
  for (const task of board.tasks) if (!hidden?.has(task.id)) out.set(keyOf("task", task.id), clean({ ...task, rank: ranks.get(task.id) }))
  for (const note of board.notes) out.set(keyOf("note", note.id), clean({ ...note }))
  for (const [projectId, link] of Object.entries(board.credentials)) out.set(keyOf("credential", projectId), clean({ ...link }))
  return out
}

/** The fields that changed, as a merge patch: new values replace old ones, null removes a field. */
export function fieldPatch(before: Data, after: Data): Data {
  const patch: Data = {}
  for (const key of Object.keys(after)) if (!deepEqual(before[key], after[key])) patch[key] = after[key]
  for (const key of Object.keys(before)) if (!(key in after) || after[key] === undefined) if (before[key] != null) patch[key] = null
  return patch
}

/** What to tell the server so that it matches `local`. */
export function diffOps(base: Base, local: Map<string, Data>, kinds?: Set<string>): Op[] {
  const ops: Op[] = []
  for (const [key, data] of local) {
    const known = base[key]
    const { kind, id } = splitKey(key)
    if (!known || known.deleted) ops.push({ kind, id, op: "create", data })
    else {
      const patch = fieldPatch(known.data, data)
      if (Object.keys(patch).length) ops.push({ kind, id, op: "patch", data: patch })
    }
  }
  for (const [key, known] of Object.entries(base)) {
    if (known.deleted || local.has(key)) continue
    const { kind, id } = splitKey(key)
    if (!kinds || kinds.has(kind)) ops.push({ kind, id, op: "delete" })
  }
  return ops
}

/** The base as it will be once the server has taken `ops` (before the server's own answer arrives). */
export function applyOpsToBase(base: Base, ops: Op[]): Base {
  const next: Base = { ...base }
  for (const op of ops) {
    const key = keyOf(op.kind, op.id)
    const known = next[key]
    if (op.op === "delete") next[key] = { seq: known?.seq ?? 0, deleted: true, data: {} }
    else if (op.op === "create") next[key] = { seq: known?.seq ?? 0, deleted: false, data: clean(op.data ?? {}) }
    else if (known && !known.deleted) {
      const data: Data = { ...known.data }
      for (const [field, value] of Object.entries(op.data ?? {})) {
        if (value === null) delete data[field]
        else data[field] = value
      }
      next[key] = { ...known, data }
    }
  }
  return next
}

/** People in the order everyone sees them: by name. */
export const sortPeople = (people: Member[]) =>
  [...people].sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

/* ------------------------------------------------------------ merging what arrived */

/**
 * One record arrives. `local` is what is on screen now, `before` what we last knew of the record.
 * A field you haven't touched takes the new value; a field you have touched keeps yours (it goes
 * to the server next). Returns undefined when the record should not exist here.
 */
export function mergeRecord(local: Data | undefined, before: Rec | undefined, remote: Rec): Data | undefined {
  if (remote.deleted) return undefined
  if (!local) {
    // we removed it ourselves and the removal hasn't reached the server yet: it stays removed
    if (before && !before.deleted) return undefined
    return remote.data
  }
  if (!before || before.deleted) return remote.data
  const merged: Data = {}
  for (const field of new Set([...Object.keys(local), ...Object.keys(remote.data), ...Object.keys(before.data)])) {
    const value = deepEqual(local[field], before.data[field]) ? remote.data[field] : local[field]
    if (value !== undefined) merged[field] = value
  }
  return merged
}

const byRankThenId = (rank: Map<string, number>) => (a: { id: string }, b: { id: string }) => {
  const d = (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
  return d !== 0 ? d : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

const withoutRank = (data: Data) => {
  const { rank: _rank, ...rest } = data
  return rest
}

/**
 * Applies records that arrived to a board. `before` is the base from before they arrived.
 * Returns the same object when nothing changes, and reuses every task and note that didn't.
 */
export function mergeRemote(board: BoardData, changes: Remote[], before: Base): BoardData {
  if (!changes.length) return board
  const ranks = assignRanks(board.tasks, baseRank(before))
  const tasks = new Map<string, Task>(board.tasks.map((t) => [t.id, t]))
  const notes = new Map<string, Note>(board.notes.map((n) => [n.id, n]))
  const credentials: Record<string, CredentialsLink> = { ...board.credentials }
  const projects = new Map<string, Project>((board.projects ?? []).map((p) => [p.id, p]))
  let projectsChanged = false
  const people = new Map<string, Member>((board.people ?? []).map((p) => [p.id, p]))
  let peopleChanged = false
  let changed = false

  for (const change of changes) {
    const known = before[keyOf(change.kind, change.id)]
    if (change.kind === "task") {
      const current = tasks.get(change.id)
      const local = current ? clean({ ...current, rank: ranks.get(change.id) }) : undefined
      const merged = mergeRecord(local, known, change)
      if (!merged) {
        if (current) {
          tasks.delete(change.id)
          ranks.delete(change.id)
          changed = true
        }
        continue
      }
      if (typeof merged.rank === "number") ranks.set(change.id, merged.rank)
      const next = withoutRank(merged)
      if (!current || !deepEqual(next, current)) {
        tasks.set(change.id, next as unknown as Task)
        changed = true
      }
    } else if (change.kind === "note") {
      const current = notes.get(change.id)
      const merged = mergeRecord(current ? clean({ ...current }) : undefined, known, change)
      if (!merged) {
        if (current) {
          notes.delete(change.id)
          changed = true
        }
        continue
      }
      if (!current || !deepEqual(merged, current)) {
        notes.set(change.id, merged as unknown as Note)
        changed = true
      }
    } else if (change.kind === "project") {
      const current = projects.get(change.id)
      const merged = mergeRecord(current ? clean({ ...current }) : undefined, known, change)
      if (!merged) {
        if (current) {
          projects.delete(change.id)
          changed = projectsChanged = true
        }
        continue
      }
      if (!current || !deepEqual(merged, current)) {
        projects.set(change.id, merged as unknown as Project)
        changed = projectsChanged = true
      }
    } else if (change.kind === "person") {
      const current = people.get(change.id)
      const merged = mergeRecord(current ? clean({ ...current }) : undefined, known, change)
      if (!merged) {
        if (current) {
          people.delete(change.id)
          changed = peopleChanged = true
        }
        continue
      }
      if (!current || !deepEqual(merged, current)) {
        people.set(change.id, merged as unknown as Member)
        changed = peopleChanged = true
      }
    } else if (change.kind === "credential") {
      const current = credentials[change.id]
      const merged = mergeRecord(current ? clean({ ...current }) : undefined, known, change)
      if (!merged) {
        if (current) {
          delete credentials[change.id]
          changed = true
        }
        continue
      }
      if (!current || !deepEqual(merged, current)) {
        credentials[change.id] = merged as unknown as CredentialsLink
        changed = true
      }
    }
  }
  if (!changed) return board

  // keep the order everyone agrees on; tasks that didn't move stay where they were
  const ordered = [...tasks.values()].sort(byRankThenId(ranks))
  const sameOrder = ordered.length === board.tasks.length && ordered.every((t, i) => t === board.tasks[i])
  const noteList = [...notes.values()]
  const sortedNotes = noteList.every((n, i) => i === 0 || noteList[i - 1].createdAt <= n.createdAt)
    ? noteList
    : noteList
        .map((n, i) => ({ n, i }))
        .sort((a, b) => (a.n.createdAt < b.n.createdAt ? -1 : a.n.createdAt > b.n.createdAt ? 1 : a.i - b.i))
        .map((x) => x.n)
  return {
    ...board,
    projects: projectsChanged ? sortProjects([...projects.values()]) : board.projects,
    people: peopleChanged ? sortPeople([...people.values()]) : board.people,
    tasks: sameOrder ? board.tasks : ordered,
    notes: sortedNotes,
    credentials,
  }
}

/** A board built entirely from the server's records (joining a team that already has data). */
export function boardFromRemote(records: Remote[], like: BoardData): BoardData {
  const empty: BoardData = { ...like, projects: [], people: [], tasks: [], notes: [], credentials: {} }
  return mergeRemote(
    empty,
    records.filter((r) => !r.deleted),
    {}
  )
}

/** The base after `changes` have arrived. */
export function updateBase(base: Base, changes: Remote[]): Base {
  const next: Base = { ...base }
  for (const c of changes) next[keyOf(c.kind, c.id)] = { seq: c.seq, deleted: c.deleted, data: c.data }
  return next
}

/** Drops records that are exactly what we already know. */
export const novel = (base: Base, changes: Remote[]) =>
  changes.filter((c) => {
    const known = base[keyOf(c.kind, c.id)]
    return !known || known.seq !== c.seq || known.deleted !== c.deleted || !deepEqual(known.data, c.data)
  })
