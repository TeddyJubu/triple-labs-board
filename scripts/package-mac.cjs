// Packages the app for Apple Silicon Macs without needing a Mac (used for the prebuilt copy).
// On a Mac, `npm run dist` with electron-builder is the better route: it also makes a DMG and can sign properly.
const { packager } = require("@electron/packager")
packager({
  dir: ".",
  name: "Triple Labs Board",
  executableName: "Triple Labs Board",
  platform: "darwin",
  arch: process.argv[2] || "arm64",
  out: "release",
  overwrite: true,
  asar: true,
  icon: "build/icon.icns",
  appBundleId: "dev.triplelabs.board",
  appCategoryType: "public.app-category.productivity",
  appVersion: require("../package.json").version,
  buildVersion: "1",
  appCopyright: "© 2026 Triple Labs",
  darwinDarkModeSupport: false,
  extendInfo: { LSMinimumSystemVersion: "12.0", NSRequiresAquaSystemAppearance: true, NSHumanReadableCopyright: "© 2026 Triple Labs" },
  ignore: [/^\/node_modules/, /^\/src/, /^\/scripts/, /^\/build/, /^\/release/, /^\/tsconfig/, /^\/README/],
  prune: true,
  quiet: true,
}).then((paths) => console.log("packaged", paths))
