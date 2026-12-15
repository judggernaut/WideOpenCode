// The graph itself, in the one of three layouts that shows the whole family without scrolling
// sideways:
//   across   a card per session, the parent above a row of its subagents, hairlines between them:
//            while that fits the pane. Every column has an explicit width (a card slot, or the sum
//            of its children's columns), so the lines land on whole points without measuring.
//   outline  the same cards, each subagent indented under its parent: a fan-out too wide to draw
//            across, of few enough sessions that cards still fit a screen or two.
//   list     one line per session with its figures in columns, the statuses as filters above it
//            and the columns as sort orders: a large family, where cards would scroll for pages.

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
// A family of more sessions than this, too wide to draw across, is shown as the list.
const OUTLINE_MAX = 12;
// The list: a row's height, the indent per level of the outline, and its figure columns. The time
// column goes first when the pane is too narrow for all three.
const ROW_H = 28;
const ROW_INDENT = 14;
const COL_TIME_W = 58;
const COL_TOKENS_W = 52;
const COL_COST_W = 62;
const LIST_NARROW = 400;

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

const FILTERS = Object.freeze({ key: "subagent-graph-filters", w: "full", px: 16, pb: 8, gap: 6, wrap: true });
const CHIP = Object.freeze({ h: 22, px: 8, gap: 5, align: "center", radius: 11, borderWidth: 1 });
const CHIP_LABEL = Object.freeze({ size: 11, noWrap: true });
const CHIP_COUNT = Object.freeze({ size: 11, color: "text-weaker", tabular: true, noWrap: true });
const COLUMNS = Object.freeze({ key: "subagent-graph-columns", w: "full", h: 24, px: 24, gap: 8, align: "center" });
const COLUMN = Object.freeze({ size: 11, noWrap: true });
const ROW = Object.freeze({ w: "full", h: ROW_H, px: 8, gap: 8, align: "center", radius: 6 });
const ROW_AGENT = Object.freeze({ size: 12, weight: "semibold", color: "text-strong", noWrap: true });
const ROW_TITLE = Object.freeze({ size: 12, color: "text-weak", truncate: true, grow: 1, shrink: true, minW: 0 });
const ROW_STATUS = Object.freeze({ size: 11, noWrap: true });
const ROW_FIGURE = Object.freeze({ size: 11, color: "text-weak", tabular: true, noWrap: true, textAlign: "end" });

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
 *   list: () => { filter: tree.ListFilter, order: tree.ListOrder },
 *   filter: (filter: tree.ListFilter) => void,
 *   order: (order: tree.ListOrder) => void,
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

// A count in three figures at most: 950, 9.5k, 695k, 2.1M, 105M, 2.4B.
/** @param {Env} env @param {number} value */
function count(env, value) {
    if (value < 1000) {
        return env.I18n.Number(value, { maxFraction: 0 });
    }
    const unit = value < 999500 ? "thousand" : value < 999500000 ? "million" : "billion";
    const scaled = value / (unit === "thousand" ? 1e3 : unit === "million" ? 1e6 : 1e9);
    return env.I18n.T(`count.${unit}`, { value: env.I18n.Number(scaled, { maxFraction: scaled < 9.95 ? 1 : 0 }) });
}

/** @param {Env} env @param {number} value @param {number} [fraction] Decimal places, where the default (four under a unit, else two) is too wide. */
function money(env, value, fraction) {
    return env.I18n.Number(value, { style: "currency", maxFraction: fraction != null ? fraction : value > 0 && value < 1 ? 4 : 2 });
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

/**
 * The layout a family is drawn in, and whether the list drops its time column, as one word: what a
 * render's memo has to know about the pane's width.
 * @param {tree.GraphNode | undefined} root
 * @param {number} paneWidth
 * @returns {"across" | "outline" | "list" | "list-narrow"}
 */
function layout(root, paneWidth) {
    if (!root || fitsAcross(root, paneWidth)) {
        return "across";
    }
    if (tree.flatten(root).length <= OUTLINE_MAX) {
        return "outline";
    }
    return paneWidth < LIST_NARROW ? "list-narrow" : "list";
}

/**
 * A filter of the list: a status and how many sessions are in it.
 * @param {Env} env
 * @param {View} view
 * @param {tree.ListFilter} filter
 * @param {number} total
 * @param {boolean} active
 */
function chip(env, view, filter, total, active) {
    const label = filter === "all" ? env.I18n.T("filter.all") : env.I18n.T(STATUS_KEY[filter]);
    /** @type {UiNode[]} */
    const parts = [];
    if (filter !== "all") {
        parts.push(ui.box({ w: 6, h: 6, radius: 3, fill: DOT[filter] }));
    }
    parts.push(ui.text(label, CHIP_LABEL, { color: active ? "text-strong" : "text-weak" }));
    parts.push(ui.text(env.I18n.Number(total), CHIP_COUNT));
    return ui.row(
        CHIP,
        {
            key: `filter:${filter}`,
            role: "button",
            label: env.I18n.T("filter.label", { status: label, count: total }),
            selected: active,
            fill: active ? "surface-selected" : undefined,
            hover: active ? "surface-selected" : "surface-hover",
            border: active ? "border-strong" : "border-weak",
            onPress: view.Handler(() => env.filter(filter)),
        },
        parts
    );
}

/**
 * A column's heading, which orders the list by that column on a press and back by a second one.
 * @param {Env} env
 * @param {View} view
 * @param {tree.ListOrder} order The order this heading picks.
 * @param {string} name
 * @param {tree.ListOrder} current
 * @param {UiBoxProps} place The heading's width or growth in its row.
 */
function heading(env, view, order, name, current, place) {
    const active = order !== "tree" && order === current;
    // The session column is the order they started in: it has no other order to go back from.
    const next = order === "tree" || active ? "tree" : order;
    const hint = next === "tree" ? env.I18n.T("column.unsort") : env.I18n.T("column.sort", { column: name });
    return ui.row(
        place,
        {
            key: `column:${order}`,
            role: "button",
            h: 24,
            align: "center",
            justify: order === "tree" ? "start" : "end",
            label: hint,
            help: hint,
            onPress: view.Handler(() => env.order(next)),
        },
        [ui.text(active ? `${name} ↓` : name, COLUMN, { color: active ? "text-strong" : "text-weaker" })]
    );
}

/**
 * One session of the list.
 * @param {Env} env
 * @param {View} view
 * @param {tree.ListRow} row
 * @param {boolean} narrow
 */
function line(env, view, row, narrow) {
    const node = row.node;
    const agent = node.agent || env.I18n.T("agent.session");
    const status = env.I18n.T(STATUS_KEY[node.status]);
    const live = node.status === "running" || node.status === "waiting";
    const seconds = tree.elapsedSeconds(node, env.now());
    const total = tree.tokenTotal(node.tokens);
    const model = node.modelId ? env.Models.Get(node.providerId || "", node.modelId).modelName || node.modelId : undefined;

    /** @type {UiNode[]} */
    const parts = [
        ui.box({
            w: 7,
            h: 7,
            radius: 4,
            fill: DOT[node.status],
            loop: node.status === "running" && !view.reducedMotion ? "blink:1.1:0.35" : undefined,
        }),
        ui.text(agent, ROW_AGENT),
        ui.text(node.title || "", ROW_TITLE),
    ];
    // A finished subagent is the common case and its dot says so: only the other states get a word.
    if (node.status !== "done") {
        parts.push(ui.text(status, ROW_STATUS, { color: STATUS_INK[node.status] }));
    }
    if (!narrow) {
        parts.push(ui.text(seconds != null && (live || seconds > 0) ? elapsed(env, seconds) : "", ROW_FIGURE, { w: COL_TIME_W }));
    }
    parts.push(ui.text(node.tokens && total > 0 ? count(env, total) : "", ROW_FIGURE, { w: COL_TOKENS_W }));
    parts.push(ui.text(node.cost > 0 ? money(env, node.cost, 2) : "", ROW_FIGURE, { w: COL_COST_W, color: "text-interactive" }));

    const help = [model, node.tokens && total > 0 ? breakdown(env, node.tokens) : undefined].filter((part) => part != null).join("\n");
    /** @type {UiBoxProps} */
    const own = node.current
        ? { label: `${agent}, ${status}`, selected: true, fill: "surface-selected" }
        : { role: "button", label: `${agent}, ${status}`, hover: "surface-hover", onPress: view.Handler(() => env.open(node.id)) };
    own.key = `line:${node.id}`;
    own.pl = 8 + row.depth * ROW_INDENT;
    if (help !== "") {
        own.help = help;
    }
    return ui.row(ROW, own, parts);
}

/**
 * The list: the statuses as filters, the column headings, and a line per session.
 * @param {Env} env
 * @param {View} view
 * @param {tree.GraphNode} root
 * @param {boolean} narrow
 * @returns {UiNode[]}
 */
function list(env, view, root, narrow) {
    const picked = env.list();
    const counts = tree.statusCounts(root);
    const nodes = tree.flatten(root).length;
    // A filter whose last session moved on shows everything again rather than an empty list.
    const filter = picked.filter !== "all" && counts[picked.filter] === 0 ? "all" : picked.filter;
    // The time column is not there to sort by in a narrow pane.
    const order = narrow && picked.order === "time" ? "tree" : picked.order;

    const chips = [chip(env, view, "all", nodes, filter === "all")];
    for (const status of tree.STATUSES) {
        if (counts[status] > 0) {
            chips.push(chip(env, view, status, counts[status], filter === status));
        }
    }

    const columns = [heading(env, view, "tree", env.I18n.T("column.session"), order, { grow: 1 })];
    if (!narrow) {
        columns.push(heading(env, view, "time", env.I18n.T("column.time"), order, { w: COL_TIME_W }));
    }
    columns.push(heading(env, view, "tokens", env.I18n.T("column.tokens"), order, { w: COL_TOKENS_W }));
    columns.push(heading(env, view, "cost", env.I18n.T("column.cost"), order, { w: COL_COST_W }));

    const rows = tree.listed(root, filter, order, env.now());
    return [
        ui.row(FILTERS, chips),
        ui.row(COLUMNS, columns),
        ui.col(
            { key: "subagent-graph-scroll", w: "full", grow: 1, minH: 0, scrollY: true, px: 16, pb: 16 },
            rows.map((row) => line(env, view, row, narrow))
        ),
    ];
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

    const shape = layout(root, props.width);
    if (shape === "list" || shape === "list-narrow") {
        return ui.col(PANEL, [header].concat(list(env, view, root, shape === "list-narrow")));
    }
    const graph =
        shape === "across" ? ui.row({ key: "subagent-graph-across", justify: "center" }, [column(env, view, root, "root")]) : outline(env, view, root);
    return ui.col(PANEL, [header, ui.col(SCROLL, [graph])]);
}

module.exports = { render, width, fitsAcross, layout, summary, CARD_W, SLOT_W };
