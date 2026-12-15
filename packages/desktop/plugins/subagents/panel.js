const ui = require("@opencode/ui");

const CARD = 196;
const GAP = 16;
const TEXT = { size: 12, lineHeight: 16, color: "text-muted" };

function tokens(info) {
    return info.tokens.input + info.tokens.output + info.tokens.reasoning;
}

function formatTokens(total) {
    if (total < 1000) return String(total);
    if (total < 1000000) return `${(total / 1000).toFixed(total < 10000 ? 1 : 0)}k`;
    return `${(total / 1000000).toFixed(1)}M`;
}

function cost(value) {
    if (value === 0) return "$0.00";
    return `$${value.toFixed(value < 1 ? 4 : 2)}`;
}

function elapsed(ms) {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const minutes = Math.floor(seconds / 60);
    return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s` : `${seconds}s`;
}

// Session list data contains direct children only; walk every cursor and each child's children.
function readTree(env, props) {
    const state = env.state;
    const options = { server: state.server };
    const ids = {};
    let loading = false;
    let error = false;
    function read(path, version) {
        const res = env.Server.Resource(path, version, false, options);
        if (res.status === "loading") loading = true;
        if (res.status === "error") error = true;
        return res.json;
    }
    function info(id) {
        ids[id] = true;
        const json = read(`/api/session/${env.Server.EncodeUri(id)}`, `${state.topology}:${state.versions[id] || 0}`);
        return json && json.data;
    }
    let root = info(props.sessionId);
    while (root && root.parentID) {
        root = info(root.parentID);
    }
    const activeJson = read("/api/session/active", state.active);
    const active = (activeJson && activeJson.data) || {};
    function branch(item) {
        const children = [];
        let path = `/api/session?parentID=${env.Server.EncodeUri(item.id)}&order=asc&limit=200`;
        while (path) {
            const json = read(path, state.topology);
            if (!json || !Array.isArray(json.data)) break;
            for (const child of json.data) {
                const current = info(child.id);
                if (current) children.push(branch(current));
            }
            path = json.cursor && json.cursor.next
                ? `/api/session?limit=200&cursor=${env.Server.EncodeUri(json.cursor.next)}`
                : null;
        }
        return { info: item, children, running: active[item.id] != null };
    }
    const tree = root ? branch(root) : null;
    state.ids = ids;
    return { tree, loading, error };
}

function width(node) {
    if (!node.children.length) return CARD;
    return Math.max(CARD, node.children.reduce((sum, child) => sum + width(child), 0) + GAP * (node.children.length - 1));
}

function card(env, node, now) {
    const info = node.info;
    const status = node.running ? "running" : (info.outcome || "idle");
    const color = status === "running" ? "status-warning" : status === "succeeded" ? "status-success" : status === "failed" ? "status-danger" : "text-faint";
    const model = info.model && env.Models.Get(info.model.providerID, info.model.id);
    const modelName = info.model && ((model && model.modelName) || info.model.id);
    const duration = elapsed((node.running ? now : (info.time.idle || info.time.updated)) - info.time.created);
    const meta = modelName ? `${modelName} · ${duration}` : duration;
    const lines = [
        ui.row({ w: "full", gap: 6, align: "center" }, [
            ui.col({ w: 7, h: 7, radius: 4, fill: color }),
            ui.text(info.agent || env.I18n.T("session"), { size: 12, weight: "semibold", lineHeight: 16, color: "text-strong", grow: 1, truncate: true }),
            ui.text(env.I18n.T(status), { size: 11, lineHeight: 16, color }),
        ]),
    ];
    if (info.title) lines.push(ui.text(info.title, { size: 12, lineHeight: 16, color: "text-strong", wrap: true }));
    lines.push(ui.text(meta, TEXT));
    const breakdown = env.I18n.T("breakdown", {
        input: env.I18n.Number(info.tokens.input),
        output: env.I18n.Number(info.tokens.output),
        reasoning: env.I18n.Number(info.tokens.reasoning),
        read: env.I18n.Number(info.tokens.cache.read),
        write: env.I18n.Number(info.tokens.cache.write),
    });
    lines.push(ui.text(`${formatTokens(tokens(info))} ${env.I18n.T("tokens")} · ${cost(info.cost)}`, {
        ...TEXT, help: breakdown,
    }));
    return ui.col({ key: `subagent-${info.id}`, w: CARD, pad: 10, gap: 5, radius: 8, fill: "surface-1", border: "border-weak", borderWidth: 0.5 }, lines);
}

function graph(env, node, now) {
    const elements = [card(env, node, now)];
    if (node.children.length) {
        const children = node.children.map((child) => ui.col({ w: width(child), align: "center" }, [
            ui.col({ w: 1, h: 12, fill: "border-base" }),
            graph(env, child, now),
        ]));
        elements.push(ui.col({ w: 1, h: 12, fill: "border-base" }));
        if (children.length > 1) {
            const first = width(node.children[0]) / 2;
            const last = width(node.children[node.children.length - 1]) / 2;
            elements.push(ui.row({ w: width(node), h: 1 }, [
                ui.col({ w: first, h: 1 }),
                ui.col({ w: width(node) - first - last, h: 1, fill: "border-base" }),
                ui.col({ w: last, h: 1 }),
            ]));
        }
        elements.push(ui.row({ gap: GAP, align: "start" }, children));
    }
    return ui.col({ w: width(node), align: "center" }, elements);
}

function totals(node, out) {
    out.count++;
    out.running += node.running ? 1 : 0;
    out.tokens += tokens(node.info);
    out.cost += node.info.cost;
    for (const child of node.children) totals(child, out);
    return out;
}

module.exports.render = function (env, view, props) {
    const state = env.state;
    const session = env.Sessions.Get(props.sessionId);
    if (!session) return null;
    if (state.session !== props.sessionId || state.server !== session.serverId) {
        clearTimeout(state.timer);
        state.session = props.sessionId;
        state.server = session.serverId;
        state.ids = {};
        state.versions = {};
        state.topology++;
        state.active++;
        state.timer = null;
    }
    const result = readTree(env, props);
    const total = result.tree ? totals(result.tree, { count: 0, running: 0, tokens: 0, cost: 0 }) : null;
    if (props.active && total && total.running && state.timer == null) {
        state.timer = setTimeout(() => {
            state.timer = null;
            if (env.Layout.PanelState("main", state.session) === "visible") env.refresh();
        }, 1000);
    }
    const summary = total ? [
        env.I18n.T(total.count === 1 ? "nodes.one" : "nodes.other", { count: total.count }),
        total.running ? env.I18n.T("running.count", { count: total.running }) : "",
        total.tokens ? `${formatTokens(total.tokens)} ${env.I18n.T("tokens")}` : "",
        total.cost ? cost(total.cost) : "",
    ].filter(Boolean).join(" · ") : "";
    const content = [];
    if (result.error || result.loading) {
        content.push(ui.text(env.I18n.T(result.error ? "error" : "loading"), {
            size: 12, lineHeight: 16, color: result.error ? "status-danger" : "text-muted",
        }));
    }
    if (result.tree) content.push(graph(env, result.tree, env.System.Now()));
    if (!result.tree && !result.loading && !result.error) content.push(ui.text(env.I18n.T("empty"), TEXT));
    return ui.col({ key: "subagents-panel", w: "full", h: "full", fill: "bg-base" }, [
        ui.col({ w: "full", px: 16, py: 12, gap: 4 }, [
            ui.text(env.I18n.T("title"), { size: 14, weight: "semibold", lineHeight: 20, color: "text-strong" }),
            ui.text(summary, TEXT),
        ]),
        ui.col({ key: "subagents-scroll", w: "full", grow: 1, minH: 0, scrollX: true, scrollY: true, pad: 16, gap: 8 }, content),
    ]);
};
