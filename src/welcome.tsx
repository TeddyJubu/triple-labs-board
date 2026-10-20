import * as React from "react"

import { personId, type Member } from "./pm-data"
import { PushButton, textField } from "./ui"

/**
 * The first launch: who is using this Mac (notes and tasks are written under their name), and
 * whether to start empty or look around a sample board. Joining an existing team skips all this:
 * the team's board, people included, arrives instead.
 */
export function Welcome({
  onStart,
  onJoin,
  keepBoard,
}: {
  onStart: (me: Member, samples: boolean) => void
  onJoin: () => void
  /** The board already has work on it (from an older version): only ask who you are. */
  keepBoard?: boolean
}) {
  const [name, setName] = React.useState("")
  const [role, setRole] = React.useState("")
  const nameRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => nameRef.current?.focus(), [])

  const person = (): Member | null => {
    const clean = name.replace(/\s+/g, " ").trim()
    if (!clean) return null
    return { id: personId(clean), name: clean, ...(role.trim() ? { role: role.trim() } : {}) }
  }
  const start = (samples: boolean) => {
    const me = person()
    if (me) onStart(me, samples)
    else nameRef.current?.focus()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]">
      <div aria-hidden="true" className="absolute inset-0 bg-black/[0.12] animate-[fade_240ms_ease-out]" />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        onSubmit={(e) => {
          e.preventDefault()
          start(false)
        }}
        className="glass glass-strong relative flex w-[460px] max-w-[calc(100%-2rem)] flex-col gap-4 rounded-[26px] p-7 animate-[sheet_380ms_var(--ease-glass)]"
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <img src="icon.png" alt="" className="size-16" onError={(e) => (e.currentTarget.style.display = "none")} />
          <h2 id="welcome-title" className="text-[17px] font-bold tracking-[-0.01em]">
            Welcome to Triple Labs Board
          </h2>
          <p className="text-[13px] leading-relaxed text-label-2">
            {keepBoard
              ? "Your board is just as you left it. Tell it who you are, so your notes and tasks carry your name."
              : "Projects, tasks and notes on paper tickets, with an agent that keeps each project's brief. Use it on your own, or share it with your team."}
          </p>
        </div>

        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2.5">
          <label htmlFor="welcome-name" className="text-right text-[13px]">
            Your name:
          </label>
          <input id="welcome-name" ref={nameRef} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" className={textField} />
          <label htmlFor="welcome-role" className="text-right text-[13px]">
            Role:
          </label>
          <input id="welcome-role" value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} placeholder="Optional, e.g. Design & build" className={textField} />
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <PushButton type="submit" variant="primary" disabled={!name.trim()}>
            {keepBoard ? "Continue" : "Start With an Empty Board"}
          </PushButton>
          {keepBoard ? null : (
            <PushButton type="button" disabled={!name.trim()} onClick={() => start(true)}>
              Look Around a Sample Board First
            </PushButton>
          )}
        </div>

        <p className="text-center text-xs text-label-2">
          Already on a team?{" "}
          <button type="button" onClick={onJoin} className="text-accent-ink underline underline-offset-2">
            Join with your code
          </button>
        </p>
      </form>
    </div>
  )
}
