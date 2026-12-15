import { Plugin } from "@opencode/plugin/gui"
import en from "./i18n/en"

// The subagent graph: a session side panel that shows the session and the subagents it spawned as a live node graph,
// with each node's status, token totals and cost. The window setup lives in ./renderer.
export default Plugin.define({ i18n: { en } })
