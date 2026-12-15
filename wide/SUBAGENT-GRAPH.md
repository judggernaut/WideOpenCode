# Subagent graph

A built-in desktop plugin that draws the current session and the subagents it spawned as a live graph, with each
session's status, run time, tokens and cost, and the family's totals in the header. It also shows a session that has no
subagents (one card), so it works as a "what is this run doing and spending" view at any time.

It is a Lane A plugin of the Rune desktop (`packages/desktop/plugins/subagent-graph/`): plain CommonJS, no Rust.

## Use it

In the desktop app, open a session, then do one of:

- Command palette (`Cmd+K` / `Ctrl+K`) and run **Toggle subagent graph**.
- Type `/subagents` in the composer.
- Press **+** in the side panel's tab strip and pick **Subagents**.

What you see:

- **One card per session.** A status dot and word (Running, Waiting, Done, Failed, Interrupted, Idle), the agent, the
  session's title, its model, and how long the run has taken. Running cards count up once a second.
- **Tokens and cost.** `12k tok` is the session's running total from the server; hover it for input, output, reasoning
  and cache counts. `12k ctx` means the server's record was not available (offline, or a fixture), so the figure is the
  size of the last step instead. Each card's cost is that session's own; the header adds the family up.
- **The card of the session you are looking at is highlighted.** Press any other card to open that session.
- **Two layouts.** The graph is drawn across (parent above a row of its subagents) while that fits the panel, and as an
  indented outline when it does not, so a wide fan-out is never cut off.

## Run it from a checkout

The plugin is embedded in every desktop build, and a debug build loads it straight from the repository:

```sh
cd packages/desktop
scripts/dev-fast.sh
```

To look at it without a server, use the bundled fixture (its first session has a subagent):

```sh
cd packages/desktop
scripts/dev-fast.sh --fixture apps/desktop/assets/fixture.json --session ses_fx0001aaaaaaaaaaaaaaaaaa
```

`opencode-desktop --plugin-index` lists every plugin and what it contributed.

## How it is built

| File | Role |
| --- | --- |
| `plugin.toml` | Manifest (contract 1.15). |
| `init.js` | Wiring: the command, the panel, the family cache, the clock. |
| `tree.js` | Pure logic: a session's family as a tree, each node's status, tokens, cost and totals. |
| `machine.js` | The clock's state machine: it ticks only while the panel is visible and something runs. |
| `view.js` | The drawing: cards and connectors, across or down. |
| `locales/en.json` | The plugin's own strings. The status words come from the app's catalog. |
| `icons/graph.svg` | The tab icon. |

Data comes from two places. The app's own sessions (`Sessions.Get`, one read per card) give the tree, live status and
cost. The server's record of each session (`GET /api/session/:id`) gives the running token totals and the outcome of the
last run; it is read again only when a session's cost or activity changes.

A render never reads the wall clock: the clock's tick stores the time and fires the plugin's signal, so the same frame
always builds the same cards.

## Check a change

```sh
cd packages/desktop
bunx tsc --noEmit --checkJs -p plugins/tsconfig.json   # look for lines under plugins/subagent-graph/
scripts/guardrails.sh
```

Restart the app after editing `view.js`, `tree.js` or `machine.js`.

## WideOpenCode overlay

The canonical copy lives in `wide/overlay/desktop-plugins/subagent-graph/`, and `script/wide/apply.ts` copies it into
`packages/desktop/plugins/subagent-graph/` (`OVERLAY`). Edit the canonical copy, then run:

```sh
bun run script/wide/apply.ts
bun run script/wide/verify.ts
```

The desktop build embeds every plugin folder that has a `plugin.toml`, so no upstream file is edited and an upstream
sync cannot drop the plugin.
