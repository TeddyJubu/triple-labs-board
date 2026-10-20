"use client"

import * as React from "react"

import { bridge, isMac, type AgentStatus, type CloudStatus, type Command, type MenuItem, type SuggestedTask, type View } from "./bridge"
import { BoardSync, type SyncStatus } from "./cloud-sync"
import { CredentialsSheet } from "./credentials"
import { ListView } from "./list-view"
import { AgentView } from "./agent"
import { NotesView, TaskNotes, useMe } from "./notes"
import { ProjectSheet } from "./project-sheet"
import { Welcome } from "./welcome"
import { SettingsSheet } from "./settings"
import { TaskBoard } from "./task-board"
import {
  columns,
  daysUntil,
  priorities,
  emptyBoard,
  isEmptyBoard,
  isSampleBoard,
  sampleData,
  sortProjects,
  taskTypes,
  toBoardData,
  toISODate,
  type BoardData,
  type CredentialsLink,
  type Member,
  type Note,
  type Project,
  type Task,
  type TaskStatus,
} from "./pm-data"
import { Avatar, GlassGroup, Glyph, PopUp, ProjectBadge, PushButton, Segmented, Switch, ToolbarButton } from "./ui"

/**
 * StudioBoard: the Triple Labs project management app, laid out as a Mac app.
 *
 *   sidebar (projects, people, who you are) │ toolbar (title, view, filter, add, search)
 *                                           │ board / list / notes          │ inspector
 *
 * Selecting a task shows it in the inspector, where every change is saved as you
 * make it (⌘Z steps back through them). Right-click a task for its menu. The Mac
 * menus send commands through `bridge` (electron/preload.cjs); in a browser the
 * board falls back to localStorage.
 */

export interface StudioBoardProps {
  /** Tasks to start from when nothing is saved yet. */
  initialTasks?: Task[]
}

function useMedia(query: string) {
  const [match, setMatch] = React.useState(() => window.matchMedia(query).matches)
  React.useEffect(() => {
    const list = window.matchMedia(query)
    const change = () => setMatch(list.matches)
    list.addEventListener("change", change)
    return () => list.removeEventListener("change", change)
  }, [query])
  return match
}

/** Text fields keep their own undo, Find, and Delete behaviour. */
const isEditable = (element: Element | null) =>
  !!element && (element.matches("input, textarea, select") || (element as HTMLElement).isContentEditable)

const capital = (word: string) => word[0].toUpperCase() + word.slice(1)

/** How long a finished task stays in the board's Done column; the list always shows all of them. */
const DONE_DAYS = 14

/** Moving into Done stamps the date; moving out clears it. */
const withDoneAt = (before: Task, after: Task): Task => {
  if (after.status === before.status) return after
  if (after.status === "done") return { ...after, doneAt: new Date().toISOString() }
  if (after.doneAt) {
    const { doneAt: _gone, ...rest } = after
    return rest
  }
  return after
}

/** Puts a task at the end of a column, as if it had been dropped there. */
function placeAtEnd(all: Task[], task: Task) {
  const rest = all.filter((t) => t.id !== task.id)
  const last = rest.map((t) => t.status).lastIndexOf(task.status)
  const at = last >= 0 ? last + 1 : rest.length
  return [...rest.slice(0, at), task, ...rest.slice(at)]
}

export function StudioBoard({ initialTasks }: StudioBoardProps) {
  const [data, setDataState] = React.useState<BoardData>(emptyBoard)
  // the board is also kept in a ref and updated at once, so that changes from teammates (which arrive
  // from timers) always merge into the very latest board, never into one that is about to change
  const dataRef = React.useRef(data)
  const setData = React.useCallback((next: BoardData | ((current: BoardData) => BoardData)) => {
    const value = typeof next === "function" ? next(dataRef.current) : next
    dataRef.current = value
    setDataState(value)
  }, [])
  const tasks = data.tasks
  // the people on the team: assignees, note authors, and who gets an invite
  const members = data.people
  // every project, and the ones in use (archived projects keep their tasks but leave the sidebar)
  const allProjects = data.projects
  const projects = React.useMemo(() => allProjects.filter((p) => !p.archived), [allProjects])
  const archivedProjects = React.useMemo(() => allProjects.filter((p) => p.archived), [allProjects])
  const archivedIds = React.useMemo(() => new Set(archivedProjects.map((p) => p.id)), [archivedProjects])
  const [editingProject, setEditingProject] = React.useState<Project | "new" | null>(null)
  const [showArchived, setShowArchived] = React.useState(false)
  const [ready, setReady] = React.useState(false)
  const [view, setView] = React.useState<View>("board")
  const [localMe, setMe] = useMe(members)
  const [cloud, setCloud] = React.useState<CloudStatus | null>(null)
  const [syncStatus, setSyncStatus] = React.useState<SyncStatus>({ phase: "idle" })
  const syncRef = React.useRef<BoardSync | null>(null)
  // once this Mac has joined the team, who is using it is who the team code says
  const teamOn = !!cloud?.connected && !cloud.problem
  const teamMe = teamOn && cloud?.member && members.some((m) => m.id === cloud.member?.id) ? cloud.member.id : ""
  const me = teamMe || localMe
  const [projectId, setProjectId] = React.useState<string>("all")
  const [memberId, setMemberId] = React.useState<string>("all")
  const [query, setQuery] = React.useState("")
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [inspectorOn, setInspectorOn] = React.useState(true)
  const [linking, setLinking] = React.useState<Project | null>(null)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [agentStatus, setAgentStatus] = React.useState<AgentStatus | null>(null)
  const agentComposerRef = React.useRef<HTMLTextAreaElement>(null)
  const refreshAgent = React.useCallback(() => {
    void bridge.agent?.status().then(setAgentStatus)
  }, [])
  React.useEffect(refreshAgent, [refreshAgent])
  const [message, setMessage] = React.useState("")
  const teamKeyShared = !!cloud?.teamKey
  React.useEffect(() => {
    if (view === "agent") refreshAgent()
  }, [view, refreshAgent])
  React.useEffect(refreshAgent, [teamKeyShared, cloud?.connected, refreshAgent])
  const [sidebarHidden, setSidebarHidden] = React.useState(false)
  const wide = useMedia("(min-width: 1000px)")
  const roomy = useMedia("(min-width: 1220px)")
  const showSidebar = wide && !sidebarHidden
  const searchRef = React.useRef<HTMLInputElement>(null)
  const composerRef = React.useRef<HTMLTextAreaElement>(null)
  const taskComposerRef = React.useRef<HTMLTextAreaElement>(null)
  const titleRef = React.useRef<HTMLTextAreaElement>(null)

  // history for ⌘Z and ⇧⌘Z. Edits to one field in quick succession count as one step,
  // and everything done to a brand-new task counts as part of creating it.
  const past = React.useRef<BoardData[]>([])
  const future = React.useRef<BoardData[]>([])
  const lastEdit = React.useRef<{ key: string; at: number } | null>(null)
  const draftId = React.useRef<string | null>(null)

  // open the saved board; the first launch starts from the sample tasks
  React.useEffect(() => {
    let cancelled = false
    bridge
      .load()
      .then((saved) => {
        if (cancelled) return
        // a brand-new Mac starts empty; the welcome sheet asks who you are and whether to see samples
        const start = initialTasks ? { ...sampleData(), tasks: initialTasks } : emptyBoard()
        setData(toBoardData(saved) ?? start)
      })
      .catch(() => !cancelled && setData(emptyBoard()))
      .finally(() => !cancelled && setReady(true))
    return () => {
      cancelled = true
    }
  }, [initialTasks])

  // every change is written to disk straight away; there is no Save command
  React.useEffect(() => {
    if (ready) void bridge.save(data)
  }, [data, ready])

  /* ------------------------------------------------------------ the team */

  React.useEffect(() => {
    void bridge.cloud?.status().then(setCloud)
    return bridge.cloud?.onStatus(setCloud)
  }, [])

  const teamKey = teamOn && cloud?.member ? `${cloud.server}|${cloud.member.id}` : ""
  React.useEffect(() => {
    const link = bridge.cloud
    if (!ready || !teamKey || !link || !cloud?.member) return
    const engine = new BoardSync(
      { request: (method, path, body) => link.request(method, path, body) },
      {
        get: () => dataRef.current,
        set: (next) => setData(next),
        // undo and redo follow what teammates did, so ⌘Z can never take their work away
        rebase: (fn) => {
          past.current = past.current.map(fn)
          future.current = future.current.map(fn)
        },
        replace: (next) => {
          past.current = []
          future.current = []
          lastEdit.current = null
          draftId.current = null
          setSelectedId(null)
          setData(next)
        },
        loadState: () => link.loadState(),
        saveState: (state) => link.saveState(state),
        backup: () => link.backup(),
        // the first person to join decides what the team's board starts from
        seed: async (board) => {
          if (isEmptyBoard(board)) return "local"
          const confirm = bridge.confirm
          if (!confirm) return isSampleBoard(board) ? "empty" : "local"
          if (isSampleBoard(board)) {
            const answer = await confirm({
              message: "Start the team's board empty?",
              detail:
                "The team has no board yet, and this Mac only has the sample projects and tasks. Start empty and add your real projects, or share the samples with everyone. This Mac's board is backed up either way.",
              buttons: ["Start Empty", "Share the Samples"],
              cancel: 0,
            })
            return answer === 1 ? "local" : "empty"
          }
          const answer = await confirm({
            message: "Share this Mac's board with the team?",
            detail: `The team has no board yet. Start it with this Mac's ${board.projects.length} ${board.projects.length === 1 ? "project" : "projects"} and ${board.tasks.length} ${board.tasks.length === 1 ? "task" : "tasks"}, or start empty. This Mac's board is backed up either way.`,
            buttons: ["Share This Board", "Start Empty"],
            cancel: 0,
          })
          return answer === 1 ? "empty" : "local"
        },
        // a brand-new ticket with no title yet stays private until it has one
        hidden: () => {
          const id = draftId.current
          const draft = id ? dataRef.current.tasks.find((t) => t.id === id) : undefined
          return draft && !draft.title.trim() ? new Set([draft.id]) : new Set<string>()
        },
      },
      { server: cloud.server, member: cloud.member.id },
      setSyncStatus,
      () => document.hasFocus()
    )
    syncRef.current = engine
    void engine.start()
    const wake = () => void engine.syncNow()
    window.addEventListener("focus", wake)
    return () => {
      engine.stop()
      syncRef.current = null
      window.removeEventListener("focus", wake)
      setSyncStatus({ phase: "idle" })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, teamKey])
  // a moment after anything changes here, it goes to the team
  React.useEffect(() => syncRef.current?.poke(), [data])
  // whoever this Mac is signed in as is always one of the team's people
  const memberId_ = teamOn ? cloud?.member?.id : undefined
  React.useEffect(() => {
    const member = cloud?.member
    if (!memberId_ || !member || syncStatus.phase !== "synced") return
    if (dataRef.current.people.some((p) => p.id === member.id)) return
    setData((d) => ({ ...d, people: [...d.people, { id: member.id, name: member.name }] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId_, syncStatus.phase])

  // the Dock icon shows how many open tasks are overdue
  const overdue = data.tasks.filter(
    (t) => t.status !== "done" && t.due && daysUntil(t.due) < 0 && !data.projects.some((p) => p.id === t.projectId && p.archived)
  ).length
  React.useEffect(() => bridge.setOverdue(overdue), [overdue])

  /** Every change goes through here, so ⌘Z can step back through it. */
  const change = (next: (current: BoardData) => BoardData, key?: string) => {
    setData((current) => {
      const result = next(current)
      if (result === current) return current
      const now = Date.now()
      const previous = lastEdit.current
      const sameStep =
        !!key && !!previous && previous.key === key && (key.startsWith("draft:") || now - previous.at < 1500)
      if (!sameStep) {
        past.current = [...past.current.slice(-149), current]
      }
      future.current = []
      lastEdit.current = key ? { key, at: now } : null
      return result
    })
  }
  const update = (next: (all: Task[]) => Task[], key?: string) =>
    change((d) => {
      const list = next(d.tasks)
      return list === d.tasks ? d : { ...d, tasks: list }
    }, key)

  const undo = () => {
    const previous = past.current.pop()
    if (!previous) return
    lastEdit.current = null
    draftId.current = null
    setData((current) => {
      future.current.push(current)
      return previous
    })
  }
  const redo = () => {
    const next = future.current.pop()
    if (!next) return
    lastEdit.current = null
    setData((current) => {
      past.current.push(current)
      return next
    })
  }

  const project = allProjects.find((p) => p.id === projectId)
  const selected = tasks.find((t) => t.id === selectedId)
  React.useEffect(() => bridge.setProjects(projects.map((p) => ({ id: p.id, name: p.name }))), [projects])
  // switching project or person puts away a task that is no longer showing
  React.useEffect(() => {
    const task = selectedId ? dataRef.current.tasks.find((t) => t.id === selectedId) : undefined
    if (!task || task.id === draftId.current) return
    const archived = dataRef.current.projects.some((p) => p.id === task.projectId && p.archived)
    const shown = projectId === "all" ? !archived : task.projectId === projectId
    const person = memberId === "all" || (memberId === "none" ? !task.assigneeId : task.assigneeId === memberId)
    if (!shown || !person) setSelectedId(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, memberId])
  // a project that was deleted (here or by a teammate) stops being the one showing
  React.useEffect(() => {
    if (ready && projectId !== "all" && !project) setProjectId("all")
  }, [ready, projectId, project])
  React.useEffect(() => bridge.setCurrentProject?.(project ? project.id : null), [project])
  React.useEffect(() => {
    document.title = project ? project.name : cloud?.team?.name || "Triple Labs Board"
  }, [project, cloud?.team?.name])

  // a selection that disappears (deleted, undone) clears itself
  React.useEffect(() => {
    if (selectedId && ready && !selected) setSelectedId(null)
  }, [selectedId, selected, ready])

  /* ------------------------------------------------------------ tasks */

  const nextKey = (p: Project, all = tasks) =>
    `${p.key}-${Math.max(0, ...all.filter((t) => t.projectId === p.id).map((t) => Number(t.key.split("-")[1]) || 0)) + 1}`

  /** A new task with an empty title: if it is left empty, it quietly goes away again. */
  const discardEmptyDraft = () => {
    const id = draftId.current
    draftId.current = null
    if (!id) return
    const draft = tasks.find((t) => t.id === id)
    if (!draft || draft.title.trim()) {
      lastEdit.current = null
      return
    }
    if (lastEdit.current?.key === `draft:${id}`) {
      // nothing else happened since: take the creation back out of the history too
      const before = past.current.pop()
      lastEdit.current = null
      if (before) return setData(before)
    }
    update((all) => all.filter((t) => t.id !== id))
  }

  const select = (task: Task | null) => {
    if (draftId.current && draftId.current !== task?.id) discardEmptyDraft()
    setSelectedId(task ? task.id : null)
  }

  const createTask = (status: TaskStatus = "todo") => {
    discardEmptyDraft()
    const p = project ?? projects[0]
    // a task belongs to a project: with none yet, the first thing to add is a project
    if (!p) return setEditingProject("new")
    const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
    const task: Task = {
      id,
      key: nextKey(p),
      title: "",
      description: "",
      projectId: p.id,
      type: "feature",
      priority: "normal",
      status,
      assigneeId: memberId !== "all" && memberId !== "none" ? memberId : me || undefined,
    }
    draftId.current = id
    // it goes to the top of its column
    update((all) => {
      const first = all.findIndex((t) => t.status === status)
      const at = first >= 0 ? first : all.length
      return [...all.slice(0, at), task, ...all.slice(at)]
    }, `draft:${id}`)
    if (view === "notes") setView("board")
    setQuery("")
    setSelectedId(id)
    setInspectorOn(true)
    requestAnimationFrame(() => requestAnimationFrame(() => titleRef.current?.focus()))
  }

  /** A task the agent suggested: it goes to the project's backlog, ready to be triaged. */
  const addSuggestedTask = (p: Project, suggestion: SuggestedTask) => {
    const task: Task = {
      id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      key: nextKey(p),
      title: suggestion.title,
      description: suggestion.description,
      projectId: p.id,
      type: suggestion.type,
      priority: suggestion.priority,
      status: "backlog",
    }
    update((all) => {
      const first = all.findIndex((t) => t.status === "backlog")
      const at = first >= 0 ? first : all.length
      return [...all.slice(0, at), task, ...all.slice(at)]
    })
  }

  /** The inspector's edits, saved as they are made. */
  const editTask = (id: string, patch: Partial<Task>) => {
    const field = Object.keys(patch).join(",")
    update(
      (all) => {
        const before = all.find((t) => t.id === id)
        if (!before) return all
        let after: Task = { ...before, ...patch }
        if (patch.projectId && patch.projectId !== before.projectId) {
          const p = allProjects.find((x) => x.id === patch.projectId)
          if (p) after = { ...after, key: nextKey(p, all) }
        }
        after = withDoneAt(before, after)
        if (patch.status && patch.status !== before.status) return placeAtEnd(all, after)
        return all.map((t) => (t.id === id ? after : t))
      },
      draftId.current === id ? `draft:${id}` : `edit:${id}:${field}`
    )
  }

  const deleteTask = (id: string) => {
    if (draftId.current === id) draftId.current = null
    update((all) => all.filter((t) => t.id !== id))
    if (selectedId === id) setSelectedId(null)
  }

  const move = (taskId: string, status: TaskStatus, beforeId: string | null) => {
    update((all) => {
      const task = all.find((t) => t.id === taskId)
      if (!task) return all
      const rest = all.filter((t) => t.id !== taskId)
      let at = beforeId ? rest.findIndex((t) => t.id === beforeId) : -1
      if (at < 0) {
        const last = rest.map((t) => t.status).lastIndexOf(status)
        at = last >= 0 ? last + 1 : rest.length
      }
      return [...rest.slice(0, at), withDoneAt(task, { ...task, status }), ...rest.slice(at)]
    })
  }

  /* ------------------------------------------------------------ projects */

  const saveProject = (next: Project) => {
    const known = allProjects.some((p) => p.id === next.id)
    change((d) => ({
      ...d,
      projects: sortProjects(known ? d.projects.map((p) => (p.id === next.id ? next : p)) : [...d.projects, next]),
    }))
    setEditingProject(null)
    if (!known) {
      setProjectId(next.id)
      setMemberId("all")
    }
  }

  const archiveProject = (id: string, archived: boolean) => {
    change((d) => ({
      ...d,
      projects: d.projects.map((p) => {
        if (p.id !== id) return p
        if (archived) return { ...p, archived: true }
        const { archived: _was, ...rest } = p
        return rest
      }),
    }))
    setEditingProject(null)
    if (archived) {
      setProjectId("all")
      setShowArchived(false)
    } else setProjectId(id)
  }

  /** Only a project with no tasks and no notes can go; anything else is archived instead. */
  const deleteProject = (id: string) => {
    change((d) => {
      if (d.tasks.some((t) => t.projectId === id) || d.notes.some((n) => n.projectId === id)) return d
      const credentials = { ...d.credentials }
      delete credentials[id]
      return { ...d, projects: d.projects.filter((p) => p.id !== id), credentials }
    })
    setEditingProject(null)
    setProjectId("all")
  }

  const projectMenu = async (p: Project, at: { x: number; y: number }) => {
    if (!bridge.popupMenu) return setEditingProject(p)
    const chosen = await bridge.popupMenu(
      [
        { id: "edit", label: "Edit Project…" },
        { id: "credentials", label: data.credentials[p.id] ? "Open Credentials Note" : "Link Credentials Note…" },
        { type: "separator" },
        { id: "archive", label: p.archived ? "Unarchive Project" : "Archive Project" },
      ],
      at
    )
    if (chosen === "edit") setEditingProject(p)
    else if (chosen === "credentials") void openCredentials(p)
    else if (chosen === "archive") archiveProject(p.id, !p.archived)
  }

  /* ------------------------------------------------------------ people */

  const savePerson = (person: Member) =>
    change((d) => {
      const known = d.people.some((p) => p.id === person.id)
      const people = known ? d.people.map((p) => (p.id === person.id ? person : p)) : [...d.people, person]
      return { ...d, people: [...people].sort((a, b) => a.name.localeCompare(b.name)) }
    })

  /** Their tasks become unassigned; notes keep their name in the past tense ("Someone"). */
  const removePerson = (id: string) =>
    change((d) => ({
      ...d,
      people: d.people.filter((p) => p.id !== id),
      tasks: d.tasks.map((t) => {
        if (t.assigneeId !== id) return t
        const { assigneeId: _gone, ...rest } = t
        return rest
      }),
    }))

  /** The first launch: who you are, and whether to look around a sample board first. */
  const welcome = (person: Member, samples: boolean) => {
    // a board that already has work keeps it: only the person is added
    if (!isEmptyBoard(dataRef.current)) setData((d) => ({ ...d, people: [...d.people, person] }))
    else {
      past.current = []
      future.current = []
      setData(samples ? sampleData(person) : emptyBoard([person]))
    }
    setMe(person.id)
  }

  /* ------------------------------------------------------------ notes and credentials */

  const addNote = (pid: string, body: string, task?: Task) => {
    if (!me || !pid) return
    const note: Note = {
      id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      projectId: pid,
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

  const warn = (text: string, detail?: string) => {
    if (bridge.alert) void bridge.alert({ message: text, detail })
    else setMessage(detail ? `${text} ${detail}` : text)
  }

  const openCredentials = async (p: Project | undefined) => {
    if (!p) return
    const link = data.credentials[p.id]
    if (!link) return setLinking(p)
    const result = await bridge.openCredentials(link)
    if (!result.ok) warn(`Couldn't open “${link.noteTitle}”.`, result.error)
  }

  /* ------------------------------------------------------------ menus */

  const taskMenu = async (task: Task, at?: { x: number; y: number }) => {
    if (!bridge.popupMenu) return
    const items: MenuItem[] = [
      { id: "open", label: "Show in Inspector" },
      { type: "separator" },
      { label: "Status", submenu: columns.map((c) => ({ id: `status:${c.id}`, label: c.label, checked: task.status === c.id })) },
      { label: "Priority", submenu: priorities.map((p) => ({ id: `priority:${p}`, label: capital(p), checked: task.priority === p })) },
      {
        label: "Owner",
        submenu: [
          ...members.map((m) => ({ id: `owner:${m.id}`, label: m.name, checked: task.assigneeId === m.id })),
          { type: "separator" as const },
          { id: "owner:", label: "Unassigned", checked: !task.assigneeId },
        ],
      },
      { id: "blocked", label: "Blocked", checked: !!task.blocked },
      { type: "separator" },
      { id: "note", label: "Add Note…" },
      { id: "copy", label: "Copy Task Number" },
      { type: "separator" },
      { id: "delete", label: "Delete Task", accelerator: "CmdOrCtrl+Backspace" },
    ]
    const chosen = await bridge.popupMenu(items, at)
    if (!chosen) return
    const [kind, value] = chosen.split(":")
    if (kind === "open") {
      select(task)
      setInspectorOn(true)
    } else if (kind === "status") editTask(task.id, { status: value as TaskStatus })
    else if (kind === "priority") editTask(task.id, { priority: value as Task["priority"] })
    else if (kind === "owner") editTask(task.id, { assigneeId: value || undefined })
    else if (kind === "blocked") editTask(task.id, { blocked: task.blocked ? undefined : true })
    else if (kind === "note") {
      select(task)
      setInspectorOn(true)
      requestAnimationFrame(() => requestAnimationFrame(() => taskComposerRef.current?.focus()))
    } else if (kind === "copy") void navigator.clipboard?.writeText(`${task.key} ${task.title}`)
    else if (kind === "delete") deleteTask(task.id)
  }

  const filterMenu = async (button: HTMLElement) => {
    if (!bridge.popupMenu) return
    const box = button.getBoundingClientRect()
    const items: MenuItem[] = [
      { id: "member:all", label: "Everyone", checked: memberId === "all" },
      ...members.map((m) => ({ id: `member:${m.id}`, label: m.name, checked: memberId === m.id })),
      ...(view === "notes" ? [] : [{ id: "member:none", label: "Unassigned", checked: memberId === "none" }]),
    ]
    if (!showSidebar) {
      items.push(
        { type: "separator" },
        { id: "project:all", label: "All Projects", checked: projectId === "all", accelerator: "CmdOrCtrl+0" },
        ...projects.map((p, i) => ({
          id: `project:${p.id}`,
          label: p.name,
          checked: projectId === p.id,
          accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined,
        }))
      )
    }
    const chosen = await bridge.popupMenu(items, { x: box.left, y: box.bottom + 4 })
    if (!chosen) return
    const [kind, value] = chosen.split(":")
    if (kind === "member") setMemberId(value)
    if (kind === "project") setProjectId(value)
  }

  /* ------------------------------------------------------------ commands and keys */

  const commandRef = React.useRef<(command: Command) => void>(() => {})
  commandRef.current = (command) => {
    const typing = isEditable(document.activeElement)
    switch (command.type) {
      case "new-task":
        if (linking || settingsOpen) break
        if (view === "agent") agentComposerRef.current?.focus()
        else createTask()
        break
      case "settings":
        setSettingsOpen(true)
        break
      case "sync":
        void syncRef.current?.syncNow()
        break
      case "find":
        if (linking) break
        searchRef.current?.focus()
        searchRef.current?.select()
        break
      case "undo":
        if (typing) document.execCommand("undo")
        else if (!linking) undo()
        break
      case "redo":
        if (typing) document.execCommand("redo")
        else if (!linking) redo()
        break
      case "reset":
        setSelectedId(null)
        draftId.current = null
        change(() => sampleData(members.find((m) => m.id === me)))
        break
      case "view":
        setView(command.view)
        break
      case "new-note":
        if (linking) break
        setView("notes")
        requestAnimationFrame(() => composerRef.current?.focus())
        break
      case "credentials":
        if (!linking) void openCredentials(project)
        break
      case "link-credentials":
        if (project) setLinking(project)
        break
      case "toggle-sidebar":
        setSidebarHidden((hidden) => !hidden)
        break
      case "toggle-inspector":
        setInspectorOn((on) => !on)
        break
      case "project":
        setProjectId(command.id)
        break
      case "new-project":
        if (!linking && !settingsOpen) setEditingProject("new")
        break
      case "edit-project":
        if (project && !linking && !settingsOpen) setEditingProject(project)
        break
    }
  }
  React.useEffect(() => bridge.onCommand((command) => commandRef.current(command)), [])

  const keyRef = React.useRef<(event: KeyboardEvent) => void>(() => {})
  keyRef.current = (event) => {
    if (linking || settingsOpen || editingProject) return
    const typing = isEditable(document.activeElement)
    // ⌘⌫ deletes the selected task (⌘Z brings it back)
    if (event.metaKey && (event.key === "Backspace" || event.key === "Delete") && !typing) {
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-ticket-id]")
      const id = focused?.dataset.ticketId ?? selectedId
      if (id) {
        event.preventDefault()
        deleteTask(id)
      }
    }
    // Escape puts the inspector away
    if (event.key === "Escape" && !event.defaultPrevented && selectedId) {
      if (typing) (document.activeElement as HTMLElement).blur()
      const id = selectedId
      select(null)
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-ticket-id="${id}"]`)?.focus?.())
    }
  }
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyRef.current(event)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  /* ------------------------------------------------------------ what is showing */

  const inScope = tasks.filter(
    (t) =>
      (projectId === "all" ? !archivedIds.has(t.projectId) : t.projectId === projectId) &&
      (memberId === "all" || (memberId === "none" ? !t.assigneeId : t.assigneeId === memberId))
  )
  const words = query.trim().toLowerCase()
  const visible = words
    ? inScope.filter((t) => t.id === draftId.current || `${t.key} ${t.title} ${t.description}`.toLowerCase().includes(words))
    : inScope

  // notes follow the same project and search filters; the people filter picks the writer
  const visibleNotes = data.notes.filter(
    (n) =>
      (projectId === "all" ? !archivedIds.has(n.projectId) : n.projectId === projectId) &&
      (memberId === "all" || memberId === "none" || n.authorId === memberId) &&
      (!words || `${n.body} ${n.taskKey ?? ""} ${n.taskTitle ?? ""}`.toLowerCase().includes(words))
  )
  const noteCounts: Record<string, number> = {}
  for (const n of data.notes) if (n.taskId) noteCounts[n.taskId] = (noteCounts[n.taskId] ?? 0) + 1

  const open = inScope.filter((t) => t.status !== "done")
  const counts = {
    open: open.length,
    review: inScope.filter((t) => t.status === "review").length,
    soon: open.filter((t) => t.due && daysUntil(t.due) >= 0 && daysUntil(t.due) <= 6).length,
    late: open.filter((t) => t.due && daysUntil(t.due) < 0).length,
  }
  const person = members.find((m) => m.id === memberId)
  const scope = person ? `${person.name}'s tasks` : memberId === "none" ? "Unassigned tasks" : project ? project.client : `${projects.length} projects`

  const openCount = (filter: (t: Task) => boolean) =>
    tasks.filter((t) => t.status !== "done" && !archivedIds.has(t.projectId) && filter(t)).length
  const projectOpenCount = (id: string) => tasks.filter((t) => t.status !== "done" && t.projectId === id).length

  // the board's Done column keeps the last two weeks; older finished work is in the list (and in search)
  const doneCutoff = Date.now() - DONE_DAYS * 86_400_000
  const oldDone = (t: Task) => t.status === "done" && !!t.doneAt && new Date(t.doneAt).getTime() < doneCutoff
  const onBoard = words ? visible : visible.filter((t) => !oldDone(t))
  const olderDone = visible.length - onBoard.length
  const showInspector = inspectorOn && !!selected
  const filtered = memberId !== "all" || (!showSidebar && projectId !== "all")

  return (
    <div className="canvas flex h-dvh min-h-0 text-label">
      {/* ---------------------------------------------------- sidebar */}
      <aside
        aria-label="Sidebar"
        inert={!showSidebar}
        className={[
          // a pane of glass floating over the window, inset from its edges
          "glass relative z-30 my-2 flex w-[236px] shrink-0 flex-col rounded-[22px] transition-[margin,opacity,transform] duration-[420ms] ease-mac",
          showSidebar ? "ml-2" : "pointer-events-none -ml-[236px] -translate-x-3 opacity-0",
        ].join(" ")}
      >
        <div className="drag flex h-[46px] shrink-0 items-center justify-end px-2">
          <ToolbarButton onClick={() => setSidebarHidden(true)} aria-label="Hide sidebar" title="Hide Sidebar  ⌃⌘S">
            <Glyph name="sidebar" className="size-[18px]" />
          </ToolbarButton>
        </div>

        <nav aria-label="Projects and people" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3">
          <SidebarHeading
            action={
              <button
                type="button"
                onClick={() => setEditingProject("new")}
                aria-label="New project"
                title="New Project  ⌥⌘N"
                className="flex size-5 items-center justify-center rounded-md text-label-2 hover:bg-fill-2 hover:text-label"
              >
                <Glyph name="plus" className="size-3.5" />
              </button>
            }
          >
            Projects
          </SidebarHeading>
          <ul className="flex flex-col gap-px">
            {[undefined, ...projects].map((p) => {
              const id = p ? p.id : "all"
              return (
                <li key={id}>
                  <SidebarRow
                    selected={projectId === id}
                    onClick={() => setProjectId(id)}
                    onContextMenu={
                      p
                        ? (e) => {
                            e.preventDefault()
                            void projectMenu(p, { x: e.clientX, y: e.clientY })
                          }
                        : undefined
                    }
                    icon={<ProjectBadge project={p} size={20} />}
                    label={p ? p.name : "All Projects"}
                    title={p ? `${p.name}${p.client ? `, for ${p.client}` : ""}. Right-click to edit or archive.` : undefined}
                    count={openCount((t) => !p || t.projectId === p.id)}
                    current
                  />
                </li>
              )
            })}
            {projects.length === 0 ? (
              <li>
                <button
                  type="button"
                  onClick={() => setEditingProject("new")}
                  className="flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] text-label-2 hover:bg-fill hover:text-label"
                >
                  <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-label-3">
                    <Glyph name="plus" className="size-3" />
                  </span>
                  Add a project
                </button>
              </li>
            ) : null}
          </ul>
          {archivedProjects.length ? (
            <>
              <button
                type="button"
                onClick={() => setShowArchived((on) => !on)}
                aria-expanded={showArchived}
                className="mt-3 flex h-7 items-center gap-1 rounded-md px-2.5 text-left text-[11px] font-semibold text-label-2 hover:text-label"
              >
                <Glyph name="chevronDown" className={`size-3 transition-transform ${showArchived ? "" : "-rotate-90"}`} />
                Archived
                <span className="font-normal text-label-3 tabular-nums">{archivedProjects.length}</span>
              </button>
              {showArchived ? (
                <ul className="flex flex-col gap-px opacity-80">
                  {archivedProjects.map((p) => (
                    <li key={p.id}>
                      <SidebarRow
                        selected={projectId === p.id}
                        onClick={() => setProjectId(p.id)}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          void projectMenu(p, { x: e.clientX, y: e.clientY })
                        }}
                        icon={<ProjectBadge project={p} size={20} />}
                        label={p.name}
                        title={`${p.name} is archived. Right-click to unarchive.`}
                        count={projectOpenCount(p.id)}
                        current
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}

          <SidebarHeading
            action={
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Add or invite people"
                title="Add or invite people"
                className="flex size-5 items-center justify-center rounded-md text-label-2 hover:bg-fill-2 hover:text-label"
              >
                <Glyph name="plus" className="size-3.5" />
              </button>
            }
          >
            People
          </SidebarHeading>
          <ul className="flex flex-col gap-px">
            {members.map((m) => (
              <li key={m.id}>
                <SidebarRow
                  selected={memberId === m.id}
                  onClick={() => setMemberId(memberId === m.id ? "all" : m.id)}
                  icon={<Avatar member={m} size={20} />}
                  label={m.name}
                  title={`${m.name}${m.role ? `, ${m.role}` : ""}. Click to show only ${m.name}'s tasks.`}
                  count={openCount((t) => t.assigneeId === m.id)}
                />
              </li>
            ))}
          </ul>
        </nav>

        {/* who is using this Mac: notes are written as this person; with team sync on, the team code says who */}
        {teamMe ? (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title={syncDetail(syncStatus)}
            className="relative mx-2 mb-2 flex h-11 items-center gap-2.5 rounded-[14px] px-2.5 text-left hover:bg-fill-2"
          >
            <Avatar member={members.find((m) => m.id === me)} size={22} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] leading-tight font-medium">{members.find((m) => m.id === me)?.name}</span>
              <span className="flex items-center gap-1.5 truncate text-[11px] leading-tight text-label-2">
                <SyncDot phase={syncStatus.phase} />
                <span className="truncate">{syncLabel(syncStatus)}</span>
              </span>
            </span>
          </button>
        ) : (
          <div className="mx-2 mb-2 flex flex-col">
            <label className="relative flex h-11 items-center gap-2.5 rounded-[14px] px-2.5 hover:bg-fill-2">
              <Avatar member={members.find((m) => m.id === me)} size={22} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-tight font-medium">
                  {members.find((m) => m.id === me)?.name ?? "Who are you?"}
                </span>
                <span className="block truncate text-[11px] leading-tight text-label-2">
                  {me ? "Notes are written as you" : "Choose, so notes have your name"}
                </span>
              </span>
              <Glyph name="chevrons" className="size-3 text-label-2" />
              <select
                value={me}
                onChange={(e) => setMe(e.target.value)}
                aria-label="You are"
                className="absolute inset-0 appearance-none opacity-0"
              >
                <option value="" disabled>
                  Who are you?
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {bridge.cloud ? (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="flex h-8 items-center gap-2 rounded-[10px] px-2.5 text-left text-[12px] text-label-2 hover:bg-fill-2 hover:text-label"
              >
                <Glyph name="cloud" className="size-3.5" />
                {cloud?.problem ? "Team access removed" : "Sync with your team…"}
              </button>
            ) : null}
          </div>
        )}
      </aside>

      {/* ---------------------------------------------------- content */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* the scroll edge: content passing under the toolbar softens away */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[76px] bg-canvas/55 backdrop-blur-[8px] [mask-image:linear-gradient(to_bottom,black_40%,transparent)]"
        />
        <header className={`drag absolute inset-x-0 top-0 z-20 flex h-[62px] items-center gap-2 pr-2.5 ${showSidebar ? "pl-4" : isMac ? "pl-[84px]" : "pl-3"}`}>
          {!showSidebar ? (
            <GlassGroup>
              <ToolbarButton onClick={() => setSidebarHidden(false)} aria-label="Show sidebar" title="Show Sidebar  ⌃⌘S" disabled={!wide}>
                <Glyph name="sidebar" className="size-[18px]" />
              </ToolbarButton>
            </GlassGroup>
          ) : null}
          <div className="min-w-0 flex-1 px-1">
            <h1 className="truncate text-[15px] leading-[1.25] font-bold tracking-[-0.01em]">{project ? project.name : "All Projects"}</h1>
            <p className="flex min-w-0 gap-2 truncate text-[11px] leading-[1.3] text-label-2">
              <span className="truncate">{scope}</span>
              <span className="truncate tabular-nums">
                {[
                  `${counts.open} open`,
                  counts.review ? `${counts.review} in review` : "",
                  counts.soon ? `${counts.soon} due this week` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
                {counts.late ? <span className="text-danger">, {counts.late} overdue</span> : null}
              </span>
            </p>
          </div>

          <Segmented
            label="View"
            iconOnly
            glass
            value={view}
            onChange={setView}
            options={[
              { value: "board", label: "Board", symbol: "board", title: "Board  ⌥⌘1" },
              { value: "list", label: "List", symbol: "list", title: "List  ⌥⌘2" },
              { value: "notes", label: "Notes", symbol: "note", title: "Notes  ⌥⌘3" },
              { value: "agent", label: "Agent", symbol: "sparkles", title: "Agent  ⌥⌘4" },
            ]}
          />
          <GlassGroup>
          {bridge.popupMenu ? (
            <ToolbarButton
              active={filtered}
              onClick={(e) => void filterMenu(e.currentTarget)}
              aria-label={filtered ? "Filter (on)" : "Filter"}
              title="Show tasks for…"
            >
              <Glyph name={filtered ? "filterOn" : "filter"} className="size-[18px]" />
            </ToolbarButton>
          ) : null}
          {project ? (
            <ToolbarButton
              onClick={() => void openCredentials(project)}
              aria-label="Credentials"
              title={data.credentials[project.id] ? `Open “${data.credentials[project.id].noteTitle}” in Notes  ⇧⌘K` : "Link a credentials note"}
            >
              <Glyph name="key" className="size-[18px]" />
            </ToolbarButton>
          ) : null}
          </GlassGroup>

          {/* the one thing everybody does all day: always in reach, in the accent colour */}
          {view !== "agent" ? (
            <button
              type="button"
              onClick={() => (view === "notes" ? composerRef.current?.focus() : createTask())}
              title={view === "notes" ? "New Note  ⇧⌘N" : "New Task  ⌘N"}
              className="no-drag flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent pr-4 pl-3 text-[13px] font-semibold text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_0_0_0.5px_rgba(120,60,10,0.3),0_4px_14px_rgba(200,100,30,0.35)] transition-[filter,transform] duration-150 ease-glass hover:brightness-[1.06] active:scale-[0.96]"
            >
              <Glyph name="plus" className="size-[17px]" />
              <span className="max-[1080px]:sr-only">{view === "notes" ? "New Note" : "New Task"}</span>
              <kbd className="ml-0.5 font-sans text-[11px] font-medium opacity-60 max-[1280px]:hidden">{view === "notes" ? "⇧⌘N" : "⌘N"}</kbd>
            </button>
          ) : null}

          <label className="glass no-drag relative flex h-9 items-center rounded-full">
            <span className="sr-only">Search</span>
            <Glyph name="search" className="pointer-events-none absolute top-1/2 left-3 size-[15px] -translate-y-1/2 text-label-2" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault()
                  setQuery("")
                  e.currentTarget.blur()
                }
              }}
              placeholder="Search"
              className="h-9 w-[150px] rounded-full bg-transparent pr-3 pl-8 text-[13px] text-label outline-none transition-[width] duration-300 ease-glass focus:w-[230px] lg:w-[190px] [&::-webkit-search-cancel-button]:opacity-60"
            />
          </label>
          {selected ? (
            <GlassGroup>
              <ToolbarButton
                active={inspectorOn}
                onClick={() => setInspectorOn((on) => !on)}
                aria-label={inspectorOn ? "Hide inspector" : "Show inspector"}
                title={`${inspectorOn ? "Hide" : "Show"} Inspector  ⌥⌘I`}
              >
                <Glyph name="inspector" className="size-[18px]" />
              </ToolbarButton>
            </GlassGroup>
          ) : null}
        </header>

        <div className="flex min-h-0 flex-1">
          <main className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-300 ease-mac ${showInspector && roomy ? "pr-[356px]" : ""}`}>
            {ready && allProjects.length === 0 ? (
              <FirstProject onAdd={() => setEditingProject("new")} />
            ) : view === "board" ? (
              <TaskBoard
                className="min-h-0 flex-1 pt-[54px]"
                tasks={onBoard}
                columnFooter={(status) =>
                  status === "done" && olderDone > 0 ? (
                    <button
                      type="button"
                      onClick={() => setView("list")}
                      className="mx-3 mb-3 rounded-[10px] px-2 py-1.5 text-center text-[12px] opacity-70 hover:bg-[#3b2a17]/10 hover:opacity-100 dark:hover:bg-white/10"
                    >
                      {olderDone} finished more than {DONE_DAYS} days ago. Show in List
                    </button>
                  ) : null
                }
                columns={columns}
                projects={projects}
                members={members}
                onMove={move}
                selectedId={selectedId}
                onSelect={select}
                onOpen={(task) => {
                  select(task)
                  setInspectorOn(true)
                  requestAnimationFrame(() => requestAnimationFrame(() => titleRef.current?.focus()))
                }}
                onMenu={(task, at) => void taskMenu(task, at)}
                onAdd={(status) => createTask(status)}
                emptyLabel={words ? "No matches" : "No tasks"}
              />
            ) : view === "list" ? (
              <ListView
                tasks={visible}
                projects={projects}
                members={members}
                noteCounts={noteCounts}
                selectedId={selectedId}
                onSelect={select}
                onOpen={(task) => {
                  select(task)
                  setInspectorOn(true)
                  requestAnimationFrame(() => requestAnimationFrame(() => titleRef.current?.focus()))
                }}
                onMenu={(task, at) => void taskMenu(task, at)}
                searching={!!words}
                showProject={!project}
              />
            ) : view === "agent" ? (
              <AgentView
                project={project}
                projects={projects}
                members={members}
                me={me}
                status={agentStatus}
                onChooseProject={setProjectId}
                onAddTask={addSuggestedTask}
                onOpenSettings={() => setSettingsOpen(true)}
                composerRef={agentComposerRef}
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
                onAdd={(pid, body) => addNote(pid, body)}
                onDelete={deleteNote}
                onOpenTicket={(task) => {
                  select(task)
                  setInspectorOn(true)
                }}
                credentials={project ? data.credentials[project.id] : undefined}
                onOpenCredentials={() => void openCredentials(project)}
                onEditCredentials={() => project && setLinking(project)}
                composerRef={composerRef}
                searching={!!words}
              />
            )}
          </main>

          {showInspector && selected ? (
            <Inspector
              key={selected.id}
              task={selected}
              projects={allProjects.filter((p) => !p.archived || p.id === selected.projectId)}
              members={members}
              notes={data.notes.filter((n) => n.taskId === selected.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))}
              me={me}
              onMe={setMe}
              titleRef={titleRef}
              composerRef={taskComposerRef}
              onChange={(patch) => editTask(selected.id, patch)}
              onAddNote={(body) => addNote(selected.projectId, body, selected)}
              onDeleteNote={deleteNote}
              onDelete={() => deleteTask(selected.id)}
              onMenu={(at) => void taskMenu(selected, at)}
              onClose={() => select(null)}
            />
          ) : null}
        </div>
      </div>

      {settingsOpen ? (
        <SettingsSheet
          status={agentStatus}
          cloud={cloud}
          sync={syncStatus}
          members={members}
          me={me}
          onMe={setMe}
          onSavePerson={savePerson}
          onRemovePerson={removePerson}
          onSyncNow={() => void syncRef.current?.syncNow()}
          onChanged={refreshAgent}
          onClose={() => {
          setSettingsOpen(false)
          refreshAgent()
        }} />
      ) : null}

      {ready && !teamOn && data.people.length === 0 && !settingsOpen ? (
        <Welcome onStart={welcome} onJoin={() => setSettingsOpen(true)} keepBoard={!isEmptyBoard(data)} />
      ) : null}

      {editingProject ? (
        <ProjectSheet
          project={editingProject === "new" ? undefined : editingProject}
          all={allProjects}
          usage={
            editingProject === "new"
              ? undefined
              : {
                  tasks: tasks.filter((t) => t.projectId === editingProject.id).length,
                  notes: data.notes.filter((n) => n.projectId === editingProject.id).length,
                }
          }
          onSave={saveProject}
          onArchive={editingProject === "new" ? undefined : (archived) => archiveProject(editingProject.id, archived)}
          onDelete={editingProject === "new" ? undefined : () => deleteProject(editingProject.id)}
          onClose={() => setEditingProject(null)}
        />
      ) : null}

      {linking ? (
        <CredentialsSheet
          project={linking}
          members={members}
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
        <div role="alert" className="glass glass-strong fixed bottom-5 left-1/2 z-50 flex max-w-md -translate-x-1/2 items-center gap-3 rounded-[18px] px-4 py-3 text-[13px]">
          <span className="min-w-0 flex-1">{message}</span>
          <PushButton size="small" onClick={() => setMessage("")}>
            OK
          </PushButton>
        </div>
      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- the first project */

function FirstProject({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 pt-[62px]">
      <div className="glass glass-strong relative flex max-w-sm flex-col items-center gap-3 rounded-[26px] px-8 py-7 text-center">
        <span className="flex size-12 items-center justify-center rounded-[14px] bg-fill-2 text-label-2">
          <Glyph name="plus" className="size-6" />
        </span>
        <h2 className="text-[15px] font-semibold">Add your first project</h2>
        <p className="text-[13px] leading-relaxed text-label-2">
          A project is a client engagement or a piece of internal work. Its tasks, notes, credentials note and agent all live under it.
        </p>
        <PushButton variant="primary" onClick={onAdd}>
          New Project
        </PushButton>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- sidebar pieces */

/** One short line about how syncing is going. */
function syncLabel(status: SyncStatus) {
  switch (status.phase) {
    case "syncing":
      return status.message ?? "Syncing…"
    case "synced":
      return "Synced with the team"
    case "offline":
      return "Offline, changes are kept"
    case "revoked":
      return "Team access removed"
    case "problem":
      return "Sync needs attention"
    default:
      return "Connecting…"
  }
}
const syncDetail = (status: SyncStatus) => status.message ?? syncLabel(status)

function SyncDot({ phase }: { phase: SyncStatus["phase"] }) {
  const tone = phase === "synced" ? "bg-[#4f9a5e]" : phase === "syncing" || phase === "idle" ? "bg-accent animate-pulse" : "bg-danger"
  return <span aria-hidden="true" className={`size-[7px] shrink-0 rounded-full ${tone}`} />
}

function SidebarHeading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="group/heading mt-5 mb-1 flex h-5 items-center px-2.5 first:mt-1">
      <h2 className="flex-1 text-[11px] font-semibold text-label-2">{children}</h2>
      {action}
    </div>
  )
}

function SidebarRow({
  selected,
  onClick,
  icon,
  label,
  count,
  title,
  current,
  onContextMenu,
}: {
  selected: boolean
  onClick: () => void
  onContextMenu?: (event: React.MouseEvent) => void
  icon: React.ReactNode
  label: string
  count: number
  title?: string
  /** A place (aria-current) rather than a toggle (aria-pressed). */
  current?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      title={title}
      aria-current={current && selected ? "page" : undefined}
      aria-pressed={current ? undefined : selected}
      className={[
        "flex h-8 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px] transition-colors duration-150",
        selected ? "bg-fill-3 font-medium" : "hover:bg-fill",
      ].join(" ")}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="text-[12px] text-label-2 tabular-nums">{count || ""}</span>
    </button>
  )
}

/* ---------------------------------------------------------------- inspector */

interface InspectorProps {
  task: Task
  projects: Project[]
  members: Member[]
  notes: Note[]
  me: string
  onMe: (id: string) => void
  titleRef: React.Ref<HTMLTextAreaElement>
  composerRef: React.Ref<HTMLTextAreaElement>
  onChange: (patch: Partial<Task>) => void
  onAddNote: (body: string) => void
  onDeleteNote: (id: string) => void
  onDelete: () => void
  onMenu: (at: { x: number; y: number }) => void
  onClose: () => void
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 px-3 py-1">
      <label htmlFor={htmlFor} className="shrink-0 text-[13px]">
        {label}
      </label>
      <div className="flex min-w-0 items-center justify-end">{children}</div>
    </div>
  )
}

function Inspector({
  task,
  projects,
  members,
  notes,
  me,
  onMe,
  titleRef,
  composerRef,
  onChange,
  onAddNote,
  onDeleteNote,
  onDelete,
  onMenu,
  onClose,
}: InspectorProps) {
  const project = projects.find((p) => p.id === task.projectId)
  return (
    <aside
      aria-label={`Task ${task.key}`}
      className={[
        "glass glass-strong absolute top-[62px] right-2 bottom-2 z-30 flex w-[340px] flex-col rounded-[22px] animate-[inspector_340ms_var(--ease-glass)]",
      ].join(" ")}
    >
      <div className="flex h-12 shrink-0 items-center gap-1.5 pr-2 pl-4 text-xs text-label-2">
        <ProjectBadge project={project} size={14} />
        <span className="truncate">{project?.name}</span>
        <span className="font-mono text-[11px] text-label-3">{task.key}</span>
        <span className="flex-1" />
        <ToolbarButton
          aria-label="More"
          title="More"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            onMenu({ x: box.left, y: box.bottom + 4 })
          }}
        >
          <Glyph name="ellipsis" className="size-[18px]" />
        </ToolbarButton>
        <ToolbarButton aria-label="Close inspector" title="Close  Esc" onClick={onClose}>
          <Glyph name="xmark" className="size-4" />
        </ToolbarButton>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-5">
        <div className="px-1">
          <textarea
            ref={titleRef}
            value={task.title}
            onChange={(e) => onChange({ title: e.target.value.replace(/\n/g, " ") })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            rows={1}
            aria-label="Title"
            placeholder="Untitled task"
            className="block w-full resize-none bg-transparent text-[17px] leading-snug font-semibold tracking-[-0.01em] text-label outline-none [field-sizing:content]"
          />
          <textarea
            value={task.description}
            onChange={(e) => onChange({ description: e.target.value })}
            rows={2}
            aria-label="Description"
            placeholder="Add a description"
            className="mt-1.5 block min-h-[2.8em] w-full resize-none bg-transparent text-[13px] leading-[1.45] text-label outline-none [field-sizing:content]"
          />
        </div>

        <div className="divide-y divide-sep rounded-[14px] bg-glass-inset shadow-control">
          <Row label="Status" htmlFor="i-status">
            <PopUp id="i-status" bare alignRight value={task.status} onChange={(e) => onChange({ status: e.target.value as TaskStatus })}>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </PopUp>
          </Row>
          <Row label="Priority" htmlFor="i-priority">
            <PopUp id="i-priority" bare alignRight value={task.priority} onChange={(e) => onChange({ priority: e.target.value as Task["priority"] })}>
              {priorities.map((p) => (
                <option key={p} value={p}>
                  {capital(p)}
                </option>
              ))}
            </PopUp>
          </Row>
          <Row label="Owner" htmlFor="i-owner">
            <PopUp id="i-owner" bare alignRight value={task.assigneeId ?? ""} onChange={(e) => onChange({ assigneeId: e.target.value || undefined })}>
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </PopUp>
          </Row>
          <Row label="Due" htmlFor={task.due ? "i-due" : undefined}>
            {task.due ? (
              <>
                <input
                  id="i-due"
                  type="date"
                  value={task.due}
                  onChange={(e) => onChange({ due: e.target.value || undefined })}
                  className="h-6 rounded-md bg-transparent px-1.5 text-right text-[13px] text-label outline-none hover:bg-fill-2"
                />
                <button
                  type="button"
                  aria-label="Remove due date"
                  title="Remove due date"
                  onClick={() => onChange({ due: undefined })}
                  className="ml-0.5 flex size-5 items-center justify-center rounded-full text-label-3 hover:bg-fill-2 hover:text-label"
                >
                  <Glyph name="xmark" className="size-3" />
                </button>
              </>
            ) : (
              <PushButton variant="plain" size="small" onClick={() => onChange({ due: toISODate(new Date()) })}>
                Add Date
              </PushButton>
            )}
          </Row>
        </div>

        <div className="divide-y divide-sep rounded-[14px] bg-glass-inset shadow-control">
          <Row label="Project" htmlFor="i-project">
            <PopUp id="i-project" bare alignRight value={task.projectId} onChange={(e) => onChange({ projectId: e.target.value })} className="max-w-[190px]">
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </PopUp>
          </Row>
          <Row label="Type" htmlFor="i-type">
            <PopUp id="i-type" bare alignRight value={task.type} onChange={(e) => onChange({ type: e.target.value as Task["type"] })}>
              {taskTypes.map((t) => (
                <option key={t} value={t}>
                  {capital(t)}
                </option>
              ))}
            </PopUp>
          </Row>
          <Row label="Estimate" htmlFor="i-estimate">
            <input
              id="i-estimate"
              type="number"
              min={0}
              max={99}
              inputMode="numeric"
              placeholder="None"
              value={task.estimate ?? ""}
              onChange={(e) => onChange({ estimate: e.target.value === "" ? undefined : Math.max(0, Math.min(99, Number(e.target.value))) })}
              className="h-6 w-16 rounded-md bg-transparent px-1.5 text-right text-[13px] text-label tabular-nums outline-none hover:bg-fill-2"
            />
            {task.estimate !== undefined ? <span className="pl-1 text-[13px] text-label-2">{task.estimate === 1 ? "point" : "points"}</span> : null}
          </Row>
          <Row label="Blocked">
            <Switch label="Blocked" checked={!!task.blocked} onChange={(on) => onChange({ blocked: on || undefined })} />
          </Row>
        </div>

        <TaskNotes
          notes={notes}
          members={members}
          me={me}
          onMe={onMe}
          onAdd={onAddNote}
          onDelete={onDeleteNote}
          composerRef={composerRef}
        />
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-2 border-t border-sep px-3.5">
        <span className="flex-1 truncate text-[11px] text-label-3">Changes are saved as you make them</span>
        <PushButton variant="destructive" size="small" onClick={onDelete} title="⌘⌫">
          <Glyph name="trash" className="size-3.5" />
          Delete
        </PushButton>
      </footer>
    </aside>
  )
}
