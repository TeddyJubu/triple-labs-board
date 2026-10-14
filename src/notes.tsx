import * as React from "react"

import { timeAgo, type CredentialsLink, type Member, type Note, type Project, type Task } from "./pm-data"
import { Avatar, Glyph, PopUp, ProjectBadge, PushButton, Segmented } from "./ui"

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

/** "Today", "Yesterday", or the date, for grouping notes by day. */
function dayLabel(iso: string) {
  const day = new Date(iso)
  const today = new Date()
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((start(today) - start(day)) / 86_400_000)
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return day.toLocaleDateString("en-US", { weekday: "long" })
  return day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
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
  compact?: boolean
}

const SECRET = /\b(password|passwd|pwd|pin|api[_ -]?key|secret|token)\b\s*[:=]/i

export function NoteComposer({ members, me, onMe, onPost, placeholder, projectPicker, composerRef, compact }: ComposerProps) {
  const [body, setBody] = React.useState("")
  const author = members.find((m) => m.id === me)
  const looksSecret = SECRET.test(body)
  const canPost = body.trim().length > 0 && !!me && (!projectPicker || !!projectPicker.value)
  const active = body.length > 0

  const post = () => {
    if (!canPost) return
    onPost(body.trim())
    setBody("")
  }

  return (
    <div
      className={[
        "relative rounded-[16px] transition-shadow focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_45%,transparent)]",
        compact ? "bg-glass-inset p-2 shadow-control" : "glass p-3",
      ].join(" ")}
    >
      <div className="flex items-start gap-2.5">
        <span className="pt-px">
          <Avatar member={author} size={compact ? 20 : 24} />
        </span>
        <textarea
          ref={composerRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            // ⌘↩ adds the note, as in Mail and Messages
            if (e.key === "Enter" && e.metaKey) {
              e.preventDefault()
              post()
            }
            if (e.key === "Escape" && body) {
              e.stopPropagation()
              setBody("")
            }
          }}
          rows={1}
          aria-label="New note"
          placeholder={placeholder}
          className="block min-h-6 w-full resize-none bg-transparent py-[3px] text-[13px] leading-[1.45] text-label outline-none [field-sizing:content]"
        />
      </div>
      {looksSecret ? (
        <p role="alert" className="mt-1.5 flex gap-1.5 pl-[34px] text-xs text-danger">
          <Glyph name="key" className="mt-px size-3.5" />
          This looks like a password. Keep passwords in the project's credentials note, not in notes.
        </p>
      ) : null}
      {active || !me || projectPicker ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-[34px]">
          {!me ? (
            <label className="flex items-center gap-1.5 text-xs text-label-2">
              Writing as
              <PopUp value={me} onChange={(e) => onMe(e.target.value)} className="w-32">
                <option value="" disabled>
                  Choose…
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </PopUp>
            </label>
          ) : null}
          {projectPicker ? (
            <label className="flex items-center gap-1.5 text-xs text-label-2">
              Project
              <PopUp value={projectPicker.value} onChange={(e) => projectPicker.onChange(e.target.value)} className="w-48">
                <option value="" disabled>
                  Choose a project
                </option>
                {projectPicker.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </PopUp>
            </label>
          ) : null}
          <span className="ml-auto text-[11px] text-label-3">⌘↩</span>
          <PushButton variant="primary" size="small" onClick={post} disabled={!canPost}>
            Add Note
          </PushButton>
        </div>
      ) : null}
    </div>
  )
}

/* ---------------------------------------------------------------- one note */

interface NoteRowProps {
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

export function NoteRow({ note, members, me, project, task, showTicket, onOpenTicket, onDelete }: NoteRowProps) {
  const author = members.find((m) => m.id === note.authorId)
  const written = new Date(note.createdAt)
  return (
    <article className="group relative flex gap-2.5 py-3">
      <Avatar member={author} size={24} />
      <div className="min-w-0 flex-1">
        <header className="flex flex-wrap items-baseline gap-x-2 text-xs text-label-2">
          <span className="text-[13px] font-semibold text-label">{author?.name ?? "Someone"}</span>
          <time dateTime={note.createdAt} title={written.toLocaleString()}>
            {timeAgo(note.createdAt)}
          </time>
          {project ? (
            <span className="flex items-center gap-1">
              <ProjectBadge project={project} size={12} />
              {project.name}
            </span>
          ) : null}
        </header>
        {showTicket && note.taskId ? (
          task && onOpenTicket ? (
            <button
              type="button"
              onClick={() => onOpenTicket(task)}
              title="Show this task"
              className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-[5px] bg-fill-2 px-1.5 py-[2px] text-left text-xs text-label hover:bg-fill-3"
            >
              <span className="font-mono text-[11px] text-label-2">{task.key}</span>
              <span className="truncate">{task.title || "Untitled task"}</span>
            </button>
          ) : (
            <span className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-[5px] bg-fill px-1.5 py-[2px] text-xs text-label-3">
              <span className="font-mono text-[11px]">{note.taskKey}</span>
              <span className="truncate line-through">{note.taskTitle}</span>
              deleted
            </span>
          )
        ) : null}
        <p data-selectable className="mt-1 text-[13px] leading-[1.5] whitespace-pre-wrap">
          {note.body}
        </p>
      </div>
      {note.authorId === me ? (
        <button
          type="button"
          onClick={() => onDelete(note.id)}
          aria-label="Delete note"
          title="Delete note (⌘Z to undo)"
          className="flex size-6 shrink-0 items-center justify-center self-start rounded-md text-label-3 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-fill-2 hover:text-danger focus-visible:opacity-100"
        >
          <Glyph name="trash" className="size-[15px]" />
        </button>
      ) : null}
    </article>
  )
}

/* ---------------------------------------------------------------- notes inside the inspector */

interface TaskNotesProps {
  notes: Note[]
  members: Member[]
  me: string
  onMe: (id: string) => void
  onAdd: (body: string) => void
  onDelete: (id: string) => void
  composerRef?: React.Ref<HTMLTextAreaElement>
}

export function TaskNotes({ notes, members, me, onMe, onAdd, onDelete, composerRef }: TaskNotesProps) {
  return (
    <section aria-labelledby="task-notes-title" className="flex flex-col">
      <h3 id="task-notes-title" className="mb-1 flex items-baseline gap-1.5 px-1 text-[13px] font-semibold">
        Notes
        {notes.length ? <span className="font-normal text-label-3 tabular-nums">{notes.length}</span> : null}
      </h3>
      {notes.length ? (
        <div className="divide-y divide-sep px-1">
          {notes.map((n) => (
            <NoteRow key={n.id} note={n} members={members} me={me} onDelete={onDelete} />
          ))}
        </div>
      ) : (
        <p className="px-1 pb-2 text-xs text-label-2">Anything worth remembering about this task. Notes also appear on the project's Notes page.</p>
      )}
      <div className="mt-1">
        <NoteComposer
          compact
          composerRef={composerRef}
          members={members}
          me={me}
          onMe={onMe}
          onPost={onAdd}
          placeholder="Add a note"
        />
      </div>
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
  searching: boolean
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
  searching,
}: NotesViewProps) {
  const project = projects.find((p) => p.id === projectId)
  const [target, setTarget] = React.useState("")
  const [filter, setFilter] = React.useState<"all" | "tickets" | "project">("all")
  const shown = notes
    .filter((n) => filter === "all" || (filter === "tickets" ? !!n.taskId : !n.taskId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const days: { label: string; notes: Note[] }[] = []
  for (const n of shown) {
    const label = dayLabel(n.createdAt)
    const last = days[days.length - 1]
    if (last && last.label === label) last.notes.push(n)
    else days.push({ label, notes: [n] })
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[680px] flex-col gap-5 px-6 pt-[72px] pb-12">
        {project ? (
          <CredentialsRow project={project} credentials={credentials} onOpen={onOpenCredentials} onEdit={onEditCredentials} />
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

        <div className="flex items-center justify-between gap-3">
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "tickets", label: "On tasks" },
              { value: "project", label: "On the project" },
            ]}
          />
          <span className="text-xs text-label-2 tabular-nums">
            {shown.length} {shown.length === 1 ? "note" : "notes"}
          </span>
        </div>

        {shown.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <Glyph name="note" className="size-8 text-label-3" />
            <p className="text-[13px] font-semibold">{searching ? "No notes match your search" : "No notes yet"}</p>
            <p className="max-w-xs text-xs text-label-2">
              {searching
                ? "Try fewer words, or search a different project."
                : "Decisions, client preferences, gotchas: write them here so the whole team remembers."}
            </p>
          </div>
        ) : (
          days.map((day) => (
            <section key={day.label} aria-label={day.label}>
              <h3 className="sticky top-[62px] z-10 -mx-2 w-fit rounded-full px-2 py-1 text-xs font-semibold text-label-2">
                {day.label}
              </h3>
              <div className="divide-y divide-sep">
                {day.notes.map((n) => (
                  <NoteRow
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
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- credentials */

interface CredentialsRowProps {
  project: Project
  credentials?: CredentialsLink
  onOpen: () => void
  onEdit: () => void
}

/** The project's credentials: a pointer to a shared, locked note in Apple Notes. */
export function CredentialsRow({ project, credentials, onOpen, onEdit }: CredentialsRowProps) {
  return (
    <section aria-label="Credentials" className="glass relative flex items-center gap-3 rounded-[18px] p-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_2px_6px_rgba(200,100,30,0.3)]">
        <Glyph name="key" className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[13px] font-semibold">Credentials</h3>
        <p className="truncate text-xs text-label-2">
          {credentials ? `“${credentials.noteTitle}” in Apple Notes` : `Link the shared note that holds ${project.name}'s logins`}
        </p>
      </div>
      {credentials ? (
        <>
          <PushButton variant="plain" size="small" onClick={onEdit}>
            Edit Link…
          </PushButton>
          <PushButton size="small" onClick={onOpen} title="⇧⌘K">
            Open in Notes
          </PushButton>
        </>
      ) : (
        <PushButton size="small" onClick={onEdit}>
          Link Note…
        </PushButton>
      )}
    </section>
  )
}
