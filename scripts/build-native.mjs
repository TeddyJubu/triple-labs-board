// Builds the on-device transcription helper (native/transcribe.swift) into build/bin/, as one
// binary for both Apple silicon and Intel Macs (the App Store build is universal). It uses macOS 26's
// SpeechTranscriber, so it runs on macOS 26 and later; on older systems the agent says transcription is unavailable.
// It needs the Mac's Swift compiler (Xcode or the Command Line Tools); elsewhere it is skipped.
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"

if (process.platform !== "darwin") {
  console.log("transcribe helper: skipped (builds on a Mac only)")
  process.exit(0)
}
mkdirSync("build/bin", { recursive: true })
const parts = []
for (const arch of ["arm64", "x86_64"]) {
  const out = `build/bin/transcribe-${arch}`
  execFileSync("xcrun", ["swiftc", "-O", "-parse-as-library", "-target", `${arch}-apple-macos26`, "native/transcribe.swift", "-o", out], { stdio: "inherit" })
  parts.push(out)
}
execFileSync("lipo", ["-create", ...parts, "-output", "build/bin/transcribe"], { stdio: "inherit" })
for (const part of parts) rmSync(part)
console.log("transcribe helper built (universal)")
