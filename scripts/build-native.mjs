// Builds the on-device transcription helper (native/transcribe.swift) into build/bin/.
// It needs the Mac's Swift compiler (Xcode or the Command Line Tools); elsewhere it is skipped.
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"

if (process.platform !== "darwin") {
  console.log("transcribe helper: skipped (builds on a Mac only)")
  process.exit(0)
}
mkdirSync("build/bin", { recursive: true })
execFileSync("xcrun", ["swiftc", "-O", "-parse-as-library", "native/transcribe.swift", "-o", "build/bin/transcribe"], { stdio: "inherit" })
console.log("transcribe helper built")
