import * as React from "react"

import { bridge, type AgentStatus, type CloudStatus, type TeamRow } from "./bridge"
import type { SyncStatus } from "./cloud-sync"
import { timeAgo, type Member } from "./pm-data"
import { Avatar, Glyph, PopUp, PushButton, textField } from "./ui"

interface SettingsProps {
  status: AgentStatus | null
  cloud: CloudStatus | null
  sync: SyncStatus
  members: Member[]
  onSyncNow: () => void
  onChanged: () => void
  onClose: () => void
}

/**
 * Settings (⌘,): joining the team, and the project agent's Claude connection. A key is checked
 * with Anthropic, then stored encrypted by the Mac's Keychain; this page never sees it again.
 */
export function SettingsSheet({ status, cloud, sync, members, onSyncNow, onChanged, onClose }: SettingsProps) {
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
    keyRef.current?.focus()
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
          if (key.trim()) void save(key)
          else onClose()
        }}
        className="glass glass-strong relative flex max-h-[calc(100dvh-12vh)] w-[520px] max-w-[calc(100%-2rem)] flex-col gap-5 overflow-y-auto rounded-[26px] p-6 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <h2 id="settings-title" className="sr-only">
          Settings
        </h2>

        {bridge.cloud ? <TeamSection cloud={cloud} sync={sync} members={members} onSyncNow={onSyncNow} onChanged={onChanged} /> : null}

        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(200,100,30,0.3)]">
            <Glyph name="sparkles" className="size-6" />
          </span>
          <div>
            <h3 className="text-[15px] font-bold">Project agent</h3>
            <p className="text-xs text-label-2">Claude reads and organizes what you give each project.</p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {status?.teamKey ? (
            <div className="flex items-center gap-2 rounded-[12px] bg-glass-inset px-3 py-2 text-[13px] shadow-control">
              <Glyph name="people" className="size-4 text-accent-ink" />
              <span className="flex-1">
                Using the team's Claude key{cloud?.member?.admin && status.teamKeyHint ? <>, ending in <span className="font-mono">{status.teamKeyHint}</span></> : ""}
              </span>
              {cloud?.member?.admin ? (
                <PushButton size="small" variant="destructive" type="button" disabled={!!sharing} onClick={() => void share(false)}>
                  {sharing || "Stop Sharing"}
                </PushButton>
              ) : null}
            </div>
          ) : null}

          <label htmlFor="api-key" className="text-[13px] font-medium">
            {status?.teamKey ? "Your own Anthropic API key (optional)" : "Anthropic API key"}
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
            Model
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

        <ul className="flex flex-col gap-1.5 rounded-[14px] bg-glass-inset p-3 text-xs shadow-control">
          <Capability on={!!status?.transcription} label="Videos and recordings are transcribed on this Mac" off="On-device transcription isn't in this build" />
          <Capability on={!!status?.youtube} label="YouTube links are transcribed (yt-dlp found)" off="YouTube links are filed without transcripts. Install yt-dlp to transcribe them." />
          <Capability on label="PDFs, images, Word, text and web pages are read" />
        </ul>

        <div className="flex justify-end gap-2">
          <PushButton type="button" onClick={onClose}>
            Done
          </PushButton>
          {key.trim() ? (
            <PushButton type="submit" variant="primary" disabled={saving}>
              {saving ? "Checking…" : "Save Key"}
            </PushButton>
          ) : null}
        </div>
      </form>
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
  onSyncNow,
  onChanged,
}: {
  cloud: CloudStatus | null
  sync: SyncStatus
  members: Member[]
  onSyncNow: () => void
  onChanged: () => void
}) {
  const connected = !!cloud?.connected
  const admin = !!cloud?.member?.admin
  const [code, setCode] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState("")
  const [note, setNote] = React.useState("")
  const [rows, setRows] = React.useState<TeamRow[] | null>(null)
  const [confirm, setConfirm] = React.useState("") // "leave" or a member id, until clicked twice

  const loadRows = React.useCallback(async () => {
    if (!bridge.cloud || !connected || !admin) return setRows(null)
    const reply = await bridge.cloud.members()
    if (reply.ok) setRows(reply.members ?? [])
  }, [connected, admin])
  React.useEffect(() => {
    void loadRows()
  }, [loadRows])
  React.useEffect(() => {
    if (!confirm) return
    const timer = setTimeout(() => setConfirm(""), 4000)
    return () => clearTimeout(timer)
  }, [confirm])

  const join = async () => {
    if (!bridge.cloud || !code.trim()) return
    setBusy(true)
    setProblem("")
    const reply = await bridge.cloud.join(code)
    setBusy(false)
    if (!reply.ok) return setProblem(reply.error ?? "That code didn't work.")
    setCode("")
    onChanged()
  }

  const invite = async (person: Member) => {
    if (!bridge.cloud) return
    setProblem("")
    setNote("")
    const reply = await bridge.cloud.invite({ id: person.id, name: person.name })
    if (!reply.ok) return setProblem(reply.error ?? "Couldn't make a code.")
    setNote(`${person.name}'s code is on your clipboard. Send it to them privately: anyone who has it can read and change the team's board.`)
    void loadRows()
  }

  const remove = async (person: Member) => {
    if (!bridge.cloud) return
    if (confirm !== person.id) return setConfirm(person.id)
    setConfirm("")
    const reply = await bridge.cloud.removeMember(person.id)
    if (!reply.ok) return setProblem(reply.error ?? "Couldn't remove them.")
    setNote(`${person.name} can't sync any more.`)
    void loadRows()
  }

  const leave = async () => {
    if (!bridge.cloud) return
    if (confirm !== "leave") return setConfirm("leave")
    setConfirm("")
    await bridge.cloud.leave()
    onChanged()
  }

  const me = members.find((m) => m.id === cloud?.member?.id)

  return (
    <section aria-labelledby="team-title" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#7fb8e8] to-[#3f86cf] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(40,110,190,0.3)]">
          <Glyph name="cloud" className="size-6" />
        </span>
        <div className="min-w-0">
          <h3 id="team-title" className="text-[15px] font-bold">
            Team sync
          </h3>
          <p className="text-xs text-label-2">
            {connected ? "The board, notes and project agents are shared by everyone on the team." : "Share the board, notes and project agents with Juthi, Teddy and Hossain."}
          </p>
        </div>
      </div>

      {connected ? (
        <>
          <div className="flex items-center gap-2.5 rounded-[12px] bg-glass-inset px-3 py-2 text-[13px] shadow-control">
            <Avatar member={me} size={24} />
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
            <PushButton size="small" variant="destructive" type="button" onClick={() => void leave()}>
              {confirm === "leave" ? "Leave?" : "Leave"}
            </PushButton>
          </div>
          {sync.phase === "problem" || sync.phase === "offline" ? <p className="text-xs text-label-2">{sync.message}</p> : null}

          {admin ? (
            <div className="flex flex-col gap-1">
              <h4 className="px-1 text-[13px] font-medium">People</h4>
              <ul className="flex flex-col divide-y divide-sep rounded-[12px] bg-glass-inset shadow-control">
                {members.map((person) => {
                  const row = rows?.find((r) => r.id === person.id)
                  const yourself = person.id === cloud?.member?.id
                  const state = yourself
                    ? "You"
                    : !row
                      ? "Not invited"
                      : row.revoked
                        ? "Removed"
                        : row.lastSeen
                          ? `Active ${timeAgo(row.lastSeen)}`
                          : "Invited, hasn't joined yet"
                  return (
                    <li key={person.id} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
                      <Avatar member={person} size={22} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{person.name}</span>
                        <span className="block truncate text-[11px] text-label-2">{state}</span>
                      </span>
                      {!yourself ? (
                        <>
                          <PushButton size="small" type="button" onClick={() => void invite(person)}>
                            {row && !row.revoked ? "New Code" : "Copy Invite"}
                          </PushButton>
                          {row && !row.revoked ? (
                            <PushButton size="small" variant="destructive" type="button" onClick={() => void remove(person)}>
                              {confirm === person.id ? "Remove?" : "Remove"}
                            </PushButton>
                          ) : null}
                        </>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : null}
          {note ? <p role="status" className="text-xs leading-relaxed text-label-2">{note}</p> : null}
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <label htmlFor="team-code" className="text-[13px] font-medium">
            Team code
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
              placeholder="tlb1_…"
              className={`${textField} flex-1 font-mono`}
            />
            <PushButton type="button" variant="primary" onClick={() => void join()} disabled={busy || !code.trim()}>
              {busy ? "Joining…" : "Join Team"}
            </PushButton>
          </div>
          {cloud?.problem ? <p role="alert" className="text-xs text-danger">This Mac's team access was removed. Paste a new code to join again.</p> : null}
          <p className="text-xs leading-relaxed text-label-2">
            Ask an admin for your code. If your team already has a board, it replaces the one on this Mac (a backup is kept next to it). Passwords never sync: credentials stay in your shared Apple Note.
          </p>
        </div>
      )}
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
