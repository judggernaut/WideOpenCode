// Subagent graph (`plugins/subagent-graph`): a side panel that draws the routed session and the
// subagents it spawned as a live top-down graph, each card with its status, run time, tokens and
// cost, and the family's totals in the header. It shows a session with no subagents too (one card),
// so it works as a "what is this run doing and spending" view at any time.
//
// Data: the app's own sessions (`Sessions`), read per card so a change redraws only what it must,
// and the server's record of each session (`GET /api/session/:id`) for running token totals and the
// last run's outcome, read again only as a session's cost or activity changes.

const plugin = require("@opencode/plugin");
const machine = require("./machine");
const tree = require("./tree");

let _view = null;
function getView() {
    return _view || (_view = require("./view"));
}

const PANEL = "main";

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const Sessions = ctx.GetService("Sessions");
    const Server = ctx.GetService("Server");
    const Layout = ctx.GetService("Layout");
    const Models = ctx.GetService("Models");
    const System = ctx.GetService("System");
    const Tabs = ctx.GetService("Tabs");
    const Theme = ctx.GetService("Theme");
    // Window-half redraw signal: a tick of the clock, a routed session arriving, a pick in the list.
    const changed = ctx.CreateSignal();
    const state = machine.new();

    // Routed sessions a render asked for before the app held them.
    /** @type {Set<string>} */
    const awaited = new Set();
    // Whether the last drawn graph had a card running or waiting: what the clock ticks for.
    let live = false;
    // The time the cards count up to. Read from the system only as the clock ticks (with a fire of
    // `changed`), never in a render, so a frame built twice gives the same cards.
    let now = System.Now();

    function visible() {
        return Layout.PanelState(PANEL) === "visible";
    }

    /** @param {machine.ClockEvent} event */
    function dispatch(event) {
        for (const effect of machine.step(state, event)) {
            if (effect.type === "schedule") {
                task.delay(1, () => dispatch({ type: "tick", visible: visible(), running: live }));
            } else if (effect.type === "redraw") {
                now = System.Now();
                changed.Fire();
            }
        }
    }

    // The routed session's family, listed from the sessions the app holds on every render. It is not
    // kept between renders: the app loads a session's subagents after the session itself and says so
    // only through this list, so a family kept from an earlier render would stay one card.
    /** @param {string} routed */
    function family(routed) {
        const session = Sessions.Get(routed);
        if (!session) {
            // A window restored with the panel open asks before the app holds the routed session.
            awaited.add(routed);
            return [];
        }
        // Every session of the window's server, not only the routed session's directory: a subagent
        // can run in another one (a worktree, a parent folder) and still belongs on the graph.
        const listed = tree.familyIds(Sessions.List(), routed);
        // A session the listing does not hold yet (just created) still gets its own card.
        return listed.length > 0 ? listed : [routed];
    }

    // The routed session arriving after a render asked for it.
    Sessions.Changed.Connect((session) => {
        if (session && awaited.delete(session.id)) {
            changed.Fire();
        }
    });

    // What the user picked in the list a large family is shown as: which statuses, in what order.
    /** @type {{ filter: tree.ListFilter, order: tree.ListOrder }} */
    const list = { filter: "all", order: "tree" };

    const env = {
        I18n,
        Models,
        now: () => now,
        list: () => list,
        /** @param {tree.ListFilter} filter */
        filter: (filter) => {
            if (list.filter !== filter) {
                list.filter = filter;
                changed.Fire();
            }
        },
        /** @param {tree.ListOrder} order */
        order: (order) => {
            if (list.order !== order) {
                list.order = order;
                changed.Fire();
            }
        },
        /** @param {string} sessionId */
        open: (sessionId) => {
            // On the session's own server: the window's default is not it for a server the app was
            // pointed at rather than its own.
            const session = Sessions.Get(sessionId);
            Tabs.Open(session ? { sessionId, server: session.serverId } : { sessionId });
        },
    };

    ctx.AddCommand({
        id: "open",
        title: I18n.T("command.open"),
        description: I18n.T("command.description"),
        group: I18n.T("category.session"),
        section: "session",
        slash: { name: "subagents" },
        requiresSession: true,
        run: () => {
            Layout.TogglePanel(PANEL);
            return null;
        },
    });

    ctx.AddPanel({
        id: PANEL,
        title: I18n.T("title"),
        description: I18n.T("description"),
        icon: "graph",
        wide: true,
        render: (view, props) => {
            const routed = props.sessionId;
            // What the drawing depends on, gathered as the cards' data is read: a frame where none of
            // it changed builds nothing.
            /** @type {(string | number)[]} */
            const stamp = [];
            const ids = family(routed);
            // The family's size is part of it: a routed session the app did not hold a moment ago
            // has no card to read a version from.
            stamp.push(ids.length);
            const root = tree.build(
                ids,
                routed,
                (id) => {
                    const session = Sessions.Get(id);
                    if (session) {
                        stamp.push(session.id, session.version);
                    }
                    return session;
                },
                (session) => {
                    const record = Server.Resource(
                        `/api/session/${Server.EncodeUri(session.id)}`,
                        `${session.cost}:${session.status || (session.busy ? "busy" : "idle")}`
                    );
                    stamp.push(record.generation);
                    const json = record.json;
                    if (!json || typeof json !== "object") {
                        return undefined;
                    }
                    // The server answers the record alone or under `data`.
                    return json.data && typeof json.data === "object" && !Array.isArray(json.data) ? json.data : json;
                }
            );

            live = tree.flatten(root).some((node) => node.status === "running" || node.status === "waiting");
            if (live && state.clock.kind === "idle") {
                task.defer(() => dispatch({ type: "shown", running: true }));
            }

            const view_ = getView();
            const layout = view_.layout(root, props.width);
            const version = [
                stamp.join(","),
                changed.Version(),
                I18n.Locale().id,
                Theme.Current().id,
                layout,
                view.reducedMotion,
            ].join("|");
            return view.Memo(`subagent-graph:${routed}`, version, () => view_.render(env, view, props, root));
        },
    });
});
