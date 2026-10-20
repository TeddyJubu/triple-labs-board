import * as React from "react"

import { bridge, type AgentStatus, type CloudStatus, type TeamRow } from "./bridge"
import type { SyncStatus } from "./cloud-sync"
import { personId, timeAgo, type Member } from "./pm-data"
import { Avatar, Glyph, PopUp, PushButton, textField } from "./ui"

interface SettingsProps {
  status: AgentStatus | null
  cloud: CloudStatus | null
  sync: SyncStatus
  members: Member[]
  me: string
  onMe: (id: string) => void
  onSavePerson: (person: Member) => void
  onRemovePerson: (id: string) => void
  onSyncNow: () => void
  onChanged: () => void
  onClose: () => void
}

/**
 * Settings (⌘,): joining the team, and the project agent's Claude connection. A key is checked
 * with Anthropic, then stored encrypted by the Mac's Keychain; this page never sees it again.
 */
export function SettingsSheet({ status, cloud, sync, members, me, onMe, onSavePerson, onRemovePerson, onSyncNow, onChanged, onClose }: SettingsProps) {
  const [key, setKey] = React.useState("")
  const [error, setError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [sharing, setSharing] = React.useState("")
  const keyRef = React.useRef<HTMLInputElement>(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose
  const teamOn = !!cloud?.connected && !cloud.problem

  React.useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        closeRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      returnTo?.focus?.()
    }
  }, [])

  const save = async (value: string) => {
    if (!bridge.agent) return
    setSaving(true)
    setError("")
    const result = await bridge.agent.setKey(value)
    setSaving(false)
    if (!result.ok) return setError(result.error ?? "The key wasn't saved.")
    setKey("")
    onChanged()
  }

  const share = async (on: boolean) => {
    if (!bridge.agent) return
    setSharing(on ? "Sharing…" : "Stopping…")
    setError("")
    const result = await (on ? bridge.agent.shareKey() : bridge.agent.unshareKey())
    setSharing("")
    if (!result.ok) setError(result.error ?? "That didn't work.")
    onChanged()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[7vh]">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/[0.12] animate-[fade_240ms_ease-out]" />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onSubmit={(e) => {
          e.preventDefault()
          if (key.trim() && (status?.provider ?? "anthropic") === "anthropic") void save(key)
          else onClose()
        }}
        className="glass glass-strong relative flex max-h-[calc(100dvh-12vh)] w-[520px] max-w-[calc(100%-2rem)] flex-col gap-5 overflow-y-auto rounded-[26px] p-6 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <h2 id="settings-title" className="sr-only">
          Settings
        </h2>

        {bridge.cloud ? <TeamSection cloud={cloud} sync={sync} members={members} me={me} onMe={onMe} onSyncNow={onSyncNow} onChanged={onChanged} /> : null}

        <PeopleSection cloud={cloud} members={members} me={me} onSave={onSavePerson} onRemove={onRemovePerson} />

        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(200,100,30,0.3)]">
            <Glyph name="sparkles" className="size-6" />
          </span>
          <div>
            <h3 className="text-[15px] font-bold">Project agent</h3>
            <p className="text-xs text-label-2">An AI model reads and organizes what you give each project: Claude, or any OpenAI-compatible service.</p>
          </div>
        </div>

        {status?.teamKey ? (
          <div className="flex items-center gap-2 rounded-[12px] bg-glass-inset px-3 py-2 text-[13px] shadow-control">
            <Glyph name="people" className="size-4 text-accent-ink" />
            <span className="min-w-0 flex-1">
              {status.teamProvider?.type === "openai" ? (
                <>
                  Using the team's model, <span className="font-medium">{status.teamProvider.model}</span>
                  {status.teamProvider.host ? <span className="text-label-2"> on {status.teamProvider.host}</span> : null}
                </>
              ) : (
                <>Using the team's Claude key</>
              )}
              {cloud?.member?.admin && status.teamKeyHint && status.teamKeyHint !== "none" ? (
                <span className="text-label-2">
                  , ending in <span className="font-mono">{status.teamKeyHint}</span>
                </span>
              ) : null}
            </span>
            {cloud?.member?.admin ? (
              <PushButton size="small" variant="destructive" type="button" disabled={!!sharing} onClick={() => void share(false)}>
                {sharing || "Stop Sharing"}
              </PushButton>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] font-medium">{status?.teamKey ? "Your own model (used if the team stops sharing)" : "Model service"}</span>
          <div role="radiogroup" aria-label="Model service" className="flex rounded-full bg-fill-2 p-0.5 text-[12px]">
            {(
              [
                ["anthropic", "Claude"],
                ["openai", "OpenAI-compatible"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={(status?.provider ?? "anthropic") === value}
                onClick={async () => {
                  setError("")
                  await bridge.agent?.setProvider(value)
                  onChanged()
                }}
                className={`h-6 rounded-full px-3 font-medium transition-colors ${(status?.provider ?? "anthropic") === value ? "bg-glass-inset text-label shadow-control" : "text-label-2 hover:text-label"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {(status?.provider ?? "anthropic") === "openai" ? (
          <OpenAISection status={status} canShare={teamOn && !!cloud?.member?.admin && !status?.teamKey} sharing={sharing} onShare={() => void share(true)} onChanged={onChanged} />
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <label htmlFor="api-key" className="text-[13px] font-medium">
                Anthropic API key
              </label>
              {status?.hasKey ? (
                <div className="flex items-center gap-2 rounded-[12px] bg-glass-inset px-3 py-2 text-[13px] shadow-control">
                  <Glyph name="key" className="size-4 text-accent-ink" />
                  <span className="flex-1">
                    Saved{status.encrypted ? " in your Keychain" : ""}, ending in <span className="font-mono">{status.keyHint}</span>
                  </span>
                  {teamOn && cloud?.member?.admin && !status.teamKey ? (
                    <PushButton size="small" type="button" disabled={!!sharing} onClick={() => void share(true)}>
                      {sharing || "Share With Team"}
                    </PushButton>
                  ) : null}
                  <PushButton size="small" variant="destructive" type="button" onClick={() => void save("")}>
                    Remove
                  </PushButton>
                </div>
              ) : null}
              <input
                id="api-key"
                ref={keyRef}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={status?.hasKey ? "Paste a new key to replace it" : "sk-ant-…"}
                className={`${textField} font-mono`}
              />
              {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
              <p className="text-xs leading-relaxed text-label-2">
                Create one at{" "}
                <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-accent-ink underline underline-offset-2">
                  console.anthropic.com
                </a>
                . It is checked with Anthropic, then encrypted by your Mac. Usage is billed to that account.
                {cloud?.member?.admin && !status?.teamKey && teamOn ? " Admins can share a key with the whole team, so nobody else needs one." : ""}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="agent-model" className="text-[13px] font-medium">
                Claude model
              </label>
              <PopUp
                id="agent-model"
                value={status?.model ?? ""}
                onChange={async (e) => {
                  await bridge.agent?.setModel(e.target.value)
                  onChanged()
                }}
                className="w-64"
              >
                {status?.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.note})
                  </option>
                ))}
              </PopUp>
            </div>
          </>
        )}
        {error && (status?.provider ?? "anthropic") === "openai" ? <p role="alert" className="text-xs text-danger">{error}</p> : null}

        <ul className="flex flex-col gap-1.5 rounded-[14px] bg-glass-inset p-3 text-xs shadow-control">
          <Capability on={!!status?.transcription} label="Videos and recordings are transcribed on this Mac" off="Transcribing videos and recordings needs macOS 26 or later" />
          <Capability
            on={!!status?.youtube}
            label="YouTube links are transcribed (yt-dlp found)"
            off={status?.mas ? "YouTube links are filed from their page, without a transcript" : "YouTube links are filed without transcripts. Install yt-dlp to transcribe them."}
          />
          <Capability on label="PDFs, images, Word, text and web pages are read" />
        </ul>

        <div className="flex justify-end gap-2">
          <PushButton type="button" onClick={onClose}>
            Done
          </PushButton>
          {key.trim() && (status?.provider ?? "anthropic") === "anthropic" ? (
            <PushButton type="submit" variant="primary" disabled={saving}>
              {saving ? "Checking…" : "Save Key"}
            </PushButton>
          ) : null}
        </div>
      </form>
    </div>
  )
}

/* ---------------------------------------------------------------- any OpenAI-compatible service */

function OpenAISection({
  status,
  canShare,
  sharing,
  onShare,
  onChanged,
}: {
  status: AgentStatus | null
  canShare: boolean
  sharing: string
  onShare: () => void
  onChanged: () => void
}) {
  const presets = status?.presets ?? []
  const saved = status?.openai
  const [preset, setPreset] = React.useState(saved?.preset ?? "openai")
  const [baseUrl, setBaseUrl] = React.useState(saved?.baseUrl || presets.find((p) => p.id === (saved?.preset ?? "openai"))?.baseUrl || "")
  const [model, setModel] = React.useState(saved?.model ?? "")
  const [key, setKey] = React.useState("")
  const [models, setModels] = React.useState<string[]>([])
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null)
  const chosen = presets.find((p) => p.id === preset)
  const local = !!chosen?.local || /^http:\/\/(localhost|127\.)/i.test(baseUrl)
  const savedHere = !!saved?.baseUrl && saved.baseUrl === baseUrl.replace(/\/+$/, "") && saved.model === model && !key

  // the saved service's models, as suggestions
  React.useEffect(() => {
    if (!saved?.baseUrl || !bridge.agent) return
    void bridge.agent.listModels().then((r) => setModels(r.models))
  }, [saved?.baseUrl])

  const pick = (id: string) => {
    setPreset(id)
    setMessage(null)
    const next = presets.find((p) => p.id === id)
    if (next && next.id !== "custom") setBaseUrl(next.baseUrl)
    if (next?.model) setModel(next.model)
    setModels([])
  }

  const check = async () => {
    if (!bridge.agent) return
    setBusy(true)
    setMessage(null)
    // an empty key field keeps the saved key
    const reply = await bridge.agent.saveOpenAI({ preset, baseUrl, model, ...(key.trim() ? { key: key.trim() } : {}) })
    setBusy(false)
    if (reply.models?.length) setModels(reply.models)
    if (!reply.ok) return setMessage({ ok: false, text: reply.error ?? "That didn't work." })
    setKey("")
    setMessage(
      reply.needsModel
        ? { ok: false, text: reply.models?.length ? "Connected. Now choose a model from the list and save again." : "Connected. Type the model's name and save again." }
        : { ok: true, text: "Connected and saved. The agent will use this model." }
    )
    onChanged()
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
        <label htmlFor="oa-preset" className="text-right text-[13px]">
          Service:
        </label>
        <PopUp id="oa-preset" value={preset} onChange={(e) => pick(e.target.value)}>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </PopUp>

        <label htmlFor="oa-base" className="text-right text-[13px]">
          Address:
        </label>
        <input
          id="oa-base"
          value={baseUrl}
          onChange={(e) => {
            setBaseUrl(e.target.value)
            setPreset(presets.find((p) => p.baseUrl === e.target.value.trim().replace(/\/+$/, ""))?.id ?? "custom")
          }}
          spellCheck={false}
          placeholder="https://api.example.com/v1"
          className={`${textField} font-mono text-[12px]`}
        />

        <label htmlFor="oa-key" className="text-right text-[13px]">
          API key:
        </label>
        <input
          id="oa-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={saved?.hasKey ? `Saved, ending in ${saved.keyHint}. Paste to replace` : local ? "Not needed for a model on this Mac" : chosen?.keyHint || "Paste the service's key"}
          className={`${textField} font-mono`}
        />

        <label htmlFor="oa-model" className="text-right text-[13px]">
          Model:
        </label>
        <div className="flex gap-2">
          <input
            id="oa-model"
            list="oa-models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            spellCheck={false}
            placeholder={models.length ? "Choose or type a model" : "e.g. the model's id from the service"}
            className={`${textField} flex-1 font-mono text-[12px]`}
          />
          <datalist id="oa-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="flex items-center gap-2 pl-[76px]">
        <PushButton type="button" variant={savedHere ? "default" : "primary"} disabled={busy || !baseUrl.trim()} onClick={() => void check()}>
          {busy ? "Checking…" : savedHere ? "Check Again" : "Check & Save"}
        </PushButton>
        {canShare && saved?.baseUrl && saved.model && !saved.local ? (
          <PushButton type="button" disabled={!!sharing} onClick={onShare} title="Teammates use this service and key through the team server, without seeing the key">
            {sharing || "Share With Team"}
          </PushButton>
        ) : null}
      </div>
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={`pl-[76px] text-xs ${message.ok ? "text-label-2" : "text-danger"}`}>
          {message.text}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-label-2">
        Works with any service that speaks the OpenAI chat API, including models on your own Mac through Ollama or LM Studio. Pick a model that
        supports function calling or JSON output for the best results, and one that can see images if you drop in screenshots. PDFs are sent
        as text. The key is encrypted by your Mac.
      </p>
    </div>
  )
}

function Capability({ on, label, off }: { on: boolean; label: string; off?: string }) {
  return (
    <li className="flex items-start gap-2">
      <span className={`mt-[3px] size-2 shrink-0 rounded-full ${on ? "bg-[#4f9a5e]" : "bg-label-3"}`} />
      <span className={on ? "" : "text-label-2"}>{on ? label : off}</span>
    </li>
  )
}

/* ---------------------------------------------------------------- the team */

function TeamSection({
  cloud,
  sync,
  members,
  me,
  onMe,
  onSyncNow,
  onChanged,
}: {
  cloud: CloudStatus | null
  sync: SyncStatus
  members: Member[]
  me: string
  onMe: (id: string) => void
  onSyncNow: () => void
  onChanged: () => void
}) {
  const connected = !!cloud?.connected
  const admin = !!cloud?.member?.admin
  const [code, setCode] = React.useState("")
  const [teamName, setTeamName] = React.useState("")
  const [busy, setBusy] = React.useState("")
  const [problem, setProblem] = React.useState("")
  const [confirm, setConfirm] = React.useState("") // "leave", until clicked twice
  const [renaming, setRenaming] = React.useState<string | null>(null)
  const person = members.find((m) => m.id === me)

  React.useEffect(() => {
    if (!confirm) return
    const timer = setTimeout(() => setConfirm(""), 4000)
    return () => clearTimeout(timer)
  }, [confirm])

  const join = async () => {
    if (!bridge.cloud || !code.trim()) return
    setBusy("join")
    setProblem("")
    const reply = await bridge.cloud.join(code)
    setBusy("")
    if (!reply.ok) return setProblem(reply.error ?? "That code didn't work.")
    setCode("")
    onChanged()
  }

  const create = async () => {
    if (!bridge.cloud || !teamName.trim()) return
    if (!person) return setProblem("Choose who you are first, so the team knows your name.")
    setBusy("create")
    setProblem("")
    const reply = await bridge.cloud.create({ team: teamName.trim(), name: person.name, id: person.id })
    setBusy("")
    if (!reply.ok) return setProblem(reply.error ?? "The team wasn't created.")
    setTeamName("")
    onChanged()
  }

  const leave = async () => {
    if (!bridge.cloud) return
    if (confirm !== "leave") return setConfirm("leave")
    setConfirm("")
    await bridge.cloud.leave()
    onChanged()
  }

  const ask = (message: string, detail: string, yes: string) =>
    bridge.confirm ? bridge.confirm({ message, detail, buttons: ["Cancel", yes], cancel: 0 }).then((n) => n === 1) : Promise.resolve(window.confirm(`${message}\n\n${detail}`))

  const deleteMe = async () => {
    if (!bridge.cloud) return
    const sure = await ask(
      "Delete your account?",
      "Your access to the team ends on every Mac, and the team's server forgets you. What you added stays with the team. If you're the only person on the team, the team is deleted too. This can't be undone.",
      "Delete My Account"
    )
    if (!sure) return
    setProblem("")
    const reply = await bridge.cloud.deleteMe()
    if (!reply.ok) return setProblem(reply.error ?? "Your account wasn't deleted.")
    onChanged()
  }

  const deleteTeam = async () => {
    if (!bridge.cloud) return
    const name = cloud?.team?.name || "the team"
    const sure = await ask(
      `Delete ${name}?`,
      "Everything the team stored on the server (projects, tasks, notes, agent sources and files) is deleted for everyone, and every invite stops working. Each Mac keeps its own copy of the board until someone removes it. This can't be undone.",
      "Delete Team"
    )
    if (!sure) return
    setProblem("")
    const reply = await bridge.cloud.deleteTeam()
    if (!reply.ok) return setProblem(reply.error ?? "The team wasn't deleted.")
    onChanged()
  }

  const rename = async () => {
    if (!bridge.cloud || renaming === null) return
    const name = renaming.trim()
    setRenaming(null)
    if (!name || name === cloud?.team?.name) return
    const reply = await bridge.cloud.renameTeam(name)
    if (!reply.ok) setProblem(reply.error ?? "The team wasn't renamed.")
  }

  return (
    <section aria-labelledby="team-title" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#7fb8e8] to-[#3f86cf] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(40,110,190,0.3)]">
          <Glyph name="cloud" className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          {connected && renaming !== null ? (
            <input
              autoFocus
              aria-label="Team name"
              value={renaming}
              maxLength={80}
              onChange={(e) => setRenaming(e.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  void rename()
                }
                if (e.key === "Escape") {
                  e.stopPropagation()
                  setRenaming(null)
                }
              }}
              className={`${textField} h-7 text-[15px] font-bold`}
            />
          ) : (
            <h3 id="team-title" className="flex items-center gap-1.5 text-[15px] font-bold">
              <span className="truncate">{connected ? cloud?.team?.name || "Your team" : "Team"}</span>
              {connected && admin ? (
                <button type="button" onClick={() => setRenaming(cloud?.team?.name ?? "")} className="text-[11px] font-normal text-accent-ink hover:underline">
                  Rename
                </button>
              ) : null}
            </h3>
          )}
          <p className="text-xs text-label-2">
            {connected
              ? "The board, notes and project agents are shared by everyone on the team."
              : "Work on your own, or share this board, its notes and project agents with your team."}
          </p>
        </div>
      </div>

      {connected ? (
        <>
          <div className="flex items-center gap-2.5 rounded-[12px] bg-glass-inset px-3 py-2 text-[13px] shadow-control">
            <Avatar member={members.find((m) => m.id === cloud?.member?.id)} size={24} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {cloud?.member?.name}
                {admin ? <span className="ml-1.5 text-[11px] font-normal text-label-2">Admin</span> : null}
              </span>
              <span className="block truncate text-[11px] text-label-2">
                {cloud?.problem ? "Access removed. Ask an admin for a new code." : `${syncSentence(sync)} · ${cloud?.host}`}
              </span>
            </span>
            <PushButton size="small" type="button" onClick={onSyncNow} disabled={sync.phase === "syncing" || !!cloud?.problem}>
              Sync Now
            </PushButton>
            <PushButton size="small" type="button" onClick={() => void leave()} title="Stop syncing on this Mac. Your account and the team stay as they are.">
              {confirm === "leave" ? "Disconnect?" : "Disconnect"}
            </PushButton>
          </div>
          {sync.phase === "problem" || sync.phase === "offline" ? <p className="text-xs text-label-2">{sync.message}</p> : null}
          <div className="flex flex-wrap gap-2">
            <PushButton size="small" variant="destructive" type="button" onClick={() => void deleteMe()}>
              Delete My Account…
            </PushButton>
            {admin ? (
              <PushButton size="small" variant="destructive" type="button" onClick={() => void deleteTeam()}>
                Delete Team…
              </PushButton>
            ) : null}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-3">
          {cloud?.problem ? <p role="alert" className="text-xs text-danger">This Mac's team access was removed. Paste a new code to join again.</p> : null}
          {!person ? (
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="team-me" className="text-[13px] font-medium">
                You are
              </label>
              <PopUp id="team-me" value={me} onChange={(e) => onMe(e.target.value)} className="w-56">
                <option value="" disabled>
                  Choose…
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </PopUp>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="team-name" className="text-[13px] font-medium">
              Start a team
            </label>
            <div className="flex gap-2">
              <input
                id="team-name"
                value={teamName}
                maxLength={80}
                onChange={(e) => setTeamName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    void create()
                  }
                }}
                placeholder="Your studio's name"
                className={`${textField} flex-1`}
              />
              <PushButton type="button" variant="primary" onClick={() => void create()} disabled={!!busy || !teamName.trim()}>
                {busy === "create" ? "Creating…" : "Create Team"}
              </PushButton>
            </div>
            <p className="text-xs leading-relaxed text-label-2">
              You'll be its admin. Then add your teammates under People and send each one their invite.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="team-code" className="text-[13px] font-medium">
              Join a team
            </label>
            <div className="flex gap-2">
              <input
                id="team-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    void join()
                  }
                }}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste your invite code (tlb1_…)"
                className={`${textField} flex-1 font-mono`}
              />
              <PushButton type="button" onClick={() => void join()} disabled={!!busy || !code.trim()}>
                {busy === "join" ? "Joining…" : "Join"}
              </PushButton>
            </div>
            <p className="text-xs leading-relaxed text-label-2">
              If the team already has a board, it replaces the one on this Mac (a backup is kept). Passwords never sync: credentials stay in your shared Apple Note.
            </p>
          </div>
        </div>
      )}
      {problem ? <p role="alert" className="text-xs text-danger">{problem}</p> : null}
    </section>
  )
}

/* ---------------------------------------------------------------- people */

function PeopleSection({
  cloud,
  members,
  me,
  onSave,
  onRemove,
}: {
  cloud: CloudStatus | null
  members: Member[]
  me: string
  onSave: (person: Member) => void
  onRemove: (id: string) => void
}) {
  const connected = !!cloud?.connected && !cloud.problem
  const admin = connected && !!cloud?.member?.admin
  const [rows, setRows] = React.useState<TeamRow[] | null>(null)
  const [adding, setAdding] = React.useState<{ name: string; role: string } | null>(null)
  const [editing, setEditing] = React.useState<Member | null>(null)
  const [problem, setProblem] = React.useState("")
  const [note, setNote] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const meId = connected ? cloud?.member?.id : me

  const loadRows = React.useCallback(async () => {
    if (!bridge.cloud || !admin) return setRows(null)
    const reply = await bridge.cloud.members()
    if (reply.ok) setRows(reply.members ?? [])
  }, [admin])
  React.useEffect(() => {
    void loadRows()
  }, [loadRows])
  React.useEffect(() => {
    if (!confirm) return
    const timer = setTimeout(() => setConfirm(""), 4000)
    return () => clearTimeout(timer)
  }, [confirm])

  const add = () => {
    const name = adding?.name.replace(/\s+/g, " ").trim()
    if (!name) return
    onSave({ id: personId(name), name, ...(adding?.role.trim() ? { role: adding.role.trim() } : {}) })
    setAdding(null)
  }

  const saveEdit = () => {
    if (!editing) return
    const name = editing.name.replace(/\s+/g, " ").trim()
    if (name) onSave({ ...editing, name, role: editing.role?.trim() || undefined })
    setEditing(null)
  }

  const invite = async (person: Member) => {
    if (!bridge.cloud) return
    setProblem("")
    setNote("")
    const reply = await bridge.cloud.invite({ id: person.id, name: person.name })
    if (!reply.ok) return setProblem(reply.error ?? "Couldn't make a code.")
    setNote(`${person.name}'s invite is on your clipboard. Send it to them privately: anyone who has it can read and change the team's board.`)
    void loadRows()
  }

  const revoke = async (person: Member) => {
    if (!bridge.cloud) return
    const reply = await bridge.cloud.removeMember(person.id)
    if (!reply.ok) return setProblem(reply.error ?? "Couldn't remove their access.")
    setNote(`${person.name} can't sync any more.`)
    void loadRows()
  }

  const remove = async (person: Member) => {
    if (confirm !== person.id) return setConfirm(person.id)
    setConfirm("")
    const row = rows?.find((r) => r.id === person.id)
    if (admin && row && !row.revoked) await revoke(person)
    onRemove(person.id)
  }

  const toggleAdmin = async (person: Member, on: boolean) => {
    if (!bridge.cloud) return
    const reply = await bridge.cloud.setAdmin(person.id, on)
    if (!reply.ok) return setProblem(reply.error ?? "That didn't change.")
    void loadRows()
  }

  return (
    <section aria-labelledby="people-title" className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#9ccf9c] to-[#4f9a5e] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(60,140,80,0.3)]">
          <Glyph name="people" className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id="people-title" className="text-[15px] font-bold">
            People
          </h3>
          <p className="text-xs text-label-2">
            {admin ? "Who tasks can be assigned to. Send each person their invite so they can sync." : "Who tasks can be assigned to."}
          </p>
        </div>
        <PushButton size="small" type="button" onClick={() => setAdding({ name: "", role: "" })} disabled={!!adding}>
          Add Person
        </PushButton>
      </div>

      <ul className="flex flex-col divide-y divide-sep rounded-[12px] bg-glass-inset shadow-control">
        {adding ? (
          <li className="flex items-center gap-2 px-3 py-2">
            <input
              autoFocus
              aria-label="Name"
              placeholder="Name"
              value={adding.name}
              maxLength={60}
              onChange={(e) => setAdding({ ...adding, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  add()
                }
                if (e.key === "Escape") {
                  e.stopPropagation()
                  setAdding(null)
                }
              }}
              className={`${textField} h-7 flex-1`}
            />
            <input
              aria-label="Role"
              placeholder="Role (optional)"
              value={adding.role}
              maxLength={80}
              onChange={(e) => setAdding({ ...adding, role: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  add()
                }
              }}
              className={`${textField} h-7 flex-1`}
            />
            <PushButton size="small" type="button" variant="primary" onClick={add} disabled={!adding.name.trim()}>
              Add
            </PushButton>
          </li>
        ) : null}
        {members.map((person) => {
          const row = rows?.find((r) => r.id === person.id)
          const yourself = person.id === meId
          const state = yourself
            ? connected && cloud?.member?.admin
              ? "You · Admin"
              : "You"
            : !admin
              ? person.role || ""
              : !row
                ? "Not invited yet"
                : row.revoked
                  ? "Access removed"
                  : `${row.admin ? "Admin · " : ""}${row.lastSeen ? `Active ${timeAgo(row.lastSeen)}` : "Invited, hasn't joined yet"}`
          if (editing?.id === person.id) {
            return (
              <li key={person.id} className="flex items-center gap-2 px-3 py-2">
                <input
                  autoFocus
                  aria-label="Name"
                  value={editing.name}
                  maxLength={60}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      saveEdit()
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation()
                      setEditing(null)
                    }
                  }}
                  className={`${textField} h-7 flex-1`}
                />
                <input
                  aria-label="Role"
                  placeholder="Role (optional)"
                  value={editing.role ?? ""}
                  maxLength={80}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      saveEdit()
                    }
                  }}
                  className={`${textField} h-7 flex-1`}
                />
                <PushButton size="small" type="button" variant="primary" onClick={saveEdit}>
                  Save
                </PushButton>
              </li>
            )
          }
          return (
            <li key={person.id} className="group/person flex items-center gap-2.5 px-3 py-2 text-[13px]">
              <Avatar member={person} size={22} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{person.name}</span>
                {state ? <span className="block truncate text-[11px] text-label-2">{state}</span> : null}
              </span>
              <button type="button" onClick={() => setEditing({ ...person })} className="text-[12px] text-accent-ink opacity-0 group-hover/person:opacity-100 focus-visible:opacity-100 hover:underline">
                Edit
              </button>
              {admin && !yourself ? (
                <>
                  {row && !row.revoked ? (
                    <PushButton size="small" type="button" onClick={() => void toggleAdmin(person, !row.admin)} title={row.admin ? "Make them a regular member" : "Let them invite people and manage the team"}>
                      {row.admin ? "Remove Admin" : "Make Admin"}
                    </PushButton>
                  ) : null}
                  <PushButton size="small" type="button" onClick={() => void invite(person)}>
                    {row && !row.revoked ? "New Code" : "Copy Invite"}
                  </PushButton>
                </>
              ) : null}
              {!yourself ? (
                <PushButton size="small" variant="destructive" type="button" onClick={() => void remove(person)} title="Remove from the team's people; their tasks become unassigned">
                  {confirm === person.id ? "Remove?" : "Remove"}
                </PushButton>
              ) : null}
            </li>
          )
        })}
        {!members.length && !adding ? <li className="px-3 py-3 text-[13px] text-label-2">No one yet.</li> : null}
      </ul>
      {note ? <p role="status" className="text-xs leading-relaxed text-label-2">{note}</p> : null}
      {problem ? <p role="alert" className="text-xs text-danger">{problem}</p> : null}
    </section>
  )
}

function syncSentence(sync: SyncStatus) {
  switch (sync.phase) {
    case "synced":
      return sync.at ? `Synced ${timeAgo(new Date(sync.at).toISOString())}` : "Synced"
    case "syncing":
      return "Syncing…"
    case "offline":
      return "Offline"
    case "problem":
      return "Needs attention"
    case "revoked":
      return "Access removed"
    default:
      return "Connecting…"
  }
}
