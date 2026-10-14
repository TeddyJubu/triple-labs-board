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
execFileSync("npx", ["@tailwindcss/cli", "-i", "src/styles.css", "-o", "dist/styles.css", "--minify"], { stdio: "inherit" })
cpSync("src/index.html", "dist/index.html")
cpSync("src/fonts", "dist/fonts", { recursive: true })
console.log("renderer built")
