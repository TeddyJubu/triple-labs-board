import * as React from "react"

import { columns, describeDue, nextStep, type Member, type Project, type Task, type TaskPriority } from "./pm-data"
import { Avatar, Glyph, ProjectBadge } from "./ui"

/**
 * ListView: the board's tasks as a Mac table, grouped by status.
 *
 * Click a row to select it (the inspector shows it); ↑ and ↓ move the selection,
 * Return opens the inspector's title, and a right-click opens the task's menu.
 * Click a column heading to sort; click again to reverse, a third time to stop.
 */

type SortKey = "title" | "project" | "priority" | "owner" | "due" | "points"
type Sort = { key: SortKey; descending: boolean } | null

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }

export interface ListViewProps {
  tasks: Task[]
  projects: Project[]
  members: Member[]
  /** How many notes each task has, by task id. */
  noteCounts: Record<string, number>
  selectedId: string | null
  onSelect: (task: Task | null) => void
  /** Return or double-click: go to the inspector. */
  onOpen: (task: Task) => void
  onMenu: (task: Task, at: { x: number; y: number }) => void
  searching: boolean
  showProject: boolean
}

export function ListView({
  tasks,
  projects,
  members,
  noteCounts,
  selectedId,
  onSelect,
  onOpen,
  onMenu,
  searching,
  showProject,
}: ListViewProps) {
  const [sort, setSort] = React.useState<Sort>(null)
  const [focused, setFocused] = React.useState(false)
  const tableRef = React.useRef<HTMLDivElement>(null)
  const projectOf = (t: Task) => projects.find((p) => p.id === t.projectId)
  const memberOf = (t: Task) => members.find((m) => m.id === t.assigneeId)

  const value = (t: Task, key: SortKey): string | number => {
    switch (key) {
      case "title":
        return t.title.toLowerCase()
      case "project":
        return projectOf(t)?.name.toLowerCase() ?? "~"
      case "priority":
        return PRIORITY_RANK[t.priority]
      case "owner":
        return memberOf(t)?.name.toLowerCase() ?? "~"
      case "due":
        return t.due ?? "9999"
      case "points":
        return t.estimate ?? -1
    }
  }
  const ordered = (list: Task[]) => {
    if (!sort) return list
    const sign = sort.descending ? -1 : 1
    return [...list].sort((a, b) => {
      const x = value(a, sort.key)
      const y = value(b, sort.key)
      return (x < y ? -1 : x > y ? 1 : 0) * sign
    })
  }

  const groups = columns
    .map((column) => ({ column, rows: ordered(tasks.filter((t) => t.status === column.id)) }))
    .filter((g) => g.rows.length > 0)
  const flat = groups.flatMap((g) => g.rows)

  // keep the selected row in view as it moves
  React.useEffect(() => {
    if (!selectedId) return
    tableRef.current?.querySelector(`[data-row="${selectedId}"]`)?.scrollIntoView({ block: "nearest" })
  }, [selectedId])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.metaKey || event.altKey || event.ctrlKey) return
    const at = flat.findIndex((t) => t.id === selectedId)
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const next = event.key === "ArrowDown" ? Math.min(flat.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1)
      if (flat[next]) onSelect(flat[next])
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault()
      const t = event.key === "Home" ? flat[0] : flat[flat.length - 1]
      if (t) onSelect(t)
    } else if (event.key === "Enter" && at >= 0) {
      event.preventDefault()
      onOpen(flat[at])
    }
  }

  const heading = (key: SortKey | null, label: string, align: "left" | "right" = "left") => {
    const on = key && sort?.key === key
    const content = (
      <>
        <span className="truncate">{label}</span>
        {on ? <Glyph name="chevronDown" className={`size-3 ${sort?.descending ? "rotate-180" : ""}`} /> : null}
      </>
    )
    return (
      <div role="columnheader" aria-sort={on ? (sort?.descending ? "descending" : "ascending") : undefined} className="min-w-0">
        {key ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() =>
              setSort((s) => (s?.key !== key ? { key, descending: false } : s.descending ? null : { key, descending: true }))
            }
            className={[
              "flex h-full w-full items-center gap-1 px-2 hover:bg-fill",
              align === "right" ? "justify-end" : "",
              on ? "font-semibold text-label" : "",
            ].join(" ")}
          >
            {content}
          </button>
        ) : (
          <span className={`flex h-full items-center px-2 ${align === "right" ? "justify-end" : ""}`}>{content}</span>
        )}
      </div>
    )
  }

  const grid = showProject
    ? "grid grid-cols-[minmax(15rem,1fr)_minmax(8rem,11rem)_5.5rem_7.5rem_7rem_3.75rem_3.5rem]"
    : "grid grid-cols-[minmax(15rem,1fr)_5.5rem_7.5rem_7rem_3.75rem_3.5rem]"

  if (tasks.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 pb-16 text-center">
        <Glyph name="list" className="size-8 text-label-3" />
        <p className="text-[13px] font-semibold">{searching ? "No tasks match your search" : "No tasks here"}</p>
        <p className="text-xs text-label-2">{searching ? "Try fewer words." : "Press ⌘N to add one."}</p>
      </div>
    )
  }

  return (
    <div
      ref={tableRef}
      role="grid"
      aria-label="Tasks"
      aria-rowcount={flat.length}
      tabIndex={0}
      aria-activedescendant={selectedId ? `row-${selectedId}` : undefined}
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null)
      }}
      className="mt-[62px] min-h-0 flex-1 overflow-auto outline-none"
    >
      <div className="min-w-[44rem]">
        {/* the column headings stay put above the rows; rows never slide under the toolbar */}
        <div className="canvas sticky top-0 z-20 pt-1 pb-1.5">
        <div
          role="row"
          className={`${grid} glass glass-strong relative mx-2 h-8 rounded-full px-1.5 text-xs text-label-2 [&>*+*]:border-l [&>*+*]:border-sep`}
        >
          {heading("title", "Title")}
          {showProject ? heading("project", "Project") : null}
          {heading("priority", "Priority")}
          {heading("owner", "Owner")}
          {heading("due", "Due")}
          {heading("points", "Points", "right")}
          {heading(null, "Notes", "right")}
        </div>
        </div>

        {groups.map(({ column, rows }) => (
          <div role="rowgroup" key={column.id} aria-label={column.label}>
            <div
              role="row"
              className="flex h-9 items-end gap-1.5 px-4 pb-1.5 text-xs font-semibold text-label-2"
            >
              <span role="gridcell">{column.label}</span>
              <span className="font-normal text-label-3 tabular-nums">{rows.length}</span>
            </div>
            {rows.map((task, i) => {
              const selected = task.id === selectedId
              const strong = selected && focused
              const project = projectOf(task)
              const owner = memberOf(task)
              const due = describeDue(task)
              const next = nextStep(task)
              const notes = noteCounts[task.id] ?? 0
              const done = task.status === "done"
              // inside a highlighted row, every colour gives way to the highlight's own
              const tone = (normal: string) => (strong ? "text-on-accent" : normal)
              return (
                <div
                  key={task.id}
                  id={`row-${task.id}`}
                  role="row"
                  data-row={task.id}
                  data-ticket-id={task.id}
                  aria-selected={selected}
                  onMouseDown={() => onSelect(task)}
                  onDoubleClick={() => onOpen(task)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    onSelect(task)
                    onMenu(task, { x: e.clientX, y: e.clientY })
                  }}
                  className={[
                    grid,
                    "mx-2 h-8 items-center rounded-[10px] text-[13px]",
                    strong ? "bg-accent" : selected ? "bg-fill-3" : i % 2 ? "bg-fill" : "",
                  ].join(" ")}
                >
                  <div role="gridcell" className="flex min-w-0 items-center gap-2 px-2">
                    <span className={`w-[52px] shrink-0 font-mono text-[11px] ${tone("text-label-3")}`}>{task.key}</span>
                    <span className={`truncate ${done ? `line-through ${tone("text-label-2")}` : ""} ${strong ? "font-medium" : ""}`}>
                      {task.title || <span className={tone("text-label-3")}>Untitled task</span>}
                    </span>
                    {next === "Blocked" ? (
                      <span className={`shrink-0 rounded-[4px] px-1 text-[11px] font-medium ${strong ? "bg-black/10" : "bg-danger/12 text-danger"}`}>
                        Blocked
                      </span>
                    ) : null}
                  </div>
                  {showProject ? (
                    <div role="gridcell" className={`flex min-w-0 items-center gap-1.5 px-2 ${tone("text-label-2")}`}>
                      <ProjectBadge project={project} size={14} />
                      <span className="truncate">{project?.name}</span>
                    </div>
                  ) : null}
                  <div
                    role="gridcell"
                    className={`px-2 capitalize ${
                      strong
                        ? ""
                        : task.priority === "urgent"
                          ? "font-medium text-danger"
                          : task.priority === "high"
                            ? "text-accent-ink"
                            : task.priority === "low"
                              ? "text-label-2"
                              : ""
                    }`}
                  >
                    {task.priority}
                  </div>
                  <div role="gridcell" className="flex min-w-0 items-center gap-1.5 px-2">
                    <Avatar member={owner} size={18} />
                    <span className={`truncate ${owner ? "" : tone("text-label-3")}`}>{owner?.name ?? "Unassigned"}</span>
                  </div>
                  <div role="gridcell" className={`truncate px-2 ${due.late && !strong ? "text-danger" : due.text ? "" : tone("text-label-3")}`}>
                    {due.text || "None"}
                  </div>
                  <div role="gridcell" className={`px-2 text-right tabular-nums ${tone("text-label-2")}`}>
                    {task.estimate ?? ""}
                  </div>
                  <div role="gridcell" className={`flex items-center justify-end gap-1 px-2 tabular-nums ${tone("text-label-2")}`}>
                    {notes ? (
                      <>
                        <Glyph name="note" className="size-3.5" label={`${notes} ${notes === 1 ? "note" : "notes"}`} />
                        {notes}
                      </>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
        <div className="h-6" />
      </div>
    </div>
  )
}
