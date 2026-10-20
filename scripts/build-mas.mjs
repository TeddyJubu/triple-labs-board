// Builds the Mac App Store package: release/mas-universal/Triple Labs Board-<version>-universal.pkg
//
//   npm run dist:mas        signed for App Store Connect (needs build/embedded.provisionprofile,
//                           an "Apple Distribution" and a "Mac Installer Distribution" certificate)
//   npm run dist:mas-dev    signed for testing the sandboxed app on this Mac (needs
//                           build/development.provisionprofile and an "Apple Development" certificate)
//
// The Team ID comes from the provisioning profile, so nothing team-specific is kept in the repo.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"

const dev = process.argv.includes("--dev")
const profile = dev ? "build/development.provisionprofile" : "build/embedded.provisionprofile"
if (!existsSync(profile)) {
  console.error(
    `\nMissing ${profile}.\n` +
      `Create it at developer.apple.com › Certificates, IDs & Profiles › Profiles: a ${dev ? "macOS App Development" : "Mac App Store Connect"} profile for the App ID dev.triplelabs.board, download it, and save it as ${profile}.\n`
  )
  process.exit(1)
}
const decoded = execFileSync("security", ["cms", "-D", "-i", profile]).toString()
const team = decoded.match(/<key>TeamIdentifier<\/key>\s*<array>\s*<string>([A-Z0-9]{10})<\/string>/)?.[1]
if (!team) {
  console.error(`Couldn't read the Team ID from ${profile}.`)
  process.exit(1)
}
writeFileSync("build/entitlements.mas.plist", readFileSync("build/entitlements.mas.template.plist", "utf8").replaceAll("TEAM_ID", team))
console.log(`Team ${team}: entitlements written`)

const target = dev ? "mas-dev" : "mas"
execFileSync(
  "npx",
  [
    "electron-builder",
    "--mac",
    target,
    "--universal",
    `-c.${dev ? "masDev" : "mas"}.provisioningProfile=${profile}`,
    `-c.mas.extendInfo.ElectronTeamID=${team}`,
    `-c.masDev.extendInfo.ElectronTeamID=${team}`,
  ],
  { stdio: "inherit" }
)
