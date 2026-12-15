// The graph's clock: running cards count their time up once a second, and only while the panel is
// on screen with something running. One state, one transition function; the wiring runs the effects.
//
//   idle ──shown(running)──▶ ticking   [redraw, schedule]
//   ticking ──tick(visible && running)──▶ ticking   [redraw, schedule]
//   ticking ──tick(otherwise)──────────▶ idle
//
// "redraw" is also where the wiring reads the time: a render never reads the wall clock itself, so
// the same frame always builds the same cards.

/**
 * @typedef {{ kind: "idle" } | { kind: "ticking" }} ClockState
 * @typedef {{ type: "shown", running: boolean } | { type: "tick", visible: boolean, running: boolean }} ClockEvent
 * @typedef {{ type: "schedule" } | { type: "redraw" }} ClockEffect
 */

/** @returns {{ clock: ClockState }} */
function create() {
    return { clock: { kind: "idle" } };
}

/**
 * @param {{ clock: ClockState }} state
 * @param {ClockEvent} event
 * @returns {ClockEffect[]}
 */
function step(state, event) {
    if (event.type === "shown") {
        if (state.clock.kind === "idle" && event.running) {
            state.clock = { kind: "ticking" };
            return [{ type: "redraw" }, { type: "schedule" }];
        }
        return [];
    }
    if (state.clock.kind !== "ticking") {
        return [];
    }
    if (event.visible && event.running) {
        return [{ type: "redraw" }, { type: "schedule" }];
    }
    state.clock = { kind: "idle" };
    return [];
}

module.exports = { new: create, step };
