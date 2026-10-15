import re
p='src/studio-app.tsx'; s=open(p).read()
def R(a,b):
    global s
    assert a in s, a[:100]; s=s.replace(a,b,1)
def CUT(start, end):
    """remove text from start marker up to (not including) end marker"""
    global s
    i=s.index(start); j=s.index(end,i); s=s[:i]+s[j:]

# ---- imports
R('''import { bridge, isMac, type Command } from "./bridge"
import { TaskBoard } from "./task-board"
import {
  columns,
  daysUntil,
  priorities,
  sampleProjects,
  sampleTasks,
  taskTypes,
  team,
  type Member,
  type Project,
  type Task,
  type TaskStatus,
} from "./pm-data"''','''import { bridge, isMac, type Command, type View } from "./bridge"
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
  sampleTasks,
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
import { Avatar, Dot, Kbd, KeyIcon, ORANGE, fieldClass } from "./ui"''')

# ---- drop local helpers now in ui.tsx
CUT('const ORANGE = "#EE8B46"\n', 'type Editing =')
CUT('function Avatar({ member, size = 24 }', '/** The standard Mac sidebar toggle. */')
CUT('function Kbd({ children }', '/** True when the window is wide enough')
CUT('const fieldClass =\n', 'function Field({ label, children }')

# ---- state: one saved document instead of a task list
R('''  const [tasks, setTasks] = React.useState<Task[]>([])
  const [ready, setReady] = React.useState(false)''','''  const [data, setData] = React.useState<BoardData>({ version: 2, tasks: [], notes: [], credentials: {} })
  const tasks = data.tasks
  const [ready, setReady] = React.useState(false)
  const [view, setView] = React.useState<View>("board")
  const [me, setMe] = useMe(members)
  const [linking, setLinking] = React.useState<Project | null>(null)
  const [message, setMessage] = React.useState("")
  const composerRef = React.useRef<HTMLTextAreaElement>(null)''')
R('''  const past = React.useRef<Task[][]>([])
  const future = React.useRef<Task[][]>([])''','''  const past = React.useRef<BoardData[]>([])
  const future = React.useRef<BoardData[]>([])''')
R('''      .then((saved) => {
        if (!cancelled) setTasks(Array.isArray(saved) ? saved : (initialTasks ?? sampleTasks()))
      })
      .catch(() => !cancelled && setTasks(initialTasks ?? sampleTasks()))''','''      .then((saved) => {
        if (cancelled) return
        const start = sampleData()
        setData(toBoardData(saved) ?? (initialTasks ? { ...start, tasks: initialTasks } : start))
      })
      .catch(() => !cancelled && setData(sampleData()))''')
R('''    if (ready) void bridge.save(tasks)
  }, [tasks, ready])''','''    if (ready) void bridge.save(data)
  }, [data, ready])''')
R('''  const update = (next: Task[] | ((all: Task[]) => Task[])) => {
    setTasks((all) => {
      const result = typeof next === "function" ? next(all) : next
      if (result !== all) {
        past.current = [...past.current.slice(-99), all]
        future.current = []
      }
      return result
    })
  }

  const undo = () => {
    const previous = past.current.pop()
    if (!previous) return
    setTasks((all) => {
      future.current.push(all)
      return previous
    })
  }
  const redo = () => {
    const next = future.current.pop()
    if (!next) return
    setTasks((all) => {
      past.current.push(all)
      return next
    })
  }''','''  /** Every change to the board goes through here, so ⌘Z can step back through it. */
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
  }''')
R('''      case "reset":
        setEditing(null)
        update(sampleTasks())
        break''','''      case "reset":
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
        break''')
R('''      if (typing) document.execCommand("undo")
        else if (!editing) undo()''','''      if (typing) document.execCommand("undo")
        else if (!editing && !linking) undo()''')
R('''      if (typing) document.execCommand("redo")
        else if (!editing) redo()''','''      if (typing) document.execCommand("redo")
        else if (!editing && !linking) redo()''')
# the command handler reads `project`, defined further down: move the lookup up
R('''  const commandRef = React.useRef<(command: Command) => void>(() => {})''','''  const project = projects.find((p) => p.id === projectId)
  // the menu can only open credentials for a chosen project
  React.useEffect(() => bridge.setProjects(projects.map((p) => ({ id: p.id, name: p.name }))), [projects])
  React.useEffect(() => bridge.setCurrentProject?.(project ? project.id : null), [project])

  const commandRef = React.useRef<(command: Command) => void>(() => {})''')
R('''  const project = projects.find((p) => p.id === projectId)
  const inScope''','''  const inScope''')
R('''  // the View menu lists the projects, with ⌘1, ⌘2…
  React.useEffect(() => bridge.setProjects(projects.map((p) => ({ id: p.id, name: p.name }))), [projects])
''','')
R('''  const visible = words
    ? inScope.filter((t) => `${t.key} ${t.title} ${t.description}`.toLowerCase().includes(words))
    : inScope
''','''  const visible = words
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
''')

# ---- header: credentials button next to New task, and the view switcher
R('''            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <span className="sr-only">Search tasks</span>''','''            <div className="flex w-full items-center gap-2 sm:w-auto">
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
                <span className="sr-only">Search</span>''')
R('''                  placeholder="Search tasks  ⌘F"''','''                  placeholder={view === "notes" ? "Search notes  ⌘F" : "Search tasks  ⌘F"}''')
R('''                onClick={() => setEditing({ mode: "new", task: newTask() })}
                className="h-10 shrink-0 rounded-2xl''','''                onClick={() => {
                  if (view === "notes") composerRef.current?.focus()
                  else setEditing({ mode: "new", task: newTask() })
                }}
                className="h-10 shrink-0 rounded-2xl''')
R('''                New task
              </button>''','''                {view === "notes" ? "New note" : "New task"}
              </button>''')
R('''          {/* filters: projects on phones, people everywhere */}
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-1">''','''          {/* view switcher, then filters: projects when the sidebar is hidden, people always */}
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
            <span aria-hidden="true" className="w-px shrink-0 bg-[#242723]/15" />''')
R('''            {[{ id: "all", name: "Everyone" }, ...members, { id: "none", name: "Unassigned" }].map((m) => {''','''            {[{ id: "all", name: "Everyone" }, ...members, ...(view === "notes" ? [] : [{ id: "none", name: "Unassigned" }])].map((m) => {''')

# ---- main content
R('''        <TaskBoard
          className="min-h-0 flex-1"
          tasks={visible}
          columns={columns}
          projects={projects}
          members={members}
          onMove={move}
          onOpen={(task) => setEditing({ mode: "edit", task })}
          emptyLabel={words ? "No matches" : "Nothing here"}
        />''','''        {view === "board" ? (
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
        )}''')

# ---- task panel gets the ticket's notes
R('''          existing={tasks}
          onSave={save}''','''          existing={tasks}
          notes={data.notes.filter((n) => n.taskId === editing.task.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))}
          me={me}
          onMe={setMe}
          onAddNote={(body) => addNote(editing.task.projectId, body, tasks.find((t) => t.id === editing.task.id) ?? editing.task)}
          onDeleteNote={deleteNote}
          onSave={save}''')
R('''      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- task panel */''','''      ) : null}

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

/* ---------------------------------------------------------------- task panel */''')
R('''  existing: Task[]
  onSave: (task: Task) => void''','''  existing: Task[]
  notes: Note[]
  me: string
  onMe: (id: string) => void
  onAddNote: (body: string) => void
  onDeleteNote: (id: string) => void
  onSave: (task: Task) => void''')
R('''function TaskPanel({ editing, projects, members, existing, onSave, onDelete, onClose }: TaskPanelProps) {''','''function TaskPanel({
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
}: TaskPanelProps) {''')
# notes go under the fields, inside the scrolling area
R('''                Blocked
              </label>
            </div>
          </div>''','''                Blocked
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
          </div>''')
# the panel's Escape must not close it while typing a note? Escape closes either way (Mac sheets do).
# sidebar hint
R('''            <Kbd>⌘N</Kbd> new task · <Kbd>⌘F</Kbd> find · <Kbd>⌘⌫</Kbd> delete · <Kbd>⌘Z</Kbd> undo''','''            <Kbd>⌘N</Kbd> new task · <Kbd>⇧⌘N</Kbd> new note · <Kbd>⌘F</Kbd> find · <Kbd>⌘⌫</Kbd> delete · <Kbd>⌘Z</Kbd> undo''')
open(p,'w').write(s)
print("patched")
