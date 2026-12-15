import { lazy, Suspense } from "solid-js"
import { Command, Style, type Plugin } from "@opencode/plugin/gui"
import { BuiltinPanel } from "@opencode/plugin/gui/builtin"
import type Subagents from "./index"
import type { SubagentGraphStatus } from "./graph"
import type { SubagentsPanelLabels } from "./panel"
import graphStyles from "./graph.css?inline"

const setup: Plugin.Setup<typeof Subagents> = (ctx) => {
  ctx.add(Style, graphStyles)

  const SubagentsPanel = lazy(() => import("./panel"))

  const status = (): Record<SubagentGraphStatus, string> => ({
    running: ctx.t("status.running"),
    succeeded: ctx.t("status.succeeded"),
    failed: ctx.t("status.failed"),
    interrupted: ctx.t("status.interrupted"),
    idle: ctx.t("status.idle"),
  })

  const labels = (): SubagentsPanelLabels => ({
    title: ctx.t("panel.title"),
    status: status(),
    tokensUnit: ctx.t("tokens.unit"),
    empty: ctx.t("empty"),
    nodes: (count) => ctx.plural("summary.nodes", count),
    running: (count) => ctx.plural("summary.running", count),
  })

  ctx.add(
    Command,
    (): Command => ({
      id: "graph",
      title: ctx.t("command.title"),
      description: ctx.t("command.description"),
      group: ctx.t("command.category.session"),
      section: "session",
      slash: { name: "subagents" },
      enabled: !!ctx.sessions.current(),
      run: () => {
        const session = ctx.sessions.current()

        if (session) ctx.layout.toggle(`${ctx.id}:main`, session)
      },
    }),
  )

  // One pinned tab, always listed, so the graph is reachable whether or not the session has subagents.
  ctx.add(BuiltinPanel, {
    id: "main",
    region: "side",
    list: () => [{ id: "main", title: ctx.t("tab.title"), pinned: true }],
    render: (props) => (
      <Suspense>
        <SubagentsPanel session={props.session} labels={labels()} />
      </Suspense>
    ),
  })
}

export default setup
