import * as React from "react"

import { bridge, type AgentMessage, type AgentSource, type AgentStatus, type AgentStore, type SourceKind, type SuggestedTask } from "./bridge"
import { Markdown } from "./markdown"
import { timeAgo, type Member, type Project } from "./pm-data"
import { Avatar, Glyph, ProjectBadge, PushButton, type SymbolName } from "./ui"

/**
 * The project agent: a chat on the right where anyone can drop context (notes, links,
 * YouTube videos, PDFs, screenshots, documents, recordings) and ask questions; on the
 * left, what the agent has made of it all: the project brief and every source it filed.
 *
 * The work happens in the Mac shell (electron/agent.cjs): files are read there, speech
 * is transcribed on the Mac, and the chosen AI model (Claude or an OpenAI-compatible one) organizes. The API key never reaches this page.
 */

const KIND: Record<SourceKind, { symbol: SymbolName; label: string; tint: string }> = {
  note: { symbol: "note", label: "Note", tint: "#b08a3e" },
  link: { symbol: "link", label: "Link", tint: "#4f7ea8" },
  video: { symbol: "video", label: "Video", tint: "#c0533a" },
  audio: { symbol: "waveform", label: "Recording", tint: "#8a5fb0" },
  pdf: { symbol: "doc", label: "PDF", tint: "#c0533a" },
  image: { symbol: "photo", label: "Image", tint: "#5f8f6b" },
  document: { symbol: "doc", label: "Document", tint: "#4f7ea8" },
  file: { symbol: "doc", label: "File", tint: "#77786f" },
}

interface AgentViewProps {
  project?: Project
  projects: Project[]
  members: Member[]
  me: string
  status: AgentStatus | null
  onChooseProject: (id: string) => void
  onAddTask: (project: Project, task: SuggestedTask) => void
  onOpenSettings: () => void
  composerRef: React.RefObject<HTMLTextAreaElement | null>
}

export function AgentView(props: AgentViewProps) {
  const { project, projects, onChooseProject } = props
  if (!bridge.agent) {
    return (
      <Empty symbol="sparkles" title="The project agent runs in the Mac app">
        Open Triple Labs Board on your Mac to give the agent links, videos and files.
      </Empty>
    )
  }
  if (!project) {
    return (
      <div className="mt-[62px] flex min-h-0 flex-1 flex-col items-center justify-center gap-5 pb-16">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <Glyph name="sparkles" className="size-9 text-accent" />
          <h2 className="text-[15px] font-semibold">Each project has its own agent</h2>
          <p className="max-w-sm text-[13px] text-label-2">Choose a project to give it context or ask what it knows.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onChooseProject(p.id)}
              className="glass relative flex w-60 items-center gap-2.5 rounded-[16px] px-3 py-2.5 text-left transition-transform duration-200 ease-glass hover:-translate-y-px"
            >
              <ProjectBadge project={p} size={26} />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium">{p.name}</span>
                <span className="block truncate text-xs text-label-2">{p.client}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    )
  }
  return <ProjectAgent key={project.id} {...props} project={project} />
}

function Empty({ symbol, title, children }: { symbol: SymbolName; title: string; children: React.ReactNode }) {
  return (
    <div className="mt-[62px] flex flex-1 flex-col items-center justify-center gap-2 pb-16 text-center">
      <Glyph name={symbol} className="size-9 text-label-3" />
      <p className="text-[13px] font-semibold">{title}</p>
      <p className="max-w-sm text-xs text-label-2">{children}</p>
    </div>
  )
}

/* ---------------------------------------------------------------- one project's agent */

function ProjectAgent({
  project,
  members,
  me,
  status,
  onAddTask,
  onOpenSettings,
  composerRef,
}: AgentViewProps & { project: Project }) {
  const agent = bridge.agent!
  const [store, setStore] = React.useState<AgentStore | null>(null)
  const [text, setText] = React.useState("")
  const [files, setFiles] = React.useState<string[]>([])
  const [working, setWorking] = React.useState("")
  const [sending, setSending] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [added, setAdded] = React.useState<Set<string>>(new Set())
  const [highlight, setHighlight] = React.useState<string | null>(null)
  const chatRef = React.useRef<HTMLDivElement>(null)
  const dragDepth = React.useRef(0)

  React.useEffect(() => {
    let live = true
    void agent.load(project.id).then((s) => live && setStore(s))
    const off = agent.onProgress((update) => {
      if (update.projectId === project.id) setWorking(update.status)
    })
    // a teammate added something to this project: show it
    const offTeam = agent.onChanged((update) => {
      if (update.projectId === project.id) void agent.load(project.id).then((s) => live && s && setStore(s))
    })
    return () => {
      live = false
      off()
      offTeam()
    }
  }, [agent, project.id])

  // the newest message stays in view
  React.useEffect(() => {
    const chat = chatRef.current
    if (chat) chat.scrollTop = chat.scrollHeight
  }, [store?.messages.length, sending])

  const author = members.find((m) => m.id === me)
  const pending: AgentMessage | null = sending
    ? { id: "pending", role: "user", text, createdAt: new Date().toISOString(), authorId: me, attachments: files.map((f) => ({ name: f.split("/").pop() ?? f })) }
    : null

  const send = async () => {
    if (sending || (!text.trim() && !files.length)) return
    setSending(true)
    const result = await agent.send({
      project: { id: project.id, name: project.name, client: project.client },
      text,
      files,
      authorId: me,
      authorName: author?.name ?? "",
    })
    if (result.store) setStore(result.store)
    if (result.ok || result.store) {
      setText("")
      setFiles([])
    } else if (result.error) {
      void bridge.alert?.({ message: "The agent couldn't take this.", detail: result.error })
    }
    setSending(false)
    setWorking("")
    requestAnimationFrame(() => composerRef.current?.focus())
  }

  const addFiles = (paths: string[]) => setFiles((current) => [...new Set([...current, ...paths.filter(Boolean)])].slice(0, 12))

  const sources = store ? [...store.items].reverse() : []
  const sections = store?.brief.sections ?? []
  const ready = status?.ready

  return (
    <div
      className="relative mt-[62px] flex min-h-0 flex-1 gap-2 pr-2 pb-2"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return
        dragDepth.current++
        setDragging(true)
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault()
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        addFiles(Array.from(e.dataTransfer.files).map((f) => agent.pathForFile(f)))
        // a link dragged from a browser arrives as text
        const dropped = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain")
        if (!e.dataTransfer.files.length && /^https?:\/\//.test(dropped)) setText((t) => (t ? `${t}\n${dropped}` : dropped))
        composerRef.current?.focus()
      }}
    >
      {/* ------------------------------------------------ what the agent knows */}
      <section aria-label="Project brief and sources" className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-4 pt-2 pb-10">
          <header className="flex items-end justify-between gap-3 px-1">
            <div>
              <h2 className="text-[20px] leading-tight font-bold tracking-[-0.015em]">Project brief</h2>
              <p className="mt-0.5 text-xs text-label-2">
                {store?.brief.updatedAt ? `Updated ${timeAgo(store.brief.updatedAt)}` : "Kept up to date by the agent"}
                {sources.length ? `, from ${sources.length} ${sources.length === 1 ? "source" : "sources"}` : ""}
              </p>
            </div>
          </header>

          {sections.length === 0 ? (
            <div className="glass relative flex flex-col gap-2 rounded-[20px] p-5">
              <p className="text-[13px] font-semibold">Nothing here yet</p>
              <p className="text-[13px] leading-relaxed text-label-2">
                Give the agent anything about {project.name}: paste a note or a link, drop in a PDF, a screenshot, a
                Loom or YouTube video, a call recording. It reads it, transcribes what's spoken, and writes it up here
                under Overview, Requirements, Decisions, People, Timeline and more.
              </p>
            </div>
          ) : (
            sections.map((section) => (
              <article key={section.title} className="glass relative rounded-[20px] px-5 py-4">
                <h3 className="mb-2 text-[13px] font-semibold text-accent-ink">{section.title}</h3>
                <Markdown text={section.body} className="text-[13px]" />
              </article>
            ))
          )}

          {sources.length ? (
            <>
              <h3 className="mt-4 px-1 text-[13px] font-semibold">
                Sources <span className="font-normal text-label-3 tabular-nums">{sources.length}</span>
              </h3>
              <ul className="flex flex-col gap-1.5">
                {sources.map((item) => (
                  <SourceRow
                    key={item.id}
                    item={item}
                    members={members}
                    highlight={highlight === item.id}
                    onOpen={() =>
                      void agent.openSource(project.id, item.id).then((result) => {
                        if (result && !result.ok && result.error) void bridge.alert?.({ message: "Can't open this file yet", detail: result.error })
                      })
                    }
                    onDelete={async () => {
                      const next = await agent.deleteSource(project.id, item.id)
                      if (next) setStore(next)
                    }}
                  />
                ))}
              </ul>
            </>
          ) : null}
        </div>
      </section>

      {/* ------------------------------------------------ the chat */}
      <aside aria-label={`${project.name} agent`} className="glass glass-strong relative flex w-[400px] shrink-0 flex-col rounded-[22px]">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-sep pr-2 pl-4">
          <span className="flex size-6 items-center justify-center rounded-full bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]">
            <Glyph name="sparkles" className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] leading-tight font-semibold">Agent</span>
            <span className="block truncate text-[11px] leading-tight text-label-2">
              {modelName(status)}
              {status?.transcription ? ", transcribes on this Mac" : ""}
            </span>
          </span>
          {store?.messages.length ? (
            <PushButton
              variant="plain"
              size="small"
              onClick={async () => {
                const next = await agent.clearChat(project.id)
                if (next) setStore(next)
              }}
              title="Clear the conversation (the brief and sources stay)"
            >
              Clear
            </PushButton>
          ) : null}
          <PushButton variant="plain" size="small" onClick={onOpenSettings} aria-label="Agent settings" title="Settings  ⌘,">
            <Glyph name="gear" className="size-4" />
          </PushButton>
        </header>

        <div ref={chatRef} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
          {!ready ? (
            <div className="m-auto flex max-w-[280px] flex-col items-center gap-2 text-center">
              <Glyph name="sparkles" className="size-8 text-accent" />
              <p className="text-[13px] font-semibold">Choose a model to start</p>
              <p className="text-xs leading-relaxed text-label-2">
                The agent uses the team's model if an admin has shared one. Otherwise pick your own in Settings: Claude, or any OpenAI-compatible service (OpenAI, OpenRouter, Groq, a model on this Mac through Ollama…). Keys stay encrypted in this Mac's Keychain.
              </p>
              <PushButton variant="primary" size="small" onClick={onOpenSettings}>
                Open Settings…
              </PushButton>
            </div>
          ) : !store?.messages.length && !pending ? (
            <div className="m-auto flex max-w-[300px] flex-col gap-2 text-center text-xs leading-relaxed text-label-2">
              <p className="text-[13px] font-semibold text-label">What should the agent know?</p>
              <p>Paste notes or links, or drop files anywhere here. Ask it things too, like “what did the client decide about refunds?”</p>
            </div>
          ) : null}

          {[...(store?.messages ?? []), ...(pending ? [pending] : [])].map((m) => (
            <ChatMessage
              key={m.id}
              message={m}
              members={members}
              items={store?.items ?? []}
              added={added}
              onShowSource={(id) => {
                setHighlight(id)
                document.querySelector(`[data-source="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
                window.setTimeout(() => setHighlight(null), 1600)
              }}
              onAddTask={(task, key) => {
                onAddTask(project, task)
                setAdded((s) => new Set(s).add(key))
              }}
            />
          ))}

          {sending ? (
            <p role="status" className="flex items-center gap-2 text-xs text-label-2">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-accent" />
              </span>
              {working || "Working"}…
            </p>
          ) : null}
        </div>

        <div className="shrink-0 p-2.5 pt-0">
          <div className="rounded-[18px] bg-glass-inset shadow-control transition-shadow focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_40%,transparent)]">
            {files.length ? (
              <ul className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
                {files.map((f) => (
                  <li key={f} className="flex max-w-full items-center gap-1 rounded-full bg-fill-2 py-0.5 pr-1 pl-2 text-xs">
                    <Glyph name={symbolFor(f)} className="size-3.5 text-label-2" />
                    <span className="max-w-[220px] truncate">{f.split("/").pop()}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${f.split("/").pop()}`}
                      onClick={() => setFiles((all) => all.filter((x) => x !== f))}
                      className="flex size-4 items-center justify-center rounded-full text-label-2 hover:bg-fill-3 hover:text-label"
                    >
                      <Glyph name="xmark" className="size-2.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <textarea
              ref={composerRef}
              value={text}
              disabled={!ready}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Return sends, as in Messages; Shift-Return starts a new line
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send()
                }
              }}
              rows={1}
              aria-label="Message the agent"
              placeholder={ready ? "Add context, paste a link, or ask…" : "Choose a model in Settings to start"}
              className="block max-h-48 min-h-11 w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-[13px] leading-[1.45] text-label outline-none [field-sizing:content] disabled:opacity-50"
            />
            <div className="flex items-center gap-1 px-2 pb-2">
              <button
                type="button"
                disabled={!ready}
                onClick={async () => {
                  addFiles(await agent.pickFiles())
                  composerRef.current?.focus()
                }}
                aria-label="Attach files"
                title="Attach PDFs, images, documents, videos or recordings"
                className="flex size-7 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-label disabled:opacity-40"
              >
                <Glyph name="paperclip" className="size-[17px]" />
              </button>
              <span className="flex-1 truncate px-1 text-[11px] text-label-3">
                {dragging ? "" : "Links, videos, PDFs, images, docs, recordings"}
              </span>
              <button
                type="button"
                onClick={() => void send()}
                disabled={!ready || sending || (!text.trim() && !files.length)}
                aria-label="Send"
                title="Send  ↩"
                className="flex size-7 items-center justify-center rounded-full bg-accent text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_1px_4px_rgba(200,100,30,0.35)] transition-[transform,opacity] duration-200 ease-glass active:scale-90 disabled:opacity-30 disabled:shadow-none"
              >
                <Glyph name="arrowUp" className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-[22px] bg-accent/10 ring-2 ring-accent/60 ring-inset backdrop-blur-[2px] animate-[fade_150ms_ease-out]">
          <div className="glass glass-strong relative flex flex-col items-center gap-1 rounded-[22px] px-8 py-6">
            <Glyph name="paperclip" className="size-7 text-accent-ink" />
            <p className="text-[13px] font-semibold">Add to {project.name}</p>
            <p className="text-xs text-label-2">Drop to attach. Add a note if you like, then send.</p>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function symbolFor(file: string): SymbolName {
  const ext = file.split(".").pop()?.toLowerCase() ?? ""
  if (["mp4", "mov", "m4v", "webm", "mkv"].includes(ext)) return "video"
  if (["m4a", "mp3", "wav", "aif", "aiff", "caf", "aac", "ogg", "opus", "flac"].includes(ext)) return "waveform"
  if (["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff"].includes(ext)) return "photo"
  return "doc"
}

/* ---------------------------------------------------------------- pieces */

function SourceRow({
  item,
  members,
  highlight,
  onOpen,
  onDelete,
}: {
  item: AgentSource
  members: Member[]
  highlight: boolean
  onOpen: () => void
  onDelete: () => void
}) {
  const kind = KIND[item.kind] ?? KIND.file
  const author = members.find((m) => m.id === item.authorId)
  const openable = !!item.file || !!item.url
  return (
    <li
      data-source={item.id}
      className={[
        "group relative flex gap-3 rounded-[16px] px-3 py-2.5 transition-[background-color,box-shadow] duration-500",
        highlight ? "bg-accent/15 shadow-[0_0_0_2px_var(--accent)]" : "hover:bg-fill",
      ].join(" ")}
    >
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] text-white" style={{ background: kind.tint }} title={kind.label}>
        <Glyph name={kind.symbol} className="size-[17px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 truncate text-[13px] font-semibold">{item.title}</p>
          <span className="shrink-0 text-[11px] text-label-3">{timeAgo(item.createdAt)}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-label-2">{item.summary}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-label-3">{kind.label}{author ? `, added by ${author.name}` : ""}</span>
          {item.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-fill-2 px-1.5 py-px text-[11px] text-label-2">
              {tag}
            </span>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-start gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {openable ? (
          <button type="button" onClick={onOpen} aria-label={`Open ${item.title}`} title={item.url ? "Open the link" : "Open the file"} className="flex size-7 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-label">
            <Glyph name="arrowUpRight" className="size-4" />
          </button>
        ) : null}
        <button type="button" onClick={onDelete} aria-label={`Remove ${item.title}`} title="Remove this source (the brief keeps what it learned)" className="flex size-7 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-danger">
          <Glyph name="trash" className="size-[15px]" />
        </button>
      </div>
    </li>
  )
}

function ChatMessage({
  message,
  members,
  items,
  added,
  onShowSource,
  onAddTask,
}: {
  message: AgentMessage
  members: Member[]
  items: AgentSource[]
  added: Set<string>
  onShowSource: (id: string) => void
  onAddTask: (task: SuggestedTask, key: string) => void
}) {
  if (message.role === "user") {
    const author = members.find((m) => m.id === message.authorId)
    return (
      <div className="flex flex-col items-end gap-1 pl-10">
        {message.text ? (
          <div data-selectable className="rounded-[18px] rounded-br-[6px] bg-accent/[0.16] px-3.5 py-2 text-[13px] leading-[1.45] break-words whitespace-pre-wrap">
            {message.text}
          </div>
        ) : null}
        {message.attachments?.length ? (
          <ul className="flex flex-wrap justify-end gap-1">
            {message.attachments.map((a, i) => (
              <li key={i} className="flex max-w-[260px] items-center gap-1 rounded-full bg-fill-2 px-2 py-0.5 text-xs">
                <Glyph name={symbolFor(a.name)} className="size-3.5 text-label-2" />
                <span className="truncate">{a.name}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <span className="flex items-center gap-1 text-[11px] text-label-3">
          {author ? <Avatar member={author} size={14} /> : null}
          {author?.name}
          {message.id === "pending" ? "" : ` ${timeAgo(message.createdAt)}`}
        </span>
      </div>
    )
  }
  const filed = (message.sources ?? []).map((id) => items.find((i) => i.id === id)).filter(Boolean) as AgentSource[]
  return (
    <div className="flex flex-col gap-2 pr-4">
      <div data-selectable className={`text-[13px] ${message.error ? "text-danger" : ""}`}>
        <Markdown text={message.text} />
      </div>
      {filed.length ? (
        <ul className="flex flex-wrap gap-1">
          {filed.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onShowSource(item.id)}
                className="flex max-w-[260px] items-center gap-1 rounded-full bg-fill-2 px-2 py-0.5 text-xs hover:bg-fill-3"
                title="Show in sources"
              >
                <Glyph name={(KIND[item.kind] ?? KIND.file).symbol} className="size-3.5 text-label-2" />
                <span className="truncate">{item.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {message.tasks?.length ? (
        <div className="rounded-[14px] bg-glass-inset p-1 shadow-control">
          <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold text-label-2">Suggested tasks</p>
          <ul className="divide-y divide-sep">
            {message.tasks.map((task, i) => {
              const key = `${message.id}:${i}`
              const done = added.has(key)
              return (
                <li key={key} className="flex items-center gap-2 px-2 py-1.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{task.title}</span>
                    <span className="block truncate text-[11px] text-label-2">
                      {task.type[0].toUpperCase() + task.type.slice(1)}, {task.priority} priority
                    </span>
                  </span>
                  <PushButton size="small" variant={done ? "plain" : "default"} disabled={done} onClick={() => onAddTask(task, key)}>
                    {done ? "Added" : "Add"}
                  </PushButton>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
      <span className="text-[11px] text-label-3">{timeAgo(message.createdAt)}</span>
    </div>
  )
}

/** The model the agent is using, in a few words. */
function modelName(status: AgentStatus | null) {
  if (!status) return "Agent"
  if (status.teamKey && status.teamProvider) return status.teamProvider.type === "openai" ? status.teamProvider.model || "Team model" : "Claude (team)"
  if (status.provider === "openai") return status.openai?.model || "Model"
  return status.models.find((m) => m.id === status.model)?.name ?? "Claude"
}
