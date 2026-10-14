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

## Board, List and Notes

- **Board** (⌥⌘1) is the paper-ticket kanban. **List** (⌥⌘2) shows the same tasks as a table grouped by status; ↑ and ↓ move the selection, Return edits the title, and a column heading sorts (click again to reverse).
- **Notes** (⌥⌘3): anyone can leave a note on any ticket (in the ticket's panel, under its fields) or on the project itself (⇧⌘N). Every project's Notes page collects them all, newest first, with a link back to the ticket. Pick who is writing with "As"; the board remembers it. Only the author can delete a note.
- **Credentials** (⇧⌘K, or the Credentials button on a project): each project links to one shared note in Apple Notes that holds its logins and keys. The board stores only the note's title and, optionally, its iCloud share link, never the passwords. It opens the note in Notes by title, and falls back to the share link on a Mac where the title isn't found. Notes warns if you paste something that looks like a password.

### Setting up a project's credentials note

1. In Apple Notes, create a note (for example "Shopify support desk · credentials") and put the project's logins in it.
2. Share › Collaborate, and invite the team with "Can make changes". Share › Copy Link if you want the fallback link.
3. Note menu › Lock Note, so it opens only with the Mac's password or Touch ID.
4. In the board: open the project, click the key in the toolbar, enter the title (and link), Test, Save.

The first time, macOS asks whether Triple Labs Board may control Notes. Allow it; you can change this later in
System Settings › Privacy & Security › Automation.

Tasks, notes and credential links are saved on each Mac. The Apple Note itself is shared through iCloud,
so every teammate links the same note on their own Mac.

## What makes it a Mac app

- **Window:** traffic lights inset over a translucent (vibrancy) sidebar; the header doubles as the title bar, so drag it to move the window. Size and position are remembered.
- **Menus and shortcuts:**

  | Shortcut | Action |
  |---|---|
  | ⌘N | New task |
  | ⇧⌘N | New note on the current project |
  | ⌥⌘1 / ⌥⌘2 / ⌥⌘3 | Board / List / Notes |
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
- **Saving:** tasks, notes and credential links are saved to `~/Library/Application Support/Triple Labs Board/board.json` after every change (File › Show Board File in Finder). There is no Save command.
- **Board menu:** Reset to Sample Data asks first, and can be undone.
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
npm run dist             # Apple Silicon: release/Triple Labs Board-1.3.1-arm64.dmg and .zip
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
