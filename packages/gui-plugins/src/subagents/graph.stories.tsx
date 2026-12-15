import type { JSX } from "solid-js"
import { SubagentGraph, type SubagentGraphNode } from "./graph"
import css from "./graph.css?inline"

// Lab story for the presentational graph (dev only; the shipped UI is the plugin panel in ./renderer, which
// contributes the stylesheet via ctx.add(Style, ...)). Run the components lab (`bun run dev` in packages/stories,
// port 6006) and open "OpenCode / Session / Subagent graph". Fixtures mirror a /full-review fan-out; the running
// nodes tick live. English labels here are the component defaults.

function Stage(props: { children: JSX.Element }) {
  return (
    <div
      style={{
        height: "100dvh",
        display: "flex",
        "align-items": "center",
        "justify-content": "center",
        background: "var(--v2-background-bg-layer-01)",
      }}
    >
      <style>{css}</style>
      {props.children}
    </div>
  )
}

const now = () => Date.now()

function fullReview(): SubagentGraphNode[] {
  return [
    { id: "root", agent: "build", title: "/full-review on feat-session-recovery", status: "running", model: "opus-5.5", startedAt: now() - 41_000, tokens: { input: 18_200, output: 3_400, reasoning: 900, cache: { read: 124_000, write: 8_200 } }, cost: 0.214 },
    { id: "pr", parentID: "root", agent: "pr-reviewer", title: "Correctness review of the diff", status: "succeeded", model: "opus-5.5", startedAt: now() - 41_000, endedAt: now() - 3_000, tokens: { input: 42_100, output: 5_100, reasoning: 2_200, cache: { read: 30_000, write: 4_000 } }, cost: 0.082 },
    { id: "sec", parentID: "root", agent: "security-reviewer", title: "Auth, injection, secrets, deps", status: "running", model: "opus-5.5", startedAt: now() - 41_000, tokens: { input: 38_400, output: 4_200, reasoning: 1_800 }, cost: 0.071 },
    { id: "qa", parentID: "root", agent: "qa-tester", title: "Run the suite and exercise the app", status: "running", model: "opus-5.5", startedAt: now() - 41_000, tokens: { input: 51_000, output: 6_100, cache: { read: 12_000, write: 2_000 } }, cost: 0.094 },
    { id: "ux", parentID: "root", agent: "ux-reviewer", title: "WCAG 2.2 AA + visual review", status: "failed", model: "opus-5.5", startedAt: now() - 41_000, endedAt: now() - 12_000, tokens: { input: 22_000, output: 2_600 }, cost: 0.038 },
  ]
}

function nested(): SubagentGraphNode[] {
  return [
    { id: "root", agent: "build", title: "Investigate flaky scroll test", status: "running", startedAt: now() - 90_000, tokens: { input: 61_000, output: 9_400, reasoning: 3_100 }, cost: 0.182 },
    { id: "qa", parentID: "root", agent: "qa-tester", title: "Reproduce and bisect", status: "running", startedAt: now() - 80_000, tokens: { input: 34_000, output: 4_800 }, cost: 0.071 },
    { id: "explore", parentID: "qa", agent: "explore", title: "Find scroll-state writers", status: "succeeded", startedAt: now() - 80_000, endedAt: now() - 20_000, tokens: { input: 12_400, output: 1_900 }, cost: 0.021 },
    { id: "plan", parentID: "qa", agent: "plan", title: "Draft the fix", status: "running", startedAt: now() - 18_000, tokens: { input: 8_200, output: 1_100 }, cost: 0.014 },
    { id: "sec", parentID: "root", agent: "security-reviewer", title: "Queued behind qa", status: "idle" },
  ]
}

function soloSession(): SubagentGraphNode[] {
  return [
    { id: "root", agent: "build", title: "Add token + cost metrics to the graph", status: "running", model: "opus-5.5", startedAt: now() - 132_000, tokens: { input: 84_000, output: 11_200, reasoning: 4_600, cache: { read: 210_000, write: 14_000 } }, cost: 0.421 },
  ]
}

export default {
  title: "OpenCode/Session/Subagent graph",
  parameters: { layout: "fullscreen" },
}

export const FullReviewFanout = {
  name: "Full review fan-out",
  render: () => (
    <Stage>
      <SubagentGraph title="Full review" nodes={fullReview()} />
    </Stage>
  ),
}

export const NestedTree = {
  name: "Nested subagents",
  render: () => (
    <Stage>
      <SubagentGraph title="Investigation" nodes={nested()} />
    </Stage>
  ),
}

export const SoloSession = {
  name: "Solo session (no subagents)",
  render: () => (
    <Stage>
      <SubagentGraph title="Current session" nodes={soloSession()} />
    </Stage>
  ),
}

export const Empty = {
  name: "No data",
  render: () => (
    <Stage>
      <SubagentGraph title="Subagents" nodes={[]} />
    </Stage>
  ),
}
