"use client"

import * as React from "react"
import { createPortal } from "react-dom"

import { TaskCard } from "./task-card"
import type { BoardColumn, Member, Project, Task, TaskStatus } from "./pm-data"

/**
 * TaskBoard: a kanban board whose cards are paper tickets.
 *
 * - Controlled: pass the `tasks` to show (already filtered, in order) and apply
 *   the moves it reports through `onMove`.
 * - Drag a ticket to pick it up like a sheet of paper: it swings from where you
 *   hold it, the other tickets slide apart to open a slot, and it glides down
 *   into place when you let go. Escape puts it back. On touch, press and hold.
 * - Click or tap a ticket, or press Enter on it, to open it (`onOpen`).
 *   Focus a ticket and press [ or ] to hop it one column left or right.
 * - Each column is a tray of pale kraft card (a small inline SVG texture).
 */

/** One seamless tile of noise, as a CSS background image. */
const noise = (frequency: string, octaves: number, seed: number, matrix: string, size: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${size}' height='${size}'>` +
      `<filter id='n' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='${octaves}' seed='${seed}' stitchTiles='stitch'/>` +
      `<feColorMatrix values='${matrix}'/></filter>` +
      `<rect width='100%' height='100%' filter='url(%23n)'/></svg>`.replace("%23", "#")
  )}")`

/** Pale kraft card: faint dark flecks, pale flecks and long fibres over a light warm beige. */
const kraftLight: React.CSSProperties = {
  backgroundColor: "#e8dfd0",
  backgroundImage: [
    noise("0.9", 2, 4, "0 0 0 0 0.25  0 0 0 0 0.17  0 0 0 0 0.09  0.39 0 0 0 -0.18", 240),
    noise("0.7", 2, 9, "0 0 0 0 1  0 0 0 0 0.96  0 0 0 0 0.88  0.36 0 0 0 -0.186", 240),
    noise("0.015 0.2", 2, 2, "0 0 0 0 0.3  0 0 0 0 0.2  0 0 0 0 0.1  0.108 0 0 0 -0.045", 360),
  ].join(", "),
  boxShadow: "inset 0 1px 0 rgba(255, 250, 240, 0.45), inset 0 0 0 1px rgba(92, 64, 30, 0.1)",
}

/** In dark appearance the trays are dark brown board, so the paper tickets still read as paper. */
const kraftDark: React.CSSProperties = {
  backgroundColor: "#35302a",
  backgroundImage: [
    noise("0.9", 2, 4, "0 0 0 0 0.05  0 0 0 0 0.03  0 0 0 0 0.01  0.45 0 0 0 -0.2", 240),
    noise("0.7", 2, 9, "0 0 0 0 0.85  0 0 0 0 0.75  0 0 0 0 0.6  0.16 0 0 0 -0.09", 240),
    noise("0.015 0.2", 2, 2, "0 0 0 0 0.1  0 0 0 0 0.07  0 0 0 0 0.03  0.25 0 0 0 -0.1", 360),
  ].join(", "),
  boxShadow: "inset 0 1px 0 rgba(255, 240, 220, 0.06), inset 0 0 0 1px rgba(0, 0, 0, 0.25)",
}

/** Both trays as CSS variables; the stylesheet picks one by the Mac's appearance. */
const kraft = {
  "--tray-light": kraftLight.backgroundImage,
  "--tray-light-edge": kraftLight.boxShadow,
  "--tray-dark": kraftDark.backgroundImage,
  "--tray-dark-edge": kraftDark.boxShadow,
} as React.CSSProperties
const trayClass =
  "bg-[#e8dfd0] [background-image:var(--tray-light)] [box-shadow:var(--tray-light-edge)] text-[#3b2a17] " +
  "dark:bg-[#35302a] dark:[background-image:var(--tray-dark)] dark:[box-shadow:var(--tray-dark-edge)] dark:text-[#eadcc8]"

export interface TaskBoardProps extends Omit<React.ComponentPropsWithoutRef<"div">, "onSelect"> {
  /** The tasks to show, in board order. */
  tasks: Task[]
  columns: BoardColumn[]
  projects: Project[]
  members: Member[]
  /**
   * A ticket has landed. `beforeId` is the visible task it now sits above,
   * or null when it is last in the column.
   */
  onMove: (taskId: string, status: TaskStatus, beforeId: string | null) => void
  /** The selected ticket, shown in the inspector. */
  selectedId?: string | null
  /** A ticket was clicked or tapped (or the empty board, with null). */
  onSelect?: (task: Task | null) => void
  /** Return on a ticket, or a double-click: go to the inspector. */
  onOpen?: (task: Task) => void
  /** A right-click on a ticket. */
  onMenu?: (task: Task, at: { x: number; y: number }) => void
  /** The + in a column's heading. */
  onAdd?: (status: TaskStatus) => void
  /** Shown in an empty column. */
  emptyLabel?: string
  /** Something under a column's tickets (the Done column's link to older work). */
  columnFooter?: (status: TaskStatus) => React.ReactNode
}

/** A place a ticket can lie: a column and a position within it. */
interface Slot {
  column: TaskStatus
  index: number
}

/** A ticket that is off the board: in the hand, or gliding down to its slot. */
interface Carry {
  id: string
  /** Where the ticket lay on screen when it was picked up. */
  origin: { left: number; top: number; width: number; height: number }
  /** Where on the ticket it is being held. The paper swings around this point. */
  grab: { x: number; y: number }
  /** Where it came from, for when the move is abandoned. */
  home: Slot
  /** Where it will land if let go now. */
  slot: Slot
  phase: "carried" | "landing"
  /** Keyboard moves hop over in an arc and keep focus on the ticket. */
  hop: boolean
}

const TICKET_RATIO = "1039.45 / 530.85"
const GAP = 12 // px between tickets in a column (gap-3)
const SHADOW_FLAT = "drop-shadow(0 0 0 rgba(41, 30, 18, 0))"
const SHADOW_HELD = "drop-shadow(0 22px 16px rgba(41, 30, 18, 0.3))"

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function TaskBoard({
  tasks: tickets,
  columns,
  projects,
  members,
  onMove,
  selectedId,
  onSelect,
  onOpen,
  onMenu,
  onAdd,
  emptyLabel = "No tasks",
  columnFooter,
  className,
  ...props
}: TaskBoardProps) {
  const projectOf = (task: Task) => projects.find((p) => p.id === task.projectId)
  const memberOf = (task: Task) => members.find((m) => m.id === task.assigneeId)
  const [carry, setCarry] = React.useState<Carry | null>(null)
  const [announcement, setAnnouncement] = React.useState("")

  const boardRef = React.useRef<HTMLDivElement>(null)
  const sheetRef = React.useRef<HTMLDivElement>(null) // the ticket in the hand
  const shadeRef = React.useRef<HTMLDivElement>(null) // its shadow
  const carryRef = React.useRef<Carry | null>(null)
  carryRef.current = carry

  // everything below changes every frame, so it lives outside React state
  const pointer = React.useRef({ x: 0, y: 0 })
  const motion = React.useRef({ x: 0, y: 0, tilt: 0, swing: 0, lift: 0, still: false })
  const frame = React.useRef(0)
  const landed = React.useRef(false)
  const lastLayout = React.useRef(new Map<string, { column: string; top: number }>())
  const pending = React.useRef<{ cleanup: () => void } | null>(null)
  const refocus = React.useRef<string | null>(null)
  const touching = React.useRef(false)
  const dragged = React.useRef(false)

  const slotOf = (ticket: Task): Slot => ({
    column: ticket.status,
    index: tickets.filter((t) => t.status === ticket.status).findIndex((t) => t.id === ticket.id),
  })

  /** Which slot is under the pointer. Reads the resting layout, ignoring tickets that are mid-slide. */
  const slotAt = (x: number, y: number): Slot | null => {
    const board = boardRef.current
    if (!board) return null
    const sections = Array.from(board.querySelectorAll<HTMLElement>("section[data-column]"))
    let best: HTMLElement | null = null
    let bestDistance = Infinity
    for (const section of sections) {
      const rect = section.getBoundingClientRect()
      const distance = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0
      if (distance < bestDistance) {
        best = section
        bestDistance = distance
      }
    }
    if (!best) return null
    const list = best.querySelector<HTMLElement>("ul")
    let index = 0
    if (list) {
      const listTop = list.getBoundingClientRect().top - list.scrollTop
      const gapSlot = list.querySelector<HTMLElement>(":scope > li[data-slot]")
      for (const item of Array.from(list.querySelectorAll<HTMLElement>(":scope > li[data-card]"))) {
        let top = listTop + item.offsetTop
        // measure as if the open slot were not there, so the slot does not chase the pointer
        if (gapSlot && gapSlot.offsetTop < item.offsetTop) top -= gapSlot.offsetHeight + GAP
        if (top + item.offsetHeight / 2 < y) index += 1
      }
    }
    return { column: best.dataset.column as TaskStatus, index }
  }

  /** While a ticket is in the hand: follow the pointer, let the paper swing, and scroll at the edges. */
  const follow = () => {
    const current = carryRef.current
    const sheet = sheetRef.current
    if (!current || current.phase !== "carried" || !sheet) return
    const m = motion.current
    const targetX = pointer.current.x - current.grab.x - current.origin.left
    const targetY = pointer.current.y - current.grab.y - current.origin.top
    const previousX = m.x
    m.x += (targetX - m.x) * 0.4
    m.y += (targetY - m.y) * 0.4
    m.lift += (1 - m.lift) * 0.2
    if (!m.still) {
      // the sheet trails behind the hand, then swings back like paper held by one edge
      const lean = clamp((m.x - previousX) * 0.85, -9, 9)
      m.swing = (m.swing + (lean - m.tilt) * 0.14) * 0.8
      m.tilt += m.swing
    }
    sheet.style.transform = `translate3d(${m.x}px, ${m.y}px, 0) rotate(${m.tilt}deg) scale(${1 + 0.035 * m.lift})`

    const board = boardRef.current
    if (board) {
      const rect = board.getBoundingClientRect()
      const { x, y } = pointer.current
      if (x < rect.left + 70) board.scrollLeft -= clamp((rect.left + 70 - x) / 4, 2, 18)
      if (x > rect.right - 70) board.scrollLeft += clamp((x - (rect.right - 70)) / 4, 2, 18)
      const list = board.querySelector<HTMLElement>(`section[data-column="${current.slot.column}"] ul`)
      if (list) {
        const box = list.getBoundingClientRect()
        if (y < box.top + 50) list.scrollTop -= clamp((box.top + 50 - y) / 4, 2, 14)
        if (y > box.bottom - 50) list.scrollTop += clamp((y - (box.bottom - 50)) / 4, 2, 14)
      }
    }

    const slot = slotAt(pointer.current.x, pointer.current.y)
    if (slot && (slot.column !== current.slot.column || slot.index !== current.slot.index)) {
      setCarry((c) => (c && c.phase === "carried" ? { ...c, slot } : c))
    }
    frame.current = requestAnimationFrame(follow)
  }

  const pickUp = (ticket: Task, element: HTMLElement, x: number, y: number) => {
    const rect = element.getBoundingClientRect()
    const home = slotOf(ticket)
    motion.current = {
      x: 0,
      y: 0,
      tilt: 0,
      swing: 0,
      lift: 0,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }
    landed.current = false
    document.body.style.cursor = "grabbing"
    document.body.style.userSelect = "none"
    setCarry({
      id: ticket.id,
      origin: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      grab: { x: x - rect.left, y: y - rect.top },
      home,
      slot: home,
      phase: "carried",
      hop: false,
    })
  }

  /** Let go: the ticket glides to its open slot. `back` returns it to where it came from. */
  const letGo = (back = false) => {
    cancelAnimationFrame(frame.current)
    setCarry((c) => (c && c.phase === "carried" ? { ...c, slot: back ? c.home : c.slot, phase: "landing" } : c))
  }

  const onCardPointerDown = (ticket: Task) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || carryRef.current || pending.current) return
    const element = event.currentTarget
    const touch = event.pointerType === "touch"
    touching.current = touch
    const start = { x: event.clientX, y: event.clientY }
    pointer.current = { ...start }
    let holdTimer = 0

    const begin = () => {
      window.clearTimeout(holdTimer)
      if (!carryRef.current) pickUp(ticket, element, start.x, start.y)
    }
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY }
      if (carryRef.current) return
      const travelled = Math.hypot(e.clientX - start.x, e.clientY - start.y)
      // a finger that moves straight away is scrolling; a mouse that moves is dragging
      if (touch) {
        if (travelled > 10) cleanup()
      } else if (travelled > 5) begin()
    }
    const onUp = () => {
      if (carryRef.current) {
        letGo()
        // the click that follows letting go is not a request to open the ticket
        dragged.current = true
        window.setTimeout(() => (dragged.current = false), 80)
      }
      cleanup()
    }
    const onCancel = () => {
      if (carryRef.current) letGo(true)
      cleanup()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel()
    }
    const cleanup = () => {
      window.clearTimeout(holdTimer)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onCancel)
      window.removeEventListener("keydown", onKey)
      pending.current = null
      touching.current = false
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onCancel)
    window.addEventListener("keydown", onKey)
    pending.current = { cleanup }
    if (touch) holdTimer = window.setTimeout(begin, 260) // press and hold to pick up
  }

  /** Keyboard: hop the ticket to the top of the next column over. */
  const step = (ticket: Task, direction: -1 | 1) => {
    if (carryRef.current) return
    const next = columns[columns.findIndex((c) => c.id === ticket.status) + direction]
    const element = boardRef.current?.querySelector<HTMLElement>(`[data-ticket-id="${ticket.id}"]`)
    if (!next || !element) return
    boardRef.current
      ?.querySelector(`section[data-column="${next.id}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" })
    const rect = element.getBoundingClientRect()
    motion.current = {
      x: 0,
      y: 0,
      tilt: 0,
      swing: 0,
      lift: 1,
      still: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }
    landed.current = false
    setCarry({
      id: ticket.id,
      origin: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      grab: { x: rect.width / 2, y: rect.height / 2 },
      home: slotOf(ticket),
      slot: { column: next.id, index: 0 },
      phase: "landing",
      hop: true,
    })
  }

  /** The ticket has reached its slot: put it back on the board for real. */
  const settle = (done: Carry) => {
    const ticket = tickets.find((t) => t.id === done.id)
    const column = columns.find((c) => c.id === done.slot.column)
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    setCarry(null)
    if (!ticket || !column) return
    const neighbours = tickets.filter((t) => t.id !== done.id && t.status === done.slot.column)
    const changed = done.slot.column !== done.home.column || done.slot.index !== done.home.index
    if (changed) {
      if (done.slot.column !== done.home.column) {
        setAnnouncement(`${ticket.key}, ${ticket.title}: moved to ${column.label}`)
      }
      onMove(done.id, done.slot.column, neighbours[done.slot.index]?.id ?? null)
    }
    if (done.hop) refocus.current = done.id
  }

  React.useLayoutEffect(() => {
    const board = boardRef.current
    if (!board) return
    const still = motion.current.still

    // a ticket moved by keyboard keeps the keyboard once it is back on the board
    if (!carry && refocus.current) {
      board.querySelector<HTMLElement>(`[data-ticket-id="${refocus.current}"]`)?.focus()
      refocus.current = null
    }

    // tickets that changed place within their column slide there instead of jumping
    const layout = new Map<string, { column: string; top: number }>()
    for (const item of Array.from(board.querySelectorAll<HTMLElement>("li[data-card]"))) {
      const id = item.dataset.card as string
      const column = item.closest<HTMLElement>("section")?.dataset.column ?? ""
      const place = { column, top: item.offsetTop }
      layout.set(id, place)
      const was = lastLayout.current.get(id)
      if (was && was.column === place.column && was.top !== place.top && !still) {
        item.animate([{ transform: `translateY(${was.top - place.top}px)` }, { transform: "none" }], {
          duration: 280,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        })
      }
    }
    lastLayout.current = layout

    if (!carry) return
    const sheet = sheetRef.current
    const shade = shadeRef.current
    if (!sheet || !shade) return

    if (carry.phase === "carried") {
      if (motion.current.lift === 0) {
        // picked up: the shadow drops away as the sheet leaves the surface
        shade.animate([{ filter: SHADOW_FLAT }, { filter: SHADOW_HELD }], { duration: 180, easing: "ease-out" })
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(follow)
      }
      return
    }

    if (landed.current) return
    landed.current = true
    const slot = board.querySelector<HTMLElement>("li[data-slot]")
    const m = motion.current
    const target = slot?.getBoundingClientRect()
    const x = target ? target.left - carry.origin.left : 0
    const y = target ? target.top - carry.origin.top : 0
    const distance = Math.hypot(x - m.x, y - m.y)
    const from = `translate3d(${m.x}px, ${m.y}px, 0) rotate(${m.tilt}deg) scale(${1 + 0.035 * m.lift})`
    const flat = `translate3d(${x}px, ${y}px, 0) rotate(0deg) scale(1)`
    const lean = x - m.x >= 0 ? 1 : -1
    const duration = still ? 1 : clamp(240 + distance * 0.45, 300, 620)
    const keyframes: Keyframe[] = carry.hop
      ? [
          { transform: from, easing: "cubic-bezier(0.3, 0, 0.3, 1)" },
          // up and over in an arc, leaning into the move
          {
            transform: `translate3d(${(m.x + x) / 2}px, ${(m.y + y) / 2 - 26}px, 0) rotate(${lean * 3.5}deg) scale(1.05)`,
            offset: 0.45,
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
          },
          { transform: `translate3d(${x}px, ${y - 3}px, 0) rotate(${-lean * 0.8}deg) scale(1.01)`, offset: 0.86 },
          { transform: flat },
        ]
      : [
          { transform: from, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" },
          // it arrives a touch high and tipped the other way, then lies flat
          { transform: `translate3d(${x}px, ${y - 4}px, 0) rotate(${-lean * 1.1}deg) scale(1.012)`, offset: 0.78 },
          { transform: flat },
        ]
    const glide = sheet.animate(keyframes, { duration, fill: "forwards" })
    shade.animate([{ filter: SHADOW_HELD }, { filter: SHADOW_HELD, offset: 0.55 }, { filter: SHADOW_FLAT }], {
      duration,
      fill: "forwards",
      easing: "ease-in",
    })
    const done = carry
    glide.onfinish = () => settle(done)
    // `settle` reads the latest tickets through this render's closure, which is current while landing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets, carry])

  React.useEffect(() => {
    // The page must not scroll under a carried ticket. Browsers only honour this from a
    // listener that was already in place when the finger went down, so it stays on.
    const holdStill = (event: TouchEvent) => {
      if (carryRef.current && event.cancelable) event.preventDefault()
    }
    document.addEventListener("touchmove", holdStill, { passive: false })
    return () => document.removeEventListener("touchmove", holdStill)
  }, [])

  React.useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      pending.current?.cleanup()
      document.body.style.cursor = ""
      document.body.style.userSelect = ""
    },
    []
  )

  const renderCard = (ticket: Task, column: BoardColumn, inHand = false) => (
    <li
      key={ticket.id}
      data-card={inHand ? undefined : ticket.id}
      aria-hidden={inHand || undefined}
      // in the hand: out of the flow and invisible, but still laid out (see the note in the list below)
      className={inHand ? "pointer-events-none absolute top-0 left-0 w-full opacity-0" : "shrink-0"}
    >
      <TaskCard
        task={ticket}
        project={projectOf(ticket)}
        assignee={memberOf(ticket)}
        statusLabel={column.short ?? column.label}
        data-ticket-id={ticket.id}
        role="group"
        tabIndex={0}
        aria-roledescription="draggable ticket"
        aria-keyshortcuts="[ ]"
        aria-label={`${ticket.key}, ${ticket.title}, ${ticket.priority} priority, ${column.label}`}
        onPointerDown={onCardPointerDown(ticket)}
        onDragStart={(event) => event.preventDefault()}
        onClick={() => {
          if (!dragged.current && !carryRef.current) onSelect?.(ticket)
        }}
        onDoubleClick={() => onOpen?.(ticket)}
        onFocus={() => {
          if (!carryRef.current && selectedId && selectedId !== ticket.id) onSelect?.(ticket)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          // a long press picks the ticket up; it must not also open a menu
          if (touching.current || carryRef.current) return
          onSelect?.(ticket)
          onMenu?.(ticket, { x: event.clientX, y: event.clientY })
        }}
        onKeyDown={(event) => {
          if (event.key === "[") step(ticket, -1)
          if (event.key === "]") step(ticket, 1)
          if (event.key === "Enter") {
            // stop this keystroke from also submitting the form that opens
            event.preventDefault()
            onOpen?.(ticket)
          }
        }}
        aria-selected={ticket.id === selectedId}
        className={[
          "rounded-md outline-none select-none [-webkit-touch-callout:none]",
          // selected: the accent halo, as the Finder draws around a selected icon
          ticket.id === selectedId
            ? "shadow-[0_0_0_2.5px_var(--accent),0_0_0_6px_color-mix(in_srgb,var(--accent)_28%,transparent)]"
            : "focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_60%,transparent)]",
        ].join(" ")}
      />
    </li>
  )

  const carried = carry ? tickets.find((t) => t.id === carry.id) : undefined
  const carriedColumn = carry ? columns.find((c) => c.id === carry.slot.column) : undefined

  return (
    <div
      className={["flex h-full min-h-0 flex-col", className].filter(Boolean).join(" ")}
      {...props}
    >

      <div
        ref={boardRef}
        onClick={(event) => {
          // a click on the bare board clears the selection
          const target = event.target as HTMLElement
          if (!target.closest("[data-ticket-id], button")) onSelect?.(null)
        }}
        className={[
          "flex min-h-0 flex-1 gap-2.5 overflow-x-auto overscroll-x-contain px-2 pt-2 pb-2",
          // on phones the board pages one column at a time, except while a ticket is being carried
          carry ? "[&_[data-ticket-id]]:pointer-events-none" : "max-md:snap-x max-md:snap-mandatory max-md:scroll-px-2",
        ].join(" ")}
      >
        {columns.map((column) => {
          const resting = tickets.filter((t) => t.status === column.id && t.id !== carry?.id)
          const open = carry && carry.slot.column === column.id ? Math.min(carry.slot.index, resting.length) : -1
          const count = resting.length + (open >= 0 ? 1 : 0)
          const isTarget = open >= 0 && carry?.phase === "carried" && carry.home.column !== column.id
          const rows: Array<Task | "slot"> = [...resting]
          if (open >= 0) rows.splice(open, 0, "slot")
          return (
            <section
              key={column.id}
              aria-label={`${column.label}, ${count} ${count === 1 ? "task" : "tasks"}`}
              data-column={column.id}
              style={kraft}
              className={[
                "group/column flex h-full min-w-[min(23rem,calc(100%-1rem))] flex-1 flex-col rounded-[20px] max-md:shrink-0 max-md:snap-start",
                trayClass,
                isTarget ? "outline-2 outline-accent" : "",
              ].join(" ")}
            >
              <header className="flex h-10 items-center gap-1.5 pr-1.5 pl-3.5 text-[13px] font-semibold">
                <h2>{column.label}</h2>
                <span className="font-normal tabular-nums opacity-60">{count}</span>
                {onAdd ? (
                  <button
                    type="button"
                    onClick={() => onAdd(column.id)}
                    aria-label={`New task in ${column.label}`}
                    title={`New task in ${column.label}`}
                    className={[
                      "ml-auto flex size-6 items-center justify-center rounded-md opacity-55 transition-opacity group-hover/column:opacity-100 hover:opacity-100 focus-visible:opacity-100",
                      "hover:bg-[#3b2a17]/10 dark:hover:bg-white/10",
                    ].join(" ")}
                  >
                    <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                      <path d="M10 4.5v11M4.5 10h11" />
                    </svg>
                  </button>
                ) : null}
              </header>

              <ul className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-3 pt-1.5 pb-4 max-md:px-2">
                {rows.length === 0 ? (
                  onAdd && emptyLabel === "No tasks" ? (
                    <li className="flex flex-col">
                      <button
                        type="button"
                        onClick={() => onAdd(column.id)}
                        className="flex h-16 items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-dashed border-current/25 text-[13px] font-medium opacity-70 transition-opacity hover:opacity-100"
                      >
                        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                          <path d="M10 4.5v11M4.5 10h11" />
                        </svg>
                        New task
                      </button>
                    </li>
                  ) : (
                    <li className="m-auto pb-10 text-[13px] opacity-60">{emptyLabel}</li>
                  )
                ) : null}
                {/* One keyed list, so React keeps each ticket's element when it changes role.
                    The carried ticket stays in the page, invisible, in the column it came from: a finger's
                    touch events keep going to the element it first touched, and stop if that element is
                    removed or set to display: none. */}
                {[
                  ...rows.map((row) =>
                    row === "slot" ? (
                      // the open slot: a faint impression in the card where the ticket will lie
                      <li
                        key="slot"
                        data-slot=""
                        aria-hidden="true"
                        style={{ aspectRatio: TICKET_RATIO }}
                        className="shrink-0 rounded-md bg-[#3b2a17]/[0.07] shadow-[inset_0_1px_3px_rgba(59,42,23,0.28),inset_0_0_0_1px_rgba(59,42,23,0.08)]"
                      />
                    ) : (
                      renderCard(row, column)
                    )
                  ),
                  carried && carried.status === column.id ? renderCard(carried, column, true) : null,
                ]}
              </ul>
              {columnFooter?.(column.id)}
            </section>
          )
        })}
      </div>

      {/* the ticket in the hand floats above the page, so no column can clip it */}
      {carry && carried
        ? createPortal(
            <div
              ref={sheetRef}
              aria-hidden="true"
              data-carried={carry.id}
              style={{
                position: "fixed",
                left: carry.origin.left,
                top: carry.origin.top,
                width: carry.origin.width,
                zIndex: 1000,
                pointerEvents: "none",
                transformOrigin: `${carry.grab.x}px ${carry.grab.y}px`,
                willChange: "transform",
              }}
            >
              <div ref={shadeRef} style={{ filter: SHADOW_HELD, willChange: "filter" }}>
                <TaskCard
                  task={{ ...carried, status: carry.slot.column }}
                  project={projectOf(carried)}
                  assignee={memberOf(carried)}
                  statusLabel={carriedColumn ? (carriedColumn.short ?? carriedColumn.label) : undefined}
                  interactive={false}
                />
              </div>
            </div>,
            document.body
          )
        : null}

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

export { TaskBoard }
