import * as React from "react"

import { bridge, type AgentStatus } from "./bridge"
import { Glyph, PopUp, PushButton, textField } from "./ui"

/**
 * Settings (⌘,): the agent's Claude connection. The key is checked with Anthropic,
 * then stored encrypted by the Mac's Keychain; this page never sees it again.
 */
export function SettingsSheet({ status, onChanged, onClose }: { status: AgentStatus | null; onChanged: () => void; onClose: () => void }) {
  const [key, setKey] = React.useState("")
  const [error, setError] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const keyRef = React.useRef<HTMLInputElement>(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose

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

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh]">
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
        className="glass glass-strong relative flex w-[500px] max-w-[calc(100%-2rem)] flex-col gap-5 rounded-[26px] p-6 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-[13px] bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(200,100,30,0.3)]">
            <Glyph name="sparkles" className="size-6" />
          </span>
          <div>
            <h2 id="settings-title" className="text-[15px] font-bold">
              Project agent
            </h2>
            <p className="text-xs text-label-2">Claude reads and organizes what you give each project.</p>
          </div>
        </div>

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
              <PushButton size="small" variant="destructive" onClick={() => void save("")}>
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
          <PushButton onClick={onClose}>Done</PushButton>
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
