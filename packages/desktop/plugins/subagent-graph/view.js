// The graph itself: a card per session of the family and hairlines between a parent and its
// subagents. It is drawn across (the parent above a row of its subagents) while that fits the pane,
// and down (an outline, each subagent indented under its parent) when it does not, so a wide
// fan-out is never cut off. Across, every column has an explicit width (a card slot, or the sum of
// its children's columns), so the lines land on whole points without measuring anything.

const ui = require("@opencode/ui");
const tree = require("./tree");

const CARD_W = 188;
// Space on each side of a card inside its column: sibling columns touch, so their connector halves
// join into one line while the cards keep 16 points between them.
const SLOT_PAD = 8;
const SLOT_W = CARD_W + SLOT_PAD * 2;
const STEM_H = 14;
const LINE = "border-base";
// Down: the gutter a subagent's elbow is drawn in, where its line runs, the space above each
// subagent's card, and how far under the card's top the elbow meets it (the middle of its first row).
const GUTTER_W = 22;
const GUTTER_LINE = 9;
const DOWN_GAP = 8;
const ELBOW_Y = DOWN_GAP + 17;
const DOWN_CARD_MAX_W = 440;

const PANEL = Object.freeze({ key: "subagent-graph-panel", w: "full", h: "full", fill: "bg-base" });
const HEADER = Object.freeze({ key: "subagent-graph-header", w: "full", px: 16, pt: 14, pb: 10, gap: 12, align: "center" });
const HEADER_TITLE = Object.freeze({ size: 13, weight: "semibold", color: "text-strong", noWrap: true });
const HEADER_SUMMARY = Object.freeze({ size: 12, color: "text-weaker", tabular: true, truncate: true, textAlign: "end", grow: 1, shrink: true });
const SCROLL = Object.freeze({ key: "subagent-graph-scroll", w: "full", grow: 1, minH: 0, scrollY: true, px: 16, pb: 16 });
const EMPTY = Object.freeze({ size: 12, color: "text-weaker" });

const CARD = Object.freeze({ w: CARD_W, px: 10, py: 8, gap: 3, radius: 10, fill: "surface-1", border: "border-weak", hover: "surface-hover" });
const HEAD = Object.freeze({ gap: 6, align: "center" });
const AGENT = Object.freeze({ size: 12, weight: "semibold", color: "text-strong", truncate: true, grow: 1, shrink: true });
const STATUS = Object.freeze({ size: 11, noWrap: true });
const TITLE = Object.freeze({ size: 12, lineHeight: 16, color: "text-weak", maxLines: 2 });
const META = Object.freeze({ size: 11, color: "text-weaker", tabular: true, truncate: true });
const FIGURES = Object.freeze({ gap: 5, align: "center" });
const TOKENS = Object.freeze({ size: 11, color: "text-weak", tabular: true, noWrap: true });
const COST = Object.freeze({ size: 11, color: "text-interactive", tabular: true, noWrap: true });
const SEPARATOR = Object.freeze({ size: 11, color: "text-weaker" });

/** @type {Record<tree.NodeStatus, Color>} */
const DOT = {
    running: "status-info",
    waiting: "status-warning",
    failed: "status-danger",
    stopped: "text-weaker",
    done: "status-success",
    idle: "text-weaker",
};

/** @type {Record<tree.NodeStatus, Color>} */
const STATUS_INK = {
    running: "text-weaker",
    waiting: "status-warning",
    failed: "status-danger",
    stopped: "text-weaker",
    done: "text-weaker",
    idle: "text-weaker",
};

// The words for a card's status. The four a subagent's own bar shows come from the app's catalog
// (`session.child.status.*`), so they read the same as that bar in every language; the two the bar
// has no word for are this plugin's.
/** @type {Record<tree.NodeStatus, string>} */
const STATUS_KEY = {
    running: "session.child.status.running",
    done: "session.child.status.succeeded",
    failed: "session.child.status.failed",
    stopped: "session.child.status.interrupted",
    waiting: "status.waiting",
    idle: "status.idle",
};

/**
 * @typedef {{
 *   I18n: I18nService, Models: ModelsService,
 *   now: () => number,
 *   open: (sessionId: string) => void,
 * }} Env
 */

/** A column's width: its own card slot, or its children's columns side by side. @param {tree.GraphNode} node @returns {number} */
function width(node) {
    let children = 0;
    for (const child of node.children) {
        children += width(child);
    }
    return Math.max(SLOT_W, children);
}

/** @param {Env} env @param {number} seconds */
function elapsed(env, seconds) {
    if (seconds < 60) {
        return env.I18n.T("elapsed.seconds", { seconds });
    }
    if (seconds < 3600) {
        return env.I18n.T("elapsed.minutes", { minutes: Math.floor(seconds / 60), seconds: String(seconds % 60).padStart(2, "0") });
    }
    return env.I18n.T("elapsed.hours", { hours: Math.floor(seconds / 3600), minutes: String(Math.floor((seconds % 3600) / 60)).padStart(2, "0") });
}

/** @param {Env} env @param {number} value */
function count(env, value) {
    return env.I18n.Number(value, { notation: "compact", maxFraction: 1 });
}

/** @param {Env} env @param {number} value */
function money(env, value) {
    return env.I18n.Number(value, { style: "currency", maxFraction: value > 0 && value < 1 ? 4 : 2 });
}

/** @param {Env} env @param {tree.NodeTokens} tokens */
function breakdown(env, tokens) {
    return env.I18n.T(tokens.cumulative ? "tokens.breakdown" : "tokens.breakdown.step", {
        input: env.I18n.Number(tokens.input),
        output: env.I18n.Number(tokens.output),
        reasoning: env.I18n.Number(tokens.reasoning),
        cacheRead: env.I18n.Number(tokens.cacheRead),
        cacheWrite: env.I18n.Number(tokens.cacheWrite),
    });
}

/**
 * @param {Env} env
 * @param {View} view
 * @param {tree.GraphNode} node
 * @param {boolean} wide The card fills its row (down) rather than a slot of its own width (across).
 */
function card(env, view, node, wide) {
    const agent = node.agent || env.I18n.T("agent.session");
    const status = env.I18n.T(STATUS_KEY[node.status]);
    const live = node.status === "running" || node.status === "waiting";

    /** @type {UiNode[]} */
    const rows = [
        ui.row(HEAD, [
            ui.box({
                w: 7,
                h: 7,
                radius: 4,
                fill: DOT[node.status],
                loop: node.status === "running" && !view.reducedMotion ? "blink:1.1:0.35" : undefined,
            }),
            ui.text(agent, AGENT),
            ui.text(status, STATUS, { color: STATUS_INK[node.status] }),
        ]),
    ];

    if (node.title && node.title !== "") {
        rows.push(ui.text(node.title, TITLE));
    }

    const seconds = tree.elapsedSeconds(node, env.now());
    const model = node.modelId ? env.Models.Get(node.providerId || "", node.modelId).modelName || node.modelId : undefined;
    const meta = [model, seconds != null && (live || seconds > 0) ? elapsed(env, seconds) : undefined].filter((part) => part != null);
    if (meta.length > 0) {
        rows.push(ui.text(meta.join(" · "), META));
    }

    const total = tree.tokenTotal(node.tokens);
    if (node.tokens && total > 0) {
        rows.push(
            ui.row(FIGURES, { help: breakdown(env, node.tokens) }, [
                ui.text(env.I18n.T(node.tokens.cumulative ? "tokens.total" : "tokens.step", { tokens: count(env, total) }), TOKENS),
                ui.text("·", SEPARATOR),
                ui.text(money(env, node.cost), COST),
            ])
        );
    } else if (node.cost > 0) {
        rows.push(ui.row(FIGURES, [ui.text(money(env, node.cost), COST)]));
    }

    // The card of the session the window shows is marked and does nothing on a press; the others
    // open their session.
    /** @type {UiBoxProps} */
    const own = node.current
        ? { key: `card:${node.id}`, label: `${agent}, ${status}`, selected: true, fill: "surface-selected", hover: "surface-selected", border: "border-strong" }
        : {
              key: `card:${node.id}`,
              role: "button",
              label: `${agent}, ${status}`,
              onPress: view.Handler(() => env.open(node.id)),
          };
    if (wide) {
        // Down, a card takes its row's width up to a readable measure.
        own.w = "full";
        own.maxW = DOWN_CARD_MAX_W;
    }
    return ui.col(CARD, own, rows);
}

/** A hairline down the middle of a column `w` wide. @param {number} w */
function stem(w) {
    return ui.row({ h: STEM_H }, [ui.box({ w: w / 2 }), ui.box({ w: 1, h: STEM_H, fill: LINE })]);
}

/**
 * A node's column: the elbow from its parent, its card, then its children's columns in a row.
 * @param {Env} env
 * @param {View} view
 * @param {tree.GraphNode} node
 * @param {"root" | "only" | "first" | "middle" | "last"} place Where it sits among its siblings.
 * @returns {UiNode}
 */
function column(env, view, node, place) {
    const w = width(node);
    /** @type {UiNode[]} */
    const parts = [];

    if (place !== "root") {
        // Each sibling draws its half of the line that joins them: none toward an outer edge.
        parts.push(
            ui.row({ h: 1 }, [
                ui.box({ grow: 1, h: 1, fill: place === "first" || place === "only" ? undefined : LINE }),
                ui.box({ grow: 1, h: 1, fill: place === "last" || place === "only" ? undefined : LINE }),
            ])
        );
        parts.push(stem(w));
    }

    parts.push(ui.row({ justify: "center" }, [card(env, view, node, false)]));

    const last = node.children.length - 1;
    if (last >= 0) {
        parts.push(stem(w));
        parts.push(
            ui.row(
                { align: "start" },
                node.children.map((child, index) =>
                    column(env, view, child, last === 0 ? "only" : index === 0 ? "first" : index === last ? "last" : "middle")
                )
            )
        );
    }

    return ui.col({ key: `column:${node.id}`, w }, parts);
}

/**
 * Down: a node's card, then each subagent on a row of its own, indented behind a gutter that holds
 * the line from the parent and the elbow into the subagent's card.
 * @param {Env} env
 * @param {View} view
 * @param {tree.GraphNode} node
 * @returns {UiNode}
 */
function outline(env, view, node) {
    /** @type {UiNode[]} */
    const parts = [card(env, view, node, true)];
    const last = node.children.length - 1;
    node.children.forEach((child, index) => {
        // The line runs the whole row past a subagent with siblings below it, and stops at the elbow
        // of the last one.
        const line =
            index === last
                ? ui.box({ pin: { top: 0, left: GUTTER_LINE }, w: 1, h: ELBOW_Y + 1, fill: LINE })
                : ui.box({ pin: { top: 0, bottom: 0, left: GUTTER_LINE }, w: 1, fill: LINE });
        const elbow = ui.box({ pin: { top: ELBOW_Y, left: GUTTER_LINE }, w: GUTTER_W - GUTTER_LINE, h: 1, fill: LINE });
        parts.push(
            ui.row({ key: `row:${child.id}` }, [
                ui.box({ w: GUTTER_W }, [line, elbow]),
                ui.col({ grow: 1, shrink: true, minW: 0, pt: DOWN_GAP }, [outline(env, view, child)]),
            ])
        );
    });
    return ui.col({ key: `outline:${node.id}`, w: "full" }, parts);
}

/** Whether the graph drawn across fits a pane `paneWidth` wide. @param {tree.GraphNode} root @param {number} paneWidth */
function fitsAcross(root, paneWidth) {
    return width(root) <= paneWidth - 32;
}

/** @param {Env} env @param {ReturnType<typeof tree.totals>} totals */
function summary(env, totals) {
    const parts = [env.I18n.T("summary.nodes", { count: totals.nodes })];
    if (totals.running > 0) {
        parts.push(env.I18n.T("summary.running", { count: totals.running }));
    }
    if (totals.waiting > 0) {
        parts.push(env.I18n.T("summary.waiting", { count: totals.waiting }));
    }
    if (totals.tokens > 0) {
        parts.push(env.I18n.T("tokens.total", { tokens: count(env, totals.tokens) }));
    }
    if (totals.cost > 0) {
        parts.push(money(env, totals.cost));
    }
    return parts.join(" · ");
}

/**
 * The panel's content.
 * @param {Env} env
 * @param {View} view
 * @param {PanelProps} props
 * @param {tree.GraphNode | undefined} root
 * @returns {UiNode}
 */
function render(env, view, props, root) {
    const header = ui.row(HEADER, [
        ui.text(env.I18n.T("title"), HEADER_TITLE),
        ui.text(root ? summary(env, tree.totals(root)) : "", HEADER_SUMMARY),
    ]);

    if (!root) {
        return ui.col(PANEL, [header, ui.col({ px: 16 }, [ui.text(env.I18n.T("empty"), EMPTY)])]);
    }

    // A graph narrower than the pane sits in its middle; a wider one starts at the edge, where a
    // centered one would put its first columns out of the scroller's reach.
    const graph = fitsAcross(root, props.width)
        ? ui.row({ key: "subagent-graph-across", justify: "center" }, [column(env, view, root, "root")])
        : outline(env, view, root);
    return ui.col(PANEL, [header, ui.col(SCROLL, [graph])]);
}

module.exports = { render, width, fitsAcross, summary, CARD_W, SLOT_W };
