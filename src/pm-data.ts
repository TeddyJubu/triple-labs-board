/**
 * Data model and sample data for the Triple Labs studio board.
 *
 * Projects, tasks and notes live in the board (and are shared with the team when it is connected).
 * The samples below are only what a brand-new Mac starts with; the team is the studio's real line-up.
 */

export type TaskStatus = "backlog" | "todo" | "doing" | "review" | "done"
export type TaskType = "feature" | "bug" | "design" | "research" | "chore"
export type TaskPriority = "urgent" | "high" | "normal" | "low"

/** Someone on the team. Their id is also the id their team invite is made for. */
export interface Member {
  id: string
  name: string
  role?: string
}

export interface Project {
  id: string
  /** Short prefix for task numbers, e.g. "SUP" gives SUP-14. */
  key: string
  name: string
  client: string
  /** Dot colour in the sidebar and filters. */
  color: string
  /** Finished or paused work: hidden from the sidebar and from All Projects, kept with its tasks and notes. */
  archived?: boolean
  /** ISO timestamp; projects are listed in the order they were added. */
  createdAt?: string
}

export interface Task {
  id: string
  /** Human-readable number, e.g. "SUP-14". */
  key: string
  title: string
  description: string
  projectId: string
  type: TaskType
  priority: TaskPriority
  status: TaskStatus
  assigneeId?: string
  /** Effort in story points. */
  estimate?: number
  /** Due date as YYYY-MM-DD. */
  due?: string
  /** Something outside the team is holding this up. */
  blocked?: boolean
  /** ISO timestamp of when it was moved to Done; the board shows recent ones, the list shows all. */
  doneAt?: string
}

export interface BoardColumn {
  id: TaskStatus
  label: string
  /** Shorter wording for the ticket stub. Defaults to `label`. */
  short?: string
}

export const columns: BoardColumn[] = [
  { id: "backlog", label: "Backlog" },
  { id: "todo", label: "To do" },
  { id: "doing", label: "In progress", short: "Doing" },
  { id: "review", label: "In review", short: "Review" },
  { id: "done", label: "Done" },
]

export const taskTypes: TaskType[] = ["feature", "bug", "design", "research", "chore"]
export const priorities: TaskPriority[] = ["urgent", "high", "normal", "low"]

/** The people in the sample board. */
export const samplePeople: Member[] = [
  { id: "maya", name: "Maya", role: "Project lead" },
  { id: "leo", name: "Leo", role: "Design & build" },
  { id: "priya", name: "Priya", role: "Clients & growth" },
]

/** Boards saved before people could be edited were made for this team; they keep it. */
const legacyTeam: Member[] = [
  { id: "juthi", name: "Juthi", role: "Product Manager & Team Lead" },
  { id: "teddy", name: "Teddy", role: "UX & Dev" },
  { id: "hossain", name: "Hossain", role: "GTM Manager & PR" },
]

/** An id for a new person: their name in lowercase letters, plus a little randomness. */
export const personId = (name: string) =>
  `${name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "person"}-${Math.random().toString(36).slice(2, 6)}`

export const sampleProjects: Project[] = [
  { id: "sup", key: "SUP", name: "Shopify support desk", client: "Cute Things", color: "#EE8B46", createdAt: "2026-01-01T00:00:01.000Z" },
  { id: "sig", key: "SIG", name: "Signal research dashboard", client: "Alder Capital", color: "#6E8B74", createdAt: "2026-01-01T00:00:02.000Z" },
  { id: "fnd", key: "FND", name: "Startup discovery", client: "Seedline Ventures", color: "#7B6BA8", createdAt: "2026-01-01T00:00:03.000Z" },
  { id: "web", key: "WEB", name: "Studio website", client: "In-house", color: "#B08A3E", createdAt: "2026-01-01T00:00:04.000Z" },
]

/** Colours a new project can take; each new one gets the next unused colour. */
export const projectColors = ["#EE8B46", "#6E8B74", "#7B6BA8", "#B08A3E", "#4F86B8", "#C2566E", "#3E9A8F", "#8C6A4F", "#9A9A3E", "#6B7A99"]

/** A short code for task numbers from a project's name: "Shopify support desk" gives "SSD". */
export function suggestKey(name: string, taken: Set<string>) {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  let base = words.length >= 2 ? words.slice(0, 3).map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 3)
  if (!base) base = "PRJ"
  if (!taken.has(base)) return base
  for (let n = 2; n < 100; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`
  return `${base}${Date.now() % 1000}`
}

/** Projects in the order everyone sees them: oldest first. */
export const sortProjects = (projects: Project[]) =>
  [...projects].sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? "") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

/** A date `days` from today, as YYYY-MM-DD, so the sample deadlines stay current. */
const inDays = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return toISODate(date)
}

export const toISODate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

export const sampleTasks = (): Task[] => [
  // Shopify support desk
  {
    id: "t1", key: "SUP-14", projectId: "sup", type: "feature", priority: "urgent", status: "doing",
    title: "Draft replies from order history",
    description: "Agent pulls the Shopify order and return rules, then drafts a reply for a person to approve.",
    assigneeId: "leo", estimate: 5, due: inDays(1),
  },
  {
    id: "t2", key: "SUP-17", projectId: "sup", type: "bug", priority: "high", status: "todo",
    title: "Refund approvals skip the second check",
    description: "Refunds over $100 should wait for the owner. Reproduce on CT-1048 and add a test.",
    assigneeId: "leo", estimate: 2, due: inDays(-1),
  },
  {
    id: "t3", key: "SUP-12", projectId: "sup", type: "design", priority: "normal", status: "review",
    title: "Paper-ticket kanban board",
    description: "Tickets as paper slips with drag, hover lift and a mobile layout. Waiting on Maya's review.",
    assigneeId: "leo", estimate: 3, due: inDays(2),
  },
  {
    id: "t4", key: "SUP-19", projectId: "sup", type: "chore", priority: "normal", status: "backlog",
    title: "Handover guide for the shop owner",
    description: "Short guide: approving drafts, editing rules, and what the agent can and cannot do.",
    assigneeId: "maya", estimate: 2,
  },
  {
    id: "t5", key: "SUP-9", projectId: "sup", type: "feature", priority: "high", status: "done",
    title: "Gorgias ticket import",
    description: "Imported 14 months of tickets with customer and order links intact.",
    assigneeId: "leo", estimate: 5, due: inDays(-6),
  },
  // Signal research dashboard
  {
    id: "t6", key: "SIG-6", projectId: "sig", type: "research", priority: "high", status: "doing",
    title: "Source list for weekly signals",
    description: "Agree the 20 sources with the client and note which ones have usable feeds or APIs.",
    assigneeId: "maya", estimate: 3, due: inDays(3),
  },
  {
    id: "t7", key: "SIG-8", projectId: "sig", type: "feature", priority: "normal", status: "todo",
    title: "Evidence panel with source links",
    description: "Every signal shows where it came from; uncertain or missing data is marked.",
    assigneeId: "leo", estimate: 5, due: inDays(8),
  },
  {
    id: "t8", key: "SIG-10", projectId: "sig", type: "chore", priority: "low", status: "backlog",
    title: "Nightly run alerts",
    description: "Email the team when a collection run fails twice in a row.",
    estimate: 1,
  },
  {
    id: "t9", key: "SIG-4", projectId: "sig", type: "design", priority: "normal", status: "review",
    title: "Review dashboard layout",
    description: "Three-pane layout: queue, signal, evidence. Client feedback call on Thursday.",
    assigneeId: "leo", estimate: 2, due: inDays(0), blocked: true,
  },
  // Startup discovery
  {
    id: "t10", key: "FND-3", projectId: "fnd", type: "research", priority: "normal", status: "todo",
    title: "Screening criteria workshop",
    description: "Run the 45-minute session with Seedline and turn their checklist into scoring rules.",
    assigneeId: "maya", estimate: 2, due: inDays(5),
  },
  {
    id: "t11", key: "FND-5", projectId: "fnd", type: "feature", priority: "low", status: "backlog",
    title: "Founder profile enrichment",
    description: "Fill in team size, funding stage and links from public sources, with citations.",
    estimate: 8,
  },
  // studio website
  {
    id: "t12", key: "WEB-21", projectId: "web", type: "chore", priority: "normal", status: "doing",
    title: "Case study: Cute Things support desk",
    description: "Before/after numbers, two screenshots and a quote. Needs the client's sign-off.",
    assigneeId: "priya", estimate: 3, due: inDays(4),
  },
  {
    id: "t13", key: "WEB-18", projectId: "web", type: "bug", priority: "high", status: "todo",
    title: "Brief form loses text on back",
    description: "Going back from the review step clears the description on Safari.",
    assigneeId: "leo", estimate: 1, due: inDays(2),
  },
  {
    id: "t14", key: "WEB-15", projectId: "web", type: "feature", priority: "normal", status: "done",
    title: "Talk to Alex voice agent",
    description: "Voice assistant on the site answers questions and books a 30-minute call.",
    assigneeId: "priya", estimate: 3, due: inDays(-10),
  },
]

/** Whole days from today until `due` (negative when it has passed). */
export const daysUntil = (due: string, today = new Date()) => {
  const [y, m, d] = due.split("-").map(Number)
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86_400_000)
}

/** Deadline wording for a card, and whether it has slipped. */
export const describeDue = (task: Pick<Task, "due" | "status">) => {
  if (!task.due) return { text: "", late: false }
  const days = daysUntil(task.due)
  const [y, m, d] = task.due.split("-").map(Number)
  const date = new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" })
  if (task.status === "done" || days > 6) return { text: date, late: false }
  if (days < 0) return { text: `Overdue ${-days}d`, late: true }
  if (days === 0) return { text: "Today", late: false }
  if (days === 1) return { text: "Tomorrow", late: false }
  return { text: `In ${days} days`, late: false }
}

/** The line along the bottom of a card: what happens next. */
export const nextStep = (task: Task) => {
  if (task.blocked && task.status !== "done") return "Blocked"
  if (!task.assigneeId && task.status !== "done") return "Needs an owner"
  return { backlog: "Not scheduled", todo: "Ready to start", doing: "In progress", review: "Waiting for review", done: "Shipped" }[task.status]
}

/* ---------------------------------------------------------------- notes and credentials */

/** Something worth remembering, written on a ticket or on the project itself. */
export interface Note {
  id: string
  projectId: string
  /** The ticket it was written on; absent for project notes. */
  taskId?: string
  /** The ticket's number and title when the note was written, kept in case the ticket is deleted. */
  taskKey?: string
  taskTitle?: string
  authorId: string
  body: string
  /** ISO timestamp. */
  createdAt: string
}

/**
 * Where a project's credentials live: a shared note in Apple Notes.
 * The board never stores the passwords themselves, only how to find the note.
 */
export interface CredentialsLink {
  /** The note's title in Apple Notes, used to find and show it. */
  noteTitle: string
  /** Optional link from Notes (Share › Copy Link), used if the title can't be found. */
  link?: string
}

/** Everything the board saves. */
export interface BoardData {
  version: 2
  projects: Project[]
  people: Member[]
  tasks: Task[]
  notes: Note[]
  credentials: Record<string, CredentialsLink>
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

export const sampleNotes = (): Note[] => [
  {
    id: "n1", projectId: "sup", taskId: "t1", taskKey: "SUP-14", taskTitle: "Draft replies from order history",
    authorId: "leo", createdAt: hoursAgo(3),
    body: "Shopify's order API allows about 2 requests a second on their plan. Batch the lookups or drafts will stall at busy times.",
  },
  {
    id: "n2", projectId: "sup", taskId: "t2", taskKey: "SUP-17", taskTitle: "Refund approvals skip the second check",
    authorId: "maya", createdAt: hoursAgo(20),
    body: "Agreed with the client: anything over $100 waits for the owner, even when the agent is confident.",
  },
  {
    id: "n3", projectId: "sup", authorId: "maya", createdAt: hoursAgo(50),
    body: "Client prefers updates on WhatsApp, Thursday afternoons. Weekly demo is 30 minutes.",
  },
  {
    id: "n4", projectId: "web", taskId: "t12", taskKey: "WEB-21", taskTitle: "Case study: Cute Things support desk",
    authorId: "priya", createdAt: hoursAgo(6),
    body: "They're happy to be named but want to approve the numbers first. Ask for the quote in the same email.",
  },
]

export const sampleData = (me?: Member): BoardData => ({
  version: 2,
  projects: sampleProjects.map((p) => ({ ...p })),
  people: [...(me ? [me] : []), ...samplePeople.map((p) => ({ ...p }))],
  tasks: sampleTasks(),
  notes: sampleNotes(),
  credentials: {},
})

export const emptyBoard = (people: Member[] = []): BoardData => ({ version: 2, projects: [], people, tasks: [], notes: [], credentials: {} })

/**
 * Reads whatever was saved: the current format, or an older one. Boards saved before projects
 * could be added get the four projects they were made with.
 */
export const toBoardData = (saved: unknown): BoardData | null => {
  type Saved = Omit<BoardData, "projects" | "people"> & { projects?: Project[]; people?: Member[] }
  // these came with the app before projects and people could be edited
  const legacyProjects: Project[] = [
    ...sampleProjects.filter((p) => p.id !== "web"),
    { id: "web", key: "WEB", name: "triplelabs.dev", client: "Triple Labs", color: "#B08A3E", createdAt: "2026-01-01T00:00:04.000Z" },
  ]
  const upgrade = (data: Saved): BoardData => {
    const usedProjects = new Set([...data.tasks.map((t) => t.projectId), ...data.notes.map((n) => n.projectId)])
    const usedPeople = new Set([...data.tasks.map((t) => t.assigneeId), ...data.notes.map((n) => n.authorId)])
    return {
      ...data,
      projects: Array.isArray(data.projects) ? data.projects : legacyProjects.filter((p) => usedProjects.has(p.id)).map((p) => ({ ...p })),
      people: Array.isArray(data.people) ? data.people : legacyTeam.filter((m) => usedPeople.has(m.id)).map((m) => ({ ...m })),
    }
  }
  if (Array.isArray(saved)) return upgrade({ version: 2, tasks: saved as Task[], notes: [], credentials: {} })
  if (saved && typeof saved === "object" && Array.isArray((saved as BoardData).tasks)) {
    const data = saved as Partial<BoardData>
    return upgrade({
      version: 2,
      projects: data.projects,
      people: data.people,
      tasks: data.tasks ?? [],
      notes: data.notes ?? [],
      credentials: data.credentials ?? {},
    })
  }
  return null
}

const SAMPLE_TASKS = new Set(Array.from({ length: 14 }, (_, i) => `t${i + 1}`))
const SAMPLE_NOTES = new Set(["n1", "n2", "n3", "n4"])
const SAMPLE_PROJECTS = new Set(sampleProjects.map((p) => p.id))

/** True when everything on the board came with the app: nothing the team would want to keep. People don't count. */
export const isSampleBoard = (board: BoardData) =>
  board.tasks.every((t) => SAMPLE_TASKS.has(t.id)) &&
  board.notes.every((n) => SAMPLE_NOTES.has(n.id)) &&
  board.projects.every((p) => SAMPLE_PROJECTS.has(p.id)) &&
  Object.keys(board.credentials).length === 0

/** True when there is no work on the board (people don't count). */
export const isEmptyBoard = (board: BoardData) =>
  !board.tasks.length && !board.notes.length && !board.projects.length && !Object.keys(board.credentials).length

/** "just now", "5 min ago", "3 h ago", "Yesterday", "Oct 9". */
export const timeAgo = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`
  if (minutes < 48 * 60) return "Yesterday"
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}
