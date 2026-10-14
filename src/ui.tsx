import * as React from "react"

import type { Member } from "./pm-data"

/** Small shared pieces of the app's interface. */

export const INK = "#242723"
export const MUTED = "#6B6F66"
export const ORANGE = "#EE8B46"
export const DANGER = "#B23A26"

const MEMBER_TINT: Record<string, string> = { juthi: "#E9C9A8", teddy: "#C9D6C3", hossain: "#D6CDE6" }

export function Avatar({ member, size = 24 }: { member?: Member; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.45,
        background: member ? (MEMBER_TINT[member.id] ?? "#E4DED0") : "transparent",
      }}
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold text-[#242723]",
        member ? "" : "border border-dashed border-[#9D9F96]",
      ].join(" ")}
    >
      {member ? member.name[0] : ""}
    </span>
  )
}

export function Dot({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color }} />
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="font-sans text-[11px] font-semibold text-[#4D5149]">{children}</kbd>
}

export function Eyebrow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`font-mono text-[11px] tracking-wide text-[#6B6F66] uppercase ${className}`}>{children}</span>
}

export const fieldClass =
  "h-10 w-full rounded-xl border border-[#242723]/15 bg-white px-3 text-sm outline-none focus:border-[#EE8B46] focus:ring-2 focus:ring-[#EE8B46]/30"

export const secondaryButton =
  "h-9 rounded-xl border border-[#9D9F96] bg-[#F1F2E8] px-3.5 text-sm font-semibold hover:bg-[#E9EADF] focus-visible:outline-2 focus-visible:outline-[#EE8B46] disabled:opacity-40"

export const primaryButton =
  "h-9 rounded-2xl bg-[#EE8B46] px-4 text-sm font-bold hover:brightness-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#242723] disabled:opacity-40"

/** The key icon used for credentials. */
export function KeyIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7" cy="12.5" r="3.75" />
      <path d="M9.8 9.9 16.5 3.2M14 5.7l2 2M12.2 7.5l1.6 1.6" />
    </svg>
  )
}

export function NoteIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 3.25h11a1.25 1.25 0 0 1 1.25 1.25v7.75l-4.5 4.5H4.5A1.25 1.25 0 0 1 3.25 15.5v-11A1.25 1.25 0 0 1 4.5 3.25Z" />
      <path d="M16.75 12.25H13.5a1.25 1.25 0 0 0-1.25 1.25v3.25M6.5 7.25h7M6.5 10.25h4" />
    </svg>
  )
}
