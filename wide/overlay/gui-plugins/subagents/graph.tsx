import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
// oxlint-disable-next-line no-restricted-imports -- per-second elapsed ticker for running nodes; the plugin SDK has no periodic-timer primitive. The stylesheet is contributed via ctx.add(Style, ...) in renderer.tsx (and injected directly by the lab story).
import { createEffect } from "solid-js"

// Top-down node graph of a session and the subagents it spawned, with each node's live token and cost spend.
// Presentational: the plugin panel maps live session data to nodes and passes localized `labels`; the lab story
// drives it with fixtures and the English defaults below.

export type SubagentGraphStatus = "running" | "succeeded" | "failed" | "interrupted" | "idle"

export interface SubagentGraphNode {
  id: string
  parentID?: string | null
  agent: string
  title?: string
  status: SubagentGraphStatus
  model?: string
  // Epoch millis; drives the live elapsed counter while status is "running".
  startedAt?: number
  endedAt?: number
  // Mirrors SessionInfo.tokens / .cost so the plugin's mapping is a direct copy.
  tokens?: { input: number; output: number; reasoning?: number; cache?: { read: number; write: number } }
  cost?: number
}

export interface SubagentGraphLabels {
  status: Record<SubagentGraphStatus, string>
  tokensUnit: string
  empty: string
  // Prebuilt summary line (e.g. "5 nodes · 3 running · 198k tok · $0.4990"). When absent, an English fallback is
  // computed from the counts.
  summary?: string
}

const DEFAULT_LABELS: SubagentGraphLabels = {
  status: { running: "Running", succeeded: "Done", failed: "Failed", interrupted: "Stopped", idle: "Queued" },
  tokensUnit: "tok",
  empty: "No data",
}

export function SubagentGraph(props: {
  nodes: readonly SubagentGraphNode[]
  title?: string
  labels?: Partial<SubagentGraphLabels>
}) {
  const labels = createMemo<SubagentGraphLabels>(() => ({ ...DEFAULT_LABELS, ...props.labels }))

  const byParent = createMemo(() => {
    const ids = new Set(props.nodes.map((node) => node.id))
    const groups = new Map<string, SubagentGraphNode[]>()
    const roots: SubagentGraphNode[] = []

    for (const node of props.nodes) {
      const parent = node.parentID && ids.has(node.parentID) ? node.parentID : undefined

      if (!parent) {
        roots.push(node)
        continue
      }

      const group = groups.get(parent)

      if (group) group.push(node)
      else groups.set(parent, [node])
    }

    return { groups, roots }
  })

  const running = createMemo(() => props.nodes.filter((node) => node.status === "running").length)
  const totalTokens = createMemo(() => props.nodes.reduce((sum, node) => sum + nodeTokens(node), 0))
  const totalCost = createMemo(() => props.nodes.reduce((sum, node) => sum + (node.cost ?? 0), 0))

  const summary = createMemo(() => {
    if (labels().summary !== undefined) return labels().summary
    const parts = [`${props.nodes.length} node${props.nodes.length === 1 ? "" : "s"}`]

    if (running() > 0) parts.push(`${running()} running`)

    if (totalTokens() > 0) parts.push(`${formatTokens(totalTokens())} ${labels().tokensUnit}`)

    if (totalCost() > 0) parts.push(formatCost(totalCost()))

    return parts.join(" · ")
  })

  return (
    <div data-component="subagent-graph" class="sg">
      <div class="sg-head">
        <span class="sg-head-title">{props.title}</span>
        <span class="sg-head-count">{summary()}</span>
      </div>
      <Show when={props.nodes.length > 0} fallback={<div class="sg-empty">{labels().empty}</div>}>
        <div class="sg-tree">
          <ul>
            <For each={byParent().roots}>{(root) => <GraphNode node={root} groups={byParent().groups} labels={labels()} />}</For>
          </ul>
        </div>
      </Show>
    </div>
  )
}

function GraphNode(props: {
  node: SubagentGraphNode
  groups: Map<string, SubagentGraphNode[]>
  labels: SubagentGraphLabels
}) {
  const children = () => props.groups.get(props.node.id) ?? []

  return (
    <li>
      <NodeCard node={props.node} labels={props.labels} />
      <Show when={children().length > 0}>
        <ul>
          <For each={children()}>{(child) => <GraphNode node={child} groups={props.groups} labels={props.labels} />}</For>
        </ul>
      </Show>
    </li>
  )
}

function NodeCard(props: { node: SubagentGraphNode; labels: SubagentGraphLabels }) {
  const elapsed = useElapsed(
    () => props.node.startedAt,
    () => props.node.endedAt,
    () => props.node.status === "running",
  )

  return (
    <div class="sg-card" data-status={props.node.status}>
      <div class="sg-card-head">
        <span class="sg-dot" data-status={props.node.status} />
        <span class="sg-agent">{props.node.agent}</span>
        <span class="sg-status">{props.labels.status[props.node.status]}</span>
      </div>
      <Show when={props.node.title}>
        <div class="sg-title" title={props.node.title}>
          {props.node.title}
        </div>
      </Show>
      <Show when={props.node.model || elapsed()}>
        <div class="sg-meta">
          <Show when={props.node.model}>
            <span class="sg-model">{props.node.model}</span>
          </Show>
          <Show when={props.node.model && elapsed()}>
            <span aria-hidden="true">·</span>
          </Show>
          <Show when={elapsed()}>
            <span class="sg-elapsed">{elapsed()}</span>
          </Show>
        </div>
      </Show>
      <Show when={nodeTokens(props.node) > 0 || props.node.cost !== undefined}>
        <div class="sg-metrics" title={tokenBreakdown(props.node)}>
          <Show when={nodeTokens(props.node) > 0}>
            <span class="sg-tokens">
              {formatTokens(nodeTokens(props.node))} {props.labels.tokensUnit}
            </span>
          </Show>
          <Show when={nodeTokens(props.node) > 0 && props.node.cost !== undefined}>
            <span aria-hidden="true">·</span>
          </Show>
          <Show when={props.node.cost !== undefined}>
            <span class="sg-cost">{formatCost(props.node.cost ?? 0)}</span>
          </Show>
        </div>
      </Show>
    </div>
  )
}

export function nodeTokens(node: SubagentGraphNode) {
  const tokens = node.tokens

  if (!tokens) return 0

  return tokens.input + tokens.output + (tokens.reasoning ?? 0)
}

function tokenBreakdown(node: SubagentGraphNode) {
  const tokens = node.tokens

  if (!tokens) return undefined
  const parts = [`in ${tokens.input.toLocaleString()}`, `out ${tokens.output.toLocaleString()}`]

  if (tokens.reasoning) parts.push(`reasoning ${tokens.reasoning.toLocaleString()}`)

  if (tokens.cache) parts.push(`cache ${tokens.cache.read.toLocaleString()}r/${tokens.cache.write.toLocaleString()}w`)

  return parts.join(" · ")
}

export function formatTokens(total: number) {
  if (total < 1000) return `${total}`

  if (total < 1_000_000) return `${(total / 1000).toFixed(total < 10_000 ? 1 : 0)}k`

  return `${(total / 1_000_000).toFixed(1)}M`
}

export function formatCost(cost: number) {
  if (cost === 0) return "$0.00"

  if (cost < 1) return `$${cost.toFixed(4)}`

  return `$${cost.toFixed(2)}`
}

function useElapsed(started: () => number | undefined, ended: () => number | undefined, live: () => boolean) {
  const [now, setNow] = createSignal(Date.now())
  createEffect(() => {
    if (!live()) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  })

  return createMemo(() => {
    const start = started()

    if (start === undefined) return ""

    return formatElapsed((ended() ?? now()) - start)
  })
}

function formatElapsed(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60

  if (minutes === 0) return `${seconds}s`

  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`
}
