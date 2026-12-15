// Live session tree, fetched only while its side panel is in use.
const plugin = require("@opencode/plugin");
let panel = null;

module.exports = plugin.defineWindow((ctx) => {
    const I18n = ctx.GetService("I18n");
    const Layout = ctx.GetService("Layout");
    const Server = ctx.GetService("Server");
    const changed = ctx.CreateSignal();
    const env = {
        I18n,
        Layout,
        Server,
        Sessions: ctx.GetService("Sessions"),
        Models: ctx.GetService("Models"),
        System: ctx.GetService("System"),
        state: { session: "", server: "", ids: {}, versions: {}, topology: 0, active: 0, timer: null },
        refresh: () => changed.Fire(),
    };

    function onSessionEvent(event) {
        const state = env.state;
        if (event.serverId !== state.server || Layout.PanelState("main", state.session) !== "visible") return;
        const structural = event.type === "session.created" || event.type === "session.deleted" || event.type === "session.moved";
        const execution = event.type.startsWith("session.execution.");
        if (!structural && !execution && event.type !== "session.step.ended" && event.type !== "session.step.failed" &&
            event.type !== "session.renamed" && event.type !== "session.agent.selected" && event.type !== "session.model.selected") return;
        const data = event.data && event.data.sessionID == null ? event.data.data : event.data;
        if (!data) return;
        const id = data.sessionID;
        if (execution) state.active++;
        if (structural && state.ids[data.parentID]) state.active++;
        if (execution && !state.ids[id]) {
            changed.Fire();
            return;
        }
        if (!state.ids[id] && !(structural && state.ids[data.parentID])) return;
        if (structural) state.topology++;
        if (state.ids[id]) state.versions[id] = (state.versions[id] || 0) + 1;
        changed.Fire();
    }
    Server.OnEvent("session.created", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.deleted", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.moved", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.execution.", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.step.ended", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.step.failed", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.renamed", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.agent.selected", { server: "*" }).Connect(onSessionEvent);
    Server.OnEvent("session.model.selected", { server: "*" }).Connect(onSessionEvent);

    ctx.AddCommand({
        id: "graph",
        title: I18n.T("command"),
        description: I18n.T("description"),
        group: I18n.T("category"),
        section: "session",
        slash: { name: "subagents" },
        requiresSession: true,
        run: () => Layout.TogglePanel("main"),
    });

    ctx.AddPanel({
        id: "main",
        title: I18n.T("title"),
        description: I18n.T("description"),
        icon: "file-tree",
        mobile: { title: I18n.T("title"), order: 50, kind: "menu", icon: "file-tree" },
        onFocus() {
            env.state.topology++;
            env.state.active++;
            env.state.versions = {};
            changed.Fire();
        },
        render(view, props) {
            panel = panel || require("./panel");
            return panel.render(env, view, props);
        },
    });

    ctx.Disposing.Connect(() => clearTimeout(env.state.timer));
});
