import { createMemo } from "solid-js"
import type { MountedSession } from "@opencode/plugin/gui"
import {
  formatCost,
  formatTokens,
  nodeTokens,
  SubagentGraph,
  type SubagentGraphLabels,
  type SubagentGraphNode,
  type SubagentGraphStatus,
} from "./graph"

export interface SubagentsPanelLabels extends Omit<SubagentGraphLabels, "summary"> {
  title: string
  nodes: (count: number) => string
  running: (count: number) => string
}

export default function SubagentsPanel(props: { session: MountedSession; labels: SubagentsPanelLabels }) {
  // Reactive: reads the server's session store, so the graph follows subagents spawning, finishing, and spending.
  const nodes = createMemo<SubagentGraphNode[]>(() => {
    const data = props.session.server.data
    const root = data.session.root(props.session.id)
    const infos = data.session.list().filter((info) => data.session.root(info.id) === root)
    const resolved = infos.length > 0 ? infos : data.session.get(root) ? [data.session.get(root)!] : []

    return resolved.map((info) => {
      const status = statusFor(data.session.status(info.id), info.outcome)

      return {
        id: info.id,
        parentID: info.parentID,
        agent: info.agent ?? "session",
        title: info.title,
        status,
        startedAt: info.time.created,
        endedAt: status === "running" ? undefined : (info.time.idle ?? info.time.updated),
        tokens: info.tokens,
        cost: info.cost,
      }
    })
  })

  const summary = createMemo(() => {
    const list = nodes()
    const running = list.filter((node) => node.status === "running").length
    const tokens = list.reduce((sum, node) => sum + nodeTokens(node), 0)
    const cost = list.reduce((sum, node) => sum + (node.cost ?? 0), 0)
    const parts = [props.labels.nodes(list.length)]

    if (running > 0) parts.push(props.labels.running(running))

    if (tokens > 0) parts.push(`${formatTokens(tokens)} ${props.labels.tokensUnit}`)

    if (cost > 0) parts.push(formatCost(cost))

    return parts.join(" · ")
  })

  return (
    <div class="flex h-full min-h-0 flex-col overflow-auto bg-v2-background-bg-base" data-slot="session-subagents-panel">
      <SubagentGraph
        nodes={nodes()}
        title={props.labels.title}
        labels={{
          status: props.labels.status,
          tokensUnit: props.labels.tokensUnit,
          empty: props.labels.empty,
          summary: summary(),
        }}
      />
    </div>
  )
}

function statusFor(active: string, outcome: string | undefined): SubagentGraphStatus {
  if (active === "running") return "running"

  if (outcome === "succeeded" || outcome === "failed" || outcome === "interrupted") return outcome

  return "idle"
}
