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
// While something runs, the family is listed again every few ticks, for a subagent the app learned
// of without a change to a session the graph already follows.
const RELIST_TICKS = 3;

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const Sessions = ctx.GetService("Sessions");
    const Server = ctx.GetService("Server");
    const Layout = ctx.GetService("Layout");
    const Models = ctx.GetService("Models");
    const System = ctx.GetService("System");
    const Tabs = ctx.GetService("Tabs");
    const Theme = ctx.GetService("Theme");
    // Window-half redraw signal: a tick of the clock, or a family listed again.
    const changed = ctx.CreateSignal();
    const state = machine.new();

    // Each shown session's family, by the routed session's id: listing every session the app holds
    // is the costly read, so it happens once per family and again only when the family may have grown.
    /** @type {Map<string, string[]>} */
    const families = new Map();
    // Whether the last drawn graph had a card running or waiting: what the clock ticks for.
    let live = false;
    let ticks = 0;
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
                ticks += 1;
                if (ticks % RELIST_TICKS === 0) {
                    families.clear();
                }
                changed.Fire();
            }
        }
    }

    /** @param {string} routed */
    function family(routed) {
        const cached = families.get(routed);
        if (cached) {
            return cached;
        }
        const session = Sessions.Get(routed);
        const listed = session ? tree.familyIds(Sessions.List({ directory: session.directory }), routed) : [];
        // A session the listing does not hold yet (just created) still gets its own card.
        const ids = listed.length > 0 || !session ? listed : [routed];
        families.set(routed, ids);
        return ids;
    }

    // A subagent that joins a family the graph shows: list that family again.
    Sessions.Changed.Connect((session) => {
        const parent = session ? session.parentId : undefined;
        if (!session || !parent) {
            return;
        }
        let grew = false;
        for (const [routed, ids] of families) {
            if (ids.includes(parent) && !ids.includes(session.id)) {
                families.delete(routed);
                grew = true;
            }
        }
        // The cached family is plugin state a render reads: its change is announced like any other.
        if (grew) {
            changed.Fire();
        }
    });

    // Only the routed session's family is kept.
    Sessions.RoutedChanged.Connect(() => {
        if (families.size > 0) {
            families.clear();
            changed.Fire();
        }
    });

    const env = {
        I18n,
        Models,
        now: () => now,
        /** @param {string} sessionId */
        open: (sessionId) => {
            Tabs.Open({ sessionId });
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
            const root = tree.build(
                family(routed),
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
            const fits = root ? view_.fitsAcross(root, props.width) : true;
            const version = [
                stamp.join(","),
                changed.Version(),
                I18n.Locale().id,
                Theme.Current().id,
                fits,
                view.reducedMotion,
            ].join("|");
            return view.Memo(`subagent-graph:${routed}`, version, () => view_.render(env, view, props, root));
        },
    });
});
