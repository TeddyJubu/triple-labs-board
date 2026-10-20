# Triple Labs Board

A project board for small studios and agencies, as a Mac app: client projects and tasks on
paper tickets, notes, links to each project's credentials note in Apple Notes, and a project agent
that keeps an organized brief. Use it alone, or start a team and everyone's board stays in sync.
Made by Triple Labs (triplelabs.dev); published on the Mac App Store (see `docs/APP_STORE.md`).

**First launch** asks your name and whether to start empty or look around a sample board. **People**
(Settings › People, or + beside People in the sidebar) are whoever tasks can be assigned to; with a team,
each person gets their own invite.

## Working with it

- **Select a task** (click a ticket or a row) to show it in the **inspector** on the right. Every change there is saved as you make it; ⌘Z steps back through them. Escape puts the inspector away, ⌥⌘I hides or shows it.
- **⌘N** (or the + in a column's heading) adds a task and puts the cursor in its title. Leave the title empty and it quietly goes away again.
- **Right-click** a task for its menu: status, priority, owner, blocked, add a note, copy its number, delete.
- **Filter** (the toolbar's filter button, or People in the sidebar) shows one person's tasks.
- **Who you are** is set on first launch (or at the bottom of the sidebar); notes are written under that name. With a team, it's whoever the invite was for.
- **Liquid Glass** look, after macOS 26: the sidebar, toolbar controls, inspector and sheets float as panes of glass over the board.
- Opens in **Light**. View › Appearance switches to Dark or to Match System; in Dark the tickets stay paper on a dark board.

## The project agent (⌥⌘4)

Every project has an agent. Give it anything about the project and it files it and keeps an organized brief:

- **Type** a note, or **paste links**. Web pages are read; **YouTube** videos are transcribed (captions, or the audio when there are none; needs `yt-dlp`).
- **Drop files** anywhere on the Agent page, or use the paperclip: **PDFs**, **images and screenshots**, **Word, RTF, text, Markdown, CSV**, and **videos and recordings** (MP4, MOV, M4A, MP3, WAV…), which are transcribed **on the Mac** with its own speech recognition. Nothing is uploaded for transcription.
- The left side is the **Project brief** (Overview, Goals & scope, Requirements, Decisions, People & contacts, Timeline, Resources, Open questions), rewritten as new context arrives, and every **Source** it filed, with a summary and tags. Click a source to open the original.
- **Ask it things** too: “what did the client decide about refunds?” It answers from what it has filed and names the source.
- When context implies work, it **suggests tasks**; Add puts them in the project's backlog.

Setup: Triple Labs Board › Settings… (⌘,) › Project agent, then pick a **model service**:

- **Claude:** paste an Anthropic API key from console.anthropic.com and choose Sonnet 5.5 (faster) or Opus 5.5 (most thorough).
- **OpenAI-compatible:** any service that speaks the OpenAI chat API. Pick one from the list (OpenAI, OpenRouter, Google Gemini, Groq, Mistral, DeepSeek, Together AI, xAI, Ollama or LM Studio on this Mac) or enter another address, paste its key (not needed on this Mac), choose a model from the list it offers, then Check & Save. The agent asks for a function call first and falls back to JSON output for models without one; images are dropped for models that can't see them; PDFs are sent as text read by the Mac's PDFKit (`native/pdftext.swift`).

Keys are checked, then stored encrypted by the Mac's Keychain; the page never sees them. An admin can **Share With Team** either kind (a model on one Mac can't be shared); teammates then use it through the team server without ever seeing the key. Passwords and keys are never copied into the brief.

With a team connected, the briefs, sources and conversations (and the files dropped in) are shared with everyone. Without one, each Mac keeps its own in `~/Library/Application Support/Triple Labs Board/context/`, including a copy of every file dropped in. Only one person at a time can add to a project's agent; the others see "Someone else is adding to this project" until it finishes.

The transcription helper (`native/transcribe.swift`) is built by `npm run build:native` (part of `npm start` and `npm run dist`) and needs Xcode or the Command Line Tools.

## Board, List and Notes

- **Projects** are the team's own: + beside Projects in the sidebar (or File › New Project…, ⌥⌘N) adds one with a name, client, colour and a short code used for task numbers (AR gives AR-1, AR-2…). The code is set once and never changes, so task numbers people have written down stay right. Right-click a project (or Board › Edit Project…) to rename it, change its colour, link its credentials note, or **archive** it: an archived project leaves the sidebar and All Projects but keeps its tasks, notes and agent, and can be unarchived from the Archived list. Only an empty project can be deleted.
- **Board** (⌥⌘1) is the paper-ticket kanban. Its Done column shows the last 14 days of finished work; older tasks are in the List and in search. **List** (⌥⌘2) shows the same tasks as a table grouped by status; ↑ and ↓ move the selection, Return edits the title, and a column heading sorts (click again to reverse).
- **Notes** (⌥⌘3): anyone can leave a note on any ticket (in the ticket's panel, under its fields) or on the project itself (⇧⌘N). Every project's Notes page collects them all, newest first, with a link back to the ticket. Pick who is writing with "As"; the board remembers it. Only the author can delete a note.
- **Credentials** (⇧⌘K, or the Credentials button on a project): each project links to one shared note in Apple Notes that holds its logins and keys. The board stores only the note's title and, optionally, its iCloud share link, never the passwords. It opens the note in Notes by title, and falls back to the share link on a Mac where the title isn't found. Notes warns if you paste something that looks like a password.

### Setting up a project's credentials note

1. In Apple Notes, create a note (for example "Shopify support desk · credentials") and put the project's logins in it.
2. Share › Collaborate, and invite the team with "Can make changes". Share › Copy Link if you want the fallback link.
3. Note menu › Lock Note, so it opens only with the Mac's password or Touch ID.
4. In the board: open the project, click the key in the toolbar, enter the title (and link), Test, Save.

The first time, macOS asks whether Triple Labs Board may control Notes. Allow it; you can change this later in
System Settings › Privacy & Security › Automation.

Credential links sync with the team like everything else, but only the note's title and link; passwords never leave the Apple Note,
which is shared through iCloud. The team server refuses a credential record that has a field that could hold a password.

## Team sync

Without a team the app works alone. With one, everyone sees the same projects, people, tickets, notes,
credential links and project agents, within a few seconds of a change.

**Starting a team.** Settings › Team › Create Team: give it a name, and you're its admin. The team lives on
the Triple Labs sync service (`https://sync.triplelabs.dev`, the Worker in `cloud/`). If your Mac's board
is only the samples, the team starts empty; otherwise you choose whether to share your board or start empty.

**Inviting people.** Add them under Settings › People, then Copy Invite beside each name and send that code
to that person **privately** (a code is that person's key). They choose "Join with your code" on first launch,
or Settings › Team › Join; or they click an invite link, `triplelabs-board://join?code=…`. Remove, or New Code,
cuts off the old access at once. Admins can make others admins. Joining a team that already has a board
replaces the Mac's board with the team's, after saving a backup.

**Leaving and deleting.** Disconnect stops syncing on one Mac. **Delete My Account** removes you from the team
on the server (the last admin of a team with other people must make someone else admin first; the last
person deletes the team). **Delete Team** (admins) removes everything the team stored, at once. These are the
in-app account deletion the App Store requires.

**How sync works.** The Worker keeps each team's data in D1 (SQLite) and the agent's dropped files in R2,
walled off by team. Each Mac sends only the fields you changed and merges in what others changed field by
field, so two people editing different parts of the same ticket never overwrite each other. Dragging a ticket
changes only that ticket. Offline, nothing is lost. If two people change the *same* field at the same moment,
the later one wins. ⌘Z never undoes a teammate's work, only yours.

**The agent's model.** An admin can choose Share With Team in Settings › Project agent, for Claude or an OpenAI-compatible
service. The key is then stored encrypted on the server and used only for that team (`/api/claude/messages` or
`/api/llm/chat/completions`); no one can read it back.

**Limits.** 50 people per team, 95 MB per file, 5 GB of files per team, 10 new teams per network address a day.

**Running the service.** The Worker is in `cloud/`:

```bash
cd cloud
npm install --include=dev
npx wrangler login
npx wrangler d1 migrations apply triple-labs-board --remote   # creates or upgrades the tables
openssl rand -base64 32 | npx wrangler secret put KEY_SECRET   # seals shared API keys; changing it loses them
openssl rand -base64 24 | tee /dev/stderr | npx wrangler secret put ADMIN_KEY   # operator recovery only; note it
npx wrangler deploy                                            # also serves sync.triplelabs.dev
```

`/privacy` and `/support` on the same address are the pages the App Store listing links to (`cloud/src/pages.ts`).
`ADMIN_KEY` lets the operator recover a team whose admins lost access, by inviting into it:
`curl -X POST https://sync.triplelabs.dev/api/admin/invites -H "x-admin-key: $ADMIN_KEY" -H "content-type: application/json" -d '{"team":"<team id>","id":"<person id>","name":"<name>","admin":true}'`.
`npm run dev` in `cloud/` runs the Worker locally and `npm test` runs its checks.

**Cost.** The app polls every 5 seconds while a window is in front and once a minute otherwise.

## What makes it a Mac app

- **Window:** traffic lights inset over a translucent (vibrancy) sidebar; the header doubles as the title bar, so drag it to move the window. Size and position are remembered.
- **Menus and shortcuts:**

  | Shortcut | Action |
  |---|---|
  | ⌘N | New task |
  | ⇧⌘N | New note on the current project |
  | ⌥⌘1 / ⌥⌘2 / ⌥⌘3 / ⌥⌘4 | Board / List / Notes / Agent |
  | ⌘, | Settings (team, the agent's API key and model) |
  | ⌥⌘S | Sync now |
  | ⇧⌘K | Open the project's credentials note |
  | ⌥⌘I | Show or hide the inspector |
  | Esc | Close the inspector |
  | ⌘F | Find |
  | ⌘Z / ⇧⌘Z | Undo / redo board changes (inside a text field they undo typing) |
  | ⌘⌫ | Delete the selected task |
  | ⌘0 | All projects |
  | ⌘1 to ⌘9 | Each project |
  | ⌃⌘S | Toggle sidebar |
  | [ and ] | Move the focused ticket a column left or right |
  | Enter | Open the focused ticket |

- **Dock:** the icon badge shows how many open tasks are overdue.
- **Saving:** tasks, notes and credential links are saved to `~/Library/Application Support/Triple Labs Board/board.json` after every change (File › Show Board File in Finder), and sent to the team when you are connected. There is no Save command.
- **Board menu:** Edit Project…, credentials, Sync Now, and Reset to Sample Data (only when not connected to a team; it asks first and can be undone).
- **Security:** sandboxed, context-isolated renderer with a strict Content Security Policy. The page cannot reach Node or the network; links open in your browser.

## Develop

```bash
npm install --include=dev   # every dependency is a dev tool; this also works when NODE_ENV=production
npm start                   # builds the page and opens the app
npm run typecheck
```

`src/` is the board (React, Tailwind). `electron/main.cjs` is the Mac shell: window, menus, Dock badge and file storage.
`electron/preload.cjs` is the bridge between them. In a plain browser the board falls back to localStorage.

## Build a release on a Mac

```bash
npm run dist             # Apple Silicon: release/Triple Labs Board-2.1.0-arm64.dmg and .zip (outside the App Store)
npm run dist:universal   # one build for Apple Silicon and Intel Macs
npm run dist:mas         # the Mac App Store package (sandboxed, universal); see docs/APP_STORE.md
npm run dist:mas-dev     # the same, signed for testing the sandboxed app on your own Mac
```

The App Store build runs in the App Sandbox, so it differs in two small ways: it opens a project's credentials
note by its iCloud share link (it can't ask Notes for a note by title), and it doesn't use yt-dlp or ffmpeg from
Homebrew (YouTube links are filed from their page; other audio formats need converting first).

electron-builder signs with the best certificate in your keychain. With only an "Apple
Development" certificate (as on Teddy's Mac) the app runs on your own Mac, but other people's Macs will warn.
Signing the many Electron files with Apple timestamps takes several minutes; that is normal.
To share the app with the team without a security warning, it needs a "Developer ID Application"
certificate and notarizing. Set these before `npm run dist`:

```bash
export APPLE_ID="you@example.com"
export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
export APPLE_TEAM_ID="ABCDE12345"
```

and add `"notarize": true` under `build.mac` in `package.json`. This needs an Apple Developer
account ($99/year).

## Without a Mac

`npm run package:arm64` packages the app on Linux too (no DMG, no signing). Ad-hoc sign the
result with [rcodesign](https://github.com/indygreg/apple-platform-rs) before it will open on
Apple Silicon, and expect to right-click › Open on first launch.

## Fonts

The interface uses the Mac's own system font. The tickets are lettered in Crimson Pro (SIL Open Font License), bundled in `src/fonts`.
