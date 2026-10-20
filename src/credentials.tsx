import * as React from "react"

import { bridge } from "./bridge"
import type { CredentialsLink, Member, Project } from "./pm-data"
import { Glyph, PushButton, textField } from "./ui"

/**
 * Linking a project to its credentials note in Apple Notes, as a Mac sheet that
 * drops from the toolbar.
 *
 * The board stores only the note's title (and, optionally, its share link). The
 * logins themselves stay in Notes, where the team shares the note through iCloud
 * and can lock it with the Mac's password or Touch ID.
 */

interface CredentialsSheetProps {
  project: Project
  members: Member[]
  credentials?: CredentialsLink
  onSave: (credentials: CredentialsLink | null) => void
  onTest: (credentials: CredentialsLink) => Promise<{ ok: boolean; error?: string }>
  onClose: () => void
}

const LINK = /^(https:\/\/www\.icloud\.com\/notes\/|applenotes:)/i
// the App Store build opens notes by their share link (the sandbox can't look a note up by title)
const LINK_REQUIRED = !!bridge.info?.mas

export function CredentialsSheet({ project, members, credentials, onSave, onTest, onClose }: CredentialsSheetProps) {
  const [title, setTitle] = React.useState(credentials?.noteTitle ?? `${project.name} credentials`)
  const [link, setLink] = React.useState(credentials?.link ?? "")
  const [result, setResult] = React.useState<{ ok: boolean; error?: string } | null>(null)
  const [testing, setTesting] = React.useState(false)
  const titleRef = React.useRef<HTMLInputElement>(null)
  const sheetRef = React.useRef<HTMLFormElement>(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose

  React.useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    titleRef.current?.select()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        closeRef.current()
      }
      if (e.key === "Tab" && sheetRef.current) {
        // the keyboard stays in the sheet while it is open
        const items = Array.from(sheetRef.current.querySelectorAll<HTMLElement>("input, button:not(:disabled), summary"))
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

  const linkOk = link.trim() === "" ? !LINK_REQUIRED : LINK.test(link.trim())
  const value: CredentialsLink = { noteTitle: title.trim(), ...(link.trim() ? { link: link.trim() } : {}) }
  const canSave = value.noteTitle.length > 0 && linkOk
  const names = members.map((m) => m.name)
  const team = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh]">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-black/[0.12] animate-[fade_240ms_ease-out]" />
      <form
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="credentials-title"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave) onSave(value)
        }}
        className="glass glass-strong relative flex h-fit w-[500px] max-w-[calc(100%-2rem)] flex-col gap-4 rounded-[26px] p-6 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <div className="flex gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-b from-[#f6ac6c] to-[#e57d34] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_4px_12px_rgba(200,100,30,0.3)]">
            <Glyph name="key" className="size-7" />
          </span>
          <div className="min-w-0">
            <h2 id="credentials-title" className="text-[13px] font-bold">
              Link {project.name}'s credentials note
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-label-2">
              Logins and keys stay in one shared note in Apple Notes. The board only remembers which note it is, so
              passwords never leave Notes.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5 pl-16">
          <label htmlFor="cred-title" className="text-right text-[13px]">
            Note title:
          </label>
          <input id="cred-title" ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} className={textField} />
          <span />
          <p className="-mt-1 text-[11px] text-label-2">
            {LINK_REQUIRED ? "So everyone knows which note it is." : "Exactly as it appears in Notes. This is how the note is found."}
          </p>

          <label htmlFor="cred-link" className="text-right text-[13px]">
            Share link:
          </label>
          <input
            id="cred-link"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={LINK_REQUIRED ? "https://www.icloud.com/notes/…" : "Optional"}
            aria-invalid={!linkOk}
            className={`${textField} ${linkOk ? "" : "shadow-[0_0_0_1px_var(--danger)]"}`}
          />
          <span />
          <p className="-mt-1 text-[11px]" style={{ color: linkOk ? "var(--label-2)" : "var(--danger)" }}>
            {linkOk
              ? LINK_REQUIRED
                ? "From Notes: Share › Copy Link. This is how the note opens."
                : "From Notes: Share › Copy Link. Used when the title isn't found on this Mac."
              : link.trim() === ""
                ? "In Notes, open the note and choose Share › Copy Link, then paste it here."
                : "Paste a link copied from Apple Notes. It starts with https://www.icloud.com/notes/."}
          </p>
        </div>

        <details className="group ml-16 text-xs text-label-2">
          <summary className="flex w-fit list-none items-center gap-1 rounded text-label [&::-webkit-details-marker]:hidden">
            <Glyph name="chevronDown" className="size-3 -rotate-90 transition-transform group-open:rotate-0" />
            Setting up the shared note
          </summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 leading-relaxed">
            <li>In Notes, create a note with the title above and put the project's logins in it.</li>
            <li>Choose Share › Collaborate and invite {team} with “Can make changes”.</li>
            <li>Choose Note › Lock Note, so it opens only with the Mac's password or Touch ID.</li>
          </ol>
        </details>

        {result ? (
          <p role="status" className="ml-16 flex items-center gap-1.5 text-xs" style={{ color: result.ok ? "var(--label-2)" : "var(--danger)" }}>
            {result.ok ? "Found it. Notes is showing the note." : result.error}
          </p>
        ) : null}

        <div className="flex items-center gap-2 pt-1">
          {credentials ? (
            <PushButton variant="destructive" onClick={() => onSave(null)}>
              Remove Link
            </PushButton>
          ) : null}
          <PushButton
            className="ml-auto"
            disabled={!canSave || testing}
            onClick={async () => {
              setTesting(true)
              setResult(await onTest(value))
              setTesting(false)
            }}
          >
            {testing ? "Opening…" : "Test"}
          </PushButton>
          <PushButton onClick={onClose}>Cancel</PushButton>
          <PushButton type="submit" variant="primary" disabled={!canSave}>
            Save
          </PushButton>
        </div>
      </form>
    </div>
  )
}
