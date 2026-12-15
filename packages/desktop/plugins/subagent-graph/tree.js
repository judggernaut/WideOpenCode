// Pure helpers for the subagent graph: a session's family as a tree, each node's status, and the
// figures the cards show. No services here, so the view and the wiring stay small.

// A parent chain or a family deeper than this is cut: a cycle can never reach a root.
const MAX_DEPTH = 32;

/**
 * The top of `id`'s family among `sessions`: the session reached by following `parentId` while the
 * parent is known.
 * @param {Map<string, Session>} byId
 * @param {string} id
 * @returns {string}
 */
function rootOf(byId, id) {
    let current = id;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
        const session = byId.get(current);
        const parent = session ? session.parentId : undefined;
        if (!parent || !byId.has(parent)) {
            break;
        }
        current = parent;
    }
    return current;
}

/**
 * The ids of `id`'s whole family, top first, each parent before its children and siblings oldest
 * first. Empty when `id` is not among `sessions`.
 * @param {Session[]} sessions
 * @param {string} id
 * @returns {string[]}
 */
function familyIds(sessions, id) {
    /** @type {Map<string, Session>} */
    const byId = new Map();
    for (const session of sessions) {
        byId.set(session.id, session);
    }
    if (!byId.has(id)) {
        return [];
    }

    /** @type {Map<string, Session[]>} */
    const children = new Map();
    for (const session of sessions) {
        const parent = session.parentId;
        if (!parent || !byId.has(parent)) {
            continue;
        }
        const group = children.get(parent);
        if (group) {
            group.push(session);
        } else {
            children.set(parent, [session]);
        }
    }

    const ids = [];
    const seen = new Set();
    /** @param {string} at @param {number} depth */
    const walk = (at, depth) => {
        if (seen.has(at) || depth > MAX_DEPTH) {
            return;
        }
        seen.add(at);
        ids.push(at);
        const group = children.get(at) || [];
        group.sort((a, b) => (a.created || 0) - (b.created || 0) || (a.id < b.id ? -1 : 1));
        for (const child of group) {
            walk(child.id, depth + 1);
        }
    };
    walk(rootOf(byId, id), 0);
    return ids;
}

/**
 * @typedef {"running" | "waiting" | "failed" | "stopped" | "done" | "idle"} NodeStatus
 * @typedef {{ input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number, cumulative: boolean }} NodeTokens
 * @typedef {{
 *   id: string, parentId: string | undefined, agent: string | undefined, title: string,
 *   status: NodeStatus, current: boolean, modelId: string | undefined, providerId: string | undefined,
 *   started: number | undefined, ended: number | undefined, tokens: NodeTokens | undefined, cost: number,
 *   children: GraphNode[],
 * }} GraphNode
 */

/**
 * What a node is doing. A live state the app holds wins; a session at rest reads the outcome the
 * server recorded for its last run, when it has one.
 * @param {Session} session
 * @param {string | undefined} outcome
 * @returns {NodeStatus}
 */
function statusOf(session, outcome) {
    const live = session.status;
    if (live === "waiting-permission" || live === "waiting-question") {
        return "waiting";
    }
    if (live === "busy" || (live == null && session.busy)) {
        return "running";
    }
    if (live === "error" || outcome === "failed") {
        return "failed";
    }
    if (outcome === "interrupted") {
        return "stopped";
    }
    if (outcome === "succeeded" && session.parentId) {
        return "done";
    }
    return "idle";
}

/**
 * A node's tokens: the server's running totals for the session when its record is at hand, else the
 * counts of its last step as the app holds them.
 * @param {Session} session
 * @param {any} info The server's session record, or nothing while it has not answered.
 * @returns {NodeTokens | undefined}
 */
function tokensOf(session, info) {
    const total = info && typeof info === "object" ? info.tokens : undefined;
    if (total && typeof total === "object" && typeof total.input === "number") {
        const cache = total.cache && typeof total.cache === "object" ? total.cache : {};
        return {
            input: total.input,
            output: typeof total.output === "number" ? total.output : 0,
            reasoning: typeof total.reasoning === "number" ? total.reasoning : 0,
            cacheRead: typeof cache.read === "number" ? cache.read : 0,
            cacheWrite: typeof cache.write === "number" ? cache.write : 0,
            cumulative: true,
        };
    }
    const last = session.usage;
    if (!last) {
        return undefined;
    }
    return {
        input: last.input,
        output: last.output,
        reasoning: last.reasoning,
        cacheRead: last.cacheRead,
        cacheWrite: last.cacheWrite,
        cumulative: false,
    };
}

/**
 * Every token a count holds, cache reads and writes included, as the server totals a session's.
 * @param {NodeTokens | undefined} tokens
 */
function tokenTotal(tokens) {
    return tokens ? tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite : 0;
}

/**
 * The family as a tree of nodes. `read` answers a session by id and `record` the server's record of
 * it (or nothing).
 * @param {string[]} ids As `familyIds` orders them.
 * @param {string} routed The session the window shows.
 * @param {(id: string) => Session | null | undefined} read
 * @param {(session: Session) => any} record
 * @returns {GraphNode | undefined}
 */
function build(ids, routed, read, record) {
    /** @type {Map<string, GraphNode>} */
    const nodes = new Map();
    /** @type {GraphNode | undefined} */
    let root;
    for (const id of ids) {
        const session = read(id);
        if (!session) {
            continue;
        }
        const info = record(session);
        const outcome = info && typeof info === "object" && typeof info.outcome === "string" ? info.outcome : undefined;
        const status = statusOf(session, outcome);
        // The run the card times: the server's start of the latest execution when it says, so a
        // session opened days ago reads this run's time rather than its age.
        const time = info && typeof info === "object" && info.time && typeof info.time === "object" ? info.time : {};
        // A subagent runs once, so its age is its run. A top session without that start has only its
        // age to offer, which is days for one the user keeps coming back to: it shows no time.
        const started = typeof time.busy === "number" ? time.busy : session.parentId ? session.created : undefined;
        const rested = typeof time.idle === "number" && started != null && time.idle >= started ? time.idle : session.updated;
        /** @type {GraphNode} */
        const node = {
            id: session.id,
            parentId: session.parentId,
            agent: session.agent,
            title: session.title,
            status,
            current: session.id === routed,
            modelId: session.modelId,
            providerId: session.providerId,
            started,
            ended: status === "running" || status === "waiting" ? undefined : rested,
            tokens: tokensOf(session, info),
            cost: session.cost,
            children: [],
        };
        nodes.set(node.id, node);
        const parent = node.parentId ? nodes.get(node.parentId) : undefined;
        if (parent) {
            parent.children.push(node);
        } else if (!root) {
            root = node;
        }
    }
    if (root) {
        // The app reports a root's cost with its family's included, and a subagent's alone: take the
        // subagents' out so every card shows what its own session spent.
        root.cost = Math.max(0, root.cost - descendantCost(root));
    }
    return root;
}

/** @param {GraphNode} node @returns {number} */
function descendantCost(node) {
    let total = 0;
    for (const child of node.children) {
        total += child.cost + descendantCost(child);
    }
    return total;
}

/**
 * Every node of the tree, top first.
 * @param {GraphNode | undefined} root
 * @returns {GraphNode[]}
 */
function flatten(root) {
    /** @type {GraphNode[]} */
    const out = [];
    /** @param {GraphNode} node */
    const visit = (node) => {
        out.push(node);
        for (const child of node.children) {
            visit(child);
        }
    };
    if (root) {
        visit(root);
    }
    return out;
}

/**
 * The header's figures across the whole tree.
 * @param {GraphNode | undefined} root
 */
function totals(root) {
    const nodes = flatten(root);
    let running = 0;
    let waiting = 0;
    let tokens = 0;
    let cost = 0;
    for (const node of nodes) {
        if (node.status === "running") {
            running += 1;
        } else if (node.status === "waiting") {
            waiting += 1;
        }
        // Only running totals add up across sessions: a last step's count is a context size.
        if (node.tokens && node.tokens.cumulative) {
            tokens += tokenTotal(node.tokens);
        }
        cost += node.cost;
    }
    return { nodes: nodes.length, running, waiting, tokens, cost };
}

/**
 * Whole seconds a node has run, or ran.
 * @param {GraphNode} node
 * @param {number} now Milliseconds since the Unix epoch.
 * @returns {number | undefined}
 */
function elapsedSeconds(node, now) {
    if (node.started == null) {
        return undefined;
    }
    return Math.max(0, Math.round(((node.ended != null ? node.ended : now) - node.started) / 1000));
}

/**
 * @typedef {"all" | NodeStatus} ListFilter
 * @typedef {"tree" | "time" | "tokens" | "cost"} ListOrder
 * @typedef {{ node: GraphNode, depth: number }} ListRow
 */

/** The statuses in the order the list's filters show them: what needs a look first. @type {NodeStatus[]} */
const STATUSES = ["running", "waiting", "failed", "stopped", "done", "idle"];

/**
 * How many nodes of the tree are in each status.
 * @param {GraphNode | undefined} root
 * @returns {Record<NodeStatus, number>}
 */
function statusCounts(root) {
    /** @type {Record<NodeStatus, number>} */
    const counts = { running: 0, waiting: 0, failed: 0, stopped: 0, done: 0, idle: 0 };
    for (const node of flatten(root)) {
        counts[node.status] += 1;
    }
    return counts;
}

/**
 * The tree as the rows of a list. In tree order with no filter each row keeps its depth, so the list
 * reads as an outline; filtered or ordered by a figure it is flat, largest figure first.
 * @param {GraphNode | undefined} root
 * @param {ListFilter} filter
 * @param {ListOrder} order
 * @param {number} now Milliseconds since the Unix epoch, for the time of a node still running.
 * @returns {ListRow[]}
 */
function listed(root, filter, order, now) {
    /** @type {ListRow[]} */
    const rows = [];
    /** @param {GraphNode} node @param {number} depth */
    const visit = (node, depth) => {
        rows.push({ node, depth });
        for (const child of node.children) {
            visit(child, depth + 1);
        }
    };
    if (root) {
        visit(root, 0);
    }
    if (filter === "all" && order === "tree") {
        return rows;
    }
    const kept = rows.filter((row) => filter === "all" || row.node.status === filter);
    /** @param {GraphNode} node */
    const figure = (node) =>
        order === "cost" ? node.cost : order === "tokens" ? tokenTotal(node.tokens) : order === "time" ? elapsedSeconds(node, now) || 0 : 0;
    // Tree order breaks a tie, and is the whole order when none was picked.
    return kept
        .map((row, index) => ({ node: row.node, depth: 0, index }))
        .sort((a, b) => figure(b.node) - figure(a.node) || a.index - b.index)
        .map((row) => ({ node: row.node, depth: row.depth }));
}

module.exports = {
    familyIds,
    rootOf,
    statusOf,
    tokensOf,
    tokenTotal,
    build,
    flatten,
    totals,
    elapsedSeconds,
    statusCounts,
    listed,
    STATUSES,
    MAX_DEPTH,
};
