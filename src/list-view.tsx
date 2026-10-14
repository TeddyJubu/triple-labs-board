import * as React from "react"

import { columns, describeDue, nextStep, type Member, type Project, type Task, type TaskPriority } from "./pm-data"
import { Avatar, DANGER, Dot, NoteIcon } from "./ui"

/**
 * ListView: the same tasks as the board, as a table grouped by status.
 * Click a row (or press Enter on it) to open the task. ⌘⌫ deletes the focused row,
 * like a focused ticket on the board.
 */

type Sort = "board" | "title" | "priority" | "due" | "owner"

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }
const PRIORITY_INK: Record<TaskPriority, string> = { urgent: DANGER, high: "#9A5A12", normal: "#242723", low: "#6B6F66" }

export interface ListViewProps {
  tasks: Task[]
  projects: Project[]
  members: Member[]
  /** How many notes each task has, by task id. */
  noteCounts: Record<string, number>
  onOpen: (task: Task) => void
  emptyLabel: string
}

const GRID = "grid grid-cols-[5.5rem_minmax(14rem,1fr)_11rem_6rem_9rem_7.5rem_4rem_3rem] items-center gap-x-4"

export function ListView({ tasks, projects, members, noteCounts, onOpen, emptyLabel }: ListViewProps) {
  const [sort, setSort] = React.useState<Sort>("board")
  const projectOf = (t: Task) => projects.find((p) => p.id === t.projectId)
  const memberOf = (t: Task) => members.find((m) => m.id === t.assigneeId)

  const sorted = (list: Task[]) => {
    if (sort === "board") return list
    const copy = [...list]
    if (sort === "title") copy.sort((a, b) => a.title.localeCompare(b.title))
    if (sort === "priority") copy.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority])
    if (sort === "owner") copy.sort((a, b) => (memberOf(a)?.name ?? "~").localeCompare(memberOf(b)?.name ?? "~"))
    if (sort === "due") copy.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))
    return copy
  }

  const Header = ({ id, children, className = "" }: { id?: Sort; children: React.ReactNode; className?: string }) =>
    id ? (
      <button
        type="button"
        onClick={() => setSort(sort === id ? "board" : id)}
        aria-pressed={sort === id}
        className={`flex items-center gap-1 text-left font-mono text-[11px] tracking-wide uppercase hover:text-[#242723] ${sort === id ? "text-[#242723]" : ""} ${className}`}
      >
        {children}
        {sort === id ? <span aria-hidden="true">↓</span> : null}
      </button>
    ) : (
      <span className={className}>{children}</span>
    )

  if (tasks.length === 0) {
    return <p className="flex flex-1 items-center justify-center pb-16 text-sm text-[#6B6F66]">{emptyLabel}</p>
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
      <div className="min-w-[60rem] rounded-2xl border border-[#242723]/10 bg-white/55">
        <div
          className={`${GRID} sticky top-0 z-10 rounded-t-2xl border-b border-[#242723]/10 bg-[#F5F4EE]/95 px-4 py-2.5 font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase backdrop-blur`}
        >
          <Header>Task</Header>
          <Header id="title">Title</Header>
          <Header>Project</Header>
          <Header id="priority">Priority</Header>
          <Header id="owner">Owner</Header>
          <Header id="due">Due</Header>
          <Header className="text-right">Points</Header>
          <Header className="text-right">Notes</Header>
        </div>

        {columns.map((column) => {
          const rows = sorted(tasks.filter((t) => t.status === column.id))
          if (rows.length === 0) return null
          return (
            <section key={column.id} aria-label={column.label}>
              <h3 className="flex items-center gap-2 border-b border-[#242723]/[0.06] bg-[#EFEBE1]/60 px-4 py-1.5 text-xs font-bold">
                {column.label}
                <span className="font-normal text-[#6B6F66]">{rows.length}</span>
              </h3>
              <ul>
                {rows.map((task) => {
                  const project = projectOf(task)
                  const owner = memberOf(task)
                  const due = describeDue(task)
                  const next = nextStep(task)
                  const notes = noteCounts[task.id] ?? 0
                  return (
                    <li key={task.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        data-ticket-id={task.id}
                        aria-label={`${task.key}, ${task.title}, ${task.priority} priority, ${column.label}`}
                        onClick={() => onOpen(task)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault()
                            onOpen(task)
                          }
                        }}
                        className={`${GRID} border-b border-[#242723]/[0.06] px-4 py-2.5 text-sm outline-none hover:bg-[#242723]/[0.03] focus-visible:bg-[#EE8B46]/10 focus-visible:shadow-[inset_3px_0_0_#EE8B46] ${task.status === "done" ? "text-[#6B6F66]" : ""}`}
                      >
                        <span className="font-mono text-xs text-[#6B6F66]">{task.key}</span>
                        <span className="min-w-0">
                          <span className={`block truncate font-semibold ${task.status === "done" ? "line-through decoration-[#9D9F96]" : ""}`}>
                            {task.title}
                          </span>
                          <span className="block truncate text-xs text-[#6B6F66]">
                            <span className="capitalize">{task.type}</span>
                            {" · "}
                            <span style={{ color: next === "Blocked" ? DANGER : undefined }}>{next}</span>
                          </span>
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          {project ? <Dot color={project.color} /> : null}
                          <span className="truncate">{project?.name}</span>
                        </span>
                        <span className="font-semibold capitalize" style={{ color: PRIORITY_INK[task.priority] }}>
                          {task.priority}
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar member={owner} size={20} />
                          <span className="truncate">{owner?.name ?? <span className="text-[#6B6F66]">Unassigned</span>}</span>
                        </span>
                        <span className="truncate" style={{ color: due.late ? DANGER : undefined }}>
                          {due.text || <span className="text-[#9D9F96]">None</span>}
                        </span>
                        <span className="text-right tabular-nums">{task.estimate ?? ""}</span>
                        <span className="flex items-center justify-end gap-1 text-[#6B6F66]">
                          {notes ? (
                            <>
                              <NoteIcon className="size-3.5" />
                              <span className="tabular-nums">{notes}</span>
                            </>
                          ) : null}
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
