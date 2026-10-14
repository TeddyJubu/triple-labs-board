import * as React from "react"

import { timeAgo, type CredentialsLink, type Member, type Note, type Project, type Task } from "./pm-data"
import { Avatar, DANGER, Dot, Eyebrow, KeyIcon, NoteIcon, primaryButton, secondaryButton } from "./ui"

/**
 * Notes: anyone can write a note on any ticket, to remember something. Every note
 * also appears on its project's Notes page, along with notes written on the project
 * itself. Notes are not for passwords: those belong in the project's credentials note.
 */

/* ---------------------------------------------------------------- who is writing */

const ME_KEY = "triplelabs-me"

/** Who is using this Mac, remembered between launches. */
export function useMe(members: Member[]) {
  const [me, setMeState] = React.useState<string>(() => {
    try {
      return window.localStorage.getItem(ME_KEY) ?? ""
    } catch {
      return ""
    }
  })
  const setMe = (id: string) => {
    setMeState(id)
    try {
      window.localStorage.setItem(ME_KEY, id)
    } catch {
      // not remembered; asked again next launch
    }
  }
  return [members.some((m) => m.id === me) ? me : "", setMe] as const
}

/* ---------------------------------------------------------------- writing a note */

interface ComposerProps {
  members: Member[]
  me: string
  onMe: (id: string) => void
  onPost: (body: string) => void
  placeholder: string
  /** Lets the writer pick the project (on the all-projects Notes page). */
  projectPicker?: { projects: Project[]; value: string; onChange: (id: string) => void }
  composerRef?: React.Ref<HTMLTextAreaElement>
}

export function NoteComposer({ members, me, onMe, onPost, placeholder, projectPicker, composerRef }: ComposerProps) {
  const [body, setBody] = React.useState("")
  const looksSecret = /\b(password|passwd|pwd|api[_ -]?key|secret|token)\b\s*[:=]/i.test(body)
  const canPost = body.trim().length > 0 && !!me && (!projectPicker || !!projectPicker.value)

  const post = () => {
    if (!canPost) return
    onPost(body.trim())
    setBody("")
  }

  return (
    <div className="rounded-2xl border border-[#242723]/12 bg-white/80 p-3 focus-within:border-[#EE8B46] focus-within:ring-2 focus-within:ring-[#EE8B46]/25">
      <textarea
        ref={composerRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          // ⌘↩ posts, as in Mail and Messages
          if (e.key === "Enter" && e.metaKey) {
            e.preventDefault()
            post()
          }
        }}
        rows={2}
        placeholder={placeholder}
        className="block w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-[#8A8D84] [field-sizing:content] min-h-[2.75rem]"
      />
      {looksSecret ? (
        <p className="mt-1 text-xs font-semibold" style={{ color: DANGER }}>
          This looks like a password or key. Keep those in the project's credentials note, not here.
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-[#6B6F66]">
          As
          <select
            value={me}
            onChange={(e) => onMe(e.target.value)}
            className="h-7 rounded-lg border border-[#242723]/15 bg-white px-1.5 text-xs font-semibold text-[#242723] outline-none focus:border-[#EE8B46]"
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
        {projectPicker ? (
          <label className="flex items-center gap-1.5 text-xs text-[#6B6F66]">
            on
            <select
              value={projectPicker.value}
              onChange={(e) => projectPicker.onChange(e.target.value)}
              className="h-7 max-w-44 rounded-lg border border-[#242723]/15 bg-white px-1.5 text-xs font-semibold text-[#242723] outline-none focus:border-[#EE8B46]"
            >
              <option value="" disabled>
                Choose a project
              </option>
              {projectPicker.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <span className="ml-auto hidden text-[11px] text-[#9D9F96] sm:inline">⌘↩</span>
        <button type="button" onClick={post} disabled={!canPost} className={`${primaryButton} h-8 rounded-xl px-3`}>
          Add note
        </button>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- one note */

interface NoteItemProps {
  note: Note
  members: Member[]
  me: string
  project?: Project
  /** The ticket it was written on, if it still exists. */
  task?: Task
  showTicket?: boolean
  onOpenTicket?: (task: Task) => void
  onDelete: (id: string) => void
}

export function NoteItem({ note, members, me, project, task, showTicket, onOpenTicket, onDelete }: NoteItemProps) {
  const author = members.find((m) => m.id === note.authorId)
  const [confirm, setConfirm] = React.useState(false)
  const written = new Date(note.createdAt)
  return (
    <article className="group flex gap-3 rounded-2xl border border-[#242723]/[0.08] bg-white/70 p-3.5">
      <Avatar member={author} size={28} />
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <span className="text-sm font-bold">{author?.name ?? "Someone"}</span>
          <time dateTime={note.createdAt} title={written.toLocaleString()} className="text-[#6B6F66]">
            {timeAgo(note.createdAt)}
          </time>
          {project ? (
            <span className="flex items-center gap-1.5 text-[#6B6F66]">
              <Dot color={project.color} />
              {project.name}
            </span>
          ) : null}
        </header>
        {showTicket && note.taskId ? (
          task && onOpenTicket ? (
            <button
              type="button"
              onClick={() => onOpenTicket(task)}
              className="mt-1 max-w-full truncate rounded-md bg-[#EFEBE1] px-1.5 py-0.5 text-left text-xs font-semibold hover:bg-[#E7E1D3] focus-visible:outline-2 focus-visible:outline-[#EE8B46]"
            >
              <span className="font-mono font-normal text-[#6B6F66]">{task.key}</span> {task.title}
            </button>
          ) : (
            <span className="mt-1 inline-block max-w-full truncate rounded-md bg-[#EFEBE1]/60 px-1.5 py-0.5 text-xs text-[#6B6F66]">
              <span className="font-mono">{note.taskKey}</span> {note.taskTitle} (deleted)
            </span>
          )
        ) : null}
        <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap select-text">{note.body}</p>
      </div>
      {note.authorId === me ? (
        <button
          type="button"
          onClick={() => (confirm ? onDelete(note.id) : setConfirm(true))}
          onBlur={() => setConfirm(false)}
          aria-label="Delete note"
          className={[
            "h-7 shrink-0 self-start rounded-lg px-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[#EE8B46]",
            confirm
              ? "bg-[#B23A26] text-white"
              : "text-[#B23A26] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#B23A26]/[0.08]",
          ].join(" ")}
        >
          {confirm ? "Delete?" : "Delete"}
        </button>
      ) : null}
    </article>
  )
}

/* ---------------------------------------------------------------- notes inside the task panel */

interface TaskNotesProps {
  task: Task
  notes: Note[]
  members: Member[]
  me: string
  onMe: (id: string) => void
  onAdd: (body: string) => void
  onDelete: (id: string) => void
  isNew: boolean
}

export function TaskNotes({ notes, members, me, onMe, onAdd, onDelete, isNew }: TaskNotesProps) {
  return (
    <section aria-labelledby="task-notes-title" className="flex flex-col gap-3 border-t border-[#242723]/10 pt-5">
      <h3 id="task-notes-title" className="flex items-center gap-2">
        <NoteIcon className="size-4 text-[#6B6F66]" />
        <Eyebrow>Notes{notes.length ? ` · ${notes.length}` : ""}</Eyebrow>
      </h3>
      {isNew ? (
        <p className="text-sm text-[#6B6F66]">Add the task first, then notes can be added to it.</p>
      ) : (
        <>
          {notes.map((n) => (
            <NoteItem key={n.id} note={n} members={members} me={me} onDelete={onDelete} />
          ))}
          <NoteComposer
            members={members}
            me={me}
            onMe={onMe}
            onPost={onAdd}
            placeholder={notes.length ? "Add another note" : "Something to remember about this task"}
          />
          <p className="text-xs text-[#6B6F66]">Notes are saved straight away and also appear on the project's Notes page.</p>
        </>
      )}
    </section>
  )
}

/* ---------------------------------------------------------------- the Notes page */

interface NotesViewProps {
  notes: Note[]
  tasks: Task[]
  projects: Project[]
  members: Member[]
  /** "all" or a project id. */
  projectId: string
  me: string
  onMe: (id: string) => void
  onAdd: (projectId: string, body: string) => void
  onDelete: (id: string) => void
  onOpenTicket: (task: Task) => void
  credentials?: CredentialsLink
  onOpenCredentials: () => void
  onEditCredentials: () => void
  composerRef: React.Ref<HTMLTextAreaElement>
  emptyLabel: string
}

export function NotesView({
  notes,
  tasks,
  projects,
  members,
  projectId,
  me,
  onMe,
  onAdd,
  onDelete,
  onOpenTicket,
  credentials,
  onOpenCredentials,
  onEditCredentials,
  composerRef,
  emptyLabel,
}: NotesViewProps) {
  const project = projects.find((p) => p.id === projectId)
  const [target, setTarget] = React.useState("")
  const [filter, setFilter] = React.useState<"all" | "tickets" | "project">("all")
  const shown = notes
    .filter((n) => filter === "all" || (filter === "tickets" ? !!n.taskId : !n.taskId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        {project ? (
          <CredentialsCard
            project={project}
            credentials={credentials}
            onOpen={onOpenCredentials}
            onEdit={onEditCredentials}
          />
        ) : null}

        <NoteComposer
          composerRef={composerRef}
          members={members}
          me={me}
          onMe={onMe}
          onPost={(body) => onAdd(project ? project.id : target, body)}
          placeholder={project ? `Something to remember about ${project.name}` : "Something to remember"}
          projectPicker={project ? undefined : { projects, value: target, onChange: setTarget }}
        />

        <div className="flex items-center gap-1 self-start rounded-xl bg-[#242723]/[0.05] p-0.5 text-xs font-semibold">
          {(
            [
              ["all", "All notes"],
              ["tickets", "On tickets"],
              ["project", "On the project"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`h-7 rounded-[10px] px-3 ${filter === id ? "bg-white shadow-[0_1px_2px_rgba(36,39,35,0.12)]" : "text-[#6B6F66] hover:text-[#242723]"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#6B6F66]">{emptyLabel}</p>
        ) : (
          shown.map((n) => (
            <NoteItem
              key={n.id}
              note={n}
              members={members}
              me={me}
              project={project ? undefined : projects.find((p) => p.id === n.projectId)}
              task={tasks.find((t) => t.id === n.taskId)}
              showTicket
              onOpenTicket={onOpenTicket}
              onDelete={onDelete}
            />
          ))
        )}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- credentials */

interface CredentialsCardProps {
  project: Project
  credentials?: CredentialsLink
  onOpen: () => void
  onEdit: () => void
}

/** The project's credentials: a pointer to a shared note in Apple Notes. */
export function CredentialsCard({ project, credentials, onOpen, onEdit }: CredentialsCardProps) {
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#242723]/10 bg-[#EFEBE1]/70 p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#242723] text-[#F5F4EE]">
        <KeyIcon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-bold">Credentials</h3>
        <p className="truncate text-xs text-[#6B6F66]">
          {credentials ? (
            <>
              In Apple Notes: <span className="font-semibold text-[#242723]">{credentials.noteTitle}</span>
            </>
          ) : (
            `Link ${project.name}'s shared Apple Note of logins and keys`
          )}
        </p>
      </div>
      {credentials ? (
        <>
          <button type="button" onClick={onEdit} className={secondaryButton}>
            Edit link
          </button>
          <button type="button" onClick={onOpen} className={primaryButton}>
            Open in Notes
          </button>
        </>
      ) : (
        <button type="button" onClick={onEdit} className={primaryButton}>
          Link a note
        </button>
      )}
    </section>
  )
}
