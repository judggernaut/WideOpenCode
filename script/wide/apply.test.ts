import { expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { EDITS, OVERLAY, promptFiles } from "./apply"

const root = path.resolve(import.meta.dir, "../..")

const updaterFile = "packages/desktop/features/updater/src/host.rs"
const dirsFile = "packages/desktop/apps/desktop/src/workspace/system/dirs.rs"
const pluginManifest = "packages/desktop/plugins/subagent-graph/plugin.toml"

test("overlay turns the desktop's self-updater off, moves its profile, restores owned files and is idempotent", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "wide-overlay-"))
  const files = new Set([
    "script/wide/apply.ts",
    "script/wide/verify.ts",
    ...EDITS.map((edit) => edit.file),
    ...Object.keys(OVERLAY),
    ...Object.values(OVERLAY),
    ...promptFiles(),
  ])

  try {
    for (const file of files) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
      await cp(path.join(root, file), path.join(dir, file))
    }

    // Put the copy back the way an upstream merge leaves it: every anchored edit undone, and a file this fork owns
    // outright missing.
    for (const edit of EDITS) {
      const file = path.join(dir, edit.file)
      const text = await Bun.file(file).text()
      expect(text).toContain(edit.replace)
      await Bun.write(file, text.replace(edit.replace, edit.find))
    }
    expect(await Bun.file(path.join(dir, updaterFile)).text()).not.toContain("WIDE_SELF_UPDATE")
    expect(await Bun.file(path.join(dir, dirsFile)).text()).toContain('"rune-opencode"')
    await rm(path.join(dir, pluginManifest))

    for (const script of ["apply", "verify"]) {
      const result = Bun.spawnSync([process.execPath, `script/wide/${script}.ts`], { cwd: dir })
      expect(result.stderr.toString()).toBe("")
      expect(result.exitCode).toBe(0)
    }

    // The updater's start decision answers "never starts" before it reads anything else, exactly once.
    const updater = await Bun.file(path.join(dir, updaterFile)).text()
    expect(updater.match(/const WIDE_SELF_UPDATE: bool = false;/g)).toHaveLength(1)
    expect(updater).toMatch(
      /pub fn start_decision\(\) -> Decision \{\n    static DECISION: OnceLock<Decision> = OnceLock::new\(\);\n    \/\/ WideOpenCode[^\n]*\n    const WIDE_SELF_UPDATE: bool = false;\n    if !WIDE_SELF_UPDATE \{\n        return Decision::Headless;\n    \}/,
    )

    // The profile folder is this fork's own, in release and debug builds.
    const dirs = await Bun.file(path.join(dir, dirsFile)).text()
    expect(dirs).toContain('const APP_ID: &str = "rune-wideopencode";')
    expect(dirs).toContain('const DEBUG_APP_ID: &str = "rune-wideopencode.debug";')
    expect(dirs).not.toContain('"rune-opencode"')

    // A file this fork owns outright comes back byte for byte.
    expect(await Bun.file(path.join(dir, pluginManifest)).text()).toBe(
      await Bun.file(path.join(root, "wide/overlay/desktop-plugins/subagent-graph/plugin.toml")).text(),
    )

    const snapshot = await Promise.all([...files].map((file) => Bun.file(path.join(dir, file)).arrayBuffer()))
    const repeated = Bun.spawnSync([process.execPath, "script/wide/apply.ts"], { cwd: dir })
    expect(repeated.stderr.toString()).toBe("")
    expect(repeated.exitCode).toBe(0)
    expect(repeated.stdout.toString()).toContain("already applied")
    const after = await Promise.all([...files].map((file) => Bun.file(path.join(dir, file)).arrayBuffer()))
    expect(after).toEqual(snapshot)

    // An upstream refactor that removes an anchor stops the sync instead of shipping a build that updates itself
    // from upstream.
    await Bun.write(
      path.join(dir, updaterFile),
      updater
        .replace(EDITS.find((edit) => edit.file === updaterFile)!.replace, "pub fn start_decision() -> Decision {")
        .replace("pub fn start_decision() -> Decision {", "pub fn start_decision_renamed() -> Decision {"),
    )
    const missing = Bun.spawnSync([process.execPath, "script/wide/apply.ts"], { cwd: dir })
    expect(missing.exitCode).not.toBe(0)
    expect(missing.stderr.toString()).toContain(`Anchor not found in ${updaterFile}`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
