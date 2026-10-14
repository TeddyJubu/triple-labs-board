"use client"

import * as React from "react"

import { bridge, isMac, type Command, type View } from "./bridge"
import { CredentialsDialog } from "./credentials"
import { ListView } from "./list-view"
import { NotesView, TaskNotes, useMe } from "./notes"
import { TaskBoard } from "./task-board"
import {
  columns,
  daysUntil,
  priorities,
  sampleData,
  sampleProjects,
  taskTypes,
  team,
  toBoardData,
  type BoardData,
  type CredentialsLink,
  type Member,
  type Note,
  type Project,
  type Task,
  type TaskStatus,
} from "./pm-data"
import { Avatar, Dot, Kbd, KeyIcon, ORANGE, fieldClass } from "./ui"

/**
 * StudioBoard: the Triple Labs project management app.
 *
 * A sidebar of client projects and people, a header with this week's numbers,
 * search and filters, the paper-ticket kanban, and a panel for creating and
 * editing tasks.
 *
 * In the Mac app, tasks are saved to a file through `bridge` (electron/preload.cjs),
 * the menus send commands (new task, find, undo, show project…), and the window's
 * title bar is the top of the sidebar and header. In a browser it falls back to
 * localStorage, which is handy while developing.
 */

export interface StudioBoardProps {
  projects?: Project[]
  members?: Member[]
  /** Tasks to start from when nothing is saved yet. */
  initialTasks?: Task[]
  className?: string
}

type Editing = { mode: "new"; task: Task } | { mode: "edit"; task: Task }

/** The standard Mac sidebar toggle. */
function SidebarButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={`${label}  ⌃⌘S`}
      className="flex size-8 shrink-0 items-center justify-center rounded-md text-[#6B6F66] hover:bg-[#242723]/[0.07] hover:text-[#242723] focus-visible:outline-2 focus-visible:outline-[#EE8B46] [-webkit-app-region:no-drag]"
    >
      <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.5" />
        <path d="M7.75 3.75v12.5" />
      </svg>
    </button>
  )
}

/** True when the window is wide enough for the sidebar. */
function useWide() {
  const query = "(min-width: 1024px)"
  const [wide, setWide] = React.useState(() => window.matchMedia(query).matches)
  React.useEffect(() => {
    const list = window.matchMedia(query)
    const change = () => setWide(list.matches)
    list.addEventListener("change", change)
    return () => list.removeEventListener("change", change)
  }, [])
  return wide
}

/** Text fields keep their own undo, Find, and Delete behaviour. */
const isEditable = (element: Element | null) =>
  !!element && (element.matches("input, textarea, select") || (element as HTMLElement).isContentEditable)

export function StudioBoard({
  projects = sampleProjects,
  members = team,
  initialTasks,
  className,
}: StudioBoardProps) {
  const [data, setData] = React.useState<BoardData>({ version: 2, tasks: [], notes: [], credentials: {} })
  const tasks = data.tasks
  const [ready, setReady] = React.useState(false)
  const [view, setView] = React.useState<View>("board")
  const [me, setMe] = useMe(members)
  const [linking, setLinking] = React.useState<Project | null>(null)
  const [message, setMessage] = React.useState("")
  const composerRef = React.useRef<HTMLTextAreaElement>(null)
  const [sidebarHidden, setSidebarHidden] = React.useState(false)
  const wide = useWide()
  const showSidebar = wide && !sidebarHidden
  const searchRef = React.useRef<HTMLInputElement>(null)
  // board history for ⌘Z and ⇧⌘Z
  const past = React.useRef<BoardData[]>([])
  const future = React.useRef<BoardData[]>([])
  const [projectId, setProjectId] = React.useState<string>("all")
  const [memberId, setMemberId] = React.useState<string>("all")
  const [query, setQuery] = React.useState("")
  const [editing, setEditing] = React.useState<Editing | null>(null)
  // open the saved board; the first launch starts from the sample tasks
  React.useEffect(() => {
    let cancelled = false
    bridge
      .load()
      .then((saved) => {
        if (cancelled) return
        const start = sampleData()
        setData(toBoardData(saved) ?? (initialTasks ? { ...start, tasks: initialTasks } : start))
      })
      .catch(() => !cancelled && setData(sampleData()))
      .finally(() => !cancelled && setReady(true))
    return () => {
      cancelled = true
    }
  }, [initialTasks])

  // every change is written to disk straight away; there is no Save command
  React.useEffect(() => {
    if (ready) void bridge.save(data)
  }, [data, ready])

  // the Dock icon shows how many open tasks are overdue
  const overdue = tasks.filter((t) => t.status !== "done" && t.due && daysUntil(t.due) < 0).length
  React.useEffect(() => bridge.setOverdue(overdue), [overdue])


  /** Every change to the board goes through here, so ⌘Z can step back through it. */
  const change = (next: (current: BoardData) => BoardData) => {
    setData((current) => {
      const result = next(current)
      if (result !== current) {
        past.current = [...past.current.slice(-99), current]
        future.current = []
      }
      return result
    })
  }
  const update = (next: Task[] | ((all: Task[]) => Task[])) =>
    change((d) => {
      const tasks = typeof next === "function" ? next(d.tasks) : next
      return tasks === d.tasks ? d : { ...d, tasks }
    })

  const addNote = (projectId: string, body: string, task?: Task) => {
    if (!me || !projectId) return
    const note: Note = {
      id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      projectId,
      authorId: me,
      body,
      createdAt: new Date().toISOString(),
      ...(task ? { taskId: task.id, taskKey: task.key, taskTitle: task.title } : {}),
    }
    change((d) => ({ ...d, notes: [...d.notes, note] }))
  }
  const deleteNote = (id: string) => change((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id) }))

  const setCredentials = (id: string, link: CredentialsLink | null) =>
    change((d) => {
      const credentials = { ...d.credentials }
      if (link) credentials[id] = link
      else delete credentials[id]
      return { ...d, credentials }
    })

  const openCredentials = async (p: Project | undefined) => {
    if (!p) return
    const link = data.credentials[p.id]
    if (!link) return setLinking(p)
    const result = await bridge.openCredentials(link)
    if (!result.ok) setMessage(result.error ?? "Couldn't open the note in Apple Notes.")
  }

  const undo = () => {
    const previous = past.current.pop()
    if (!previous) return
    setData((current) => {
      future.current.push(current)
      return previous
    })
  }
  const redo = () => {
    const next = future.current.pop()
    if (!next) return
    setData((current) => {
      past.current.push(current)
      return next
    })
  }

  const project = projects.find((p) => p.id === projectId)
  // the menu can only open credentials for a chosen project
  React.useEffect(() => bridge.setProjects(projects.map((p) => ({ id: p.id, name: p.name }))), [projects])
  React.useEffect(() => bridge.setCurrentProject?.(project ? project.id : null), [project])

  const commandRef = React.useRef<(command: Command) => void>(() => {})
  commandRef.current = (command) => {
    const typing = isEditable(document.activeElement)
    switch (command.type) {
      case "new-task":
        if (!editing) setEditing({ mode: "new", task: newTask() })
        break
      case "find":
        if (editing) break
        if (!showSidebar) setSidebarHidden(false)
        searchRef.current?.focus()
        searchRef.current?.select()
        break
      case "undo":
        if (typing) document.execCommand("undo")
        else if (!editing && !linking) undo()
        break
      case "redo":
        if (typing) document.execCommand("redo")
        else if (!editing && !linking) redo()
        break
      case "reset":
        setEditing(null)
        change(() => ({ ...sampleData(), credentials: data.credentials }))
        break
      case "view":
        setView(command.view)
        break
      case "new-note":
        if (editing) break
        setView("notes")
        requestAnimationFrame(() => composerRef.current?.focus())
        break
      case "credentials":
        if (!editing) void openCredentials(project)
        break
      case "link-credentials":
        if (!editing && project) setLinking(project)
        break
      case "toggle-sidebar":
        setSidebarHidden((hidden) => !hidden)
        break
      case "project":
        setProjectId(command.id)
        break
    }
  }
  React.useEffect(() => bridge.onCommand((command) => commandRef.current(command)), [])

  // ⌘⌫ deletes the focused ticket (⌘Z brings it back)
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || (event.key !== "Backspace" && event.key !== "Delete")) return
      const ticket = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-ticket-id]")
      if (!ticket || isEditable(document.activeElement)) return
      event.preventDefault()
      const id = ticket.dataset.ticketId
      update((all) => all.filter((t) => t.id !== id))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const inScope = tasks.filter(
    (t) =>
      (projectId === "all" || t.projectId === projectId) &&
      (memberId === "all" || (memberId === "none" ? !t.assigneeId : t.assigneeId === memberId))
  )
  const words = query.trim().toLowerCase()
  const visible = words
    ? inScope.filter((t) => `${t.key} ${t.title} ${t.description}`.toLowerCase().includes(words))
    : inScope

  // notes follow the same project and search filters; the people filter picks the writer
  const visibleNotes = data.notes.filter(
    (n) =>
      (projectId === "all" || n.projectId === projectId) &&
      (memberId === "all" || memberId === "none" || n.authorId === memberId) &&
      (!words || `${n.body} ${n.taskKey ?? ""} ${n.taskTitle ?? ""}`.toLowerCase().includes(words))
  )
  const noteCounts: Record<string, number> = {}
  for (const n of data.notes) if (n.taskId) noteCounts[n.taskId] = (noteCounts[n.taskId] ?? 0) + 1

  const open = inScope.filter((t) => t.status !== "done")
  const stats = [
    { label: "Open", value: open.length },
    { label: "In review", value: inScope.filter((t) => t.status === "review").length },
    { label: "Due in 7 days", value: open.filter((t) => t.due && daysUntil(t.due) >= 0 && daysUntil(t.due) <= 6).length },
    { label: "Overdue", value: open.filter((t) => t.due && daysUntil(t.due) < 0).length, alert: true },
  ]

  const move = (taskId: string, status: TaskStatus, beforeId: string | null) => {
    update((all) => {
      const task = all.find((t) => t.id === taskId)
      if (!task) return all
      const rest = all.filter((t) => t.id !== taskId)
      let at = beforeId ? rest.findIndex((t) => t.id === beforeId) : -1
      if (at < 0) {
        // last in its column: straight after the last task already there
        const last = rest.map((t) => t.status).lastIndexOf(status)
        at = last >= 0 ? last + 1 : rest.length
      }
      return [...rest.slice(0, at), { ...task, status }, ...rest.slice(at)]
    })
  }

  const newTask = (): Task => {
    const p = project ?? projects[0]
    const numbers = tasks
      .filter((t) => t.projectId === p.id)
      .map((t) => Number(t.key.split("-")[1]) || 0)
    return {
      id: `t${Date.now().toString(36)}`,
      key: `${p.key}-${Math.max(0, ...numbers) + 1}`,
      title: "",
      description: "",
      projectId: p.id,
      type: "feature",
      priority: "normal",
      status: "todo",
      assigneeId: memberId !== "all" && memberId !== "none" ? memberId : undefined,
    }
  }

  const save = (task: Task) => {
    if (editing?.mode === "new") update((all) => [task, ...all])
    else
      update((all) => {
        const before = all.find((t) => t.id === task.id)
        if (!before || before.status === task.status) return all.map((t) => (t.id === task.id ? task : t))
        // a new status sends it to the bottom of that column, as if it had been dropped there
        const rest = all.filter((t) => t.id !== task.id)
        const last = rest.map((t) => t.status).lastIndexOf(task.status)
        const at = last >= 0 ? last + 1 : rest.length
        return [...rest.slice(0, at), task, ...rest.slice(at)]
      })
    setEditing(null)
  }

  const openCount = (filter: (t: Task) => boolean) => tasks.filter((t) => t.status !== "done" && filter(t)).length

  const projectButtons = [{ id: "all", name: "All projects", color: "#242723" }, ...projects]

  return (
    <div
      className={[
        // the window is see-through so the sidebar can show the desktop's frosted material
        "flex h-dvh min-h-0 text-[#242723] select-none [color-scheme:light]",
        isMac ? "bg-transparent" : "bg-[#EFEDE4]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ fontFamily: 'var(--font-ui, "Manrope"), ui-sans-serif, system-ui, sans-serif' }}
    >
      {/* sidebar: its top strip is the window's title bar, with the traffic lights in it */}
      <aside
        aria-hidden={!showSidebar}
        className={[
          "flex w-64 shrink-0 flex-col overflow-hidden border-r border-[#242723]/10 bg-[#F1EFE7]/55 transition-[margin] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
          showSidebar ? "" : "invisible -ml-64",
        ].join(" ")}
      >
        <div className="flex h-[52px] shrink-0 items-center justify-end px-3 [-webkit-app-region:drag]">
          <SidebarButton onClick={() => setSidebarHidden(true)} label="Hide sidebar" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-5">
        <div className="flex items-center gap-2 px-2">
          <span aria-hidden="true" className="flex gap-0.5">
            <span className="size-2.5 rounded-full bg-[#242723]" />
            <span className="size-2.5 rounded-full bg-[#EE8B46]" />
            <span className="size-2.5 rounded-full bg-[#9DB09A]" />
          </span>
          <span className="text-[15px] font-extrabold tracking-tight">Triple Labs</span>
        </div>
        <p className="mt-1 px-2 font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">Studio board</p>

        <nav aria-label="Projects" className="mt-7">
          <h2 className="px-2 font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">Projects</h2>
          <ul className="mt-2 flex flex-col gap-0.5">
            {projectButtons.map((p) => {
              const active = projectId === p.id
              const count = openCount((t) => p.id === "all" || t.projectId === p.id)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setProjectId(p.id)}
                    className={[
                      "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                      "focus-visible:outline-2 focus-visible:outline-[#EE8B46]",
                      active ? "bg-[#242723]/[0.07] font-semibold" : "hover:bg-[#242723]/[0.04]",
                    ].join(" ")}
                  >
                    <Dot color={p.color} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="font-mono text-xs text-[#6B6F66]">{count}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        <nav aria-label="People" className="mt-7">
          <h2 className="px-2 font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">People</h2>
          <ul className="mt-2 flex flex-col gap-0.5">
            {members.map((m) => {
              const active = memberId === m.id
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMemberId(active ? "all" : m.id)}
                    className={[
                      "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors",
                      "focus-visible:outline-2 focus-visible:outline-[#EE8B46]",
                      active ? "bg-[#242723]/[0.07]" : "hover:bg-[#242723]/[0.04]",
                    ].join(" ")}
                  >
                    <Avatar member={m} size={26} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{m.name}</span>
                      <span className="block truncate text-xs text-[#6B6F66]">{m.role}</span>
                    </span>
                    <span className="font-mono text-xs text-[#6B6F66]">{openCount((t) => t.assigneeId === m.id)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="mt-auto px-2 pt-6 text-xs leading-relaxed text-[#6B6F66]">
          <p>Drag tickets between columns. Click one to edit it.</p>
          <p className="mt-1">
            <Kbd>⌘N</Kbd> new task · <Kbd>⇧⌘N</Kbd> new note · <Kbd>⌘F</Kbd> find · <Kbd>⌘⌫</Kbd> delete · <Kbd>⌘Z</Kbd> undo
          </p>
        </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col bg-[#F5F4EE]">
        {/* the header doubles as the title bar: drag it to move the window */}
        <header
          className={[
            "px-5 pt-4 pb-3 [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag] [&_input]:[-webkit-app-region:no-drag] [&_label]:[-webkit-app-region:no-drag]",
            showSidebar ? "" : isMac ? "pl-[88px]" : "",
          ].join(" ")}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            {!showSidebar ? (
              <SidebarButton onClick={() => setSidebarHidden(false)} label="Show sidebar" />
            ) : null}
            <div className="min-w-0 flex-1">
              {!showSidebar ? (
                <p className="font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">Triple Labs · Studio board</p>
              ) : null}
              <h1 className="truncate text-xl font-extrabold tracking-tight lg:text-2xl">
                {project ? project.name : "All projects"}
              </h1>
              <p className="truncate text-sm text-[#6B6F66]">
                {project ? `Client: ${project.client}` : `${projects.length} projects · ${members.length} people`}
              </p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              {project ? (
                <button
                  type="button"
                  onClick={() => void openCredentials(project)}
                  title={data.credentials[project.id] ? `Open "${data.credentials[project.id].noteTitle}" in Apple Notes  ⇧⌘K` : "Link this project's credentials note"}
                  className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-[#242723]/15 bg-white/70 px-3 text-sm font-semibold hover:bg-white focus-visible:outline-2 focus-visible:outline-[#EE8B46]"
                >
                  <KeyIcon />
                  Credentials
                </button>
              ) : null}
              <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <span className="sr-only">Search</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#6B6F66]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={view === "notes" ? "Search notes  ⌘F" : "Search tasks  ⌘F"}
                  className="h-10 w-full rounded-xl border border-[#242723]/15 bg-white/70 pr-3 pl-9 text-sm outline-none placeholder:text-[#8A8D84] focus:border-[#EE8B46] focus:ring-2 focus:ring-[#EE8B46]/30"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  if (view === "notes") composerRef.current?.focus()
                  else setEditing({ mode: "new", task: newTask() })
                }}
                className="h-10 shrink-0 rounded-2xl bg-[#EE8B46] px-4 text-sm font-bold shadow-[0_8px_20px_rgba(81,59,34,0.12)] transition-transform hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#242723] active:translate-y-0"
              >
                {view === "notes" ? "New note" : "New task"}
              </button>
            </div>
          </div>

          {/* this week's numbers */}
          <dl className="mt-4 grid grid-cols-4 gap-2 sm:flex sm:gap-6">
            {stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <dt className="truncate font-mono text-[10px] tracking-wide text-[#6B6F66] uppercase sm:text-[11px]">
                  {s.label}
                </dt>
                <dd
                  className="text-xl font-extrabold tabular-nums sm:text-2xl"
                  style={{ color: s.alert && s.value > 0 ? "#B23A26" : undefined }}
                >
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>

          {/* view switcher, then filters: projects when the sidebar is hidden, people always */}
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1">
            <div role="tablist" aria-label="View" className="flex h-8 shrink-0 items-center gap-0.5 rounded-xl bg-[#242723]/[0.06] p-0.5">
              {(
                [
                  ["board", "Board", "⌥⌘1"],
                  ["list", "List", "⌥⌘2"],
                  ["notes", "Notes", "⌥⌘3"],
                ] as const
              ).map(([id, label, keys]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  title={`${label}  ${keys}`}
                  onClick={() => setView(id)}
                  className={[
                    "flex h-7 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold",
                    view === id ? "bg-white shadow-[0_1px_2px_rgba(36,39,35,0.14)]" : "text-[#6B6F66] hover:text-[#242723]",
                  ].join(" ")}
                >
                  {label}
                  {id === "notes" && visibleNotes.length ? (
                    <span className="font-mono text-[10px] font-normal text-[#6B6F66]">{visibleNotes.length}</span>
                  ) : null}
                </button>
              ))}
            </div>
            <span aria-hidden="true" className="w-px shrink-0 bg-[#242723]/15" />
            <div className={showSidebar ? "hidden" : "flex gap-2"}>
              {projectButtons.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={projectId === p.id}
                  onClick={() => setProjectId(p.id)}
                  className={[
                    "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap",
                    projectId === p.id ? "border-[#242723] bg-[#242723] text-[#F5F4EE]" : "border-[#242723]/15 bg-white/60",
                  ].join(" ")}
                >
                  <Dot color={p.id === "all" ? (projectId === "all" ? "#F5F4EE" : "#242723") : p.color} />
                  {p.name}
                </button>
              ))}
              <span aria-hidden="true" className="w-px shrink-0 bg-[#242723]/15" />
            </div>
            {[{ id: "all", name: "Everyone" }, ...members, ...(view === "notes" ? [] : [{ id: "none", name: "Unassigned" }])].map((m) => {
              const member = members.find((x) => x.id === m.id)
              const active = memberId === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMemberId(m.id)}
                  className={[
                    "flex h-8 shrink-0 items-center gap-1.5 rounded-full border pr-3 text-xs font-semibold whitespace-nowrap",
                    m.id === "all" ? "pl-3" : "pl-1",
                    active ? "border-[#242723] bg-[#242723] text-[#F5F4EE]" : "border-[#242723]/15 bg-white/60",
                  ].join(" ")}
                >
                  {m.id !== "all" ? <Avatar member={member} size={22} /> : null}
                  {m.name}
                </button>
              )
            })}
          </div>
        </header>

        {view === "board" ? (
          <TaskBoard
            className="min-h-0 flex-1"
            tasks={visible}
            columns={columns}
            projects={projects}
            members={members}
            onMove={move}
            onOpen={(task) => setEditing({ mode: "edit", task })}
            emptyLabel={words ? "No matches" : "Nothing here"}
          />
        ) : view === "list" ? (
          <ListView
            tasks={visible}
            projects={projects}
            members={members}
            noteCounts={noteCounts}
            onOpen={(task) => setEditing({ mode: "edit", task })}
            emptyLabel={words ? "No tasks match your search" : "No tasks here yet"}
          />
        ) : (
          <NotesView
            notes={visibleNotes}
            tasks={tasks}
            projects={projects}
            members={members}
            projectId={projectId}
            me={me}
            onMe={setMe}
            onAdd={(id, body) => addNote(id, body)}
            onDelete={deleteNote}
            onOpenTicket={(task) => setEditing({ mode: "edit", task })}
            credentials={project ? data.credentials[project.id] : undefined}
            onOpenCredentials={() => void openCredentials(project)}
            onEditCredentials={() => project && setLinking(project)}
            composerRef={composerRef}
            emptyLabel={words ? "No notes match your search" : "No notes yet. Anything worth remembering goes here."}
          />
        )}
      </main>

      {editing ? (
        <TaskPanel
          key={editing.task.id}
          editing={editing}
          projects={projects}
          members={members}
          existing={tasks}
          notes={data.notes.filter((n) => n.taskId === editing.task.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))}
          me={me}
          onMe={setMe}
          onAddNote={(body) => addNote(editing.task.projectId, body, tasks.find((t) => t.id === editing.task.id) ?? editing.task)}
          onDeleteNote={deleteNote}
          onSave={save}
          onDelete={(id) => {
            update((all) => all.filter((t) => t.id !== id))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {linking ? (
        <CredentialsDialog
          project={linking}
          credentials={data.credentials[linking.id]}
          onTest={(link) => bridge.openCredentials(link)}
          onSave={(link) => {
            setCredentials(linking.id, link)
            setLinking(null)
          }}
          onClose={() => setLinking(null)}
        />
      ) : null}

      {message ? (
        <div role="alert" className="fixed bottom-5 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#242723] px-4 py-3 text-sm text-[#F5F4EE] shadow-[0_12px_30px_rgba(36,39,35,0.3)]">
          <span className="min-w-0 flex-1">{message}</span>
          <button type="button" onClick={() => setMessage("")} className="shrink-0 font-bold text-[#EE8B46]">
            OK
          </button>
        </div>
      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- task panel */

interface TaskPanelProps {
  editing: Editing
  projects: Project[]
  members: Member[]
  existing: Task[]
  notes: Note[]
  me: string
  onMe: (id: string) => void
  onAddNote: (body: string) => void
  onDeleteNote: (id: string) => void
  onSave: (task: Task) => void
  onDelete: (id: string) => void
  onClose: () => void
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">{label}</span>
      {children}
    </label>
  )
}

function TaskPanel({
  editing,
  projects,
  members,
  existing,
  notes,
  me,
  onMe,
  onAddNote,
  onDeleteNote,
  onSave,
  onDelete,
  onClose,
}: TaskPanelProps) {
  const [draft, setDraft] = React.useState<Task>(editing.task)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const titleRef = React.useRef<HTMLInputElement>(null)
  const set = <K extends keyof Task>(key: K, value: Task[K]) => setDraft((d) => ({ ...d, [key]: value }))

  const closeRef = React.useRef(onClose)
  closeRef.current = onClose

  React.useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    titleRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current()
      if (e.key === "Tab" && panelRef.current) {
        // keep the keyboard inside the panel while it is open
        const items = panelRef.current.querySelectorAll<HTMLElement>("input, select, textarea, button")
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      returnTo?.focus?.()
    }
  }, [])

  // a task moved to another project takes that project's next number
  const changeProject = (projectId: string) => {
    const p = projects.find((x) => x.id === projectId)
    if (!p) return
    const original = editing.task
    const key =
      projectId === original.projectId && editing.mode === "edit"
        ? original.key
        : `${p.key}-${
            Math.max(
              0,
              ...existing.filter((t) => t.projectId === projectId).map((t) => Number(t.key.split("-")[1]) || 0)
            ) + 1
          }`
    setDraft((d) => ({ ...d, projectId, key }))
  }

  const canSave = draft.title.trim().length > 0

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-[#242723]/25 backdrop-blur-[2px]" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-panel-title"
        className="relative flex h-full w-full flex-col bg-[#F5F4EE] shadow-[-20px_0_40px_rgba(36,39,35,0.12)] sm:max-w-md sm:rounded-l-3xl"
      >
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) onSave({ ...draft, title: draft.title.trim(), description: draft.description.trim() })
          }}
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#242723]/10 px-5 py-4">
            <div className="min-w-0">
              <p className="font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase">{draft.key}</p>
              <h2 id="task-panel-title" className="text-lg font-extrabold tracking-tight">
                {editing.mode === "new" ? "New task" : "Edit task"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex size-9 items-center justify-center rounded-full hover:bg-[#242723]/[0.06] focus-visible:outline-2 focus-visible:outline-[#EE8B46]"
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
            <Field label="Title">
              <input
                ref={titleRef}
                value={draft.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="What needs doing?"
                className={fieldClass}
              />
            </Field>
            <Field label="Description">
              <textarea
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                rows={4}
                placeholder="Context, acceptance criteria, links"
                className={`${fieldClass} h-auto resize-y py-2.5 leading-relaxed`}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project">
                <select value={draft.projectId} onChange={(e) => changeProject(e.target.value)} className={fieldClass}>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Status">
                <select value={draft.status} onChange={(e) => set("status", e.target.value as TaskStatus)} className={fieldClass}>
                  {columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Type">
                <select value={draft.type} onChange={(e) => set("type", e.target.value as Task["type"])} className={`${fieldClass} capitalize`}>
                  {taskTypes.map((t) => (
                    <option key={t} value={t}>
                      {t[0].toUpperCase() + t.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Priority">
                <select value={draft.priority} onChange={(e) => set("priority", e.target.value as Task["priority"])} className={fieldClass}>
                  {priorities.map((p) => (
                    <option key={p} value={p}>
                      {p[0].toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Owner">
                <select
                  value={draft.assigneeId ?? ""}
                  onChange={(e) => set("assigneeId", e.target.value || undefined)}
                  className={fieldClass}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Estimate (points)">
                <input
                  type="number"
                  min={0}
                  max={99}
                  inputMode="numeric"
                  value={draft.estimate ?? ""}
                  onChange={(e) => set("estimate", e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)))}
                  className={fieldClass}
                />
              </Field>
              <Field label="Due">
                <input
                  type="date"
                  value={draft.due ?? ""}
                  onChange={(e) => set("due", e.target.value || undefined)}
                  className={fieldClass}
                />
              </Field>
              <label className="flex items-end gap-2 pb-2.5 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={!!draft.blocked}
                  onChange={(e) => set("blocked", e.target.checked || undefined)}
                  className="size-4 accent-[#EE8B46]"
                />
                Blocked
              </label>
            </div>
            <TaskNotes
              task={draft}
              notes={notes}
              members={members}
              me={me}
              onMe={onMe}
              onAdd={onAddNote}
              onDelete={onDeleteNote}
              isNew={editing.mode === "new"}
            />
          </div>

          <div className="flex items-center gap-2 border-t border-[#242723]/10 px-5 py-4">
            {editing.mode === "edit" ? (
              <button
                type="button"
                onClick={() => (confirmDelete ? onDelete(draft.id) : setConfirmDelete(true))}
                onBlur={() => setConfirmDelete(false)}
                className={[
                  "h-10 rounded-xl px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#EE8B46]",
                  confirmDelete ? "bg-[#B23A26] text-white" : "text-[#B23A26] hover:bg-[#B23A26]/[0.08]",
                ].join(" ")}
              >
                {confirmDelete ? "Click again to delete" : "Delete"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="ml-auto h-10 rounded-xl border border-[#9D9F96] bg-[#F1F2E8] px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#EE8B46]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="h-10 rounded-2xl px-4 text-sm font-bold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#242723]"
              style={{ background: ORANGE }}
            >
              {editing.mode === "new" ? "Add task" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
