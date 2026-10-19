# Triple Labs Board

The Triple Labs studio board as a Mac app: client projects and development tasks on
paper tickets, with drag and drop, a task editor, filters, and this week's numbers.

## Working with it

- **Select a task** (click a ticket or a row) to show it in the **inspector** on the right. Every change there is saved as you make it; ⌘Z steps back through them. Escape puts the inspector away, ⌥⌘I hides or shows it.
- **⌘N** (or the + in a column's heading) adds a task and puts the cursor in its title. Leave the title empty and it quietly goes away again.
- **Right-click** a task for its menu: status, priority, owner, blocked, add a note, copy its number, delete.
- **Filter** (the toolbar's filter button, or People in the sidebar) shows one person's tasks.
- **Who you are** is set at the bottom of the sidebar; notes are written under that name.
- **Liquid Glass** look, after macOS 26: the sidebar, toolbar controls, inspector and sheets float as panes of glass over the board.
- Opens in **Light**. View › Appearance switches to Dark or to Match System; in Dark the tickets stay paper on a dark board.

## The project agent (⌥⌘4)

Every project has an agent. Give it anything about the project and it files it and keeps an organized brief:

- **Type** a note, or **paste links**. Web pages are read; **YouTube** videos are transcribed (captions, or the audio when there are none; needs `yt-dlp`).
- **Drop files** anywhere on the Agent page, or use the paperclip: **PDFs**, **images and screenshots**, **Word, RTF, text, Markdown, CSV**, and **videos and recordings** (MP4, MOV, M4A, MP3, WAV…), which are transcribed **on the Mac** with its own speech recognition. Nothing is uploaded for transcription.
- The left side is the **Project brief** (Overview, Goals & scope, Requirements, Decisions, People & contacts, Timeline, Resources, Open questions), rewritten as new context arrives, and every **Source** it filed, with a summary and tags. Click a source to open the original.
- **Ask it things** too: “what did the client decide about refunds?” It answers from what it has filed and names the source.
- When context implies work, it **suggests tasks**; Add puts them in the project's backlog.

Setup: Triple Labs Board › Settings… (⌘,), paste an Anthropic API key from console.anthropic.com. It is checked with Anthropic, then stored encrypted by the Mac's Keychain; the page never sees it. Choose Sonnet 5.5 (faster) or Opus 5.5 (most thorough). Passwords and keys are never copied into the brief.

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

## Team sync (Cloudflare)

Without a team the app works alone, as before. Connect it to the team's server and everyone sees the same
projects, tickets, notes, credential links and project agents, within a few seconds of a change.

**How it works.** A small Cloudflare Worker (`cloud/`) keeps the team's data in D1 (SQLite) and the agent's
dropped files in R2. Each Mac sends only the fields you changed and merges in what others changed field by field,
so two people editing different parts of the same ticket never overwrite each other. Dragging a ticket changes
only that ticket. If you are offline, nothing is lost: the board keeps your changes and sends them when it
is back. If two people change the *same* field at the same moment, the later one wins. Deleting a ticket someone
else is editing deletes it. ⌘Z never undoes a teammate's work, only yours.

**Joining.** An admin opens Settings › Team › People, chooses Copy Invite beside a name, and sends that
code to that person **privately** (a code is that person's key). They open Settings › Team, paste it, and
choose Join; or they click an invite link, `triplelabs-board://join?code=…`. Removing someone, or choosing New
Code, cuts off the old access at once. Everyone who joins gets their own token, so a lost Mac can be cut off alone.
The first person to join an empty team chooses what it starts from: their Mac's board, or an empty one (if the Mac
only has the sample projects, Start Empty is the default). Joining a team that already has a board replaces the
Mac's board with the team's, after saving a backup.

**The agent and Claude.** An admin can choose Share With Team in Settings › Project agent. The Anthropic API key
is then stored encrypted on the server and used on teammates' behalf; no one can read it back, and
Stop Sharing removes it. A Mac with no shared key can still use its own.

**Deploy it (once).** You need a Cloudflare account and `wrangler` (installed by `npm install` in `cloud/`):

```bash
cd cloud
npm install
npx wrangler login
npx wrangler d1 create triple-labs-board           # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create triple-labs-board-files
npx wrangler d1 migrations apply triple-labs-board --remote
openssl rand -base64 32 | npx wrangler secret put KEY_SECRET      # seals the shared API key; keep it, changing it loses the key
openssl rand -base64 24 | tee /dev/stderr | npx wrangler secret put ADMIN_KEY   # creates the first admin; note it
npx wrangler deploy
```

Then create the first admin (this is the one call that uses `ADMIN_KEY`; after it, admins invite from the app):

```bash
curl -sS -X POST https://<your-worker>.workers.dev/api/admin/invites \
  -H "x-admin-key: $ADMIN_KEY" -H "content-type: application/json" \
  -d '{"id":"teddy","name":"Teddy","admin":true}'
```

and paste the `code` it returns into Settings › Team on that person's Mac. `npm run dev` in `cloud/` runs the
same Worker locally (`.dev.vars` holds test secrets) and `npm test` runs its checks.

**Cost.** The app polls every 5 seconds while a window is in front and once a minute otherwise, so a team of three
stays well inside Cloudflare's free tier.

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
npm run dist             # Apple Silicon: release/Triple Labs Board-1.6.0-arm64.dmg and .zip
npm run dist:universal   # one build for Apple Silicon and Intel Macs
```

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
