import * as React from "react"

import type { Member, Project } from "./pm-data"

/**
 * The app's controls, drawn to Mac metrics: 13pt system text, 28pt toolbar
 * buttons, 6pt corners, hairline edges, and the accent colour for selection.
 */

export const ORANGE = "#EE8B46"

/* ---------------------------------------------------------------- symbols */

// line symbols in the manner of SF Symbols: 20pt grid, 1.5pt strokes, round joins
const paths = {
  sidebar: (
    <>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.75" />
      <path d="M7.75 3.75v12.5M4.75 6.75h1M4.75 9h1" />
    </>
  ),
  board: (
    <>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.75" />
      <path d="M7.6 3.75v12.5M12.4 3.75v12.5" />
    </>
  ),
  list: <path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.75 5.5h.01M3.75 10h.01M3.75 14.5h.01" strokeWidth="1.6" />,
  note: (
    <>
      <path d="M5 3.25h10A1.75 1.75 0 0 1 16.75 5v6.5l-5.25 5.25H5A1.75 1.75 0 0 1 3.25 15V5A1.75 1.75 0 0 1 5 3.25Z" />
      <path d="M16.75 11.5H13.25a1.75 1.75 0 0 0-1.75 1.75v3.5M6.75 7.25h6.5M6.75 10.25h3.75" />
    </>
  ),
  key: (
    <>
      <circle cx="7" cy="12.75" r="3.75" />
      <path d="M9.75 10 16.5 3.25M14 5.75l2 2M12.25 7.5l1.5 1.5" />
    </>
  ),
  plus: <path d="M10 4.25v11.5M4.25 10h11.5" />,
  search: (
    <>
      <circle cx="8.75" cy="8.75" r="5" />
      <path d="m12.5 12.5 4 4" />
    </>
  ),
  filter: (
    <>
      <circle cx="10" cy="10" r="7.25" />
      <path d="M6.5 8h7M7.75 10.5h4.5M9 13h2" />
    </>
  ),
  filterOn: (
    <>
      <circle cx="10" cy="10" r="7.25" fill="currentColor" stroke="none" />
      <path d="M6.5 8h7M7.75 10.5h4.5M9 13h2" stroke="var(--window)" />
    </>
  ),
  xmark: <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />,
  trash: (
    <path d="M3.75 5.5h12.5M8 5.5V4.25c0-.55.45-1 1-1h2c.55 0 1 .45 1 1V5.5M5.25 5.5l.7 10.1c.05.65.6 1.15 1.25 1.15h5.6c.65 0 1.2-.5 1.25-1.15l.7-10.1M8.5 8.5v5M11.5 8.5v5" />
  ),
  tray: (
    <>
      <path d="M3.25 11.25 5.4 4.6c.17-.5.63-.85 1.16-.85h6.88c.53 0 1 .34 1.16.85l2.15 6.65V15c0 .69-.56 1.25-1.25 1.25h-11c-.69 0-1.25-.56-1.25-1.25v-3.75Z" />
      <path d="M3.25 11.25h3.5l1 1.75h4.5l1-1.75h3.5" />
    </>
  ),
  chevrons: <path d="m6.5 7.75 3.5-3.25 3.5 3.25M6.5 12.25l3.5 3.25 3.5-3.25" />,
  chevronDown: <path d="m5.5 8 4.5 4.5L14.5 8" />,
  person: (
    <>
      <circle cx="10" cy="6.75" r="3" />
      <path d="M4.25 16.25c.6-2.9 2.95-4.75 5.75-4.75s5.15 1.85 5.75 4.75" />
    </>
  ),
  ellipsis: <path d="M5 10h.01M10 10h.01M15 10h.01" strokeWidth="2.4" />,
  arrowUpRight: <path d="M7 13 13 7M8 6.75h5.25V12" />,
  inspector: (
    <>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.75" />
      <path d="M12.25 3.75v12.5M14.25 6.75h1M14.25 9h1" />
    </>
  ),
  sparkles: (
    <>
      <path d="M8.5 3.5c.4 2.6 1.9 4.1 4.5 4.5-2.6.4-4.1 1.9-4.5 4.5-.4-2.6-1.9-4.1-4.5-4.5 2.6-.4 4.1-1.9 4.5-4.5Z" />
      <path d="M14.5 11.5c.25 1.5 1 2.25 2.5 2.5-1.5.25-2.25 1-2.5 2.5-.25-1.5-1-2.25-2.5-2.5 1.5-.25 2.25-1 2.5-2.5Z" />
    </>
  ),
  paperclip: <path d="m15.5 9.5-5.6 5.6a3.5 3.5 0 0 1-5-5l6.4-6.3a2.3 2.3 0 0 1 3.3 3.3l-6.2 6.2a1.1 1.1 0 0 1-1.6-1.6l5.5-5.5" />,
  arrowUp: <path d="M10 15.75V4.5M5.25 9.25 10 4.5l4.75 4.75" strokeWidth="1.8" />,
  link: (
    <>
      <path d="M8.6 11.4a3.1 3.1 0 0 0 4.4 0l2.5-2.5a3.1 3.1 0 0 0-4.4-4.4l-.9.9" />
      <path d="M11.4 8.6a3.1 3.1 0 0 0-4.4 0l-2.5 2.5a3.1 3.1 0 0 0 4.4 4.4l.9-.9" />
    </>
  ),
  video: (
    <>
      <rect x="2.75" y="5" width="10.5" height="10" rx="2.25" />
      <path d="m13.25 8.75 4-2.25v7l-4-2.25" />
    </>
  ),
  waveform: <path d="M3.5 10h.01M6.25 7.5v5M9 4.75v10.5M11.75 7v6M14.5 8.75v2.5M17 10h.01" strokeWidth="1.7" />,
  doc: (
    <>
      <path d="M5.25 2.75h6l3.5 3.5v10a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1V3.75a1 1 0 0 1 1-1Z" />
      <path d="M11 2.75V6.5h3.75M7 10.25h6M7 13.25h4" />
    </>
  ),
  photo: (
    <>
      <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.5" />
      <circle cx="7.25" cy="8" r="1.4" />
      <path d="m3 14 4.25-3.75 3 2.5 2.75-2.5 4.25 3.75" />
    </>
  ),
  cloud: <path d="M6.25 15.75a3.5 3.5 0 0 1-.4-6.98 4.5 4.5 0 0 1 8.75-.9 3.9 3.9 0 0 1-.35 7.88H6.25Z" />,
  people: (
    <>
      <circle cx="7.5" cy="7" r="2.75" />
      <path d="M2.75 16c0-2.6 2.1-4.25 4.75-4.25S12.25 13.4 12.25 16M13 4.5a2.6 2.6 0 0 1 0 5M14.25 12c1.7.5 3 1.8 3 4" />
    </>
  ),
  gear: (
    <>
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.75v2M10 15.25v2M2.75 10h2M15.25 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M4.9 15.1l1.4-1.4M13.7 6.3l1.4-1.4" />
    </>
  ),
} satisfies Record<string, React.ReactNode>

export type SymbolName = keyof typeof paths

export function Glyph({ name, className = "size-4", label }: { name: SymbolName; className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {paths[name]}
    </svg>
  )
}

/* ---------------------------------------------------------------- people and projects */

const MEMBER_TINT: Record<string, string> = { juthi: "#E7C3A0", teddy: "#BFD0B8", hossain: "#CEC3E2" }

export function Avatar({ member, size = 22 }: { member?: Member; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.46),
        background: member ? (MEMBER_TINT[member.id] ?? "#E4DED0") : "transparent",
      }}
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-[#2b2a26]",
        member ? "" : "border border-dashed border-label-3",
      ].join(" ")}
    >
      {member ? member.name[0] : ""}
    </span>
  )
}

/** A project's coloured badge, as the lists in Reminders have. */
export function ProjectBadge({ project, size = 20 }: { project?: Pick<Project, "color" | "name">; size?: number }) {
  if (!project) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#77786f] text-white"
      >
        <Glyph name="tray" className="size-[62%]" />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, background: project.color, fontSize: Math.round(size * 0.5) }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
    >
      {(project.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  )
}

export function Dot({ color, className = "size-2" }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={`shrink-0 rounded-full ${className}`} style={{ background: color }} />
}

/* ---------------------------------------------------------------- buttons */

type ButtonProps = React.ComponentPropsWithoutRef<"button">

/** A capsule of glass that holds a few toolbar buttons, as in macOS 26 toolbars. */
export function GlassGroup({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`glass no-drag relative flex h-9 shrink-0 items-center gap-0.5 rounded-full p-[3px] ${className}`}>{children}</div>
}

/** A round, borderless button: a symbol that shows a soft plate on hover. */
export const ToolbarButton = React.forwardRef<HTMLButtonElement, ButtonProps & { active?: boolean }>(
  ({ className = "", active, children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={[
        "no-drag flex h-[30px] min-w-[30px] shrink-0 items-center justify-center gap-1 rounded-full px-1.5 transition-[background-color,color,transform] duration-150",
        active ? "text-accent-ink" : "text-label hover:text-label",
        "hover:bg-fill-2 active:scale-[0.94] active:bg-fill-3 disabled:opacity-35 disabled:hover:bg-transparent",
        className,
      ].join(" ")}
      {...props}
    >
      {children}
    </button>
  )
)
ToolbarButton.displayName = "ToolbarButton"

const PUSH = {
  default: "bg-glass-inset text-label shadow-control hover:bg-control active:scale-[0.97]",
  primary:
    "bg-accent text-on-accent font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_0_0_0.5px_rgba(120,60,10,0.3),0_2px_6px_rgba(200,100,30,0.28)] hover:brightness-[1.05] active:scale-[0.97]",
  plain: "text-label-2 hover:bg-fill-2 hover:text-label active:bg-fill-3",
  destructive: "text-danger hover:bg-fill-2 active:bg-fill-3",
} as const

/** A capsule push button. */
export const PushButton = React.forwardRef<HTMLButtonElement, ButtonProps & { variant?: keyof typeof PUSH; size?: "small" | "regular" }>(
  ({ className = "", variant = "default", size = "regular", ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={[
        "no-drag inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-[filter,background-color,transform] duration-150",
        size === "small" ? "h-6 px-3 text-xs" : "h-8 px-4 text-[13px]",
        "disabled:pointer-events-none disabled:opacity-40",
        PUSH[variant],
        className,
      ].join(" ")}
      {...props}
    />
  )
)
PushButton.displayName = "PushButton"

/* ---------------------------------------------------------------- segmented control */

interface SegmentedProps<T extends string> {
  label: string
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; symbol?: SymbolName; title?: string }[]
  /** Show symbols only (labels become tooltips and accessible names). */
  iconOnly?: boolean
  /** Float it on glass (toolbars); otherwise it sits in a soft well (content). */
  glass?: boolean
  className?: string
}

/** A capsule of equal segments; the selection is a lens that slides to the chosen one. */
export function Segmented<T extends string>({ label, value, onChange, options, iconOnly, glass, className = "" }: SegmentedProps<T>) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={[
        "no-drag relative grid shrink-0 items-center rounded-full p-[3px]",
        glass ? "glass h-9" : "h-8 bg-fill-2",
        className,
      ].join(" ")}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute top-[3px] bottom-[3px] left-[3px] rounded-full bg-thumb shadow-thumb transition-transform duration-[380ms] ease-glass"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={iconOnly ? o.label : undefined}
            title={o.title ?? (iconOnly ? o.label : undefined)}
            onClick={() => onChange(o.value)}
            className={[
              "relative z-10 flex h-full items-center justify-center gap-1.5 rounded-full text-[13px] transition-colors duration-200",
              iconOnly ? "w-11" : "px-3.5",
              on ? "font-medium text-label" : "text-label-2 hover:text-label",
            ].join(" ")}
          >
            {o.symbol ? <Glyph name={o.symbol} className="size-[16px]" /> : null}
            {iconOnly ? null : o.label}
          </button>
        )
      })}
    </div>
  )
}

/* ---------------------------------------------------------------- form controls */

/** A pop-up button: a native <select> (it opens the real menu) with the up-down chevrons. */
export function PopUp({
  className = "",
  bare,
  alignRight,
  children,
  ...props
}: React.ComponentPropsWithoutRef<"select"> & { bare?: boolean; alignRight?: boolean }) {
  return (
    <span className={`relative inline-flex min-w-0 items-center ${className}`}>
      <select
        className={[
          "h-7 w-full min-w-0 appearance-none truncate rounded-full pr-6 pl-2.5 text-[13px] text-label outline-none",
          bare ? "bg-transparent hover:bg-fill-2" : "bg-glass-inset shadow-control",
          alignRight ? "[text-align-last:right]" : "",
        ].join(" ")}
        {...props}
      >
        {children}
      </select>
      <Glyph name="chevrons" className="pointer-events-none absolute right-2 size-3 text-label-2" />
    </span>
  )
}

/** The switch, with the capsule knob of macOS 26. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={[
        "group relative h-[22px] w-[40px] shrink-0 rounded-full transition-colors duration-300 ease-mac",
        checked ? "bg-accent" : "bg-fill-3",
      ].join(" ")}
    >
      <span
        className={[
          "absolute top-[2px] left-[2px] h-[18px] w-[22px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25),inset_0_-1px_0_rgba(0,0,0,0.04)]",
          "transition-[transform,width] duration-[380ms] ease-glass group-active:w-[26px]",
          checked ? "translate-x-[14px] group-active:translate-x-[10px]" : "",
        ].join(" ")}
      />
    </button>
  )
}

export const textField =
  "h-8 w-full min-w-0 rounded-[10px] bg-glass-inset px-2.5 text-[13px] text-label shadow-control outline-none focus-visible:outline-3 focus-visible:outline-offset-1"
