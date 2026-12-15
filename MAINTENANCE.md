# Maintaining WideOpenCode

WideOpenCode is a fork of [anomalyco/opencode](https://github.com/anomalyco/opencode). We want two
things at once:

1. **A real fork** we can build and change.
2. **Automatic, low-conflict sync** with upstream so we never fall behind (the reason
   [evil-opencode](https://github.com/winmin/evil-opencode) went stale).

## The model: overlay, not hand-merges

All divergence from upstream lives in **one script**: [`script/wide/apply.ts`](./script/wide/apply.ts).
It is idempotent and is re-run after every upstream merge. Nothing is hand-merged.

```
upstream/dev ──merge(-X theirs)──▶ main ──apply.ts──▶ WideOpenCode
                                          │
                                          ├─ script/wide/apply.ts   (writes all changes)
                                          └─ script/wide/verify.ts  (fails closed)
```

`apply.ts` contains three kinds of change:

- **System-prompt pass-through** — replaces the default prompt and every model-specific prompt under
  `packages/core/src/plugin/system-prompt/*.txt` with a single neutral line, so the harness imposes
  no behavioral rules of its own. The environment, date and AGENTS.md context that upstream injects
  separately is left alone because it is user/project data, not a harness constraint. The list of
  prompt files is discovered by glob, so a newly added upstream prompt is neutralized automatically.
- **Overlay files** — whole-file replacements we own, e.g. `wide/README.md` → `README.md`.
- **Anchored edits** — targeted `find`/`replace` pairs for upstream-owned files (the CLI binary name,
  the desktop's self-updater and its profile folder).

If upstream refactors a file so an anchor disappears, `apply.ts` **throws** and the sync workflow
fails. You then update the anchor. The build never silently ships upstream branding or guardrails.

### What is intentionally *not* touched

The pass-through covers the agent's persona and behavioral rules. A few remaining constraints are
feature-scoped rather than persona-level, so they are left in place on purpose:

- **Tool descriptions** (e.g. "do not poll for completion") describe how to use a tool correctly.
- **Plan mode** reminders, which only apply while the user has selected Plan mode.
- **Subagent prompts** (the read-only Explore agent, the title/summary generators), which define what
  those helpers do.
- **Permissions** (the `ask`/`deny` policy in `packages/core/src/plugin/agent.ts`), which the user can
  already bypass at runtime with `--auto`/`--yolo`.

If you want any of these removed too, add an edit to `apply.ts` and document it here.

## Automatic sync

[`.github/workflows/wide-sync.yml`](./.github/workflows/wide-sync.yml) runs every 6 hours (and on
demand). It:

1. Fetches `anomalyco/opencode` `dev`.
2. Merges it into `main`, preferring upstream on any conflict (`-X theirs`).
3. Runs `bun run script/wide/apply.ts` to reassert the overlay.
4. Runs `bun run script/wide/verify.ts` — fails closed if anything is missing.
5. Commits and pushes `main`.

Because step 3 re-derives every WideOpenCode change from scratch, a merge conflict on an
overlay-owned file is harmless: whatever the merge produces, `apply.ts` overwrites it.

## Why upstream prompt changes can never come back

This is the question that matters most for the pass-through, so here is the chain of guarantees.

1. **The merge cannot keep upstream's prompt.** The sync merges with `-X theirs`, so any conflict on a
   prompt file resolves to upstream's version. That is intentional: we do not try to win the merge.
2. **`apply.ts` overwrites every prompt file afterwards.** It replaces the default prompt and every
   file matched by the glob `packages/core/src/plugin/system-prompt/*.txt` with the single
   pass-through line. Upstream's content, whether merged or not, is discarded.
3. **The glob covers new files.** If upstream adds a new model prompt, the glob finds it and
   neutralizes it without any change to our script.
4. **`verify.ts` fails closed.** It re-reads the whole prompt directories and fails if any `.txt` file
   is not exactly the pass-through line, or if any guardrail pattern appears in any file. A release
   cannot ship if this fails.
5. **The release workflow re-runs `verify.ts` before building**, so even a hand-edited `main` cannot
   publish a build with upstream prompts restored.

So an upstream change to these files can land in the merge, but it is overwritten by `apply.ts` and,
if that ever failed, the sync and the release both stop instead of shipping it.

The one case this does not cover: a brand-new mechanism that injects behavioral text somewhere other
than these prompt files (for example a new plugin that appends to `event.system`). Nothing can catch
that automatically. If upstream adds one, add an edit to `apply.ts` and a check to `verify.ts`. The
`Transparency` section of the README is the list to keep in sync with reality.

## Doing it locally

```sh
git remote add upstream https://github.com/anomalyco/opencode.git   # once
git fetch upstream dev
git merge -X theirs upstream/dev
bun run script/wide/apply.ts
bun run script/wide/verify.ts
git add -A && git commit -m "chore: sync upstream"
```

## Adding a new customization

1. Add a `find`/`replace` pair (or an overlay file) to `script/wide/apply.ts`.
2. Run `bun run script/wide/apply.ts` and `bun run script/wide/verify.ts`.
3. Commit. The sync workflow will keep it applied forever.

Prefer anchors that are short, unique, and unlikely to change. For whole files you fully own, use the
`OVERLAY` map instead of edits.

An edit checks for its upstream anchor before checking whether the replacement already exists
elsewhere in the file.

Do not edit a file upstream has deleted. A merge keeps a file this fork changed even after upstream
removes it, so the edit goes on "applying" to a file nothing builds and `verify.ts` passes against
it. This is how 36 Electron-desktop edits outlived the Electron desktop. When upstream removes a
file an edit targets, remove the edit and the file.

Sync runs `script/wide/apply.test.ts` against a temporary copy of the merged tree. It undoes every
anchored edit and deletes an owned file, runs the overlay and the verification, and checks that
everything is back, that a second apply changes nothing, and that a missing anchor stops the sync.

## Releases

[`.github/workflows/wide-release.yml`](./.github/workflows/wide-release.yml) builds all CLI targets
and the desktop app when `main` contains an unpublished stable 2.x version in the root
`package.json`. It checks after pushes to `main` and successful `wide-sync` runs, including syncs
that have no new commits. A successful sync therefore retries a version whose earlier build failed.

The release tag is `v<version>-wide`. Release runs are serialized, and every build job and the
release tag use the same captured commit.

**The CLI is the release.** It is published as soon as the CLI build succeeds. Desktop builds are
attached when they succeed, and a failed desktop build does not block publication; the run then
carries a warning. To add the missing desktop assets afterwards, run the workflow with `rebuild`:
it builds again and adds or replaces the assets of the existing release.

**The CLI needs the web app.** The CLI serves the Rune app in a browser (`wideopencode web`) and
embeds that bundle when it is compiled; the build throws without it. The `web` job builds it first
(Rust for `wasm32-unknown-unknown`, `wasm-bindgen-cli` at the version `packages/desktop/Cargo.lock`
names, then `packages/desktop/scripts/web.ps1`), the way upstream's `release.yml` does, and the
`cli` job reads it through `OPENCODE_WEB_DIR`. A failed `web` job therefore stops the release. Do
not work around one with `--skip-web-ui`: that ships a CLI with no web UI.

This follows the version on our synced development branch, not upstream's GitHub Releases listing
or its separate 1.x stream. It does not promise that the captured commit is the upstream release tag.
The Bun version comes from the captured commit's `packageManager` field.

```sh
gh workflow run wide-release.yml --ref main                      # build the current version if unpublished
gh workflow run wide-release.yml --ref main -f rebuild=true      # rebuild and replace an existing release's assets
gh workflow run wide-release.yml --ref my-branch -f dry_run=true # build that branch, publish nothing
```

A dry run is how a change to this pipeline is rehearsed before it merges: it checks out the branch it
was started on instead of `main`, runs every build, and skips the release job. The optional
`version`, `tag` and `prerelease` inputs remain available for manual releases.

Publishing uses `WIDE_SYNC_TOKEN`, the same credential as upstream sync, with Contents and
Workflows write access. GitHub's built-in `GITHUB_TOKEN` cannot create a release targeting a commit
whose workflow files differ from the current default branch.

### The desktop app

Upstream replaced its Electron desktop with a Rust app built on Rune (`packages/desktop`) on
2026-12-13. `v2.5.1-wide` is the last Electron build of this fork. From the next version on, the
desktop job builds the Rune app with upstream's own script,
`packages/desktop/apps/desktop/scripts/build-app.sh`, which takes the identity from the environment.
The job sets:

| Variable | Value | Effect |
| --- | --- | --- |
| `OPENCODE_RUNE_APP_NAME`, `OPENCODE_RUNE_EXECUTABLE` | `WideOpenCode` | The bundle is `WideOpenCode.app`. |
| `OPENCODE_RUNE_BUNDLE_ID` | `ai.wideopencode.desktop` | A product identity distinct from OpenCode's. |
| `OPENCODE_RUNE_ICON` | `wide/icons/prod/icon.icns` | This fork's icon, and none of upstream's. |
| `OPENCODE_RUNE_CLI_BIN` | the CLI this run built | The app's bundled server is this fork's CLI. Without it the script downloads upstream's from npm. |
| `OPENCODE_RUNE_SQUIRREL_BRIDGE` | `0` | No Electron-to-Rune self-update shim. |
| `OPENCODE_RUNE_BUILD_CHANNEL` | `stable` | Upstream's production configuration. |
| `OPENCODE_RUNE_PROFILE` | `release-thin` | Upstream's faster release profile, which fits a hosted runner. |

Because the identity comes from the environment, `apply.ts` makes only three changes to the app:

- **The self-updater never starts** (`features/updater/src/host.rs`). A release build reads OpenCode's
  update service and trusts only OpenCode's signing identity, so a WideOpenCode build left alone
  would be offered, and could install, the official OpenCode app over itself. This fork has no update
  service that speaks that protocol, so there is no in-app update: users download new builds from the
  releases page.
- **Its own profile folder** (`apps/desktop/src/workspace/system/dirs.rs`): `rune-wideopencode`
  instead of `rune-opencode`, so it does not share settings, tabs, installed plugins or the profile
  lock with an official OpenCode install on the same machine.
- **The logo reads "wideopencode"** (`features/egg/src/view.rs`, `apps/desktop/src/shell/view/splash.rs`).
  Upstream draws "opencode" from blocks on a 234 x 42 unit grid, and a hidden game lives in those
  letters, so its geometry is left alone. "wide" is drawn in the same blocks to the left of upstream's
  origin, and the box holding "opencode" is scaled and shifted so the whole 342-unit word sits where
  upstream's sat. Three numbers carry it: 108 (the width of "wide" and its gap), 234 and 342. The
  new-session page draws filled blocks; the first-launch splash traces the same letters as outlines.
  While the hidden game is being played, only upstream's eight letters take part.

These are seven anchors in two files upstream changes often. When one of them stops matching, the
sync stops until the anchor in `apply.ts` is brought up to date; look at what upstream did to the
file and carry the same three numbers across.

The job then checks the bundle's name, id and version, that there is no Squirrel shim, that the
signature verifies, that the bundled CLI is this fork's, and runs upstream's headless smoke test.

What this does not do yet:

- **Windows and Linux desktop builds.** Upstream's packaging for them hard-codes OpenCode's package
  names and installer ids (`package-linux.sh`, `apps/installer/scripts/package.ps1`), so a build made
  as-is would install as, and replace, the official app. They need their own rebrand before they can
  ship. The CLI is still released for all six targets.
- **Text inside the app.** Menus and dialogs that say "OpenCode" still do, and so does the 160 pt
  wordmark on the screen for connecting to a server. The bundle name, the Dock, the menu bar's app
  menu title, the icon, and the logo on the new-session page and splash are WideOpenCode.
- **Signing.** Builds are ad-hoc signed, so users run `xattr -cr /Applications/WideOpenCode.app`
  once. The Developer ID signing this fork had wired into electron-builder went with Electron;
  upstream signs the Rune app in a separate job with its own cloud credentials, which a fork cannot
  reuse.
- **Moving Electron installs over.** `v2.5.1-wide` reads `latest-mac.yml` from the latest release to
  update itself. Rune releases do not publish one, so an Electron install stops finding updates and
  stays on 2.5.1 until the Rune build is installed by hand. Its settings are not migrated.
- **Sidecar engines.** The in-app browser and the Office preview download their engines on first use
  from upstream's update service, verified against upstream's signature. That works unchanged in a
  WideOpenCode build and is not rehosted here.

## Known differences from upstream (and why)

| Area | Choice | Reason |
| --- | --- | --- |
| CLI command | `wideopencode` (compiled binary + help text) | Requested; users see a distinct command. |
| Desktop product name | `WideOpenCode` | Requested; the bundle, Dock, app menu and the in-app logo. Other text inside the app still says OpenCode. |
| Desktop app id | `ai.wideopencode.desktop` | Distinct product identity. |
| Desktop profile folder | `rune-wideopencode` | Not shared with an official OpenCode install, so existing upstream settings are not reused. |
| Desktop platforms | macOS only | Windows and Linux packaging hard-codes OpenCode's package identity. See "The desktop app". |
| Desktop code signing | Ad-hoc | A fork has no Apple signing credentials. Users must clear quarantine on macOS. |
| Desktop updates | None in the app; download from this repo's releases | The app's updater only speaks to OpenCode's update service, which would update users back to stock OpenCode. |
| Internal names kept as `opencode` | e.g. protocol scheme `opencode://`, `~/.opencode` CLI dir, bundled `opencode-cli` resource, storage keys | Changing these risks breaking auth, updates, and migrations for no user-visible benefit. Revisit deliberately if you want a fully independent identity. |
| npm/Homebrew/AUR/WinGet/Nix publishing | Not used | We distribute standalone binaries and the desktop app via GitHub releases only. |
