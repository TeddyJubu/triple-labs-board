// The project agent: anything you give it (a note, links, YouTube videos, PDFs, images,
// documents, recordings) is read, transcribed if it talks, filed as a source, and folded
// into the project's brief by an AI model: Claude, or any OpenAI-compatible service (see
// llm-openai.cjs). It also answers questions about what it has filed.
//
// Everything runs here in the main process; the page only sends requests and shows results.
//
// On disk, in the app's data folder:
//   anthropic-key.bin                  the Anthropic API key, encrypted with the Mac's Keychain (safeStorage)
//   openai-key.bin                     the OpenAI-compatible service's key, encrypted the same way
//   context/<project>.json             brief, sources and conversation
//   context/<project>/<source>/<file>  a copy of every file you dropped in

const { app, ipcMain, safeStorage, dialog, shell, net, BrowserWindow } = require("electron")
const { execFile } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const crypto = require("node:crypto")
const { createAgentSync } = require("./agent-sync.cjs")
const openai = require("./llm-openai.cjs")

// a test server can stand in for Anthropic during development, never in the built app
const API = (!app.isPackaged && process.env.TLB_ANTHROPIC_BASE) || "https://api.anthropic.com/v1"
const MODELS = [
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", note: "faster" },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", note: "most thorough" },
]
const DEFAULT_MODEL = MODELS[0].id

const LIMITS = {
  pdfBytes: 30 * 1024 * 1024,
  imageBytes: 4.5 * 1024 * 1024,
  textChars: 120_000, // per source sent to Claude
  libraryChars: 400_000, // all filed sources, when answering questions
}

const EXT = {
  pdf: ["pdf"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "tif", "tiff"],
  media: ["mp4", "mov", "m4v", "m4a", "mp3", "wav", "aif", "aiff", "caf", "aac", "webm", "mkv", "ogg", "opus", "flac"],
  text: ["txt", "md", "markdown", "csv", "tsv", "json", "yaml", "yml", "log", "xml", "html", "htm"],
  document: ["docx", "doc", "rtf", "rtfd", "odt", "webarchive"],
}
const VIDEO = new Set(["mp4", "mov", "m4v", "webm", "mkv"])

function setupAgent({ readJSON, writeJSON, settingsFile, cloud }) {
  const dataDir = () => app.getPath("userData")
  const keyFile = () => path.join(dataDir(), "anthropic-key.bin")
  const openaiKeyFile = () => path.join(dataDir(), "openai-key.bin")
  const contextDir = () => path.join(dataDir(), "context")
  const safeId = (id) => (typeof id === "string" && /^[a-z0-9_-]{1,64}$/i.test(id) ? id : null)
  const storeFile = (projectId) => path.join(contextDir(), `${projectId}.json`)
  const newId = (prefix) => `${prefix}${Date.now().toString(36)}${crypto.randomBytes(3).toString("hex")}`
  const sync = createAgentSync({ cloud, readJSON, writeJSON, stateFile: () => path.join(dataDir(), "agent-sync.json") })

  /* ------------------------------------------------------------ settings and the key */

  const settings = () => readJSON(settingsFile()) ?? {}
  const model = () => (MODELS.some((m) => m.id === settings().agentModel) ? settings().agentModel : DEFAULT_MODEL)

  function readKey(file = keyFile()) {
    try {
      const raw = fs.readFileSync(file)
      return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString("utf8")
    } catch {
      return ""
    }
  }
  function writeKey(key, file = keyFile()) {
    if (!key) return fs.rmSync(file, { force: true })
    // on a Mac this is always encrypted with the login Keychain; plain text only on test machines without one
    const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, "utf8")
    fs.mkdirSync(dataDir(), { recursive: true })
    fs.writeFileSync(file, data, { mode: 0o600 })
  }

  /** Which service this Mac uses when the team hasn't shared one: "anthropic" or "openai" (any compatible API). */
  const provider = () => (settings().agentProvider === "openai" ? "openai" : "anthropic")
  const openaiConfig = () => {
    const saved = settings().openai ?? {}
    return { preset: typeof saved.preset === "string" ? saved.preset : "openai", baseUrl: saved.baseUrl ?? "", model: saved.model ?? "" }
  }
  const pdftextPath = () =>
    app.isPackaged ? path.join(process.resourcesPath, "bin", "pdftext") : path.join(__dirname, "..", "build", "bin", "pdftext")

  /* ------------------------------------------------------------ tools on this Mac */

  const searchPath = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(os.homedir(), ".local", "bin"),
    "/usr/bin",
    "/bin",
  ]
  const env = { ...process.env, PATH: [...searchPath, process.env.PATH ?? ""].join(":") }
  // the App Store build is sandboxed: tools installed with Homebrew are out of its reach
  const which = (name) => (process.mas ? null : searchPath.map((dir) => path.join(dir, name)).find((p) => fs.existsSync(p)) ?? null)
  // the helper uses macOS 26's speech transcriber (Darwin 25)
  const speechOK = process.platform === "darwin" && Number(require("node:os").release().split(".")[0]) >= 25
  const transcriberPath = () =>
    app.isPackaged
      ? path.join(process.resourcesPath, "bin", "transcribe")
      : path.join(__dirname, "..", "build", "bin", "transcribe")

  function run(command, args, { timeout = 10 * 60_000, onLine } = {}) {
    return new Promise((resolve, reject) => {
      const child = execFile(command, args, { env, timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) {
          const said = String(stderr || "").trim().split("\n").filter((l) => !l.startsWith("progress:")).pop()
          reject(new Error(said || error.message))
        } else resolve(String(stdout))
      })
      if (onLine) child.stderr?.on("data", (chunk) => String(chunk).split("\n").forEach((l) => l && onLine(l)))
    })
  }

  async function transcribe(file, progress) {
    const helper = transcriberPath()
    if (!fs.existsSync(helper)) throw new Error("On-device transcription isn't available in this build.")
    if (!speechOK) throw new Error("Transcribing on this Mac needs macOS 26 or later.")
    let input = file
    let temporary = null
    const ext = path.extname(file).slice(1).toLowerCase()
    // formats AVFoundation can't open go through ffmpeg first, when it is installed
    if (["webm", "mkv", "ogg", "opus", "flac"].includes(ext)) {
      const ffmpeg = which("ffmpeg")
      if (!ffmpeg) throw new Error(process.mas ? `.${ext} files can't be transcribed in this version. Save it as .m4a, .mp3, .wav, .mov or .mp4 and drop it in again.` : `.${ext} files need ffmpeg to transcribe (brew install ffmpeg).`)
      temporary = path.join(os.tmpdir(), `${newId("a")}.m4a`)
      progress("Converting the audio")
      await run(ffmpeg, ["-y", "-loglevel", "error", "-i", file, "-vn", "-c:a", "aac", temporary])
      input = temporary
    }
    try {
      const text = await run(helper, [input, "en-US"], {
        onLine: (line) => {
          if (line.includes("downloading")) progress("Downloading the Mac's speech model (first time only)")
          else if (line.includes("transcribing")) progress("Transcribing on this Mac")
        },
      })
      return text.trim()
    } finally {
      if (temporary) fs.rmSync(temporary, { force: true })
    }
  }

  /* ------------------------------------------------------------ reading what was sent */

  const cap = (text, limit = LIMITS.textChars) =>
    text.length > limit ? `${text.slice(0, limit)}\n\n[… cut here: the rest was too long to include]` : text

  function htmlToText(html) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim()
    const description =
      html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']*)["']/i)?.[1] ?? ""
    const body = html
      .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*/g, "\n\n")
      .trim()
    return { title: decode(title), text: [description && `Description: ${decode(description)}`, body].filter(Boolean).join("\n\n") }
  }
  const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")

  function vttToText(vtt) {
    const lines = []
    for (const raw of vtt.split("\n")) {
      const line = raw.replace(/<[^>]+>/g, "").trim()
      if (!line || line === "WEBVTT" || /-->/.test(line) || /^(Kind|Language|NOTE)\b/.test(line) || /^\d+$/.test(line)) continue
      if (lines[lines.length - 1] !== line) lines.push(line) // automatic captions repeat each line
    }
    return lines.join(" ").replace(/\s+/g, " ").trim()
  }

  async function imageBlock(file) {
    const ext = path.extname(file).slice(1).toLowerCase()
    let source = file
    let temporary = null
    const size = fs.statSync(file).size
    // HEIC, TIFF and big photos become a JPEG the API accepts, using the Mac's own sips
    if (!["png", "jpg", "jpeg", "gif", "webp"].includes(ext) || size > LIMITS.imageBytes) {
      temporary = path.join(os.tmpdir(), `${newId("i")}.jpg`)
      await run("/usr/bin/sips", ["-s", "format", "jpeg", "-Z", "2200", file, "--out", temporary])
      source = temporary
    }
    const data = fs.readFileSync(source)
    if (temporary) fs.rmSync(temporary, { force: true })
    const type = source === file ? { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" }[ext] : "image/jpeg"
    return { type: "image", source: { type: "base64", media_type: type, data: data.toString("base64") } }
  }

  /** Reads one dropped file into something Claude can take in. */
  async function readFile(file, progress) {
    const name = path.basename(file)
    const ext = path.extname(file).slice(1).toLowerCase()
    const size = fs.statSync(file).size
    if (EXT.pdf.includes(ext)) {
      if (size > LIMITS.pdfBytes) return { kind: "pdf", name, note: "This PDF is over 30 MB, so only its name was filed." }
      progress(`Reading ${name}`)
      return {
        kind: "pdf",
        name,
        block: { type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(file).toString("base64") } },
      }
    }
    if (EXT.image.includes(ext)) {
      progress(`Looking at ${name}`)
      return { kind: "image", name, block: await imageBlock(file) }
    }
    if (EXT.media.includes(ext)) {
      progress(`Transcribing ${name}`)
      const transcript = await transcribe(file, progress)
      return { kind: VIDEO.has(ext) ? "video" : "audio", name, text: transcript ? `Transcript:\n${transcript}` : "", note: transcript ? undefined : "No speech was found in this recording." }
    }
    if (EXT.text.includes(ext)) {
      const raw = fs.readFileSync(file, "utf8")
      return { kind: "document", name, text: ["html", "htm"].includes(ext) ? htmlToText(raw).text : raw }
    }
    if (EXT.document.includes(ext)) {
      progress(`Reading ${name}`)
      const text = await run("/usr/bin/textutil", ["-convert", "txt", "-stdout", file], { timeout: 60_000 })
      return { kind: "document", name, text }
    }
    return { kind: "file", name, note: `.${ext || "?"} files can't be read yet, so only the name was filed.` }
  }

  const YOUTUBE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?|shorts\/|live\/)|youtu\.be\/)/i

  async function readYouTube(url, progress) {
    const ytdlp = which("yt-dlp")
    if (!ytdlp) {
      const page = await readWebPage(url, progress)
      return { ...page, kind: "video", note: process.mas ? "Filed from the video's page (title and description). To include what's said, drop in a recording of it." : "Install yt-dlp (brew install yt-dlp) so YouTube videos can be transcribed." }
    }
    progress("Looking up the video")
    const info = JSON.parse(await run(ytdlp, ["-J", "--skip-download", "--no-playlist", url], { timeout: 90_000 }))
    const header = [
      `Video: ${info.title}`,
      info.channel ? `Channel: ${info.channel}` : "",
      info.duration ? `Length: ${Math.round(info.duration / 60)} min` : "",
      info.description ? `Description:\n${info.description}` : "",
    ].filter(Boolean).join("\n")
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "yt-"))
    try {
      // the video's own captions, when it has them, are fastest
      progress("Fetching the captions")
      await run(ytdlp, ["--skip-download", "--no-playlist", "--write-subs", "--write-auto-subs", "--sub-langs", "en,en-US,en-GB,en-orig", "--sub-format", "vtt", "-o", path.join(folder, "v.%(ext)s"), url], { timeout: 120_000 }).catch(() => "")
      const vtt = fs.readdirSync(folder).find((f) => f.endsWith(".vtt"))
      let transcript = vtt ? vttToText(fs.readFileSync(path.join(folder, vtt), "utf8")) : ""
      if (!transcript) {
        progress("Downloading the sound to transcribe it")
        await run(ytdlp, ["-f", "bestaudio[ext=m4a]/bestaudio", "--no-playlist", "-o", path.join(folder, "a.%(ext)s"), url], { timeout: 15 * 60_000 })
        const audio = fs.readdirSync(folder).find((f) => f.startsWith("a."))
        if (audio) transcript = await transcribe(path.join(folder, audio), progress)
      }
      return { kind: "video", name: info.title || url, url, text: `${header}\n\nTranscript:\n${transcript || "(no speech found)"}` }
    } finally {
      fs.rmSync(folder, { recursive: true, force: true })
    }
  }

  async function readWebPage(url, progress) {
    progress(`Opening ${new URL(url).hostname}`)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 25_000)
    try {
      const response = await net.fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15" },
      })
      if (!response.ok) return { kind: "link", name: url, url, note: `The page answered ${response.status}, so only the link was filed.` }
      const type = response.headers.get("content-type") ?? ""
      if (type.includes("pdf")) {
        const data = Buffer.from(await response.arrayBuffer())
        if (data.length > LIMITS.pdfBytes) return { kind: "pdf", name: url, url, note: "This PDF is over 30 MB, so only the link was filed." }
        return { kind: "pdf", name: decodeURIComponent(new URL(url).pathname.split("/").pop() || url), url, block: { type: "document", source: { type: "base64", media_type: "application/pdf", data: data.toString("base64") } } }
      }
      if (type.startsWith("image/")) {
        const data = Buffer.from(await response.arrayBuffer())
        const media = type.split(";")[0]
        if (data.length <= LIMITS.imageBytes && ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(media))
          return { kind: "image", name: url, url, block: { type: "image", source: { type: "base64", media_type: media, data: data.toString("base64") } } }
        return { kind: "image", name: url, url, note: "Image filed as a link." }
      }
      const page = htmlToText(await response.text())
      return { kind: "link", name: page.title || url, url, text: page.text }
    } catch (error) {
      return { kind: "link", name: url, url, note: `Couldn't open the page (${error.name === "AbortError" ? "it took too long" : error.message}), so only the link was filed.` }
    } finally {
      clearTimeout(timer)
    }
  }

  const readUrl = (url, progress) => (YOUTUBE.test(url) ? readYouTube(url, progress) : readWebPage(url, progress))

  /* ------------------------------------------------------------ the store */

  const emptyStore = () => ({ version: 1, brief: { sections: [], updatedAt: null }, items: [], messages: [] })
  const loadStore = (projectId) => ({ ...emptyStore(), ...(readJSON(storeFile(projectId)) ?? {}) })
  const rawSave = (projectId, store) => writeJSON(storeFile(projectId), store)
  // every change the agent makes is sent to the team a moment later
  const saveStore = (projectId, store) => {
    rawSave(projectId, store)
    sync.schedule()
  }
  // the page gets everything except the long digests, which only the agent reads
  const forPage = (store) => ({ ...store, items: store.items.map(({ digest, ...item }) => ({ ...item, hasDigest: !!digest })) })

  /* ------------------------------------------------------------ Claude */

  const ORGANIZE_TOOL = {
    name: "organize",
    description: "File the new material into the project's knowledge, update the brief, and reply to the person.",
    input_schema: {
      type: "object",
      properties: {
        reply: {
          type: "string",
          description: "Your reply in the chat, in Markdown. Short: say what you filed and the most useful points, or answer the question. No preamble.",
        },
        items: {
          type: "array",
          description: "One entry per piece of material worth keeping. Skip pure questions and chit-chat.",
          items: {
            type: "object",
            properties: {
              material: { type: "integer", description: "The material's number, or 0 for the typed message itself." },
              title: { type: "string", description: "A clear, specific title (not the file name unless it is already descriptive)." },
              summary: { type: "string", description: "Two or three sentences: what it is and why it matters to this project." },
              tags: { type: "array", items: { type: "string" }, description: "Two to five short lowercase tags." },
              digest: {
                type: "string",
                description: "Detailed Markdown notes that keep every fact, figure, name, date, decision and requirement, so the original never needs reopening. Leave out passwords, keys and tokens.",
              },
            },
            required: ["material", "title", "summary", "tags", "digest"],
          },
        },
        brief: {
          type: "object",
          description: "The project brief. When changed is true, sections is the complete, updated brief.",
          properties: {
            changed: { type: "boolean", description: "False if nothing new belongs in the brief." },
            sections: {
              type: "array",
              items: {
                type: "object",
                properties: { title: { type: "string" }, body: { type: "string", description: "Markdown. Bullets preferred. Mention the source title in brackets after a fact when helpful, like [Kick-off call]." } },
                required: ["title", "body"],
              },
            },
          },
          required: ["changed", "sections"],
        },
        suggested_tasks: {
          type: "array",
          description: "Concrete work the material implies that isn't already on the board. Empty if none.",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              description: { type: "string" },
              type: { type: "string", enum: ["feature", "bug", "design", "research", "chore"] },
              priority: { type: "string", enum: ["urgent", "high", "normal", "low"] },
            },
            required: ["title", "description", "type", "priority"],
          },
        },
      },
      required: ["reply", "items", "brief", "suggested_tasks"],
    },
  }

  function systemPrompt(project) {
    return [
      `You are the project agent for ${cloud.status().team?.name ? `the team “${cloud.status().team.name}”` : "a small team"}, working inside their project board.`,
      `This is the project "${project.name}"${project.client ? ` for the client ${project.client}` : ""}.`,
      `The team drops context here: notes, links, videos, PDFs, screenshots, documents. Your job is to keep it organized so anyone can catch up in minutes.`,
      ``,
      `For new material: file each piece as an item with a precise title, a short summary and a thorough digest, then fold what matters into the brief.`,
      `For questions: answer from the brief and the filed sources, and say which source the answer comes from. If you don't know, say so.`,
      ``,
      `The brief is the project's living one-pager. Keep it tidy and current: merge duplicates, update facts that changed (note the change), keep the newest decisions. Use these sections when they have content, in this order, and add others only when needed: Overview, Goals & scope, Requirements, Decisions, People & contacts, Timeline, Resources, Open questions.`,
      `Return the complete brief whenever anything changes, never a partial one.`,
      ``,
      `Never copy passwords, API keys, tokens or other secrets into anything. If material contains them, say in your reply that they belong in the project's credentials note in Apple Notes.`,
      `Write plainly and specifically. Today is ${new Date().toDateString()}.`,
    ].join("\n")
  }

  function library(store) {
    let used = 0
    const parts = []
    for (const item of [...store.items].reverse()) {
      const entry = `<source id="${item.id}" title="${item.title.replace(/"/g, "'")}" kind="${item.kind}" added="${item.createdAt.slice(0, 10)}">\n${item.summary}\n${item.digest ?? ""}\n</source>`
      if (used + entry.length > LIMITS.libraryChars) break
      used += entry.length
      parts.push(entry)
    }
    return parts.reverse().join("\n")
  }

  /**
   * Which model to use and how to reach it: the team's (through the Worker) if an admin shared one,
   * otherwise this Mac's own choice, Claude or an OpenAI-compatible service.
   */
  function transport() {
    const team = cloud.teamProvider()
    if (team) {
      if (team.type === "openai") return { via: "team", type: "openai", model: team.model, where: `the team's model service (${team.host || "shared"})` }
      return { via: "team", type: "anthropic", where: "Claude" }
    }
    if (provider() === "openai") {
      const config = openaiConfig()
      if (!config.baseUrl || !config.model) return null
      const local = openai.normalizeBaseUrl(config.baseUrl).local
      const key = readKey(openaiKeyFile())
      if (!key && !local) return null
      return { via: "own", type: "openai", baseUrl: config.baseUrl, model: config.model, key, where: openai.host(config.baseUrl) }
    }
    const key = readKey()
    return key ? { via: "own", type: "anthropic", key, where: "Claude" } : null
  }

  /** The PDF's text, for services that can't read PDF files (PDFKit, through the bundled helper). */
  async function pdfText(file) {
    const helper = pdftextPath()
    if (!fs.existsSync(helper)) return ""
    try {
      return (await run(helper, [file], { timeout: 120_000 })).trim()
    } catch {
      return ""
    }
  }

  const IDLE_MS = 120_000

  /** Sends one request to Claude and reads the streamed answer; resolves with the organize tool's input. */
  async function askClaude(how, payload) {
    const controller = new AbortController()
    let idle = setTimeout(() => controller.abort(), IDLE_MS)
    const touch = () => {
      clearTimeout(idle)
      idle = setTimeout(() => controller.abort(), IDLE_MS)
    }
    try {
      const body = JSON.stringify({ ...payload, stream: true })
      const response =
        how.via === "team"
          ? await cloud.open("POST", "/api/claude/messages", body, { "content-type": "application/json" }, controller.signal)
          : await net.fetch(`${API}/messages`, {
              method: "POST",
              headers: { "content-type": "application/json", "x-api-key": how.key, "anthropic-version": "2023-06-01" },
              body,
              signal: controller.signal,
            })
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}))
        const said = typeof failure?.error === "string" ? failure.error : failure?.error?.message ?? `status ${response.status}`
        if (response.status === 401) {
          throw new Error(
            how.via === "team" && typeof failure?.error === "string"
              ? "Your team access was removed. Ask an admin for a new code."
              : how.via === "team"
                ? "The team's Claude key was refused. An admin can update it in Settings."
                : "Claude refused the API key. Check it in Settings."
          )
        }
        if (response.status === 409 && how.via === "team") throw new Error("The team hasn't shared a Claude key. Ask an admin, or add your own in Settings.")
        if (response.status === 429) throw new Error("Claude is rate-limiting this key. Try again in a minute.")
        if (response.status === 529 || response.status >= 500) throw new Error("Claude is busy right now. Try again in a moment.")
        throw new Error(`Claude couldn't read this: ${said}`)
      }
      if ((response.headers.get("content-type") ?? "").includes("application/json")) {
        const whole = await response.json()
        const use = whole.content?.find((c) => c.type === "tool_use")
        if (!use) throw new Error("Claude answered without organizing anything. Try again.")
        return use.input
      }

      // server-sent events: the tool's input arrives as pieces of JSON
      const decoder = new TextDecoder()
      const reader = response.body.getReader()
      const blocks = new Map()
      let stop = ""
      let buffer = ""
      const handle = (event) => {
        if (event.type === "content_block_start" && event.content_block?.type === "tool_use") blocks.set(event.index, { json: "" })
        else if (event.type === "content_block_delta" && event.delta?.type === "input_json_delta") {
          const block = blocks.get(event.index)
          if (block) block.json += event.delta.partial_json ?? ""
        } else if (event.type === "message_delta" && event.delta?.stop_reason) stop = event.delta.stop_reason
        else if (event.type === "error") {
          const kind = event.error?.type
          if (kind === "overloaded_error") throw new Error("Claude is busy right now. Try again in a moment.")
          if (kind === "rate_limit_error") throw new Error("Claude is rate-limiting this key. Try again in a minute.")
          throw new Error(`Claude stopped: ${event.error?.message ?? "unknown error"}`)
        }
      }
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        touch()
        buffer += decoder.decode(value, { stream: true })
        let at
        while ((at = buffer.indexOf("\n\n")) >= 0) {
          const raw = buffer.slice(0, at)
          buffer = buffer.slice(at + 2)
          const data = raw
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim())
            .join("")
          if (data) {
            let event
            try {
              event = JSON.parse(data)
            } catch {
              continue
            }
            handle(event)
          }
        }
      }
      if (stop === "max_tokens") throw new Error("That was too much to organize in one go. Try sending fewer materials at a time.")
      const block = [...blocks.values()][0]
      if (!block) throw new Error("Claude answered without organizing anything. Try again.")
      try {
        return JSON.parse(block.json || "{}")
      } catch {
        throw new Error("Claude's answer was cut off. Try again.")
      }
    } catch (error) {
      if (error.name === "AbortError") throw new Error("Claude stopped responding. Try again.")
      throw error
    } finally {
      clearTimeout(idle)
    }
  }

  async function callClaude(how, project, store, message, materials) {
    // most OpenAI-compatible services can't read PDF files: send their text instead
    if (how.type === "openai") {
      for (const m of materials) {
        if (m.block?.type !== "document") continue
        const text = m.path ? await pdfText(m.path) : ""
        delete m.block
        if (text) m.text = text
        else m.note = [m.note, "No text could be read from this PDF (it may be a scan), so only its name was filed."].filter(Boolean).join(" ")
      }
    }
    const recent = store.messages
      .slice(-10)
      .map((m) => `${m.role === "user" ? m.authorName || "Team" : "Agent"}: ${m.text}`)
      .join("\n")
    const content = [
      {
        type: "text",
        text: [
          `<brief>\n${JSON.stringify(store.brief.sections)}\n</brief>`,
          `<sources>\n${library(store) || "(none yet)"}\n</sources>`,
          recent ? `<conversation>\n${recent}\n</conversation>` : "",
          `<new_message from="${message.authorName || "Team"}">\n${message.text || "(no text, just the materials below)"}\n</new_message>`,
          materials.length ? `${materials.length} material${materials.length === 1 ? "" : "s"} follow${materials.length === 1 ? "s" : ""}, numbered from 1.` : "",
        ].filter(Boolean).join("\n\n"),
      },
    ]
    materials.forEach((m, i) => {
      content.push({ type: "text", text: `Material ${i + 1}: ${m.kind} "${m.name}"${m.url ? ` from ${m.url}` : ""}${m.note ? `\nNote: ${m.note}` : ""}${m.text ? `\n<content>\n${cap(m.text)}\n</content>` : ""}` })
      if (m.block) content.push(m.block)
    })

    if (how.type === "openai") {
      return openai.askOpenAI({
        where: how.where,
        model: how.model,
        system: systemPrompt(project),
        content,
        tool: ORGANIZE_TOOL,
        idleMs: IDLE_MS,
        send: (body, signal) =>
          how.via === "team"
            ? cloud.open("POST", "/api/llm/chat/completions", body, { "content-type": "application/json" }, signal)
            : net.fetch(`${how.baseUrl}/chat/completions`, {
                method: "POST",
                headers: { "content-type": "application/json", ...(how.key ? { authorization: `Bearer ${how.key}` } : {}) },
                body,
                signal,
              }),
      })
    }
    return askClaude(how, {
      model: model(),
      max_tokens: 16000,
      system: systemPrompt(project),
      tools: [ORGANIZE_TOOL],
      tool_choice: { type: "tool", name: "organize" },
      messages: [{ role: "user", content }],
    })
  }

  /* ------------------------------------------------------------ requests from the page */

  ipcMain.handle("agent:status", () => {
    cloud.refreshSoon()
    const key = readKey()
    const team = cloud.status()
    const openaiKey = readKey(openaiKeyFile())
    const config = openaiConfig()
    return {
      hasKey: !!key,
      keyHint: key ? key.slice(-4) : "",
      // the team's key, if an admin shared it, is used before this Mac's own
      teamKey: cloud.teamKeyAvailable(),
      teamKeyHint: team.teamKeyHint,
      teamProvider: cloud.teamProvider(),
      ready: !!transport(),
      provider: provider(),
      openai: { ...config, hasKey: !!openaiKey, keyHint: openaiKey ? openaiKey.slice(-4) : "", local: config.baseUrl ? !!openai.normalizeBaseUrl(config.baseUrl).local : false },
      presets: openai.PRESETS,
      model: model(),
      models: MODELS,
      transcription: fs.existsSync(transcriberPath()) && speechOK,
      youtube: !!which("yt-dlp"),
      mas: process.mas === true,
      encrypted: safeStorage.isEncryptionAvailable(),
    }
  })

  // an admin shares this Mac's key with the team: the Worker keeps it encrypted and Macs never see it again
  ipcMain.handle("agent:share-key", async () => {
    if (provider() === "openai") {
      const config = openaiConfig()
      if (!config.baseUrl || !config.model) return { ok: false, error: "Set up the service and model first, then share it." }
      if (openai.normalizeBaseUrl(config.baseUrl).local) return { ok: false, error: "A model running on this Mac can't be shared: teammates' Macs can't reach it." }
      const reply = await cloud.request("PUT", "/api/admin/llm", { baseUrl: config.baseUrl, model: config.model, key: readKey(openaiKeyFile()) })
      if (!reply.ok) return { ok: false, error: reply.data?.error ?? "Couldn't share it. Are you an admin?" }
      await cloud.refresh()
      return { ok: true }
    }
    const key = readKey()
    if (!key) return { ok: false, error: "Add your own Anthropic API key first, then share it." }
    const reply = await cloud.request("PUT", "/api/admin/anthropic-key", { key })
    if (!reply.ok) return { ok: false, error: reply.data?.error ?? "Couldn't share the key. Are you an admin?" }
    await cloud.refresh()
    return { ok: true }
  })
  ipcMain.handle("agent:unshare-key", async () => {
    const reply = await cloud.request("DELETE", "/api/admin/anthropic-key")
    if (!reply.ok) return { ok: false, error: reply.data?.error ?? "Couldn't stop sharing the key." }
    await cloud.refresh()
    return { ok: true }
  })

  ipcMain.handle("agent:set-key", async (_event, key) => {
    const value = typeof key === "string" ? key.trim() : ""
    if (!value) {
      writeKey("")
      return { ok: true }
    }
    if (!/^sk-ant-[\w-]{20,}$/.test(value)) return { ok: false, error: "That doesn't look like an Anthropic API key. They start with sk-ant-." }
    try {
      const response = await net.fetch(`${API}/models?limit=1`, { headers: { "x-api-key": value, "anthropic-version": "2023-06-01" } })
      if (response.status === 401) return { ok: false, error: "Anthropic didn't accept this key." }
      if (!response.ok) return { ok: false, error: `Anthropic answered ${response.status}. The key wasn't saved.` }
    } catch (error) {
      return { ok: false, error: `Couldn't reach Anthropic to check the key (${error.message}).` }
    }
    writeKey(value)
    return { ok: true }
  })

  ipcMain.handle("agent:set-provider", (_event, value) => {
    writeJSON(settingsFile(), { ...settings(), agentProvider: value === "openai" ? "openai" : "anthropic" })
    return { ok: true }
  })

  // an OpenAI-compatible service: checked (its model list is fetched with the key) before anything is saved
  ipcMain.handle("agent:save-openai", async (_event, request) => {
    const preset = openai.PRESETS.find((p) => p.id === request?.preset)?.id ?? "custom"
    const checked = openai.normalizeBaseUrl(request?.baseUrl)
    if (checked.error) return { ok: false, error: checked.error }
    const model = typeof request?.model === "string" ? request.model.trim().slice(0, 200) : ""
    const keyGiven = typeof request?.key === "string"
    const key = keyGiven ? request.key.trim() : readKey(openaiKeyFile())
    if (!key && !checked.local) return { ok: false, error: "Paste the service's API key." }
    const listed = await openai.listModels(net.fetch, checked.baseUrl, key)
    if (listed.status === 401 || listed.status === 403) return { ok: false, error: `${openai.host(checked.baseUrl)} didn't accept this key.` }
    if (!listed.ok && listed.status === 0) {
      return { ok: false, error: `Couldn't reach ${openai.host(checked.baseUrl)}${checked.local ? ". Is it running?" : ` (${listed.error ?? "no answer"}).`}` }
    }
    if (model && listed.models.length && !listed.models.includes(model)) {
      return { ok: false, error: `${openai.host(checked.baseUrl)} doesn't list a model called “${model}”.`, models: listed.models }
    }
    if (keyGiven) writeKey(key, openaiKeyFile())
    writeJSON(settingsFile(), { ...settings(), agentProvider: "openai", openai: { preset, baseUrl: checked.baseUrl, model } })
    return { ok: true, models: listed.models, needsModel: !model }
  })

  ipcMain.handle("agent:list-models", async (_event, request) => {
    const checked = openai.normalizeBaseUrl(request?.baseUrl ?? openaiConfig().baseUrl)
    if (checked.error) return { ok: false, models: [] }
    const key = typeof request?.key === "string" && request.key.trim() ? request.key.trim() : readKey(openaiKeyFile())
    const listed = await openai.listModels(net.fetch, checked.baseUrl, key)
    return { ok: listed.ok, models: listed.models }
  })

  ipcMain.handle("agent:set-model", (_event, id) => {
    if (MODELS.some((m) => m.id === id)) writeJSON(settingsFile(), { ...settings(), agentModel: id })
  })

  ipcMain.handle("agent:load", (_event, projectId) => {
    const id = safeId(projectId)
    return id ? forPage(loadStore(id)) : null
  })

  ipcMain.handle("agent:pick-files", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "Add to the project",
      buttonLabel: "Add",
      properties: ["openFile", "multiSelections"],
    })
    return canceled ? [] : filePaths
  })

  ipcMain.handle("agent:open-source", async (_event, projectId, itemId) => {
    const id = safeId(projectId)
    if (!id) return { ok: false }
    const item = loadStore(id).items.find((i) => i.id === itemId)
    if (!item) return { ok: false }
    if (item.file) {
      // a file added on another Mac is fetched from the team the first time
      const file = await sync.ensureFile(id, item)
      if (!file) return { ok: false, error: `“${item.file}” was added on another Mac and isn't available here yet. It arrives when that Mac syncs.` }
      shell.openPath(file)
    } else if (item.url && /^https?:/i.test(item.url)) shell.openExternal(item.url)
    return { ok: true }
  })

  ipcMain.handle("agent:delete-source", (_event, projectId, itemId) => {
    const id = safeId(projectId)
    if (!id || typeof itemId !== "string") return null
    const store = loadStore(id)
    store.items = store.items.filter((i) => i.id !== itemId)
    fs.rmSync(path.join(contextDir(), id, path.basename(itemId)), { recursive: true, force: true })
    saveStore(id, store)
    return forPage(store)
  })

  ipcMain.handle("agent:clear-chat", (_event, projectId) => {
    const id = safeId(projectId)
    if (!id) return null
    const store = loadStore(id)
    store.messages = []
    saveStore(id, store)
    return forPage(store)
  })

  const busy = new Set()

  ipcMain.handle("agent:send", async (event, request) => {
    const projectId = safeId(request?.project?.id)
    if (!projectId) return { ok: false, error: "Choose a project first." }
    if (busy.has(projectId)) return { ok: false, error: "Still working on the last message." }
    const how = transport()
    if (!how) return { ok: false, error: "Choose a model in Settings first (Claude or any OpenAI-compatible service), or ask an admin to share the team's." }
    const text = typeof request.text === "string" ? request.text.trim().slice(0, 50_000) : ""
    const files = (Array.isArray(request.files) ? request.files : []).filter((f) => typeof f === "string" && fs.existsSync(f) && fs.statSync(f).isFile()).slice(0, 12)
    if (!text && !files.length) return { ok: false, error: "Nothing to send." }

    const progress = (status) => !event.sender.isDestroyed() && event.sender.send("agent:progress", { projectId, status })
    busy.add(projectId)
    // one person at a time per project, so two people's messages can't overwrite each other's brief
    const lock = await sync.lock(projectId)
    if (!lock.ok) {
      busy.delete(projectId)
      return { ok: false, error: lock.error }
    }
    const userMessage = {
      id: newId("m"),
      role: "user",
      text,
      authorId: request.authorId ?? "",
      authorName: request.authorName ?? "",
      attachments: files.map((f) => ({ name: path.basename(f) })),
      createdAt: new Date().toISOString(),
    }
    try {
      // start from what the team has filed so far
      progress("Checking for the team's latest")
      await sync.pullNow()
      const store = loadStore(projectId)

      // links in the message are read too
      const urls = [...new Set(text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? [])].slice(0, 8)
      const materials = []
      for (const file of files) {
        try {
          materials.push({ ...(await readFile(file, progress)), path: file })
        } catch (error) {
          materials.push({ kind: "file", name: path.basename(file), path: file, note: `Couldn't read it: ${error.message}` })
        }
      }
      for (const url of urls) {
        try {
          materials.push(await readUrl(url, progress))
        } catch (error) {
          materials.push({ kind: "link", name: url, url, note: `Couldn't read it: ${error.message}` })
        }
      }

      progress(materials.length ? "Organizing" : "Thinking")
      const result = await callClaude(how, request.project, store, userMessage, materials)

      // the answer goes onto the freshest copy: the team may have added things while Claude was thinking
      const current = loadStore(projectId)
      const now = new Date().toISOString()
      const filed = []
      for (const entry of Array.isArray(result.items) ? result.items : []) {
        const material = entry.material > 0 ? materials[entry.material - 1] : null
        const item = {
          id: newId("s"),
          kind: material ? material.kind : "note",
          title: String(entry.title || material?.name || "Note").slice(0, 200),
          summary: String(entry.summary || ""),
          tags: Array.isArray(entry.tags) ? entry.tags.slice(0, 6).map(String) : [],
          digest: String(entry.digest || ""),
          url: material?.url,
          sourceName: material?.name,
          createdAt: now,
          authorId: userMessage.authorId,
        }
        if (material?.path) {
          const folder = path.join(contextDir(), projectId, item.id)
          fs.mkdirSync(folder, { recursive: true })
          item.file = path.basename(material.path)
          fs.copyFileSync(material.path, path.join(folder, item.file))
        }
        current.items.push(item)
        filed.push(item.id)
      }
      if (result.brief?.changed && Array.isArray(result.brief.sections) && result.brief.sections.length) {
        current.brief = {
          sections: result.brief.sections.map((s) => ({ title: String(s.title), body: String(s.body) })),
          updatedAt: now,
        }
      }
      current.messages.push(userMessage, {
        id: newId("m"),
        role: "agent",
        text: String(result.reply || "Filed."),
        sources: filed,
        tasks: Array.isArray(result.suggested_tasks) ? result.suggested_tasks.slice(0, 8) : [],
        createdAt: now,
      })
      saveStore(projectId, current)
      sync.schedule(0)
      return { ok: true, store: forPage(current) }
    } catch (error) {
      const current = loadStore(projectId)
      current.messages.push(userMessage, { id: newId("m"), role: "agent", text: error.message, error: true, createdAt: new Date().toISOString() })
      saveStore(projectId, current)
      return { ok: false, error: error.message, store: forPage(current) }
    } finally {
      await sync.unlock(projectId)
      busy.delete(projectId)
      progress("")
    }
  })

  // hands the stores to team sync, once the app is running
  return {
    /** The app came to the front: catch up with the team now. */
    wake: () => sync.schedule(0),
    start() {
      sync.attach({
        projects: () => {
          try {
            return fs.readdirSync(contextDir()).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((id) => safeId(id))
          } catch {
            return []
          }
        },
        load: loadStore,
        save: rawSave,
        active: cloud.active,
        fileDir: (projectId, itemId) => path.join(contextDir(), projectId, path.basename(itemId)),
        removeFiles: (projectId, itemId) => fs.rmSync(path.join(contextDir(), projectId, path.basename(itemId)), { recursive: true, force: true }),
        changed: (projectId) => {
          for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send("agent:changed", { projectId })
        },
      })
    },
  }
}

module.exports = { setupAgent }
