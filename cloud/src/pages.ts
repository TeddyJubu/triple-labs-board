// The public pages the App Store listing links to: the privacy policy and support.

const CONTACT = "hello@triplelabs.dev"
const UPDATED = "October 21, 2026"

const shell = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Triple Labs Board</title>
<style>
  :root { color-scheme: light dark; --ink: #24271f; --muted: #6b6d63; --bg: #f7f4ee; --line: rgba(36,39,35,.12); --accent: #c56a24; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ecebe4; --muted: #a3a298; --bg: #1d1e1b; --line: rgba(255,255,255,.12); --accent: #f0945a; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif; }
  main { max-width: 680px; margin: 0 auto; padding: 48px 20px 72px; }
  h1 { font-size: 30px; line-height: 1.2; margin: 0 0 6px; letter-spacing: -0.01em; }
  h2 { font-size: 18px; margin: 34px 0 6px; }
  p, li { color: var(--ink); }
  .muted { color: var(--muted); font-size: 14px; }
  a { color: var(--accent); }
  ul { padding-left: 20px; }
  hr { border: 0; border-top: 1px solid var(--line); margin: 36px 0; }
</style>
</head>
<body><main>${body}</main></body>
</html>`

export const PRIVACY = shell(
  "Privacy Policy",
  `
<h1>Privacy Policy</h1>
<p class="muted">Triple Labs Board, by Triple Labs. Last updated ${UPDATED}.</p>

<p>Triple Labs Board is a project board for small teams. This policy says what the app keeps, where, and how to remove it. In short: your work stays yours, we don't track you, and you can delete everything from inside the app.</p>

<h2>Without a team</h2>
<p>If you use the app on your own, everything (projects, tasks, notes, the project agent's brief and sources) is stored only on your Mac. Nothing is sent to us.</p>

<h2>With a team</h2>
<p>When you create or join a team, the app sends what the team shares to our sync service, which runs on Cloudflare:</p>
<ul>
  <li>the team's name, and the names (and optional roles) of its people;</li>
  <li>projects, tasks, notes and links to credentials notes (a note's title and its Apple Notes share link; never passwords);</li>
  <li>the project agent's brief, filed sources and conversation, and files dropped into it (up to 95 MB each);</li>
  <li>for each person, when they last synced. Access codes are stored only as one-way hashes.</li>
</ul>
<p>This content is visible to the people on your team and is used only to sync it between their Macs. We don't sell it, share it with advertisers, or use it to train models.</p>

<h2>The project agent and AI providers</h2>
<p>The agent is optional. When you send it something, that material and the project's brief are sent to the AI service you choose to be organized: Anthropic's Claude, or any OpenAI-compatible service you set up (such as OpenAI, OpenRouter or Groq), using an API key you provide. It can also be a model running on your own Mac (through Ollama or LM Studio), in which case nothing leaves your Mac. If a team admin shares a service and key with the team, the key is stored encrypted on our service and used only to forward your team's agent requests to that service; no one can read it back. Each provider's handling of API data is described in its own privacy policy. Videos and recordings are transcribed on your Mac by macOS speech recognition.</p>

<h2>Passwords and credentials</h2>
<p>The app never stores passwords. Credentials stay in Apple Notes; the board keeps only which note to open.</p>

<h2>Analytics and tracking</h2>
<p>None. The app contains no analytics, advertising or tracking code. Our service keeps short-lived technical logs (such as errors) to keep it running.</p>

<h2>Deleting your data</h2>
<ul>
  <li><strong>Your account:</strong> Settings › Team › Delete My Account removes your membership and access code at once. Content you added stays with your team, which owns it.</li>
  <li><strong>The whole team:</strong> an admin can choose Settings › Team › Delete Team, which immediately removes all of the team's data and files from our service.</li>
  <li><strong>On your Mac:</strong> removing the app and its folder in ~/Library removes local data.</li>
</ul>

<h2>Children</h2>
<p>The app is a work tool and isn't directed at children under 13.</p>

<h2>Changes and contact</h2>
<p>If this policy changes, we'll update the date above. Questions or requests: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
`
)

export const SUPPORT = shell(
  "Support",
  `
<h1>Support</h1>
<p class="muted">Triple Labs Board, by Triple Labs.</p>
<p>Write to <a href="mailto:${CONTACT}">${CONTACT}</a> and we'll get back to you, usually within two working days.</p>

<h2>Getting started</h2>
<ul>
  <li><strong>On your own:</strong> open the app, add a project, and start adding tasks with ⌘N.</li>
  <li><strong>With your team:</strong> Settings (⌘,) › Team › Create a Team. Add your teammates under People, then choose Copy Invite beside each name and send it to them privately. They paste it into Settings › Team › Join.</li>
  <li><strong>The project agent:</strong> in Settings › Project agent, choose Claude (with an Anthropic API key) or any OpenAI-compatible service: OpenAI, OpenRouter, Google Gemini, Groq, Mistral, DeepSeek, Together, xAI, or a model on your Mac through Ollama or LM Studio. An admin can share one service and key with the whole team.</li>
</ul>

<h2>Common questions</h2>
<p><strong>Where are passwords kept?</strong> In a shared, locked note in Apple Notes. The board only links to it.</p>
<p><strong>Someone lost their Mac.</strong> An admin removes them in Settings › Team › People; their code stops working at once. Choosing New Code gives them a fresh one.</p>
<p><strong>How do I delete my data?</strong> See the <a href="/privacy">privacy policy</a>: Delete My Account and Delete Team are in Settings › Team.</p>
`
)
