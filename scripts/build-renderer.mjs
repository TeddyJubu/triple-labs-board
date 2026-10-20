// Builds the board page into dist/: renderer.js, styles.css, index.html and fonts.
import { build } from "esbuild"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, rmSync } from "node:fs"

rmSync("dist", { recursive: true, force: true })
mkdirSync("dist", { recursive: true })
await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  minify: true,
  format: "iife",
  target: "chrome130",
  outfile: "dist/renderer.js",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
})
// the sync rules are shared with the Mac app's main process, as a CommonJS copy
await build({
  entryPoints: ["src/sync-core.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node22",
  outfile: "electron/sync-core.gen.cjs",
  logLevel: "warning",
})
execFileSync("npx", ["@tailwindcss/cli", "-i", "src/styles.css", "-o", "dist/styles.css", "--minify"], { stdio: "inherit" })
cpSync("src/index.html", "dist/index.html")
cpSync("src/fonts", "dist/fonts", { recursive: true })
cpSync("build/icon.png", "dist/icon.png")
console.log("renderer built")
