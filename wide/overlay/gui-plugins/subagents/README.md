# Subagent graph

A built-in GUI plugin that shows the current session and the subagents it spawned as a live top-down node graph, with
each node's run status, token totals, and cost. It is a troubleshooting view: it renders even when a session has no
subagents (the session itself is the one node), so you can always see what a run is doing and spending.

## How to run it

In the desktop app, open any session, then either:

- Click the **Subagents** tab in the session's side panel (it is pinned, so it is always listed), or
- Run the **Show subagent graph** command from the command palette, or type **`/subagents`** in the composer.

The tab toggles the side panel. The graph updates live: subagents appear as they are spawned, turn green/red/amber as
they finish (done / failed / stopped), and the running ones tick their elapsed time. Each card shows the agent, its
title, model, elapsed time, token total (hover for the input/output/reasoning/cache breakdown), and cost. The header
sums nodes, running count, tokens, and cost across the whole tree.

## How it is built

- `graph.tsx` / `graph.css` — the presentational graph (status colors, CSS connector tree, token/cost formatting).
  Purely presentational; it takes a flat list of nodes and the display labels.
- `panel.tsx` — maps live session data to nodes. It reads `session.server.data.session` (`list`, `get`, `root`,
  `status`) reactively and derives each node's status from `status()` plus `SessionInfo.outcome`.
- `renderer.tsx` — the window setup: registers the `/subagents` command and the pinned side-panel tab, and contributes
  the stylesheet with `ctx.add(Style, …)`. All copy goes through `ctx.t` / `ctx.plural` (`i18n/en.ts`).
- `index.ts` — the plugin definition (`Plugin.define`).

It is registered in `packages/gui-plugins/src/renderer.ts` and `main.ts` like every other built-in.

## Preview it without the app

The presentational graph has a components-lab story:

```bash
cd packages/stories && bun run dev
```

Open <http://localhost:6006> → **OpenCode / Session / Subagent graph**. The fixtures mirror a `/full-review` fan-out, a
nested tree, a solo session (no subagents), and the empty state.

## WideOpenCode overlay

This plugin is part of the WideOpenCode overlay: its files are owned via `OVERLAY` and its two-line registration in
`renderer.ts` / `main.ts` (and the `builtins` code blocks in `packages/gui-plugins/README.md`) are re-asserted by
`EDITS` in `script/wide/apply.ts`. So a 6-hour upstream sync restores it and `wide-release` builds it into the
installers. Verify with `bun run script/wide/verify.ts`.
