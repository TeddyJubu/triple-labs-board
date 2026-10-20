# Publishing Triple Labs Board on the Mac App Store

The code is ready for a public listing. What's left needs an Apple Developer account. This guide
covers the account setup, the build and upload, and everything App Store Connect will ask for.

## What the app already does for App Review

| Requirement | Where it's handled |
|---|---|
| App Sandbox | `build/entitlements.mas.template.plist`: sandbox, outgoing network, user-chosen files (read-only). Helpers inherit the sandbox (`build/entitlements.mas.inherit.plist`). |
| No outside tools | The App Store build doesn't run Homebrew tools or script other apps. It opens credentials notes by share link, and transcribes with macOS speech recognition through a helper inside the app. |
| Universal binary | `npm run dist:mas` builds for Apple silicon and Intel. The transcription helper is universal too. |
| Privacy manifest | `build/PrivacyInfo.xcprivacy` declares no tracking. It lists the data that syncs with a team (names, user content) and the required-reason APIs Electron uses. |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` in Info.plist (only standard HTTPS and the system Keychain). |
| Account deletion (5.1.1(v)) | Settings › Team › Delete My Account, and Delete Team for admins. Both take effect on the server at once. |
| Privacy policy and support | Public pages served by the sync service: `https://sync.triplelabs.dev/privacy` and `/support` (`cloud/src/pages.ts`). The Help menu links to both. |
| Works without signing in | The app is fully usable alone. Teams are optional, and anyone can create one in the app (no outside setup). |
| Permission prompts | Speech recognition has a usage description. Nothing else asks for permission in the App Store build. |
| No self-updating | The app has no updater; the App Store delivers updates. |

## 1. Apple Developer account (one time)

1. Join the Apple Developer Program ($99/year) at developer.apple.com/programs. The certificate on your Mac
   now ("Apple Development: teddyjubu@icloud.com") can't upload to the App Store on its own.
2. Certificates, IDs & Profiles › Identifiers › + › App IDs › App: Bundle ID **explicit**, `dev.triplelabs.board`.
   Enable **App Groups** and register the group `<TEAM_ID>.dev.triplelabs.board` (Electron uses it to connect its processes).
3. Certificates › +: create an **Apple Distribution** certificate and a **Mac Installer Distribution** certificate.
   Download both and double-click them so they're in your login keychain.
4. Profiles › + › **Mac App Store Connect**, for `dev.triplelabs.board`, with the Apple Distribution certificate.
   Download it and save it as `build/embedded.provisionprofile` (git ignores it).
5. To test the sandboxed app on your own Mac first: Profiles › + › **macOS App Development** for the same App ID,
   with your Mac registered under Devices. Save it as `build/development.provisionprofile`.

## 2. Build and upload

```bash
npm install --include=dev
npm run dist:mas-dev   # optional: a sandboxed build to try on this Mac (release/mas-dev-universal/)
npm run dist:mas       # release/mas-universal/Triple Labs Board-2.1.0-universal.pkg
```

Upload the `.pkg` with **Transporter** (free on the Mac App Store): sign in with your Apple ID and drag the
package in. Each upload needs a higher `build.buildVersion` in `package.json` (1, 2, 3…). When the app's
version changes, bump `version` and reset `buildVersion` if you like.

TestFlight for Mac works with the same upload, so the team can try a build before it's public.

## 3. App Store Connect: the app record

Apps › + › New App: platform **macOS**, name **Triple Labs Board**, primary language English (U.S.),
bundle ID `dev.triplelabs.board`, SKU `triplelabs-board-mac`.

**App information**
- Subtitle (30 characters): `Projects on paper, in sync`
- Category: **Productivity**; secondary: **Business**
- Content rights: the app doesn't contain third-party content
- Age rating: answer "None" to every question (rating 4+)
- Privacy policy URL: `https://sync.triplelabs.dev/privacy`
- Support URL: `https://sync.triplelabs.dev/support`
- Marketing URL (optional): `https://www.triplelabs.dev/`
- Copyright: `2026 Triple Labs`

**Pricing:** Free (or a price tier). The app has no in-app purchases. The agent uses each customer's own
AI provider key (Claude or any OpenAI-compatible service), which is allowed because it's an optional service
the customer already pays for directly.

**Description**

> Triple Labs Board is a calm, fast project board for small studios and agencies.
>
> Every task is a paper ticket you can pick up and drop into place. Plan client work on the board, sort it in a list, and keep notes on any ticket or project so nothing gets forgotten.
>
> • Projects for each client, with their own task numbers (SUP-14, WEB-3)
> • Board and list views, filters, search, due dates, priorities and owners
> • Notes on tickets and projects, collected on each project's Notes page
> • Credentials stay in Apple Notes: link each project to a shared, locked note, and the board never stores a password
> • Project agent: drop in notes, links, PDFs, screenshots, documents and recordings, and AI files them and keeps a living project brief. Bring your own key for Claude or any OpenAI-compatible service (OpenAI, OpenRouter, Gemini, Groq, Mistral, DeepSeek…), or run a model on your Mac with Ollama or LM Studio
> • Recordings and videos are transcribed on your Mac
> • Team sync: start a team in seconds, invite people with a private code, and everyone's board stays in step, even offline
> • Designed for macOS, with Liquid Glass, light and dark appearance, and keyboard shortcuts for everything
>
> Use it on your own for free, or bring your team.

**Keywords (100 characters):** `kanban,project,tasks,agency,studio,team,board,notes,client,planner,todo,sprint,AI,brief`

**Promotional text (optional):** `New: start a team right from the app, and let the project agent keep every client's brief up to date.`

**What's new (2.1.0):** `First App Store release. The project agent works with Claude or any OpenAI-compatible model service, including models on your own Mac.`

## 4. App Privacy answers

Data types collected (only when someone uses team sync; nothing is collected when the app is used alone):

| Data type | Linked to the user | Tracking | Purpose |
|---|---|---|---|
| Contact Info › Name | Yes | No | App Functionality |
| User Content › Other User Content (tasks, notes, project briefs, files added to the agent) | Yes | No | App Functionality |

Everything else: **Not collected**. No tracking and no third-party advertising or analytics.

## 5. Screenshots

The Mac App Store wants 1 to 10 screenshots at 16:10: **2880×1800** (or 2560×1600, 1440×900, 1280×800).
Good set: the board with the sample projects; the list view; a project's agent with a brief; the
Notes page; Settings › People with a team. Use **Look Around a Sample Board First** on a fresh account so no
client data appears.

## 6. Notes for App Review (paste into "App Review Information")

> No sign-in is needed. On first launch, enter any name and choose "Look Around a Sample Board First" to see a populated board.
>
> Team sync (optional): Settings (⌘,) › Team › type any team name › Create Team. This creates a team on our service at sync.triplelabs.dev with you as admin. Settings › People › Add Person, then Copy Invite, produces the private code a teammate would paste in Settings › Team › Join.
>
> Account deletion: Settings › Team › Delete My Account (or Delete Team, for admins).
>
> The project agent (the sparkle icon, ⌥⌘4) is optional and uses the customer's own AI provider: Claude or any OpenAI-compatible service, set up in Settings › Project agent. [If you want reviewers to try it, add: "A test key is: sk-ant-…" — create a separate key with a low spending limit and revoke it after review.]
>
> Credentials: the app links each project to a note in Apple Notes by its iCloud share link and never stores passwords.

Contact: your name, phone and email. Demo account: not needed (leave "Sign-in required" off).

## 7. Things App Review may ask about

- **Guideline 4.2 (minimum functionality):** the app is a full native-feeling Mac app with offline use, so this is unlikely. Have the sample board ready.
- **Guideline 5.1.1 (data collection):** the privacy policy, in-app deletion and the App Privacy answers above cover it.
- **Electron:** fine on the Mac App Store when built as a MAS build (electron-builder's `mas` target uses Electron's App Store build).
- **AI features:** reviewers sometimes ask how generated content is moderated. The agent only organizes material the user provides into their own private brief.
