import { describe, expect, it } from "vitest";
import { reduceSessionFlow, sessionPhase, type SessionFlowEvent, type SessionOperation } from "./djSessionFlow";

function run(events: SessionFlowEvent["type"][], from: SessionOperation = "none"): SessionOperation {
    return events.reduce<SessionOperation>((operation, type) => reduceSessionFlow(operation, { type } as SessionFlowEvent), from);
}

describe("djSessionFlow", () => {
    it("starts, re-plans and stops one operation at a time", () => {
        expect(run(["start"])).toBe("starting");
        expect(run(["start", "start_settled"])).toBe("none");
        expect(run(["replan", "replan_settled"])).toBe("none");
        expect(run(["stop"])).toBe("stopping");
        expect(run(["stop", "stop_settled"])).toBe("none");
    });

    it("ignores a second Start, a re-plan while starting, and a Stop while starting", () => {
        expect(run(["start", "start"])).toBe("starting");
        expect(run(["start", "replan"])).toBe("starting");
        expect(run(["start", "stop"])).toBe("starting");
    });

    it("ignores a second Stop and a re-plan or Start while stopping", () => {
        expect(run(["stop", "stop"])).toBe("stopping");
        expect(run(["stop", "replan"])).toBe("stopping");
        expect(run(["stop", "start"])).toBe("stopping");
    });

    it("lets a Stop take over a re-plan, and the late re-plan settle leaves it stopping", () => {
        expect(run(["replan", "stop"])).toBe("stopping");
        expect(run(["replan", "stop", "replan_settled"])).toBe("stopping");
        expect(run(["replan", "stop", "replan_settled", "stop_settled"])).toBe("none");
    });

    it("ignores settles for an operation that is not running", () => {
        expect(run(["start_settled"])).toBe("none");
        expect(run(["start", "stop_settled"])).toBe("starting");
    });

    it("reads the phase from the operation first, then from whether the server says live", () => {
        expect(sessionPhase("none", undefined)).toBe("idle");
        expect(sessionPhase("none", false)).toBe("idle");
        expect(sessionPhase("none", true)).toBe("live");
        expect(sessionPhase("stopping", true)).toBe("stopping");
        expect(sessionPhase("starting", false)).toBe("starting");
    });
});
