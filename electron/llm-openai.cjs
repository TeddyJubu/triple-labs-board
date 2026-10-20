// The project agent's link to any OpenAI-compatible chat API: OpenAI, OpenRouter, Groq, DeepSeek,
// Mistral, Together, xAI, Gemini's OpenAI endpoint, or a model on this Mac (Ollama, LM Studio).
//
// Services differ in what they support, so one request is tried in a few shapes, from the best to
// the most basic, moving on only when a service says it doesn't understand a shape:
//   1. a forced function call (the "organize" tool), streamed
//   2. the same without a token limit (some services cap lower than we ask)
//   3. the function offered but not forced
//   4. JSON mode: a JSON object as the reply, described by the tool's schema
//   5. plain instructions to reply with that JSON
// If a model can't take images, they are dropped from the request and it's tried again.

/** Well-known services, so people only need to pick one and paste a key. */
const PRESETS = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", keyHint: "sk-…", model: "" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", keyHint: "sk-or-…", model: "" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyHint: "AIza…", model: "" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", keyHint: "gsk_…", model: "" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1", keyHint: "", model: "" },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", keyHint: "sk-…", model: "" },
  { id: "together", name: "Together AI", baseUrl: "https://api.together.xyz/v1", keyHint: "", model: "" },
  { id: "xai", name: "xAI (Grok)", baseUrl: "https://api.x.ai/v1", keyHint: "xai-…", model: "" },
  { id: "ollama", name: "Ollama (on this Mac)", baseUrl: "http://localhost:11434/v1", keyHint: "Not needed", model: "", local: true },
  { id: "lmstudio", name: "LM Studio (on this Mac)", baseUrl: "http://localhost:1234/v1", keyHint: "Not needed", model: "", local: true },
  { id: "custom", name: "Other OpenAI-compatible service", baseUrl: "", keyHint: "", model: "" },
]

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.*\.local|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i

/** A base URL people can use: https anywhere, or http on this Mac or the local network (keys stay off the open internet). */
function normalizeBaseUrl(raw) {
  let url
  try {
    url = new URL(String(raw ?? "").trim())
  } catch {
    return { error: "Enter the service's API address, like https://api.openai.com/v1." }
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOST.test(url.hostname))) {
    return { error: "Use an https address (http is only for a model on this Mac or your local network)." }
  }
  if (url.username || url.password) return { error: "Leave the user name and password out of the address." }
  const base = (url.origin + url.pathname).replace(/\/+$/, "").replace(/\/chat\/completions$/, "")
  return { baseUrl: base, local: url.protocol === "http:" || LOCAL_HOST.test(url.hostname) }
}

const host = (baseUrl) => {
  try {
    return new URL(baseUrl).host
  } catch {
    return "the service"
  }
}

/** Anthropic-style content blocks (what the agent builds) as OpenAI chat parts. */
function toParts(content, { images = true } = {}) {
  const parts = []
  for (const block of content) {
    if (block.type === "text") parts.push({ type: "text", text: block.text })
    else if (block.type === "image") {
      if (images) parts.push({ type: "image_url", image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` } })
      else parts.push({ type: "text", text: "(An image was here, but this model can't look at images.)" })
    }
  }
  // services that only take plain strings still get everything
  return parts.every((p) => p.type === "text") ? parts.map((p) => p.text).join("\n\n") : parts
}

/** The first JSON object in a reply, even wrapped in ```json fences or a sentence. */
function parseJsonObject(text) {
  const cleaned = String(text ?? "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf("{")
    const end = cleaned.lastIndexOf("}")
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/** Reads a streamed (or whole) chat completion: the function's arguments and any text. */
async function readCompletion(response, touch) {
  if ((response.headers.get("content-type") ?? "").includes("application/json")) {
    const whole = await response.json()
    const message = whole?.choices?.[0]?.message ?? {}
    return {
      args: message.tool_calls?.[0]?.function?.arguments ?? null,
      text: typeof message.content === "string" ? message.content : "",
      finish: whole?.choices?.[0]?.finish_reason ?? "",
    }
  }
  const decoder = new TextDecoder()
  const reader = response.body.getReader()
  const calls = new Map()
  let text = ""
  let finish = ""
  let buffer = ""
  const take = (line) => {
    if (!line.startsWith("data:")) return
    const data = line.slice(5).trim()
    if (!data || data === "[DONE]") return
    let event
    try {
      event = JSON.parse(data)
    } catch {
      return
    }
    if (event.error) throw new Error(event.error.message ?? "The service stopped with an error.")
    const choice = event.choices?.[0]
    if (!choice) return
    if (choice.finish_reason) finish = choice.finish_reason
    const delta = choice.delta ?? choice.message ?? {}
    if (typeof delta.content === "string") text += delta.content
    for (const call of delta.tool_calls ?? []) {
      const index = call.index ?? 0
      const known = calls.get(index) ?? { name: "", args: "" }
      if (call.function?.name) known.name = call.function.name
      if (call.function?.arguments) known.args += call.function.arguments
      calls.set(index, known)
    }
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    touch()
    buffer += decoder.decode(value, { stream: true })
    let at
    while ((at = buffer.indexOf("\n")) >= 0) {
      take(buffer.slice(0, at).trim())
      buffer = buffer.slice(at + 1)
    }
  }
  take(buffer.trim())
  const call = [...calls.values()].find((c) => c.args) ?? null
  return { args: call ? call.args : null, text, finish }
}

/** Why a request failed, in words a person can act on. Returns null when the next shape is worth trying. */
function explain(status, said, where) {
  if (status === 401 || status === 403) return `${where} didn't accept the API key. Check it in Settings.`
  if (status === 429) return `${where} is rate-limiting this key (or it's out of credit). Try again in a minute.`
  if (status >= 500) return `${where} is having trouble right now (${status}). Try again in a moment.`
  if (status === 404 && /model/i.test(said)) return `${where} doesn't have that model. Check the model name in Settings.`
  return null
}

const IMAGE_TROUBLE = /image|vision|multimodal|multi-modal|image_url|content.*(type|part)|unsupported.*content/i

/**
 * Asks the service to organize the material. `send(body, signal)` makes the HTTP request (straight
 * to the service, or through the team's server); resolves with the organize tool's arguments.
 */
async function askOpenAI({ send, where, model, system, content, tool, idleMs = 120_000 }) {
  const schemaNote =
    `Reply with exactly one JSON object and nothing else: the arguments of the "${tool.name}" function, matching this JSON Schema:\n` +
    JSON.stringify(tool.input_schema)
  const fn = { type: "function", function: { name: tool.name, description: tool.description, parameters: tool.input_schema } }
  const shapes = [
    { tools: [fn], tool_choice: { type: "function", function: { name: tool.name } }, max_tokens: 16000 },
    { tools: [fn], tool_choice: { type: "function", function: { name: tool.name } } },
    { tools: [fn], tool_choice: "auto", nudge: `Call the ${tool.name} function with your answer.` },
    { json: true, response_format: { type: "json_object" } },
    { json: true },
  ]
  let images = true
  let lastProblem = ""
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i]
    const body = {
      model,
      stream: true,
      messages: [
        { role: "system", content: [system, shape.nudge, shape.json ? schemaNote : ""].filter(Boolean).join("\n\n") },
        { role: "user", content: toParts(content, { images }) },
      ],
      ...(shape.tools ? { tools: shape.tools, tool_choice: shape.tool_choice } : {}),
      ...(shape.response_format ? { response_format: shape.response_format } : {}),
      ...(shape.max_tokens ? { max_tokens: shape.max_tokens } : {}),
    }
    const controller = new AbortController()
    let idle = setTimeout(() => controller.abort(), idleMs)
    const touch = () => {
      clearTimeout(idle)
      idle = setTimeout(() => controller.abort(), idleMs)
    }
    let response
    try {
      response = await send(JSON.stringify(body), controller.signal)
    } catch (error) {
      clearTimeout(idle)
      if (error.name === "AbortError") throw new Error(`${where} stopped responding. Try again.`)
      throw new Error(`Couldn't reach ${where} (${error.message}). ${/localhost|127\.0\.0\.1/.test(where) ? "Is it running?" : "Check the address in Settings."}`)
    }
    try {
      if (!response.ok) {
        const failure = await response.json().catch(() => ({}))
        const said = typeof failure?.error === "string" ? failure.error : failure?.error?.message ?? failure?.message ?? `status ${response.status}`
        if (response.status === 409 && failure?.error?.type === "not_shared") throw new Error("The team stopped sharing its model. Open Settings to choose one.")
        const fatal = explain(response.status, said, where)
        if (fatal) throw new Error(fatal)
        // a model without eyes: drop the images and ask again in the same shape
        if (images && IMAGE_TROUBLE.test(said) && content.some((b) => b.type === "image")) {
          images = false
          i--
          continue
        }
        lastProblem = said
        continue
      }
      const { args, text, finish } = await readCompletion(response, touch)
      if (finish === "length") throw new Error("That was too much to organize in one go. Try sending fewer materials at a time, or pick a model with a longer output limit.")
      const parsed = args ? parseJsonObject(args) : parseJsonObject(text)
      if (parsed && typeof parsed === "object") return parsed
      lastProblem = text ? "The model answered in prose instead of the expected format." : "The model's answer was empty."
    } catch (error) {
      if (error.name === "AbortError") throw new Error(`${where} stopped responding. Try again.`)
      throw error
    } finally {
      clearTimeout(idle)
    }
  }
  throw new Error(`${where} couldn't organize this with “${model}”. ${lastProblem ? `It said: ${String(lastProblem).slice(0, 200)}. ` : ""}Try a model that supports function calling or JSON output.`)
}

/** The service's models, for suggestions in Settings. Never throws. */
async function listModels(fetchFn, baseUrl, key) {
  try {
    const response = await fetchFn(`${baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {} })
    if (response.status === 401 || response.status === 403) return { ok: false, status: response.status, models: [] }
    if (!response.ok) return { ok: true, status: response.status, models: [] }
    const data = await response.json().catch(() => null)
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : []
    const models = list
      .map((m) => (typeof m === "string" ? m : m?.id ?? m?.name))
      .filter((m) => typeof m === "string" && m.length < 200)
      .sort((a, b) => a.localeCompare(b))
    return { ok: true, status: response.status, models }
  } catch (error) {
    return { ok: false, status: 0, models: [], error: error.message }
  }
}

module.exports = { PRESETS, normalizeBaseUrl, askOpenAI, listModels, host, parseJsonObject, toParts }
