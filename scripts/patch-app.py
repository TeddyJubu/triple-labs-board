import sys
p=sys.argv[1]; s=open(p).read()
def R(a,b,count=1):
    global s
    assert a in s, a[:90]; s=s.replace(a,b,count)

R('''import { TaskBoard } from "./task-board"''','''import { bridge, isMac, type Command } from "./bridge"
import { TaskBoard } from "./task-board"''')
R(''' * Tasks are kept in the browser (localStorage, under `storageKey`) so the board
 * survives a reload. To use a real backend, pass `initialTasks` from your server
 * and save in `onChange`; set `storageKey={null}` to switch local saving off.
 *
 * Styling is Tailwind. The interface font is Manrope (loaded by your app, e.g.
 * next/font with `variable: "--font-ui"`); the ticket lettering is Crimson Pro.''',''' * In the Mac app, tasks are saved to a file through `bridge` (electron/preload.cjs),
 * the menus send commands (new task, find, undo, show project…), and the window's
 * title bar is the top of the sidebar and header. In a browser it falls back to
 * localStorage, which is handy while developing.''')
R('''  /** Called with the full task list after every change. */
  onChange?: (tasks: Task[]) => void
  /** localStorage key, or null to keep nothing in the browser. */
  storageKey?: string | null
  className?: string''','''  className?: string''')
R('''export function StudioBoard({
  projects = sampleProjects,
  members = team,
  initialTasks,
  onChange,
  storageKey = "triplelabs-studio-board",
  className,
}: StudioBoardProps) {
  const [tasks, setTasks] = React.useState<Task[]>(() => initialTasks ?? sampleTasks())
''','''/** True when the window is wide enough for the sidebar. */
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
  const [tasks, setTasks] = React.useState<Task[]>([])
  const [ready, setReady] = React.useState(false)
  const [sidebarHidden, setSidebarHidden] = React.useState(false)
  const wide = useWide()
  const showSidebar = wide && !sidebarHidden
  const searchRef = React.useRef<HTMLInputElement>(null)
  // board history for ⌘Z and ⇧⌘Z
  const past = React.useRef<Task[][]>([])
  const future = React.useRef<Task[][]>([])
''')
R('''  const loaded = React.useRef(false)

  // load what this browser saved last time (after the first render, so server and client agree)
  React.useEffect(() => {
    if (storageKey) {
      try {
        const saved = window.localStorage.getItem(storageKey)
        if (saved) setTasks(JSON.parse(saved) as Task[])
      } catch {
        // storage unavailable or unreadable: keep the starting tasks
      }
    }
    loaded.current = true
  }, [storageKey])

  const update = (next: Task[] | ((all: Task[]) => Task[])) => {
    setTasks((all) => {
      const result = typeof next === "function" ? next(all) : next
      if (storageKey) {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(result))
        } catch {
          // saving is a convenience; the board still works without it
        }
      }
      onChange?.(result)
      return result
    })
  }
''','''  // open the saved board; the first launch starts from the sample tasks
  React.useEffect(() => {
    let cancelled = false
    bridge
      .load()
      .then((saved) => {
        if (!cancelled) setTasks(Array.isArray(saved) ? saved : (initialTasks ?? sampleTasks()))
      })
      .catch(() => !cancelled && setTasks(initialTasks ?? sampleTasks()))
      .finally(() => !cancelled && setReady(true))
    return () => {
      cancelled = true
    }
  }, [initialTasks])

  // every change is written to disk straight away; there is no Save command
  React.useEffect(() => {
    if (ready) void bridge.save(tasks)
  }, [tasks, ready])

  // the Dock icon shows how many open tasks are overdue
  const overdue = tasks.filter((t) => t.status !== "done" && t.due && daysUntil(t.due) < 0).length
  React.useEffect(() => bridge.setOverdue(overdue), [overdue])

  // the View menu lists the projects, with ⌘1, ⌘2…
  React.useEffect(() => bridge.setProjects(projects.map((p) => ({ id: p.id, name: p.name }))), [projects])

  const update = (next: Task[] | ((all: Task[]) => Task[])) => {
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
  }
''')
# commands + delete key: insert before `const project = projects.find`
R('''  const project = projects.find((p) => p.id === projectId)''','''  const commandRef = React.useRef<(command: Command) => void>(() => {})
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
        else if (!editing) undo()
        break
      case "redo":
        if (typing) document.execCommand("redo")
        else if (!editing) redo()
        break
      case "reset":
        setEditing(null)
        update(sampleTasks())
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

  const project = projects.find((p) => p.id === projectId)''')
# root container
R('''        "flex h-dvh min-h-0 bg-[#F5F4EE] text-[#242723] [color-scheme:light]",''','''        // the window is see-through so the sidebar can show the desktop's frosted material
        "flex h-dvh min-h-0 text-[#242723] select-none [color-scheme:light]",
        isMac ? "bg-transparent" : "bg-[#EFEDE4]",''')
R('''      {/* sidebar (desktop) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#242723]/10 px-4 py-5 lg:flex">
        <div className="flex items-center gap-2 px-2">''','''      {/* sidebar: its top strip is the window's title bar, with the traffic lights in it */}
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
        <div className="flex items-center gap-2 px-2">''')
R('''        <div className="mt-auto px-2 text-xs text-[#6B6F66]">
          <p>Drag tickets between columns. Click one to edit it.</p>
          <button
            type="button"
            onClick={() => update(sampleTasks())}
            className="mt-2 underline decoration-[#9D9F96] underline-offset-2 hover:text-[#242723]"
          >
            Reset sample data
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="px-4 pt-4 pb-3 lg:px-5 lg:pt-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase lg:hidden">
                Triple Labs · Studio board
              </p>''','''        <div className="mt-auto px-2 pt-6 text-xs leading-relaxed text-[#6B6F66]">
          <p>Drag tickets between columns. Click one to edit it.</p>
          <p className="mt-1">
            <Kbd>⌘N</Kbd> new task · <Kbd>⌘F</Kbd> find · <Kbd>⌘⌫</Kbd> delete · <Kbd>⌘Z</Kbd> undo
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
              ) : null}''')
R('''                <input
                  type="search"''','''                <input
                  ref={searchRef}
                  type="search"''')
R('''                  placeholder="Search tasks"''','''                  placeholder="Search tasks  ⌘F"''')
open(p,'w').write(s)
print('patched')
