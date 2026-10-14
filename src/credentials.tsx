import * as React from "react"

import type { CredentialsLink, Project } from "./pm-data"
import { DANGER, Eyebrow, KeyIcon, fieldClass, primaryButton, secondaryButton } from "./ui"

/**
 * Linking a project to its credentials note in Apple Notes.
 *
 * The board stores only the note's title (and, optionally, its share link). The
 * logins themselves stay in Notes, where the team shares the note through iCloud
 * and can lock it with the Mac's password or Touch ID.
 */

interface CredentialsDialogProps {
  project: Project
  credentials?: CredentialsLink
  onSave: (credentials: CredentialsLink | null) => void
  onTest: (credentials: CredentialsLink) => Promise<{ ok: boolean; error?: string }>
  onClose: () => void
}

const LINK = /^(https:\/\/www\.icloud\.com\/notes\/|applenotes:)/i

export function CredentialsDialog({ project, credentials, onSave, onTest, onClose }: CredentialsDialogProps) {
  const [title, setTitle] = React.useState(credentials?.noteTitle ?? `${project.name} · credentials`)
  const [link, setLink] = React.useState(credentials?.link ?? "")
  const [result, setResult] = React.useState<{ ok: boolean; error?: string } | null>(null)
  const titleRef = React.useRef<HTMLInputElement>(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose

  React.useEffect(() => {
    const returnTo = document.activeElement as HTMLElement | null
    titleRef.current?.select()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current()
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("keydown", onKey)
      returnTo?.focus?.()
    }
  }, [])

  const linkOk = link.trim() === "" || LINK.test(link.trim())
  const value: CredentialsLink = { noteTitle: title.trim(), ...(link.trim() ? { link: link.trim() } : {}) }
  const canSave = value.noteTitle.length > 0 && linkOk

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-[#242723]/25 backdrop-blur-[2px]" />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="credentials-title"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave) onSave(value)
        }}
        className="relative mx-4 flex w-full max-w-lg flex-col gap-4 rounded-3xl bg-[#F5F4EE] p-6 shadow-[0_30px_60px_rgba(36,39,35,0.25)]"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#242723] text-[#F5F4EE]">
            <KeyIcon className="size-5" />
          </span>
          <div>
            <Eyebrow>{project.name}</Eyebrow>
            <h2 id="credentials-title" className="text-lg font-extrabold tracking-tight">
              Credentials note
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#4D5149]">
              Keep this project's logins and keys in one shared note in Apple Notes. The board only remembers
              which note it is, so the passwords never leave Notes.
            </p>
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <Eyebrow>Note title in Apple Notes</Eyebrow>
          <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
          <span className="text-xs text-[#6B6F66]">Exactly as it appears in Notes. This is how the note is found.</span>
        </label>

        <label className="flex flex-col gap-1.5">
          <Eyebrow>Share link (optional)</Eyebrow>
          <input
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://www.icloud.com/notes/…"
            className={fieldClass}
          />
          <span className="text-xs" style={{ color: linkOk ? "#6B6F66" : DANGER }}>
            {linkOk
              ? "In Notes: Share › Copy Link. Used if the title can't be found, for example on a teammate's Mac."
              : "That doesn't look like a link from Apple Notes."}
          </span>
        </label>

        <details className="rounded-2xl bg-[#EFEBE1]/70 px-4 py-3 text-sm text-[#4D5149]">
          <summary className="cursor-default font-semibold text-[#242723]">Setting up the shared note</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>In Notes, make a note with the title above and put the project's logins in it.</li>
            <li>Share › Collaborate, and invite Juthi, Teddy and Hossain with "Can make changes".</li>
            <li>Note menu › Lock Note, so it opens only with the Mac's password or Touch ID.</li>
          </ol>
        </details>

        {result ? (
          <p className="text-sm font-semibold" style={{ color: result.ok ? "#3C6B45" : DANGER }}>
            {result.ok ? "Found it. Notes is showing the note." : result.error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {credentials ? (
            <button
              type="button"
              onClick={() => onSave(null)}
              className="h-9 rounded-xl px-3 text-sm font-semibold text-[#B23A26] hover:bg-[#B23A26]/[0.08] focus-visible:outline-2 focus-visible:outline-[#EE8B46]"
            >
              Remove link
            </button>
          ) : null}
          <button
            type="button"
            disabled={!canSave}
            onClick={async () => setResult(await onTest(value))}
            className={`${secondaryButton} ml-auto`}
          >
            Test
          </button>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={!canSave} className={primaryButton}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}
