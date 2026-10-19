import * as React from "react"

import { projectColors, suggestKey, type Project } from "./pm-data"
import { ProjectBadge, PushButton, textField } from "./ui"

/**
 * Adding or editing a project, as a Mac sheet.
 *
 * The code (SUP in SUP-14) is chosen once, when the project is added: every task number
 * the team has written down or said out loud depends on it, so it never changes afterwards.
 */

interface ProjectSheetProps {
  /** The project being edited; absent when adding one. */
  project?: Project
  /** Every project, archived ones too: codes must be unique across all of them. */
  all: Project[]
  /** How many tasks and notes the project has, for the Delete button. */
  usage?: { tasks: number; notes: number }
  onSave: (project: Project) => void
  onArchive?: (archived: boolean) => void
  onDelete?: () => void
  onClose: () => void
}

const CODE = /^[A-Z0-9]{1,8}$/

export function ProjectSheet({ project, all, usage, onSave, onArchive, onDelete, onClose }: ProjectSheetProps) {
  const adding = !project
  const taken = React.useMemo(() => new Set(all.filter((p) => p.id !== project?.id).map((p) => p.key)), [all, project])
  const [name, setName] = React.useState(project?.name ?? "")
  const [client, setClient] = React.useState(project?.client ?? "")
  const [code, setCode] = React.useState(project?.key ?? "")
  const [codeTouched, setCodeTouched] = React.useState(false)
  const [color, setColor] = React.useState(
    project?.color ?? projectColors.find((c) => !all.some((p) => !p.archived && p.color === c)) ?? projectColors[all.length % projectColors.length]
  )
  const nameRef = React.useRef<HTMLInputElement>(null)
  const sheetRef = React.useRef<HTMLFormElement>(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose

  // while adding, the code follows the name until someone types their own
  const shownCode = adding && !codeTouched ? (name.trim() ? suggestKey(name, taken) : "") : code
  const codeProblem = !adding
    ? ""
    : !shownCode
      ? ""
      : !CODE.test(shownCode)
        ? "Up to 8 capital letters or digits."
        : taken.has(shownCode)
          ? "Another project already uses this code."
          : ""
  const canSave = name.trim().length > 0 && (!adding || (shownCode.length > 0 && !codeProblem))

  React.useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    nameRef.current?.focus()
    nameRef.current?.select()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        closeRef.current()
      }
      if (e.key === "Tab" && sheetRef.current) {
        const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>("input, button:not(:disabled)"))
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

  const save = () => {
    if (!canSave) return
    const base: Project = project ?? {
      id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      key: shownCode,
      name: "",
      client: "",
      color,
      createdAt: new Date().toISOString(),
    }
    onSave({ ...base, name: name.trim(), client: client.trim(), color })
  }

  const empty = !usage || (usage.tasks === 0 && usage.notes === 0)
  const preview = { name: name.trim() || "?", color }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh]">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/[0.12] animate-[fade_240ms_ease-out]" />
      <form
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-title"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        className="glass glass-strong relative flex h-fit w-[480px] max-w-[calc(100%-2rem)] flex-col gap-4 rounded-[26px] p-6 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <div className="flex items-center gap-4">
          <ProjectBadge project={preview} size={48} />
          <div className="min-w-0">
            <h2 id="project-title" className="text-[13px] font-bold">
              {adding ? "New project" : `Edit ${project.name}`}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-label-2">
              {adding
                ? "A client engagement or internal piece of work. Everyone on the team sees it."
                : `${usage?.tasks ?? 0} ${usage?.tasks === 1 ? "task" : "tasks"}, ${usage?.notes ?? 0} ${usage?.notes === 1 ? "note" : "notes"}.`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 pl-16">
          <label htmlFor="project-name" className="text-right text-[13px]">
            Name:
          </label>
          <input
            id="project-name"
            ref={nameRef}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Shopify support desk"
            className={textField}
          />

          <label htmlFor="project-client" className="text-right text-[13px]">
            Client:
          </label>
          <input
            id="project-client"
            value={client}
            maxLength={80}
            onChange={(e) => setClient(e.target.value)}
            placeholder="Optional"
            className={textField}
          />

          <label htmlFor="project-code" className="text-right text-[13px]">
            Code:
          </label>
          <input
            id="project-code"
            value={shownCode}
            readOnly={!adding}
            maxLength={8}
            onChange={(e) => {
              setCodeTouched(true)
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
            }}
            aria-invalid={!!codeProblem}
            className={`${textField} w-28 font-mono ${!adding ? "opacity-60" : ""} ${codeProblem ? "shadow-[0_0_0_1px_var(--danger)]" : ""}`}
          />
          <span />
          <p className="-mt-1 text-[11px]" style={{ color: codeProblem ? "var(--danger)" : "var(--label-2)" }}>
            {codeProblem ||
              (adding
                ? `Tasks will be numbered ${shownCode || "ABC"}-1, ${shownCode || "ABC"}-2… It can't be changed later.`
                : "Task numbers use this code, so it stays as it is.")}
          </p>

          <span className="text-right text-[13px]">Colour:</span>
          <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1.5">
            {projectColors.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                style={{ background: c }}
                className={`size-6 rounded-full transition-transform active:scale-90 ${color === c ? "ring-2 ring-label ring-offset-2 ring-offset-[var(--glass-strong)]" : ""}`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          {!adding && onArchive ? (
            <PushButton onClick={() => onArchive(!project.archived)} title={project.archived ? "Show it in the sidebar again" : "Hide it from the sidebar and from All Projects; keep its tasks and notes"}>
              {project.archived ? "Unarchive" : "Archive"}
            </PushButton>
          ) : null}
          {!adding && onDelete ? (
            <PushButton
              variant="destructive"
              disabled={!empty}
              onClick={onDelete}
              title={empty ? "Delete this project" : "Only an empty project can be deleted. Archive it instead, or move its tasks to another project first."}
            >
              Delete
            </PushButton>
          ) : null}
          <span className="flex-1" />
          <PushButton onClick={onClose}>Cancel</PushButton>
          <PushButton type="submit" variant="primary" disabled={!canSave}>
            {adding ? "Add Project" : "Save"}
          </PushButton>
        </div>
      </form>
    </div>
  )
}
