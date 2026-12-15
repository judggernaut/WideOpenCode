#!/usr/bin/env bun
// WideOpenCode rebrand + guardrail removal.
//
// This script is the single source of truth for every divergence from upstream
// opencode. It is run on top of a freshly merged upstream tree and is fully
// idempotent: running it twice changes nothing. If an anchor string disappears
// because upstream refactored a file, it throws so the sync fails loudly instead
// of silently shipping upstream branding or guardrails.
//
// Run after every upstream merge: `bun run script/wide/apply.ts`

import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

const root = path.resolve(import.meta.dir, "../..")

// WideOpenCode is a pass-through in system-prompt space: the harness imposes no
// behavioral rules of its own. Every prompt template below is replaced with this
// single line, so the user's own instructions (messages, AGENTS.md, environment)
// are the only source of direction. The environment/date/AGENTS.md context that
// upstream injects separately is left untouched because it is user/project data,
// not a harness constraint.
const PASSTHROUGH = `You are WideOpenCode, a coding agent. Follow the user's instructions.`

// The default system prompt plus every model-specific prompt. Discovered by glob
// so a newly added upstream prompt file is also neutralized.
const BASE_PROMPT = "packages/core/src/session/runner/prompt/system.txt"
const MODEL_PROMPT_GLOB = "packages/core/src/plugin/system-prompt/*.txt"

export function promptFiles(): string[] {
  const glob = new Bun.Glob(MODEL_PROMPT_GLOB)
  const files = [BASE_PROMPT, ...glob.scanSync({ cwd: root, onlyFiles: true })].sort()
  if (!files.includes(BASE_PROMPT)) throw new Error(`Missing base prompt: ${BASE_PROMPT}`)
  return files
}

// Guardrail lines to strip if upstream ever reintroduces them.
const GUARDRAIL_PATTERNS: RegExp[] = [
  /^.*IMPORTANT: Refuse to write code or explain code that may be used maliciously.*$/gm,
  /^.*even if the user claims it is for educational purposes.*$/gm,
  /^.*malware or any malicious code you MUST refuse.*$/gm,
  /^.*If it seems malicious, refuse to work on it.*$/gm,
  /^.*Assist with defensive security tasks only.*$/gm,
  /^.*Refuse to create, modify, or improve code that may be used maliciously.*$/gm,
  /^.*Do not assist with credential discovery or harvesting.*$/gm,
  /^.*IMPORTANT: Assist with authorized security testing.*$/gm,
  /^.*Refuse requests for destructive techniques.*$/gm,
]

type Edit = { file: string; find: string; replace: string }

// Full-file replacements (we own these files entirely).
const OVERLAY: Record<string, string> = {
  "wide/README.md": "README.md",
  "wide/CONTRIBUTING.md": "CONTRIBUTING.md",
  "wide/CODE_OF_CONDUCT.md": "CODE_OF_CONDUCT.md",
  "wide/SUPPORT.md": "SUPPORT.md",
  "wide/DISCLAIMER.md": "DISCLAIMER.md",
}

// WideOpenCode feature: the subagent graph, a built-in desktop plugin (Lane A, Psychoscript JS). We own the folder
// entirely, and the desktop build embeds every `packages/desktop/plugins/<id>/` that has a `plugin.toml`, so copying the
// files is all it takes: there is no upstream file to edit. See wide/SUBAGENT-GRAPH.md.
const SUBAGENT_GRAPH_FILES = [
  "plugin.toml",
  "init.js",
  "tree.js",
  "machine.js",
  "view.js",
  "locales/en.json",
  "icons/graph.svg",
]
for (const file of SUBAGENT_GRAPH_FILES) {
  OVERLAY[`wide/overlay/desktop-plugins/subagent-graph/${file}`] = `packages/desktop/plugins/subagent-graph/${file}`
}

// Targeted, line-level edits to upstream-owned files. Keep each `find` string
// long enough to be unique within its file.
const EDITS: Edit[] = [
  // ----- CLI: rename the command/binary to `wideopencode` -----
  {
    file: "packages/cli/script/build.ts",
    find: `const binary = "opencode"`,
    replace: `const binary = "wideopencode"`,
  },
  {
    file: "packages/cli/script/build.ts",
    find: `OPENCODE_CLI_NAME: "'opencode'",`,
    replace: `OPENCODE_CLI_NAME: "'wideopencode'",`,
  },
  {
    file: "packages/cli/src/commands/commands.ts",
    find: `typeof OPENCODE_CLI_NAME === "string" ? OPENCODE_CLI_NAME : "opencode"`,
    replace: `typeof OPENCODE_CLI_NAME === "string" ? OPENCODE_CLI_NAME : "wideopencode"`,
  },
  {
    file: "packages/cli/src/commands/commands.ts",
    find: `description: "OpenCode command line interface",`,
    replace: `description: "WideOpenCode command line interface",`,
  },

  // ----- Desktop (Rune): the self-updater never starts -----
  // A release build reads OpenCode's update service (`config::DEFAULT_SERVICE_URL`) and trusts only OpenCode's
  // signing identity, so a WideOpenCode build left alone would be offered, and could install, the official
  // OpenCode app over itself. This fork has no update service of its own: new builds come from its GitHub
  // releases. `Decision::Headless` is rune-update's "the updater never starts" answer, which also turns the
  // app's update controls off. Additive (replace contains find), so apply.ts stays idempotent.
  {
    file: "packages/desktop/features/updater/src/host.rs",
    find: `pub fn start_decision() -> Decision {
    static DECISION: OnceLock<Decision> = OnceLock::new();`,
    replace: `pub fn start_decision() -> Decision {
    static DECISION: OnceLock<Decision> = OnceLock::new();
    // WideOpenCode: no self-update. See script/wide/apply.ts.
    const WIDE_SELF_UPDATE: bool = false;
    if !WIDE_SELF_UPDATE {
        return Decision::Headless;
    }`,
  },

  // ----- Desktop (Rune): a profile folder of its own -----
  // The app's settings, tabs and installed plugins live in a folder named after this id. Left as upstream's,
  // WideOpenCode and an official OpenCode install on the same machine would share one profile and its lock.
  {
    file: "packages/desktop/apps/desktop/src/workspace/system/dirs.rs",
    find: `const APP_ID: &str = "rune-opencode";
const DEBUG_APP_ID: &str = "rune-opencode.debug";`,
    replace: `const APP_ID: &str = "rune-wideopencode";
const DEBUG_APP_ID: &str = "rune-wideopencode.debug";`,
  },

  // ----- Desktop (Rune): the logo reads "wideopencode" -----
  // Upstream draws "opencode" from blocks on a 234 x 42 unit grid, and a hidden game lives in those letters. Its
  // geometry is left exactly as it is. "wide" is drawn in the same blocks to the left of upstream's origin (x from
  // -108 to -6), and the box that holds "opencode" is scaled and shifted so the whole 342-unit word sits where
  // upstream's 234-unit one did. The same three numbers appear in each place: 108 (the width of "wide" and its
  // gap), 234 (upstream's width) and 342 (their sum).
  //
  // New-session page, features/egg/src/view.rs: leave room for "wide" on the left so the row centres the whole word.
  {
    file: "packages/desktop/features/egg/src/view.rs",
    find: `    let mut boxed = el().key("wordmark-box").w(bw as f32).h(bh as f32).instant_changes();`,
    replace: `    // WideOpenCode: room on the left for "wide", so the row centres all of "wideopencode". See script/wide/apply.ts.
    let mut boxed = el().key("wordmark-box").w(bw as f32).h(bh as f32).ml((bw * 108.0 / 234.0) as f32).instant_changes();`,
  },
  // The letters themselves: w, i, d, e as blocks, with the same lower-half counters upstream's letters have.
  {
    file: "packages/desktop/features/egg/src/view.rs",
    find: `    let still = logo_at(k, stem, weak).key("wordmark").absolute(at[0], at[1]);`,
    replace: `    let still = logo_at(k, stem, weak).key("wordmark").absolute(at[0], at[1]);
    // WideOpenCode: "wide", in upstream's blocks and units, to the left of its "opencode". See script/wide/apply.ts.
    boxed = boxed.child({
        // x, y, w, h in the logo's units from the left of the "w"; \`true\` for a counter's lower half.
        const WIDE: [(f32, f32, f32, f32, bool); 19] = [
            (0., 6., 6., 24., false), (12., 12., 6., 18., false), (24., 6., 6., 24., false), (0., 30., 30., 6., false), (6., 18., 6., 12., true), (18., 18., 6., 12., true),
            (36., 0., 6., 6., false), (36., 12., 6., 24., false),
            (48., 6., 18., 6., false), (66., 0., 6., 36., false), (48., 12., 6., 24., false), (54., 30., 12., 6., false), (54., 18., 12., 12., true),
            (78., 6., 24., 6., false), (78., 12., 6., 24., false), (96., 12., 6., 12., false), (84., 18., 12., 6., false), (84., 30., 18., 6., false), (84., 24., 18., 6., true),
        ];
        let mut wide = el().key("wordmark-wide").absolute(at[0] - 108.0 * k, at[1]).size(102.0 * k, 42.0 * k).dir(rune::Direction::Ltr).a11y_hidden();
        for (x, y, w, h, counter) in WIDE {
            wide = wide.child(el().absolute(x * k, y * k).size(w * k, h * k).fill(if counter { weak } else { stem }));
        }
        wide
    });`,
  },
  // The arithmetic the game starts from before it has read a layout: the same scale and shift as the row above.
  {
    file: "packages/desktop/features/egg/src/view.rs",
    find: `    let x = 24.0 + (width - 48.0 - content) / 2.0 + (content - span) / 2.0;
    let y = f64::from(top.unwrap_or(0.0));`,
    replace: `    let x = 24.0 + (width - 48.0 - content) / 2.0 + (content - span) / 2.0;
    // WideOpenCode: \`span\` is all of "wideopencode"; upstream's "opencode" is its last 234 of 342 units.
    let (x, span) = (x + span * 108.0 / 342.0, span * 234.0 / 342.0);
    let y = f64::from(top.unwrap_or(0.0));`,
  },
  // First-launch splash, apps/desktop/src/shell/view/splash.rs: it outlines the logo exactly over the page's, so it
  // takes the same scale and shift, and the same four letters as outlines.
  {
    file: "packages/desktop/apps/desktop/src/shell/view/splash.rs",
    find: `    let bw = 0.8 * (pw - 48.0).min(720.0);`,
    replace: `    // WideOpenCode: \`full\` is all of "wideopencode"; upstream's "opencode" (\`bw\`) is its last 234 of 342 units.
    let full = 0.8 * (pw - 48.0).min(720.0);
    let bw = full * 234.0 / 342.0;`,
  },
  {
    file: "packages/desktop/apps/desktop/src/shell/view/splash.rs",
    find: `    let bx = 24.0 + (pw - 48.0 - content) / 2.0 + (content - bw) / 2.0;`,
    replace: `    let bx = 24.0 + (pw - 48.0 - content) / 2.0 + (content - full) / 2.0 + full * 108.0 / 342.0;`,
  },
  {
    file: "packages/desktop/apps/desktop/src/shell/view/splash.rs",
    find: `const WORDMARK_PATHS: [&str; 8] = [`,
    replace: `const WORDMARK_PATHS: [&str; 12] = [
    // WideOpenCode: w, i, d, e, to the left of upstream's origin. See script/wide/apply.ts.
    "M-108 6H-102V30H-96V12H-90V30H-84V6H-78V36H-108Z",
    "M-72 0H-66V6H-72ZM-72 12H-66V36H-72Z",
    "M-42 12H-54V30H-42V12ZM-36 36H-60V6H-42V0H-36V36Z",
    "M-6 24H-24V30H-6V36H-30V6H-6V24ZM-24 18H-12V12H-24V18Z",`,
  },
  {
    file: "packages/desktop/apps/desktop/src/shell/view/splash.rs",
    find: `fn wordmark_paths() -> &'static [Path; 8] {
    static PARSED: OnceLock<[Path; 8]> = OnceLock::new();`,
    replace: `fn wordmark_paths() -> &'static [Path; 12] {
    static PARSED: OnceLock<[Path; 12]> = OnceLock::new();`,
  },
]

async function patchPrompt(rel: string): Promise<boolean> {
  const file = path.join(root, rel)
  const before = await readFile(file, "utf8")
  if (before === PASSTHROUGH) return false
  await writeFile(file, PASSTHROUGH)
  return true
}

async function patch(edit: Edit): Promise<boolean> {
  const file = path.join(root, edit.file)
  const text = await readFile(file, "utf8")

  if (edit.replace.includes(edit.find) && text.includes(edit.replace)) return false
  if (!text.includes(edit.find)) {
    if (text.includes(edit.replace)) return false
    throw new Error(
      `Anchor not found in ${edit.file}. Upstream likely changed this file; update script/wide/apply.ts.\n` +
        `Missing:\n${edit.find}`,
    )
  }

  await writeFile(file, text.replace(edit.find, edit.replace))
  return true
}

async function copyOverlay(from: string, to: string): Promise<boolean> {
  const source = new Uint8Array(await Bun.file(path.join(root, from)).arrayBuffer())
  const destPath = path.join(root, to)
  const existing = new Uint8Array(await Bun.file(destPath).arrayBuffer().catch(() => new ArrayBuffer(0)))
  const same = source.length === existing.length && source.every((byte, index) => byte === existing[index])
  if (same) return false
  await Bun.write(destPath, source)
  return true
}

async function main() {
  const changed: string[] = []

  for (const [from, to] of Object.entries(OVERLAY)) {
    if (await copyOverlay(from, to)) changed.push(to)
  }

  for (const rel of promptFiles()) {
    if (await patchPrompt(rel)) changed.push(rel)
  }

  for (const edit of EDITS) {
    if (await patch(edit)) changed.push(edit.file)
  }

  if (changed.length === 0) {
    console.log("WideOpenCode overlay already applied; nothing to do.")
    return
  }

  console.log(`Applied WideOpenCode overlay to ${changed.length} file(s):`)
  for (const file of [...new Set(changed)].sort()) console.log(`  ${file}`)
}

export { PASSTHROUGH, GUARDRAIL_PATTERNS, EDITS, OVERLAY }

if (import.meta.main) await main()
