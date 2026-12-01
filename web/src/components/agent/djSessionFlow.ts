/**
 * The AI DJ panel's one state flow (#2752): idle, starting, live, re-planning and stopping.
 *
 * Whether a session is live comes from the server (`config.isActive`); what the panel is doing to
 * it right now is the operation below, changed only through `reduceSessionFlow`. One operation runs
 * at a time: a second Start while one is starting, a re-plan while starting or stopping, or a second
 * Stop is ignored instead of racing the first.
 */
export type SessionOperation = "none" | "starting" | "replanning" | "stopping";

export type SessionPhase = "idle" | "starting" | "live" | "replanning" | "stopping";

export type SessionFlowEvent =
    | { type: "start" }
    | { type: "start_settled" }
    | { type: "replan" }
    | { type: "replan_settled" }
    | { type: "stop" }
    | { type: "stop_settled" };

export function reduceSessionFlow(operation: SessionOperation, event: SessionFlowEvent): SessionOperation {
    switch (event.type) {
        case "start":
            return operation === "none" ? "starting" : operation;
        case "start_settled":
            return operation === "starting" ? "none" : operation;
        case "replan":
            return operation === "none" || operation === "replanning" ? "replanning" : operation;
        case "replan_settled":
            return operation === "replanning" ? "none" : operation;
        case "stop":
            // Stopping ends the session, so a re-plan in flight no longer matters.
            return operation === "none" || operation === "replanning" ? "stopping" : operation;
        case "stop_settled":
            return operation === "stopping" ? "none" : operation;
    }
}

export function sessionPhase(operation: SessionOperation, isActive: boolean | undefined): SessionPhase {
    if (operation !== "none") return operation;
    return isActive ? "live" : "idle";
}
