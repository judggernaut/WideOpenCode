import { expect, test } from "bun:test"
import { releasePlan } from "./release"

test.each([
  { version: "2.1.3", tags: ["v2.0.30-wide"], release: true },
  { version: "2.1.3", tags: ["v2.1.3-wide"], release: false },
  { version: "2.1.3", tags: ["v1.19.4", "v2.1.3"], release: true },
  { version: "2.1.4", tags: ["v2.1.3-wide"], release: true },
])("release decision for $version with $tags", ({ version, tags, release }) => {
  expect(releasePlan(version, tags)).toEqual({ version, tag: `v${version}-wide`, release })
})

test("manual tags use the same duplicate check", () => {
  expect(releasePlan("2.1.3", [], "v2.1.3-wide.1").release).toBe(true)
  expect(releasePlan("2.1.3", ["v2.1.3-wide.1"], "v2.1.3-wide.1").release).toBe(false)
})

test("a forced plan builds a version that is already published", () => {
  expect(releasePlan("2.1.3", ["v2.1.3-wide"], undefined, true)).toEqual({
    version: "2.1.3",
    tag: "v2.1.3-wide",
    release: true,
  })
  expect(() => releasePlan("2.1", [], undefined, true)).toThrow("Expected a stable 2.x version")
})

test.each(["1.19.4", "2.1", "2.01.3", "2.1.3-beta", "2.1.3\nrelease=true", "", null, 2, {}])(
  "rejects invalid stable version %j",
  (version) => {
    expect(() => releasePlan(version, [])).toThrow("Expected a stable 2.x version")
  },
)

test.each(["v2.1.3-wide\nrelease=true", "../v2.1.3", 'v2.1.3";echo test', "-wide"])(
  "rejects invalid tag %j",
  (tag) => {
    expect(() => releasePlan("2.1.3", [], tag)).toThrow("Invalid release tag")
  },
)

test("automatically checks main pushes and successful syncs", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL("../../.github/workflows/wide-release.yml", import.meta.url)).text(),
  )
  expect(workflow.on.push.branches).toEqual(["main"])
  expect(workflow.on.workflow_run).toEqual({
    workflows: ["wide-sync"],
    branches: ["main"],
    types: ["completed"],
  })
  expect(workflow.concurrency).toEqual({ group: "wide-release", "cancel-in-progress": false })
})

test("the release publishes on the CLI build alone and never on a dry run", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL("../../.github/workflows/wide-release.yml", import.meta.url)).text(),
  )
  const release = workflow.jobs.release
  expect(release.needs).toEqual(["plan", "cli", "desktop"])
  // A failed or skipped desktop build must not stop the CLI release: the job runs unless cancelled, and its only
  // build requirement is the CLI.
  expect(release.if).toContain("!cancelled()")
  expect(release.if).toContain("needs.cli.result == 'success'")
  expect(release.if).not.toContain("needs.desktop")
  expect(release.if).toContain("inputs.dry_run != true")
})

test("the CLI embeds the web app a job before it builds", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL("../../.github/workflows/wide-release.yml", import.meta.url)).text(),
  )
  // The CLI build throws without the Rune web bundle: it must come from the `web` job, never be skipped.
  expect(workflow.jobs.cli.needs).toEqual(["plan", "web"])
  const web = JSON.stringify(workflow.jobs.web.steps)
  expect(web).toContain("script/wide/verify.ts")
  expect(web).toContain("wasm32-unknown-unknown")
  expect(web).toContain("scripts/web.ps1 -NoServe")
  const cli = workflow.jobs.cli.steps
  const build = cli.find((step: { name?: string }) => step.name === "Build CLI (all targets)")
  expect(build.env.OPENCODE_WEB_DIR).toBe("${{ runner.temp }}/web")
  expect(JSON.stringify(cli)).not.toContain("skip-web-ui")
})

test("the desktop build is the Rune app under this fork's identity, with this fork's CLI", async () => {
  const workflow = Bun.YAML.parse(
    await Bun.file(new URL("../../.github/workflows/wide-release.yml", import.meta.url)).text(),
  )
  const desktop = workflow.jobs.desktop
  expect(desktop.env).toMatchObject({
    OPENCODE_RUNE_APP_NAME: "WideOpenCode",
    OPENCODE_RUNE_EXECUTABLE: "WideOpenCode",
    OPENCODE_RUNE_BUNDLE_ID: "ai.wideopencode.desktop",
    // The shim that lets an Electron install update itself into the Rune app: never for this fork's ad-hoc builds.
    OPENCODE_RUNE_SQUIRREL_BRIDGE: "0",
  })
  const text = JSON.stringify(desktop.steps)
  expect(text).toContain("script/wide/verify.ts")
  expect(text).toContain("apps/desktop/scripts/build-app.sh")
  // Without OPENCODE_RUNE_CLI_BIN the build script bundles upstream's CLI from npm.
  expect(text).toContain("OPENCODE_RUNE_CLI_BIN")
  expect(text).not.toContain("electron-builder")
})
