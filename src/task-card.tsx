"use client"

import * as React from "react"

import { Ticket } from "./ticket"
import { describeDue, nextStep, type Member, type Project, type Task, type TaskPriority } from "./pm-data"

/**
 * TaskCard: a development task printed on the paper ticket from ticket.tsx.
 *
 * The paper and barcode come from <Ticket blank />, drawn here without its frames. The wording is
 * ordinary HTML laid over it, sized in container units so it scales with the card.
 * No Tailwind or other dependency is needed.
 *
 * The card behaves like a slip of paper on a desk: hovering lifts one edge and
 * lengthens its shadow, pressing pushes it flat. `interactive={false}` turns that off.
 *
 * Font: the lettering asks for "Crimson Pro" (weights 500 to 700) and falls back
 * to Georgia. Load it once in your app, for example with next/font:
 *
 *   import { Crimson_Pro } from "next/font/google"
 *   const ticketFont = Crimson_Pro({ subsets: ["latin"], variable: "--font-ticket" })
 *   <html className={ticketFont.variable}>
 *
 * Small print never drops below about 10px, so the card stays readable down to
 * roughly 270px wide (a 320px phone).
 */

export interface TaskCardProps extends React.ComponentPropsWithoutRef<"div"> {
  task: Task
  project?: Project
  assignee?: Member
  /** Wording for the task's status on the stub. Defaults to the status id. */
  statusLabel?: string
  /** Draw the paper's drop shadow. Defaults to true. */
  shadow?: boolean
  /** Lift on hover and press flat on click. Defaults to true. */
  interactive?: boolean
}

/* The artwork is 1039.45 x 530.85 units, with its top-left corner at (130.3, 92.15). */
const ART = { x: 130.3, y: 92.15, w: 1039.45, h: 530.85 }

/** A length in artwork units, as a share of the card's width. */
const u = (units: number) => `${((units / ART.w) * 100).toFixed(3)}cqw`

/** The same, but never smaller than `px` on screen, so small print stays readable on a phone. */
const atLeast = (units: number, px: number) => `max(${u(units)}, ${px}px)`

/** A rectangle given in artwork coordinates, as CSS percentages of the card. */
const box = (x0: number, y0: number, x1: number, y1: number): React.CSSProperties => ({
  position: "absolute",
  left: `${(((x0 - ART.x) / ART.w) * 100).toFixed(3)}%`,
  top: `${(((y0 - ART.y) / ART.h) * 100).toFixed(3)}%`,
  width: `${(((x1 - x0) / ART.w) * 100).toFixed(3)}%`,
  height: `${(((y1 - y0) / ART.h) * 100).toFixed(3)}%`,
})

const INK = "#282928"
const SOFT_INK = "#55534e"
const GOLD = "#8C6239"
const RED_INK = "#a3271f"

const PRIORITY_INK: Record<TaskPriority, string> = {
  urgent: RED_INK,
  high: "#9a5a12",
  normal: INK,
  low: SOFT_INK,
}

const FONT = 'var(--font-ticket, "Crimson Pro"), "Crimson Text", Georgia, "Times New Roman", serif'

const oneLine: React.CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
}

const caps: React.CSSProperties = {
  textTransform: "uppercase",
  letterSpacing: "0.045em",
  fontWeight: 560,
}

/** A printed label with its filled-in value, sitting on a gold rule. */
function Field({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: u(12), minWidth: 0 }}>
      <span style={{ flexShrink: 0, fontSize: atLeast(30, 10), fontWeight: 650 }}>{label}</span>
      <span style={{ ...oneLine, fontSize: atLeast(32, 10.5), fontWeight: 500, color: color ?? SOFT_INK }}>
        {value}
      </span>
    </div>
  )
}

const rule: React.CSSProperties = {
  borderBottom: `${u(2)} solid ${GOLD}`,
  paddingBottom: u(7),
}

type Pose = "rest" | "lifted" | "pressed"

/** How the slip sits in each pose. `tilt` is +1 or -1, so neighbouring tickets lift different corners. */
function poseStyle(pose: Pose, tilt: number, still: boolean): React.CSSProperties {
  if (pose === "lifted") {
    return {
      transform: still ? undefined : `translateY(-4px) rotate(${tilt * 0.7}deg)`,
      filter: "drop-shadow(0 12px 9px rgba(41, 30, 18, 0.2))",
      // paper settles with a slight overshoot
      transition: "transform 260ms cubic-bezier(0.2, 0.9, 0.3, 1.35), filter 260ms ease-out",
      zIndex: 1,
    }
  }
  if (pose === "pressed") {
    return {
      transform: still ? undefined : "translateY(1px) scale(0.985)",
      filter: "drop-shadow(0 1px 1px rgba(41, 30, 18, 0.28))",
      transition: "transform 70ms ease-out, filter 70ms ease-out",
      zIndex: 1,
    }
  }
  return {
    transform: "none",
    filter: "drop-shadow(0 0 0 rgba(41, 30, 18, 0))",
    transition: "transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1.2), filter 320ms ease-out",
  }
}

const TaskCard = React.forwardRef<HTMLDivElement, TaskCardProps>(
  (
    {
      task,
      project,
      assignee,
      statusLabel,
      shadow = true,
      interactive = true,
      style,
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onDragEnd,
      ...props
    },
    ref
  ) => {
    const [pose, setPose] = React.useState<Pose>("rest")
    const [still, setStill] = React.useState(false)
    // which way this ticket leans is fixed by its id
    const tilt = Array.from(task.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 2 ? 1 : -1

    const handlers: Partial<React.ComponentPropsWithoutRef<"div">> = interactive
      ? {
          onPointerEnter: (event) => {
            onPointerEnter?.(event)
            if (event.pointerType === "touch") return
            setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches)
            setPose("lifted")
          },
          onPointerLeave: (event) => {
            onPointerLeave?.(event)
            setPose("rest")
          },
          onPointerDown: (event) => {
            onPointerDown?.(event)
            setPose("pressed")
          },
          onPointerUp: (event) => {
            onPointerUp?.(event)
            setPose(event.pointerType === "touch" ? "rest" : "lifted")
          },
          onPointerCancel: (event) => {
            onPointerCancel?.(event)
            setPose("rest")
          },
          onDragEnd: (event) => {
            onDragEnd?.(event)
            setPose("rest")
          },
        }
      : { onPointerEnter, onPointerLeave, onPointerDown, onPointerUp, onPointerCancel, onDragEnd }

    const heading = [task.type, task.key, project?.name].filter(Boolean).join(" · ")
    const due = describeDue(task)
    const next = nextStep(task)
    // like a paper form, a field with nothing to say is left blank
    const estimate = task.estimate ? `${task.estimate} ${task.estimate === 1 ? "pt" : "pts"}` : ""

    return (
      <div
        ref={ref}
        style={{
          position: "relative",
          containerType: "inline-size",
          fontFamily: FONT,
          color: INK,
          lineHeight: 1.15,
          textAlign: "left",
          willChange: interactive ? "transform, filter" : undefined,
          ...(interactive ? poseStyle(pose, tilt, still) : null),
          ...style,
        }}
        data-pose={interactive ? pose : undefined}
        {...props}
        {...handlers}
      >
        <Ticket blank texture frames={false} shadow={shadow} aria-hidden="true" role="presentation" />

        {/* main ticket */}
        <div
          style={{
            ...box(190, 140, 809, 576),
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div style={{ ...oneLine, ...caps, fontSize: atLeast(29, 10) }}>{heading}</div>
            <div
              style={{
                ...oneLine,
                marginTop: u(6),
                fontSize: u(54),
                fontWeight: 620,
                lineHeight: 1.06,
                letterSpacing: "-0.005em",
                whiteSpace: "normal",
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
              }}
            >
              {task.title}
            </div>
            <p
              style={{
                margin: `${u(8)} 0 0`,
                fontSize: atLeast(33, 10),
                fontWeight: 500,
                lineHeight: 1.16,
                color: SOFT_INK,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden",
              }}
            >
              {task.description}
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: u(13) }}>
            <div style={{ ...rule, display: "flex", gap: u(24) }}>
              <div style={{ flex: "0 0 54%", minWidth: 0 }}>
                <Field label="Due" value={due.text} color={due.late ? RED_INK : undefined} />
              </div>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  borderLeft: `${u(2)} solid ${GOLD}`,
                  paddingLeft: u(18),
                  marginBottom: `calc(-1 * ${u(7)})`,
                  paddingBottom: u(7),
                }}
              >
                <Field label="Estimate" value={estimate} />
              </div>
            </div>
            <div style={{ ...rule, display: "flex", gap: u(24) }}>
              <div style={{ flex: "0 0 44%", minWidth: 0 }}>
                <Field label="Owner" value={assignee?.name ?? ""} />
              </div>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  borderLeft: `${u(2)} solid ${GOLD}`,
                  paddingLeft: u(18),
                  marginBottom: `calc(-1 * ${u(7)})`,
                  paddingBottom: u(7),
                }}
              >
                <Field label="Client" value={project?.client ?? ""} />
              </div>
            </div>
            <div style={{ ...oneLine, ...caps, marginTop: u(6), fontSize: atLeast(29, 10), color: next === "Blocked" ? RED_INK : undefined }}>{next}</div>
          </div>
        </div>

        {/* stub: priority above the barcode, status below it */}
        <div style={{ ...box(886, 150, 1119, 322), textAlign: "center" }}>
          <div style={{ ...caps, fontSize: atLeast(29, 10) }}>Priority</div>
          <div
            style={{
              ...oneLine,
              ...caps,
              marginTop: u(22),
              fontSize: u(44),
              fontWeight: 620,
              color: PRIORITY_INK[task.priority],
            }}
          >
            {task.priority}
          </div>
        </div>
        <div
          style={{
            ...box(886, 470, 1119, 566),
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: atLeast(29, 10), fontWeight: 500, color: SOFT_INK }}>Status</div>
          <div style={{ ...oneLine, fontSize: atLeast(33, 11), fontWeight: 650 }}>
            {statusLabel ?? task.status}
          </div>
        </div>
      </div>
    )
  }
)
TaskCard.displayName = "TaskCard"

export { TaskCard }
